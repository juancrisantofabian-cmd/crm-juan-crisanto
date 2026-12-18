// store.js — guarda las conversaciones del bot.
// Con DATABASE_URL (Postgres, por ejemplo Neon o Supabase gratis) se guardan para siempre.
// Sin DATABASE_URL se guardan en memoria y se borran si Render reinicia el servicio.

let pool = null;
const mem = new Map();

async function init() {
  if (!process.env.DATABASE_URL) {
    console.log('[store] Sin DATABASE_URL: guardando en memoria (se borra al reiniciar).');
    return;
  }
  const { Pool } = require('pg');
  pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await pool.query(`CREATE TABLE IF NOT EXISTS contactos (
    phone TEXT PRIMARY KEY,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS kv (
    k TEXT PRIMARY KEY,
    v JSONB NOT NULL
  )`);
  console.log('[store] Conectado a Postgres.');
}

function nuevo(phone) {
  const now = new Date().toISOString();
  return {
    phone,
    name: '',
    source: 'WhatsApp Business',
    anuncio: '',
    created_at: now,
    updated_at: now,
    historial: [],          // [{rol:'cliente'|'bot'|'asesor', texto, at}]
    perfil: {},             // {nombre, objetivo, ciudad, credito, desarrollo}
    etapa: 'nuevo',         // nuevo | perfilando | cita_propuesta | cita_agendada | con_asesor | no_interesado
    cita: null,             // {fecha, modalidad, recordatorio_enviado}
    bot_activo: true,
    motivo_pausa: '',
    ultimo_cliente_at: null, // último mensaje del cliente (ventana de 24 h)
    ultimo_bot_at: null,
    seguimientos: 0,         // cuántos seguimientos se le han mandado desde su último mensaje
    ids_enviados: [],
  };
}

async function get(phone) {
  if (pool) {
    const r = await pool.query('SELECT data FROM contactos WHERE phone=$1', [phone]);
    return r.rows[0] ? r.rows[0].data : null;
  }
  return mem.get(phone) || null;
}

async function getOrCreate(phone) {
  return (await get(phone)) || nuevo(phone);
}

async function save(c) {
  c.updated_at = new Date().toISOString();
  if (c.historial.length > 60) c.historial = c.historial.slice(-60);
  if (c.ids_enviados.length > 50) c.ids_enviados = c.ids_enviados.slice(-50);
  if (pool) {
    await pool.query(
      `INSERT INTO contactos (phone, data, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (phone) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`,
      [c.phone, c]
    );
  } else {
    mem.set(c.phone, c);
  }
  return c;
}

// Valores sueltos (llaves de notificaciones, suscripciones, etc.)
const memKv = new Map();
async function kvGet(k) {
  if (pool) { const r = await pool.query('SELECT v FROM kv WHERE k=$1', [k]); return r.rows[0] ? r.rows[0].v : null; }
  return memKv.has(k) ? memKv.get(k) : null;
}
async function kvSet(k, v) {
  if (pool) await pool.query('INSERT INTO kv (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v', [k, JSON.stringify(v)]);
  else memKv.set(k, v);
}

async function all() {
  if (pool) {
    const r = await pool.query('SELECT data FROM contactos');
    return r.rows.map((x) => x.data);
  }
  return [...mem.values()];
}

module.exports = { init, get, getOrCreate, save, all, kvGet, kvSet };
