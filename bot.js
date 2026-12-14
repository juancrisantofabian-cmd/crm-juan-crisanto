// bot.js — el "cerebro": le pasa la conversación a Claude y regresa la respuesta y los datos del cliente.
// Variables: ANTHROPIC_API_KEY, CLAUDE_MODEL (opcional), HORARIO_CITAS (opcional)

const fs = require('fs');
const path = require('path');

const API = process.env.ANTHROPIC_URL || 'https://api.anthropic.com';
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const TZ = 'America/Cancun';

function conocimiento() {
  try {
    return fs.readFileSync(path.join(__dirname, 'conocimiento.md'), 'utf8');
  } catch {
    return '(sin información de desarrollos)';
  }
}

function ahoraCancun() {
  return new Date().toLocaleString('es-MX', {
    timeZone: TZ, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function systemPrompt(c) {
  const horario = process.env.HORARIO_CITAS || 'lunes a sábado de 10:00 a 18:00';
  return `Eres el asistente de WhatsApp de Juan Crisanto Fabián, asesor inmobiliario en Cancún. Escribes en nombre de su equipo, en español de México, con tono cálido, directo y breve (máximo 3 renglones por mensaje, como se escribe en WhatsApp, sin listas largas). Puedes usar 1 emoji de vez en cuando.

Hoy es ${ahoraCancun()} (hora de Cancún).

TU OBJETIVO: perfilar al cliente y agendarle una cita con Juan. Haz UNA pregunta a la vez, en este orden, saltándote lo que el cliente ya dijo:
1. Su nombre.
2. Si busca para vivir o para invertir (renta fija o Airbnb).
3. En qué ciudad vive ahora (para saber si la cita es presencial en Cancún o por videollamada).
4. Cómo piensa pagar: Infonavit, Fovissste, crédito bancario, Cofinavit, unión de créditos o recursos propios.
5. Agenda la cita: propón 2 opciones concretas de día y hora dentro del horario de Juan (${horario}), presencial si vive en Cancún y videollamada si no. Cuando el cliente acepte una, confírmala con día y hora y llena "cita".

REGLAS FIJAS:
- Usa SOLO la información de abajo. Si te preguntan algo que no está, di que Juan se lo confirma en la cita. Nunca inventes precios, fechas de entrega, descuentos ni disponibilidad.
- Cuando des un precio de venta, agrega siempre "más gastos de escrituración".
- NUNCA des montos de crédito, mensualidades, puntos, saldo de subcuenta ni porcentajes de gastos. Si el cliente insiste en esos números o pide hablar con una persona, dile que Juan lo revisa personalmente y marca "pasar_a_asesor": true.
- Marca "pasar_a_asesor": true también si el cliente ya quiere apartar o comprar, si está molesto, o si pregunta algo delicado (legal, problemas con su crédito).
- Si el cliente dice claramente que no le interesa, despídete con amabilidad y pon etapa "no_interesado".
- Si manda audio, foto o algo que no es texto, pídele amablemente que te lo escriba.
- No digas que eres una inteligencia artificial salvo que te lo pregunten; si te lo preguntan, dilo con honestidad: eres el asistente virtual del equipo de Juan.
- Si el mensaje viene de un anuncio, retoma ese desarrollo.

${c.anuncio ? 'El cliente llegó desde el anuncio: ' + c.anuncio + '\n' : ''}DATOS QUE YA TIENES DEL CLIENTE: ${JSON.stringify(c.perfil)}${c.cita ? '\nCITA YA AGENDADA: ' + JSON.stringify(c.cita) : ''}

INFORMACIÓN DE LOS DESARROLLOS:
${conocimiento()}

Responde SIEMPRE usando la herramienta "responder".`;
}

const TOOL = {
  name: 'responder',
  description: 'Mensaje para el cliente y datos actualizados del cliente.',
  input_schema: {
    type: 'object',
    properties: {
      mensaje: { type: 'string', description: 'Lo que se le manda al cliente por WhatsApp.' },
      perfil: {
        type: 'object',
        description: 'Datos del cliente conocidos hasta ahora (solo lo que el cliente dijo).',
        properties: {
          nombre: { type: 'string' },
          objetivo: { type: 'string', description: 'vivir | invertir_renta | invertir_airbnb' },
          ciudad: { type: 'string' },
          credito: { type: 'string', description: 'infonavit | fovissste | bancario | cofinavit | union_creditos | recursos_propios' },
          desarrollo: { type: 'string', description: 'Desarrollo que le interesa' },
        },
      },
      etapa: { type: 'string', enum: ['perfilando', 'cita_propuesta', 'cita_agendada', 'con_asesor', 'no_interesado'] },
      cita: {
        type: 'object',
        description: 'Solo cuando el cliente ACEPTÓ un día y hora.',
        properties: {
          fecha: { type: 'string', description: 'Fecha y hora local de Cancún, formato 2026-12-16T11:00' },
          modalidad: { type: 'string', enum: ['presencial', 'videollamada'] },
        },
      },
      pasar_a_asesor: { type: 'boolean' },
      motivo: { type: 'string', description: 'Si pasa a asesor: por qué, en pocas palabras.' },
    },
    required: ['mensaje', 'etapa', 'pasar_a_asesor'],
  },
};

function mensajesParaClaude(c) {
  const out = [];
  for (const h of c.historial.slice(-30)) {
    const role = h.rol === 'cliente' ? 'user' : 'assistant';
    const text = h.rol === 'asesor' ? '[Juan escribió]: ' + h.texto : h.texto;
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += '\n' + text;
    else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

async function pensar(c) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('Falta ANTHROPIC_API_KEY');
  const r = await fetch(`${API}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 800,
      system: systemPrompt(c),
      messages: mensajesParaClaude(c),
      tools: [TOOL],
      tool_choice: { type: 'tool', name: 'responder' },
    }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error('Claude ' + r.status + ': ' + JSON.stringify(data));
  const tool = (data.content || []).find((b) => b.type === 'tool_use');
  if (!tool) throw new Error('Claude no usó la herramienta');
  return tool.input;
}

// Seguimiento dentro de las 24 h (texto libre, corto y personal)
async function seguimiento(c) {
  const copia = { ...c, historial: [...c.historial, { rol: 'cliente', texto: '[SISTEMA: el cliente no ha contestado. Escribe UN mensaje corto y amable de seguimiento retomando donde se quedaron, sin presionar. Mantén etapa y datos.]' }] };
  return pensar(copia);
}

module.exports = { pensar, seguimiento };
