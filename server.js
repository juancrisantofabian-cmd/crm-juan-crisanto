// server.js — recibe mensajes de WhatsApp (Meta Cloud API), los contesta con el chatbot (Claude)
// y se los entrega al CRM.
//
// Variables de entorno en Render (Environment):
//   VERIFY_TOKEN        el mismo token que pusiste en Meta for Developers
//   CRM_API_KEY         la misma clave que pegas en el CRM
//   WHATSAPP_TOKEN      token permanente de Meta (usuario del sistema) para MANDAR mensajes
//   PHONE_NUMBER_ID     identificador de tu número en Meta (no es el número de teléfono)
//   ANTHROPIC_API_KEY   clave de la API de Claude (console.anthropic.com)
//   BOT_ACTIVO          "true" para que el bot conteste; cualquier otra cosa lo apaga (default: apagado)
//   DATABASE_URL        (recomendado) Postgres para no perder conversaciones
//   HORARIO_CITAS       (opcional) ej. "lunes a sábado de 10:00 a 18:00"
//   TEMPLATE_SEGUIMIENTO, TEMPLATE_RECORDATORIO  nombres de plantillas aprobadas en Meta
//
// Rutas:
//   GET  /webhook            verificación de Meta
//   POST /webhook            Meta manda aquí cada mensaje
//   GET  /api/leads          el CRM consulta aquí los leads (con ?since=fecha)
//   POST /api/bot/:phone     prender/apagar el bot para un cliente  {"activo": true|false}
//   GET  /cron?key=CLAVE     dispara seguimientos y recordatorios (para un ping externo)

const express = require('express');
const cors = require('cors');
const store = require('./store');
const bot = require('./bot');
const wa = require('./whatsapp');
const push = require('./push');

const app = express();
app.use(cors());
app.use(express.json());

const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'CAMBIA_ESTO';
const CRM_API_KEY = process.env.CRM_API_KEY || 'CAMBIA_ESTO';
const BOT_ON = () => process.env.BOT_ACTIVO === 'true';
const ESPERA_MS = Number(process.env.ESPERA_MS || 8000); // junta mensajes seguidos del cliente
const H = 3600 * 1000;

// ---------- utilidades ----------
const horaCancun = (d = new Date()) => (d.getUTCHours() + 24 - 5) % 24; // Cancún = UTC-5 todo el año
const enHorario = () => { const h = horaCancun(); return h >= 9 && h < 21; };
const desde = (iso) => (iso ? Date.now() - new Date(iso).getTime() : Infinity);
const dentroDe24h = (c) => desde(c.ultimo_cliente_at) < 23.5 * H;
const fechaCita = (f) => new Date(f.length === 16 ? f + ':00-05:00' : f);
const fechaBonita = (f) => fechaCita(f).toLocaleString('es-MX', {
  timeZone: 'America/Cancun', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});

function resumenCRM(c) {
  const p = c.perfil || {};
  const partes = [
    c.bot_activo ? '🤖 Bot' : '👤 Atender tú' + (c.motivo_pausa ? ' (' + c.motivo_pausa + ')' : ''),
    'Etapa: ' + c.etapa,
    p.objetivo && 'Busca: ' + p.objetivo,
    p.ciudad && 'Ciudad: ' + p.ciudad,
    p.credito && 'Pago: ' + p.credito,
    p.desarrollo && 'Le interesa: ' + p.desarrollo,
    c.cita && 'CITA: ' + fechaBonita(c.cita.fecha) + ' (' + c.cita.modalidad + ')',
  ].filter(Boolean);
  const ultimo = c.historial.filter((h) => h.rol === 'cliente').slice(-1)[0];
  if (ultimo) partes.push('Último mensaje: ' + ultimo.texto);
  return partes.join(' | ');
}

async function enviar(c, texto) {
  const id = await wa.texto(c.phone, texto);
  if (id) {
    c.historial.push({ rol: 'bot', texto, at: new Date().toISOString() });
    c.ultimo_bot_at = new Date().toISOString();
    if (typeof id === 'string') c.ids_enviados.push(id);
  }
  return id;
}

async function enviarPlantilla(c, nombre, params, nota) {
  const id = await wa.plantilla(c.phone, nombre, params);
  if (id) {
    c.historial.push({ rol: 'bot', texto: '[plantilla ' + nombre + '] ' + nota, at: new Date().toISOString() });
    c.ultimo_bot_at = new Date().toISOString();
    if (typeof id === 'string') c.ids_enviados.push(id);
  }
  return id;
}

// ---------- el bot contesta ----------
const timers = new Map();
const ocupado = new Set();

function programar(phone) {
  clearTimeout(timers.get(phone));
  timers.set(phone, setTimeout(() => contestar(phone).catch((e) => console.error('[bot]', e.message)), ESPERA_MS));
}

async function contestar(phone) {
  if (ocupado.has(phone)) return programar(phone);
  ocupado.add(phone);
  try {
    const c = await store.get(phone);
    if (!c || !BOT_ON() || !c.bot_activo) return;
    const last = c.historial[c.historial.length - 1];
    if (!last || last.rol !== 'cliente') return; // ya se contestó
    const r = await bot.pensar(c);
    c.perfil = { ...c.perfil, ...(r.perfil || {}) };
    if (r.perfil && r.perfil.nombre && !c.name) c.name = r.perfil.nombre;
    c.etapa = r.etapa || c.etapa;
    if (r.cita && r.cita.fecha) c.cita = { fecha: r.cita.fecha, modalidad: r.cita.modalidad || 'presencial', recordatorio_enviado: false };
    if (r.mensaje) await enviar(c, r.mensaje);
    if (r.pasar_a_asesor || c.etapa === 'con_asesor') {
      c.bot_activo = false;
      c.etapa = 'con_asesor';
      c.motivo_pausa = r.motivo || 'el cliente necesita al asesor';
    }
    if (c.etapa === 'cita_agendada' || c.etapa === 'no_interesado') c.seguimientos = 99; // ya no perseguir
    await store.save(c);
  } finally {
    ocupado.delete(phone);
  }
}

// ---------- webhook ----------
app.get('/', (req, res) => res.send('OK'));

app.get('/webhook', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === VERIFY_TOKEN) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  return res.sendStatus(403);
});

function textoDe(message) {
  if (message.text) return message.text.body;
  if (message.button) return message.button.text;
  if (message.interactive) {
    const i = message.interactive;
    return (i.button_reply && i.button_reply.title) || (i.list_reply && i.list_reply.title) || JSON.stringify(i);
  }
  return '[' + message.type + ']';
}

async function procesarWebhook(body) {
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};

      // Mensajes del cliente
      for (const message of value.messages || []) {
        const phone = message.from;
        const contact = (value.contacts || []).find((x) => x.wa_id === phone) || (value.contacts || [])[0];
        const c = await store.getOrCreate(phone);
        if (contact && contact.profile && contact.profile.name && !c.name) c.name = contact.profile.name;
        const esNuevo = !c.historial.some((h) => h.rol === 'cliente');
        if (message.referral) {
          const r = message.referral;
          c.source = 'Facebook Ads';
          c.anuncio = r.headline || r.body || r.source_id || c.anuncio;
          // Se guarda el primer anuncio que lo trajo (no se pisa con los siguientes)
          if (!c.referral) c.referral = { ad_id: r.source_id || '', headline: r.headline || '', body: r.body || '', url: r.source_url || '', tipo: r.source_type || '', at: new Date().toISOString() };
        }
        const text = textoDe(message);
        c.historial.push({ rol: 'cliente', texto: text, at: new Date().toISOString() });
        c.ultimo_cliente_at = new Date().toISOString();
        if (c.seg) c.seg.posponer_hasta = ''; // si te escribe, vuelve a salir en Hoy
        c.seguimientos = c.etapa === 'cita_agendada' ? 99 : 0;
        if (c.etapa === 'nuevo') c.etapa = 'perfilando';
        if (c.etapa === 'no_interesado') c.etapa = 'perfilando';
        await store.save(c);
        console.log('Mensaje de', phone, c.name, text);
        push.avisarMensaje(store, c, text, esNuevo).catch(() => {});
        if (BOT_ON() && c.bot_activo) programar(phone);
      }

      // Coexistencia: lo que tú escribes desde la app del celular llega como "eco".
      // Si tú le escribes a un cliente, el bot se calla con ese cliente.
      for (const echo of value.message_echoes || []) {
        const phone = echo.to;
        if (!phone) continue;
        const c = await store.getOrCreate(phone);
        if (c.ids_enviados.includes(echo.id)) continue; // lo mandó el bot
        c.historial.push({ rol: 'asesor', texto: textoDe(echo), at: new Date().toISOString() });
        if (c.bot_activo) {
          c.bot_activo = false;
          c.motivo_pausa = 'le escribiste tú';
          if (c.etapa !== 'cita_agendada') c.etapa = 'con_asesor';
        }
        clearTimeout(timers.get(phone));
        await store.save(c);
      }
    }
  }
}

app.post('/webhook', (req, res) => {
  res.sendStatus(200); // Meta necesita respuesta rápida
  procesarWebhook(req.body).catch((e) => console.error('Error procesando webhook', e));
});

// ---------- API para el CRM ----------
function auth(req, res, next) {
  if (req.get('x-api-key') !== CRM_API_KEY && req.query.key !== CRM_API_KEY) return res.sendStatus(401);
  next();
}

app.get('/api/leads', auth, async (req, res) => {
  const since = req.query.since ? new Date(req.query.since).getTime() : 0;
  const list = (await store.all())
    .filter((c) => new Date(c.updated_at).getTime() >= since)
    .map((c) => ({
      external_id: 'wa_' + c.phone,
      name: c.name || (c.perfil && c.perfil.nombre) || '',
      phone: c.phone,
      source: c.source,
      interest: (c.perfil && (c.perfil.desarrollo || c.perfil.objetivo)) || '',
      notes: resumenCRM(c),
      created_at: c.created_at,
      updated_at: c.updated_at,
      // datos extra del bot
      etapa: c.etapa,
      bot_activo: c.bot_activo,
      cita: c.cita,
      perfil: c.perfil,
    }));
  res.json(list);
});

app.get('/api/conversacion/:phone', auth, async (req, res) => {
  const c = await store.get(req.params.phone);
  if (!c) return res.sendStatus(404);
  res.json(c);
});

app.post('/api/bot/:phone', auth, async (req, res) => {
  const c = await store.get(req.params.phone);
  if (!c) return res.sendStatus(404);
  c.bot_activo = !!(req.body && req.body.activo);
  c.motivo_pausa = c.bot_activo ? '' : 'apagado desde el CRM';
  if (c.bot_activo && c.etapa === 'con_asesor') c.etapa = 'perfilando';
  await store.save(c);
  res.json({ phone: c.phone, bot_activo: c.bot_activo });
});

// ---------- sistema de seguimiento (panel /hoy) ----------
require('./seguimiento')(app, auth, store);
push.montar(app, auth, store);

// ---------- seguimientos y recordatorios ----------
async function revisar() {
  if (!BOT_ON()) return { omitido: 'bot apagado' };
  const hechos = [];
  for (const c of await store.all()) {
    try {
      // Recordatorio de cita 24 h antes
      if (c.cita && !c.cita.recordatorio_enviado) {
        const falta = fechaCita(c.cita.fecha).getTime() - Date.now();
        if (falta > 0 && falta <= 24 * H && enHorario()) {
          const nombre = (c.perfil && c.perfil.nombre) || c.name || '';
          const cuando = fechaBonita(c.cita.fecha);
          let ok;
          if (dentroDe24h(c)) {
            ok = await enviar(c, `Hola ${nombre} 👋 Te recuerdo tu cita con Juan ${cuando} (${c.cita.modalidad}). ¿Seguimos en pie?`);
          } else {
            ok = await enviarPlantilla(c, process.env.TEMPLATE_RECORDATORIO, [nombre || 'hola', cuando, c.cita.modalidad], 'recordatorio de cita');
          }
          if (ok) { c.cita.recordatorio_enviado = true; await store.save(c); hechos.push('recordatorio ' + c.phone); }
        }
        if (falta <= 0 && c.etapa === 'cita_agendada') continue;
      }

      // Seguimientos a quien dejó de contestar: ~día 1, 3, 7 y 15
      if (!c.bot_activo || !enHorario()) continue;
      if (!['perfilando', 'cita_propuesta'].includes(c.etapa)) continue;
      const last = c.historial[c.historial.length - 1];
      if (!last || last.rol === 'cliente') continue; // le toca contestar al bot, no seguimiento
      const t = desde(c.ultimo_cliente_at);
      const nombre = (c.perfil && c.perfil.nombre) || c.name || '';
      let ok = null;
      if (c.seguimientos === 0 && t >= 20 * H) {
        if (dentroDe24h(c)) {
          const r = await bot.seguimiento(c);
          ok = r && r.mensaje ? await enviar(c, r.mensaje) : null;
        } else {
          ok = await enviarPlantilla(c, process.env.TEMPLATE_SEGUIMIENTO, [nombre || 'hola'], 'seguimiento 1');
        }
      } else if (c.seguimientos === 1 && t >= 3 * 24 * H) {
        ok = await enviarPlantilla(c, process.env.TEMPLATE_SEGUIMIENTO, [nombre || 'hola'], 'seguimiento día 3');
      } else if (c.seguimientos === 2 && t >= 7 * 24 * H) {
        ok = await enviarPlantilla(c, process.env.TEMPLATE_SEGUIMIENTO, [nombre || 'hola'], 'seguimiento día 7');
      } else if (c.seguimientos === 3 && t >= 15 * 24 * H) {
        ok = await enviarPlantilla(c, process.env.TEMPLATE_SEGUIMIENTO, [nombre || 'hola'], 'seguimiento día 15');
      }
      if (ok) { c.seguimientos += 1; await store.save(c); hechos.push('seguimiento ' + c.seguimientos + ' ' + c.phone); }
    } catch (e) {
      console.error('[revisar]', c.phone, e.message);
    }
  }
  return { hechos };
}

app.get('/cron', auth, async (req, res) => {
  const bot_ = await revisar().catch((e) => ({ error: e.message }));
  const avisos = await push.revisar(store, require('./seguimiento').interno).catch((e) => ({ error: e.message }));
  res.json({ bot: bot_, avisos });
});

const PORT = process.env.PORT || 3000;
store.init().then(() => {
  setInterval(() => revisar().catch((e) => console.error('[revisar]', e.message)), 10 * 60 * 1000);
  app.listen(PORT, () => console.log('Servidor del CRM escuchando en el puerto ' + PORT + ' | bot ' + (BOT_ON() ? 'ENCENDIDO' : 'apagado')));
});

module.exports = { app, revisar, procesarWebhook };
