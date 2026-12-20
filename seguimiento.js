// seguimiento.js — sistema de seguimiento: cada cliente tiene una etapa y una secuencia de pasos por día.
// Cada mañana el panel /hoy te dice a quién escribirle, qué mandarle y te deja el mensaje listo.
// Funciona aunque el bot esté apagado: tú mandas desde tu WhatsApp con un toque.
//
// Rutas (todas con la clave del CRM en el header x-api-key o ?key=):
//   GET  /hoy                                el panel (página)
//   GET  /api/seguimiento/hoy                tareas de hoy
//   GET  /api/seguimiento/clientes           todos los clientes con su etapa y siguiente paso
//   GET  /api/seguimiento/anuncios?dias=30   leads, conversaciones, citas y cierres por anuncio de Meta
//   POST /api/seguimiento/nuevo              alta manual {nombre, telefono, desarrollo, credito, fuente}
//   POST /api/seguimiento/importar           pasa clientes del CRM de la laptop {clientes:[...]} (se puede repetir)
//   POST /api/seguimiento/:phone/hecho       {paso}  marca un paso como hecho
//   POST /api/seguimiento/:phone/deshacer    {paso}
//   POST /api/seguimiento/:phone/etapa       {etapa, cita?}  cambia de etapa (cita: "2026-12-20T11:00")
//   POST /api/seguimiento/:phone/contestado  ya le contestaste
//   POST /api/seguimiento/:phone/posponer   {dias}  no sale en Hoy durante N días (0 = quitar)
//   POST /api/seguimiento/:phone/datos       {nombre, desarrollo, credito, monto, notas}
//   POST /api/seguimiento/:phone/promo       {texto}  registra que le mandaste una promoción

const path = require('path');
const { ETAPAS, PASOS, DESARROLLOS, ctx } = require('./secuencias');

const DIA = 24 * 3600 * 1000;
const TZ = 'America/Cancun';

const fechaDe = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
const hoy = () => fechaDe(new Date());
function sumarDias(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function diasEntre(a, b) {
  const p = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / DIA);
}
const ms = (iso) => (iso ? new Date(iso).getTime() : 0);

function normalizarTel(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.length === 10) d = '521' + d;
  else if (d.length === 12 && d.startsWith('52')) d = '521' + d.slice(2);
  return d;
}

function adivinarDesarrollo(c) {
  const txt = [c.anuncio, c.perfil && c.perfil.desarrollo, c.perfil && c.perfil.objetivo]
    .concat((c.historial || []).slice(0, 3).map((h) => h.texto)).join(' ').toLowerCase();
  if (/zazil|\bara\b/.test(txt)) return 'Paseos de Zazil';
  if (/lavanda/.test(txt)) return 'Privada Lavandas';
  if (/balam/.test(txt)) return 'Privadas Balam';
  if (/izamal|ceiba/.test(txt)) return 'Izamal';
  if (/lagoon/.test(txt)) return 'Dream Lagoons';
  if (/renta/.test(txt)) return 'Renta';
  return '';
}

function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); }

// Le pone el seguimiento a un cliente que todavía no lo tiene.
function asegurar(c) {
  if (c.seg) return false;
  const creado = c.created_at || new Date().toISOString();
  let etapa = 'nuevo';
  let desde = creado;
  let cita = null;
  if (c.etapa === 'cita_agendada' && c.cita && c.cita.fecha) {
    etapa = 'cita';
    cita = new Date(c.cita.fecha.length === 16 ? c.cita.fecha + ':00-05:00' : c.cita.fecha).toISOString();
  } else if (c.etapa === 'no_interesado') {
    etapa = 'perdido';
  } else if (Date.now() - ms(creado) > 15 * DIA) {
    // Clientes viejos: van a la lista mensual, repartidos en los próximos 14 días para no saturarte.
    etapa = 'nutricion';
    desde = new Date(Date.now() - (30 - 1 - (hash(c.phone) % 14)) * DIA).toISOString();
  }
  c.seg = {
    etapa, desde, cita,
    hechos: {},
    nombre: '',
    desarrollo: adivinarDesarrollo(c),
    credito: '', monto: '', notas: '',
    contestado_at: null,
    promos: [],
    cambios: [{ etapa, at: new Date().toISOString() }],
  };
  return true;
}

// Siguiente paso pendiente de un cliente (o null si no le toca nada nunca más en esta etapa).
function siguientePaso(c) {
  const s = c.seg;
  const pasos = PASOS[s.etapa] || [];
  for (const p of pasos) {
    if (s.hechos[s.etapa + ':' + p.id]) continue;
    // Si ya le escribiste tú desde el celular, el primer contacto ya está hecho.
    if (s.etapa === 'nuevo' && p.id === 'saludo' && (c.historial || []).some((h) => h.rol === 'asesor' && ms(h.at) >= ms(s.desde) - 60000)) continue;
    let base;
    if (s.etapa === 'cita') {
      if (!s.cita) return null;
      base = fechaDe(s.cita);
    } else {
      base = fechaDe(s.desde);
    }
    const vence = sumarDias(base, p.dia);
    return { paso: p, vence };
  }
  return null;
}

function ultimo(c, rol) {
  const h = (c.historial || []).filter((x) => x.rol === rol);
  return h.length ? h[h.length - 1] : null;
}

// ¿El cliente te escribió y nadie le ha contestado?
function pendienteDeContestar(c) {
  const cli = ultimo(c, 'cliente');
  if (!cli) return null;
  if (c.bot_activo && process.env.BOT_ACTIVO === 'true') return null; // lo está atendiendo el bot
  const t = ms(cli.at);
  const respuesta = Math.max(ms((ultimo(c, 'asesor') || {}).at), ms((ultimo(c, 'bot') || {}).at), ms(c.seg.contestado_at));
  if (respuesta >= t) return null;
  if (Date.now() - t > 7 * DIA) return null; // ya se enfrió: lo cubre la secuencia
  return cli;
}

// Ficha de crédito: documentos que se piden y estatus del crédito
const DOCS = { ine: 'INE', curp: 'CURP', acta: 'Acta de nacimiento', domicilio: 'Comprobante de domicilio', nss: 'NSS / precalificación', fiscal: 'Constancia fiscal', estados: 'Estados de cuenta' };
// Información que ya le mandaste al cliente (se marca con un toque en su tarjeta)
const ENVIOS = { info: 'Información digital', fotos: 'Fotos', videos: 'Videos', ubicacion: 'Ubicación', cotizacion: 'Cotización', requisitos: 'Requisitos de crédito', recorrido: 'Recorrido virtual' };
const listaEnvios = (c) => Object.keys(ENVIOS).filter((k) => c.seg && c.seg.enviado && c.seg.enviado[k]);
const ESTATUS_CREDITO = ['Sin calificar', 'Precalificado', 'En trámite', 'Liberado', 'Sin liberar', 'Rechazado'];
const TIPOS_CREDITO = ['Infonavit', 'Fovissste', 'Bancario', 'Cofinavit', 'Contado'];
function faltan(c) {
  const d = c.seg && c.seg.docs;
  if (!d) return []; // si no has empezado el checklist, no se muestra nada
  return Object.keys(DOCS).filter((k) => !d[k]).map((k) => DOCS[k]);
}

function nombreDe(c) {
  return (c.seg && c.seg.nombre) || (c.perfil && c.perfil.nombre) || c.name || '';
}

function pasoPublico(c, p) {
  return {
    id: p.id, titulo: p.titulo, tipo: p.tipo, tip: p.tip || '', adjunto: p.adjunto || '',
    destino: p.destino || '', texto: p.texto ? p.texto(ctx(c)) : '',
  };
}

function tareasDeHoy(clientes) {
  const h = hoy();
  const ahora = Date.now();
  const tareas = [];
  for (const c of clientes) {
    if (!c.seg) continue;
    if (c.seg.posponer_hasta && c.seg.posponer_hasta > h) continue; // pospuesto: no sale en Hoy hasta esa fecha
    const base = {
      phone: c.phone, nombre: nombreDe(c), etapa: c.seg.etapa,
      etapa_nombre: (ETAPAS[c.seg.etapa] || {}).nombre, color: (ETAPAS[c.seg.etapa] || {}).color,
      desarrollo: c.seg.desarrollo, notas: c.seg.notas, cita: c.seg.cita,
      credito: c.seg.credito || '', monto: c.seg.monto || '', estatus_credito: c.seg.estatus_credito || '', faltan: faltan(c),
      enviado: listaEnvios(c), creado: c.created_at, de_anuncio: !!(c.referral || c.source === 'Facebook Ads'),
      anuncio: (c.referral && (c.referral.headline || c.referral.body)) || '',
      no_leido: (() => { const u = ultimo(c, 'cliente'); return !!u && ms(u.at) > ms(c.seg.visto_at); })(),
    };
    const pend = pendienteDeContestar(c);
    if (pend) {
      tareas.push({ ...base, kind: 'contestar', mensaje_cliente: pend.texto, at: pend.at, prioridad: -1, atraso: 0 });
      continue; // la conversación está viva: primero contéstale, la secuencia espera
    }
    // Conversación activa: el cliente te escribió y se queda en Hoy hasta que lo mandes a descansar
    // (aunque ya le hayas contestado). Si vuelve a escribir después de descansar, regresa solo.
    const act = ultimo(c, 'cliente');
    if (act && ms(act.at) > ms(c.seg.descanso_at) && ahora - ms(act.at) < 60 * DIA && !(c.bot_activo && process.env.BOT_ACTIVO === 'true')) {
      const resp = Math.max(ms((ultimo(c, 'asesor') || {}).at), ms((ultimo(c, 'bot') || {}).at), ms(c.seg.contestado_at));
      tareas.push({ ...base, kind: 'activo', mensaje_cliente: act.texto, at: act.at, contestado: resp >= ms(act.at), prioridad: -0.5, atraso: 0 });
      continue;
    }
    // Si el cliente escribió en las últimas 24 h, la plática está viva: no le mandes secuencia encima.
    const cli = ultimo(c, 'cliente');
    if (cli && ahora - ms(cli.at) < DIA && c.seg.etapa !== 'cita') continue;

    const sig = siguientePaso(c);
    if (!sig || sig.vence > h) continue;
    if (sig.paso.despues && c.seg.cita && ahora < ms(c.seg.cita)) continue; // todavía no es la hora de la cita
    tareas.push({
      ...base, kind: 'paso', paso: pasoPublico(c, sig.paso), vence: sig.vence,
      atraso: diasEntre(sig.vence, h), prioridad: (ETAPAS[c.seg.etapa] || {}).orden ?? 5,
    });
  }
  tareas.sort((a, b) => a.prioridad - b.prioridad || b.atraso - a.atraso || ms(a.at) - ms(b.at));
  return tareas;
}

function resumenCliente(c) {
  const sig = siguientePaso(c);
  const ult = (c.historial || [])[(c.historial || []).length - 1];
  return {
    phone: c.phone, nombre: nombreDe(c), etapa: c.seg.etapa,
    etapa_nombre: (ETAPAS[c.seg.etapa] || {}).nombre, color: (ETAPAS[c.seg.etapa] || {}).color,
    desarrollo: c.seg.desarrollo, credito: c.seg.credito || (c.perfil && c.perfil.credito) || '',
    monto: c.seg.monto, notas: c.seg.notas, cita: c.seg.cita, fuente: c.source,
    estatus_credito: c.seg.estatus_credito || '', enviado: listaEnvios(c), de_anuncio: !!(c.referral || c.source === 'Facebook Ads'), docs: c.seg.docs || null, faltan: faltan(c), anuncio: c.anuncio, referral: c.referral || null,
    creado: c.created_at, desde: c.seg.desde, posponer_hasta: (c.seg.posponer_hasta && c.seg.posponer_hasta > hoy()) ? c.seg.posponer_hasta : '',
    siguiente: sig ? { titulo: sig.paso.titulo, vence: sig.vence } : null,
    ultimo: ult ? { rol: ult.rol, texto: ult.texto, at: ult.at } : null,
    promos: (c.seg.promos || []).length,
    ultima_promo: (c.seg.promos || []).slice(-1)[0] || null,
  };
}

module.exports = function montar(app, auth, store) {
  // Carga todos los clientes y le pone seguimiento a los que no lo tienen.
  async function todos() {
    const lista = await store.all();
    for (const c of lista) if (asegurar(c)) await store.save(c);
    return lista;
  }
  async function uno(req, res) {
    const phone = normalizarTel(req.params.phone);
    const c = (await store.get(phone)) || (await store.get(req.params.phone));
    if (!c) { res.sendStatus(404); return null; }
    asegurar(c);
    return c;
  }

  app.get('/hoy', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'hoy.html')); });

  // Para poder instalar el panel como app (manifest + service worker + íconos)
  const pwa = (archivo, tipo) => (req, res) => {
    if (tipo) res.type(tipo);
    res.sendFile(path.join(__dirname, 'pwa', archivo));
  };
  app.get('/manifest.webmanifest', pwa('manifest.webmanifest', 'application/manifest+json'));
  app.get('/sw.js', (req, res) => { res.set('Service-Worker-Allowed', '/'); pwa('sw.js', 'application/javascript')(req, res); });
  app.get('/icon-192.png', pwa('icon-192.png'));
  app.get('/icon-512.png', pwa('icon-512.png'));
  app.get('/icon-maskable-512.png', pwa('icon-maskable-512.png'));

  app.get('/api/seguimiento/config', auth, (req, res) => {
    res.json({ etapas: ETAPAS, desarrollos: Object.keys(DESARROLLOS), docs: DOCS, estatus_credito: ESTATUS_CREDITO, tipos_credito: TIPOS_CREDITO, envios: ENVIOS });
  });

  app.get('/api/seguimiento/hoy', auth, async (req, res) => {
    const lista = await todos();
    const tareas = tareasDeHoy(lista);
    const porEtapa = {};
    for (const c of lista) if (c.seg) porEtapa[c.seg.etapa] = (porEtapa[c.seg.etapa] || 0) + 1;
    res.json({ hoy: hoy(), tareas, por_etapa: porEtapa, total: lista.length });
  });

  app.get('/api/seguimiento/clientes', auth, async (req, res) => {
    const lista = await todos();
    res.json(lista.filter((c) => c.seg).map(resumenCliente)
      .sort((a, b) => ms(b.ultimo && b.ultimo.at) - ms(a.ultimo && a.ultimo.at)));
  });

  // Resumen por anuncio: de qué anuncio vienen los leads y cuántos avanzan.
  app.get('/api/seguimiento/anuncios', auth, async (req, res) => {
    const dias = Math.min(365, Math.max(1, parseInt(req.query.dias, 10) || 30));
    const desde = Date.now() - dias * DIA;
    const lista = (await todos()).filter((c) => c.seg && ms(c.created_at) >= desde);
    const grupos = {};
    let sinDato = 0;
    for (const c of lista) {
      const r = c.referral;
      if (!r) { if (c.source === 'Facebook Ads' || (c.historial || []).length) sinDato++; continue; }
      const k = r.ad_id || r.headline || r.body || 'sin-id';
      const g = grupos[k] || (grupos[k] = { ad_id: r.ad_id, anuncio: r.headline || r.body || ('Anuncio ' + (r.ad_id || '')), leads: 0, conversaron: 0, con_cita: 0, cerrados: 0, ultimo: '' });
      g.leads++;
      if ((c.historial || []).filter((h) => h.rol === 'cliente').length >= 2) g.conversaron++;
      if (['cita', 'analizando', 'visito', 'negociacion', 'apartado', 'cerrado'].includes(c.seg.etapa)) g.con_cita++;
      if (c.seg.etapa === 'cerrado') g.cerrados++;
      if (!g.ultimo || ms(c.created_at) > ms(g.ultimo)) g.ultimo = c.created_at;
    }
    const anuncios = Object.values(grupos).sort((a, b) => b.leads - a.leads);
    // Leads que llegaron de anuncios, por día (últimos 14) y por periodo
    const deAnuncio = (await todos()).filter((c) => c.seg && (c.referral || c.source === 'Facebook Ads'));
    const porDia = {};
    deAnuncio.forEach((c) => { const f = fechaDe(c.created_at); porDia[f] = (porDia[f] || 0) + 1; });
    const h = hoy();
    const suma = (n) => { let t = 0; for (let i = 0; i < n; i++) t += porDia[sumarDias(h, -i)] || 0; return t; };
    const dias14 = []; for (let i = 0; i < 14; i++) { const f = sumarDias(h, -i); dias14.push({ fecha: f, leads: porDia[f] || 0 }); }
    const resumen = { hoy: suma(1), ayer: porDia[sumarDias(h, -1)] || 0, d7: suma(7), d30: suma(30), dias: dias14 };
    res.json({ dias, anuncios, sin_dato: sinDato, total: lista.length, resumen });
  });

  app.post('/api/seguimiento/nuevo', auth, async (req, res) => {
    const b = req.body || {};
    const phone = normalizarTel(b.telefono);
    if (phone.length < 12) return res.status(400).json({ error: 'Teléfono inválido (pon los 10 dígitos)' });
    const c = await store.getOrCreate(phone);
    asegurar(c);
    if (b.nombre) { c.seg.nombre = b.nombre; if (!c.name) c.name = b.nombre; }
    if (b.desarrollo) c.seg.desarrollo = b.desarrollo;
    if (b.credito) c.seg.credito = b.credito;
    if (b.fuente) c.source = b.fuente;
    if (!c.historial.length) { c.seg.etapa = 'nuevo'; c.seg.desde = new Date().toISOString(); c.seg.hechos = {}; }
    await store.save(c);
    res.json(resumenCliente(c));
  });

  // Importa clientes del CRM de la laptop. Se puede repetir sin duplicar: al que ya existe lo salta.
  //   POST /api/seguimiento/importar  { clientes: [{telefono, nombre, desarrollo, interes, fuente, etapa,
  //                                                  creado, ultimo_contacto, proxima, presupuesto, notas}] }
  const MAPA_ETAPAS = { nuevo: 'nuevo', contactado: 'contactado', interesado: 'contactado', visita: 'cita', negociacion: 'negociacion', ganado: 'cerrado', perdido: 'perdido' };
  function desarrolloDe(txt) {
    const t = String(txt || '').toLowerCase();
    if (/zazil|\bara\b/.test(t)) return 'Paseos de Zazil';
    if (/lavanda/.test(t)) return 'Privada Lavandas';
    if (/balam/.test(t)) return 'Privadas Balam';
    if (/izamal|ceiba/.test(t)) return 'Izamal';
    if (/lagoon/.test(t)) return 'Dream Lagoons';
    if (/renta/.test(t)) return 'Renta';
    return '';
  }
  const fechaValida = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d : null; };

  app.post('/api/seguimiento/importar', auth, async (req, res) => {
    const lista = Array.isArray(req.body && req.body.clientes) ? req.body.clientes.slice(0, 200) : [];
    const r = { recibidos: lista.length, importados: 0, ya_existian: 0, sin_telefono: 0 };
    for (const x of lista) {
      const phone = normalizarTel(x.telefono);
      if (phone.length < 12) { r.sin_telefono++; continue; }
      let c = await store.get(phone);
      if (c && c.seg) { r.ya_existian++; continue; }
      c = c || (await store.getOrCreate(phone));
      const creado = fechaValida(x.creado) || new Date();
      const ultimo = fechaValida(x.ultimo_contacto);
      const ref = ultimo && ultimo > creado ? ultimo : creado; // última actividad conocida
      const antiguedad = Date.now() - ms(ref.toISOString());
      let etapa = MAPA_ETAPAS[x.etapa] || 'nuevo';
      let desde = ref.toISOString();
      let cita = null;
      if (etapa === 'cita') {
        const f = fechaValida(x.proxima);
        if (f && f.getTime() > Date.now() - DIA) cita = new Date(fechaDe(f) + 'T11:00:00-05:00').toISOString();
        else { etapa = 'nuevo'; desde = new Date().toISOString(); }
      }
      // Los que llevan más de 15 días sin movimiento van a la lista mensual, repartidos para no saturarte.
      if ((etapa === 'nuevo' || etapa === 'contactado') && antiguedad > 15 * DIA) {
        etapa = 'nutricion';
        desde = new Date(Date.now() - (30 - 1 - (hash(phone) % 14)) * DIA).toISOString();
      }
      // Ya visitó / vendido hace mucho: que no te caigan todos los pendientes el mismo día.
      if ((etapa === 'visito' || etapa === 'negociacion' || etapa === 'cerrado') && antiguedad > 10 * DIA) {
        desde = new Date(Date.now() - (hash(phone) % 10) * DIA).toISOString();
      }
      const nombre = String(x.nombre || '').slice(0, 120);
      const notas = [x.interes && 'Interés: ' + x.interes, x.notas].filter(Boolean).join(' · ').slice(0, 500);
      c.created_at = creado.toISOString();
      c.name = c.name || nombre;
      if (x.fuente) c.source = String(x.fuente).slice(0, 60);
      c.bot_activo = false;
      c.motivo_pausa = 'importado del CRM de la laptop';
      c.seg = {
        etapa, desde, cita, hechos: {}, nombre,
        desarrollo: desarrolloDe([x.desarrollo, x.interes].join(' ')),
        credito: '', monto: String(x.presupuesto || '').slice(0, 60), notas,
        contestado_at: null, promos: [],
        cambios: [{ etapa, at: new Date().toISOString() }],
      };
      if (etapa !== 'nuevo') c.seguimientos = 99;
      // Si ya lo habías contactado en el CRM, el primer contacto ya está hecho.
      if (etapa === 'nuevo' && (ultimo || (x.etapa && x.etapa !== 'nuevo' && x.etapa !== 'visita'))) c.seg.hechos['nuevo:saludo'] = ref.toISOString();
      await store.save(c);
      r.importados++;
    }
    res.json(r);
  });

  app.post('/api/seguimiento/:phone/hecho', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    const paso = req.body && req.body.paso;
    if (!paso) return res.status(400).json({ error: 'falta paso' });
    const def = (PASOS[c.seg.etapa] || []).find((p) => p.id === paso);
    c.seg.hechos[c.seg.etapa + ':' + paso] = new Date().toISOString();
    if (def && def.tipo === 'mover' && def.destino) cambiarEtapa(c, def.destino);
    await store.save(c);
    res.json(resumenCliente(c));
  });

  app.post('/api/seguimiento/:phone/deshacer', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    delete c.seg.hechos[c.seg.etapa + ':' + (req.body && req.body.paso)];
    await store.save(c);
    res.json(resumenCliente(c));
  });

  function cambiarEtapa(c, etapa, cita) {
    c.seg.etapa = etapa;
    c.seg.desde = new Date().toISOString();
    c.seg.posponer_hasta = '';
    if (cita) c.seg.cita = new Date(cita.length === 16 ? cita + ':00-05:00' : cita).toISOString();
    // Si vuelve a una etapa, que empiece su secuencia desde cero.
    for (const k of Object.keys(c.seg.hechos)) if (k.startsWith(etapa + ':')) delete c.seg.hechos[k];
    c.seg.cambios = (c.seg.cambios || []).concat({ etapa, at: c.seg.desde }).slice(-30);
    if (etapa !== 'nuevo') c.seguimientos = 99; // que el bot (si lo prendes) no lo persiga
  }

  app.post('/api/seguimiento/:phone/etapa', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    const { etapa, cita } = req.body || {};
    if (!ETAPAS[etapa]) return res.status(400).json({ error: 'etapa inválida' });
    if (etapa === 'cita' && !cita && !c.seg.cita) return res.status(400).json({ error: 'pon fecha y hora de la cita' });
    cambiarEtapa(c, etapa, cita);
    await store.save(c);
    res.json(resumenCliente(c));
  });

  // Posponer: el cliente no sale en Hoy durante N días. Si te escribe, vuelve a salir solo.
  app.post('/api/seguimiento/:phone/posponer', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    const dias = Math.max(0, Math.min(3650, parseInt(req.body && req.body.dias, 10) || 0));
    c.seg.posponer_hasta = dias ? sumarDias(hoy(), dias) : '';
    if (dias) c.seg.descanso_at = new Date().toISOString(); // ya no sale como conversación activa hasta que escriba de nuevo
    await store.save(c);
    res.json(resumenCliente(c));
  });

  // Leído: lo marca "Abrir chat" o "Ya le contesté". Si el cliente vuelve a escribir, vuelve a salir como no leído.
  app.post('/api/seguimiento/visto-todos', auth, async (req, res) => {
    let n = 0;
    for (const c of await todos()) {
      if (!c.seg) continue;
      const u = ultimo(c, 'cliente');
      if (u && ms(u.at) > ms(c.seg.visto_at)) { c.seg.visto_at = new Date().toISOString(); await store.save(c); n++; }
    }
    res.json({ marcados: n });
  });
  app.post('/api/seguimiento/:phone/visto', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    c.seg.visto_at = new Date().toISOString();
    await store.save(c);
    res.json({ ok: true });
  });

  app.post('/api/seguimiento/:phone/contestado', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    c.seg.visto_at = new Date().toISOString();
    c.seg.contestado_at = new Date().toISOString();
    if (c.seg.etapa === 'nuevo' && !c.seg.hechos['nuevo:saludo']) c.seg.hechos['nuevo:saludo'] = c.seg.contestado_at;
    await store.save(c);
    res.json(resumenCliente(c));
  });

  app.post('/api/seguimiento/:phone/datos', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    const b = req.body || {};
    for (const k of ['nombre', 'desarrollo', 'credito', 'monto', 'notas', 'estatus_credito']) if (typeof b[k] === 'string') c.seg[k] = b[k].slice(0, 500);
    if (b.docs && typeof b.docs === 'object') { c.seg.docs = {}; for (const k of Object.keys(DOCS)) c.seg.docs[k] = !!b.docs[k]; }
    await store.save(c);
    res.json(resumenCliente(c));
  });

  // Conversación guardada en la app (lo que entró por el webhook de Meta)
  app.get('/api/seguimiento/:phone/chat', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    res.json({ mensajes: (c.historial || []).slice(-80).map((m) => ({ rol: m.rol, texto: String(m.texto || '').slice(0, 2000), at: m.at })) });
  });

  // Responder desde la app: manda el texto por la API oficial de WhatsApp (dentro de las 24 h del último mensaje del cliente)
  app.post('/api/seguimiento/:phone/responder', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    const texto = String((req.body && req.body.texto) || '').trim().slice(0, 3000);
    if (!texto) return res.status(400).json({ error: 'Escribe el mensaje' });
    if (!process.env.WHATSAPP_TOKEN || !process.env.PHONE_NUMBER_ID) return res.status(400).json({ error: 'Falta conectar WhatsApp en el servidor (WHATSAPP_TOKEN y PHONE_NUMBER_ID en Render). Mientras tanto usa "Abrir chat".' });
    const u = ultimo(c, 'cliente');
    if (!u || Date.now() - ms(u.at) > DIA) return res.status(400).json({ error: 'Pasaron más de 24 h desde su último mensaje: WhatsApp solo deja mandar una plantilla. Usa "Abrir chat" en WhatsApp.' });
    const id = await require('./whatsapp').texto(c.phone, texto);
    if (!id) return res.status(502).json({ error: 'WhatsApp no aceptó el mensaje (revisa el token en Render).' });
    const ahora = new Date().toISOString();
    c.historial.push({ rol: 'asesor', texto, at: ahora });
    c.ids_enviados = c.ids_enviados || [];
    if (typeof id === 'string') c.ids_enviados.push(id);
    c.seg.contestado_at = ahora; c.seg.visto_at = ahora;
    if (c.seg.etapa === 'nuevo' && !c.seg.hechos['nuevo:saludo']) c.seg.hechos['nuevo:saludo'] = ahora;
    await store.save(c);
    res.json({ ok: true, at: ahora });
  });

  // Marca/desmarca lo que ya le enviaste: {clave:'fotos', valor:true}
  app.post('/api/seguimiento/:phone/enviado', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    const k = String((req.body && req.body.clave) || '');
    if (!ENVIOS[k]) return res.status(400).json({ error: 'Clave inválida' });
    c.seg.enviado = c.seg.enviado || {};
    if (req.body.valor === false) delete c.seg.enviado[k]; else c.seg.enviado[k] = new Date().toISOString();
    await store.save(c);
    res.json({ enviado: listaEnvios(c) });
  });

  app.post('/api/seguimiento/:phone/promo', auth, async (req, res) => {
    const c = await uno(req, res); if (!c) return;
    c.seg.promos = (c.seg.promos || []).concat({ at: new Date().toISOString(), texto: String((req.body && req.body.texto) || '').slice(0, 120) }).slice(-20);
    await store.save(c);
    res.json(resumenCliente(c));
  });
};

module.exports.interno = { tareasDeHoy, asegurar, siguientePaso, normalizarTel, hoy, sumarDias, pendienteDeContestar, nombreDe, ms, fechaDe };
