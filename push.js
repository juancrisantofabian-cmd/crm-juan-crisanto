// push.js — avisos en el celular (notificaciones push) cuando te escribe un cliente.
// Las llaves se generan solas la primera vez y se guardan en la base de datos (tabla kv).
// En el panel /hoy toca "🔔 Activar avisos" una vez en cada celular.
//
//   GET  /api/push/llave      llave pública para suscribirse
//   POST /api/push/suscribir  {subscription}
//   POST /api/push/probar     manda un aviso de prueba

const webpush = require('web-push');

let listo = null;
const ultimoAviso = new Map(); // phone -> ms (para no avisar cada mensaje de la misma persona)

async function preparar(store) {
  if (listo) return listo;
  listo = (async () => {
    let keys = process.env.VAPID_PUBLIC && process.env.VAPID_PRIVATE
      ? { publicKey: process.env.VAPID_PUBLIC, privateKey: process.env.VAPID_PRIVATE }
      : await store.kvGet('vapid');
    if (!keys) { keys = webpush.generateVAPIDKeys(); await store.kvSet('vapid', keys); }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://crm-juan-crisanto-185w.onrender.com', keys.publicKey, keys.privateKey);
    return keys;
  })().catch((e) => { listo = null; throw e; });
  return listo;
}

async function suscripciones(store) { return (await store.kvGet('push_subs')) || []; }

async function avisar(store, payload) {
  try {
    await preparar(store);
    const subs = await suscripciones(store);
    if (!subs.length) return 0;
    const vivas = [];
    let enviados = 0;
    for (const s of subs) {
      try { await (module.exports._enviar || webpush.sendNotification.bind(webpush))(s, JSON.stringify(payload), { TTL: 3600, urgency: 'high' }); vivas.push(s); enviados++; }
      catch (e) { if (e.statusCode !== 404 && e.statusCode !== 410) vivas.push(s); else console.log('[push] suscripción vencida, la quito'); }
    }
    if (vivas.length !== subs.length) await store.kvSet('push_subs', vivas);
    return enviados;
  } catch (e) { console.error('[push] error', e.message); return 0; }
}

// Aviso de mensaje de cliente. No repite aviso de la misma persona en 3 minutos.
async function avisarMensaje(store, c, texto, nuevo) {
  const t = Date.now();
  if (t - (ultimoAviso.get(c.phone) || 0) < 3 * 60 * 1000 && !nuevo) return;
  ultimoAviso.set(c.phone, t);
  const quien = c.name || (c.perfil && c.perfil.nombre) || c.phone;
  const anuncio = c.referral && (c.referral.headline || c.referral.body);
  await avisar(store, {
    title: (nuevo ? '🆕 Lead nuevo: ' : '💬 ') + quien,
    body: String(texto || '').slice(0, 110) + (nuevo && anuncio ? '\n📣 ' + String(anuncio).slice(0, 60) : ''),
    tag: 'chat-' + c.phone,
    url: '/hoy',
  });
}

const TZ = 'America/Cancun';
const horaCancun = () => parseInt(new Date().toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }), 10);

// Se llama cada vez que cron-job.org pega a /cron (cada 10 minutos):
//  - lead sin contestar a los 15 min y a la hora (de 7 a.m. a 10 p.m.)
//  - aviso 2 horas antes de cada cita
//  - resumen de las 9 a.m.
async function revisar(store, u) {
  const out = { sin_contestar: 0, citas: 0, resumen: false };
  const h = horaCancun();
  const lista = await store.all();
  for (const c of lista) {
    let cambio = u.asegurar(c);
    const quien = u.nombreDe(c) || c.phone;
    const cli = u.pendienteDeContestar(c);
    if (cli && h >= 7 && h < 22) {
      const mins = (Date.now() - u.ms(cli.at)) / 60000;
      const nivel = mins >= 60 ? 2 : mins >= 15 ? 1 : 0;
      const previo = c.seg.alerta && c.seg.alerta.msg === cli.at ? c.seg.alerta.nivel : 0;
      if (nivel > previo && mins < 24 * 60) {
        const cuanto = mins >= 120 ? Math.round(mins / 60) + ' horas' : mins >= 60 ? '1 hora' : Math.round(mins) + ' minutos';
        await avisar(store, { title: '⏰ ' + quien + ' lleva ' + cuanto + ' sin respuesta', body: String(cli.texto || '').slice(0, 110), tag: 'sinresp-' + c.phone, url: '/hoy' });
        c.seg.alerta = { msg: cli.at, nivel };
        cambio = true; out.sin_contestar++;
      }
    }
    if (c.seg.etapa === 'cita' && c.seg.cita) {
      const falta = u.ms(c.seg.cita) - Date.now();
      if (falta > 0 && falta <= 2 * 3600 * 1000 && c.seg.aviso_cita !== c.seg.cita) {
        const hora = new Date(c.seg.cita).toLocaleTimeString('es-MX', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
        await avisar(store, { title: '📅 Cita a las ' + hora + ': ' + quien, body: [c.seg.desarrollo, c.phone].filter(Boolean).join(' · '), tag: 'cita-' + c.phone, url: '/hoy' });
        c.seg.aviso_cita = c.seg.cita;
        cambio = true; out.citas++;
      }
    }
    if (cambio) await store.save(c);
  }
  const hoy = u.hoy();
  if (h >= 9 && h < 13 && (await store.kvGet('resumen_9am')) !== hoy) {
    const tareas = u.tareasDeHoy(lista.filter((c) => c.seg));
    const porContestar = tareas.filter((t) => t.kind === 'contestar').length;
    const citasHoy = lista.filter((c) => c.seg && c.seg.etapa === 'cita' && c.seg.cita && u.fechaDe(c.seg.cita) === hoy).length;
    const seguimientos = tareas.length - porContestar;
    if (tareas.length || citasHoy) {
      const partes = [];
      if (porContestar) partes.push(porContestar + ' por contestar');
      if (citasHoy) partes.push(citasHoy + (citasHoy === 1 ? ' cita hoy' : ' citas hoy'));
      if (seguimientos) partes.push(seguimientos + (seguimientos === 1 ? ' seguimiento' : ' seguimientos'));
      await avisar(store, { title: '☀️ Hoy tienes ' + tareas.length + (tareas.length === 1 ? ' pendiente' : ' pendientes'), body: partes.join(' · '), tag: 'resumen', url: '/hoy' });
      out.resumen = true;
    }
    await store.kvSet('resumen_9am', hoy);
  }
  return out;
}

function montar(app, auth, store) {
  app.get('/api/push/llave', auth, async (req, res) => {
    try { res.json({ publicKey: (await preparar(store)).publicKey }); } catch (e) { res.sendStatus(500); }
  });
  app.post('/api/push/suscribir', auth, async (req, res) => {
    const s = req.body && req.body.subscription;
    if (!s || !s.endpoint) return res.status(400).json({ error: 'falta la suscripción' });
    const subs = (await suscripciones(store)).filter((x) => x.endpoint !== s.endpoint);
    subs.push(s);
    await store.kvSet('push_subs', subs.slice(-10));
    res.json({ ok: true });
  });
  app.post('/api/push/probar', auth, async (req, res) => {
    const n = await avisar(store, { title: '✅ Avisos activados', body: 'Así te va a llegar cuando te escriba un cliente.', tag: 'prueba', url: '/hoy' });
    res.json({ enviados: n });
  });
}

module.exports = { montar, avisarMensaje, revisar };
