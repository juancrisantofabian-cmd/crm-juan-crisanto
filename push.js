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
      try { await webpush.sendNotification(s, JSON.stringify(payload), { TTL: 3600, urgency: 'high' }); vivas.push(s); enviados++; }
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

module.exports = { montar, avisarMensaje };
