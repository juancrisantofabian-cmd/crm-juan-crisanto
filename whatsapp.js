// whatsapp.js — manda mensajes por la API oficial de WhatsApp (Meta Cloud API).
// Variables: WHATSAPP_TOKEN, PHONE_NUMBER_ID, GRAPH_VERSION (opcional)

const GRAPH = process.env.GRAPH_URL || 'https://graph.facebook.com';
const VERSION = process.env.GRAPH_VERSION || 'v23.0';

async function call(body) {
  const token = process.env.WHATSAPP_TOKEN;
  const id = process.env.PHONE_NUMBER_ID;
  if (!token || !id) {
    console.warn('[whatsapp] Falta WHATSAPP_TOKEN o PHONE_NUMBER_ID: no se envió el mensaje.');
    return null;
  }
  const r = await fetch(`${GRAPH}/${VERSION}/${id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('[whatsapp] Error', r.status, JSON.stringify(data));
    return null;
  }
  return data.messages && data.messages[0] ? data.messages[0].id : 'ok';
}

// Texto libre: solo funciona dentro de las 24 h desde el último mensaje del cliente.
function texto(to, body) {
  return call({ to, type: 'text', text: { body, preview_url: false } });
}

// Plantilla aprobada por Meta: se usa fuera de la ventana de 24 h.
function plantilla(to, nombre, parametros = [], idioma = process.env.TEMPLATE_IDIOMA || 'es_MX') {
  if (!nombre) {
    console.warn('[whatsapp] No hay plantilla configurada; no se puede escribir fuera de las 24 h.');
    return Promise.resolve(null);
  }
  const components = parametros.length
    ? [{ type: 'body', parameters: parametros.map((t) => ({ type: 'text', text: String(t) })) }]
    : [];
  return call({ to, type: 'template', template: { name: nombre, language: { code: idioma }, components } });
}

module.exports = { texto, plantilla };
