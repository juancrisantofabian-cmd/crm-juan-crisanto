// secuencias.js — qué le toca a cada cliente según su etapa y los días que lleva en ella.
// Para cambiar un mensaje, edita el texto aquí. Lo que va entre [corchetes] lo cambias tú antes de mandar.
//
// Cada paso:
//   id      identificador único dentro de la etapa
//   dia     días desde que el cliente entró a la etapa (en "cita", días respecto al día de la cita)
//   tipo    'mensaje' (WhatsApp) | 'llamada' | 'mover' (pasa al cliente a otra etapa)
//   titulo  lo que ves en el panel
//   tip     por qué se hace (para que no se te olvide la lógica)
//   adjunto qué mandar además del texto (foto, video, ubicación…)
//   texto   función que arma el mensaje con los datos del cliente

const DESARROLLOS = {
  'Paseos de Zazil': { tipo: 'casa', lugar: 'Paseos de Zazil' },
  'Privada Lavandas': { tipo: 'depa', lugar: 'Privada Lavandas' },
  'Privadas Balam': { tipo: 'casa', lugar: 'Privadas Balam' },
  'Izamal': { tipo: 'depa', lugar: 'Residencial Izamal' },
  'Dream Lagoons': { tipo: 'depa', lugar: 'Dream Lagoons' },
  'Renta': { tipo: 'depa', lugar: 'el depa en renta' },
};

function ctx(c) {
  const s = c.seg || {};
  const p = c.perfil || {};
  const nombreCompleto = s.nombre || p.nombre || c.name || '';
  const nombre = nombreCompleto.trim().split(/\s+/)[0] || '';
  const d = DESARROLLOS[s.desarrollo] || null;
  const lugar = d ? d.lugar : 'una casa o depa en Cancún';
  const en = d ? 'en ' + d.lugar : 'en Cancún';
  const visto = d ? d.lugar : 'lo que vimos';
  const tipo = d ? d.tipo : 'casa';
  const credito = s.credito || p.credito || '';
  let hora = '';
  if (s.cita) {
    hora = new Date(s.cita).toLocaleString('es-MX', {
      timeZone: 'America/Cancun', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
    });
  }
  return { nombre, hola: nombre ? 'Hola ' + nombre : 'Hola', lugar, en, visto, tipo, credito, hora };
}

const ETAPAS = {
  nuevo: { nombre: 'Nuevo', color: '#2563eb', orden: 3 },
  contactado: { nombre: 'Contactado', color: '#0ea5e9', orden: 3 },
  analizando: { nombre: 'Analizando propuesta', color: '#d946ef', orden: 1 },
  negociacion: { nombre: 'Negociación', color: '#f59e0b', orden: 0 },
  a_futuro: { nombre: 'A futuro', color: '#65a30d', orden: 6 },
  cita: { nombre: 'Cita agendada', color: '#9333ea', orden: 1 },
  visito: { nombre: 'Ya visitó', color: '#ea580c', orden: 0 },
  apartado: { nombre: 'Apartó', color: '#16a34a', orden: 0 },
  monto_bajo: { nombre: 'Monto bajo', color: '#ca8a04', orden: 4 },
  credito_no_liberado: { nombre: 'Crédito sin liberar', color: '#0891b2', orden: 4 },
  no_califica: { nombre: 'No califica', color: '#b91c1c', orden: 7 },
  nutricion: { nombre: 'Lista mensual', color: '#64748b', orden: 5 },
  cerrado: { nombre: 'Vendido', color: '#0f766e', orden: 6 },
  perdido: { nombre: 'Perdido', color: '#94a3b8', orden: 9 },
};

const PASOS = {
  nuevo: [
    {
      id: 'saludo', dia: 0, tipo: 'mensaje', titulo: 'Primer contacto: saca crédito y monto',
      tip: 'En los primeros 5 minutos. Si puedes, mándalo como audio corto.',
      texto: (x) => `${x.hola} 👋 soy Juan Crisanto, asesor certificado en productos Infonavit. Vi que te interesa ${x.lugar}. Para mandarte la opción exacta que te alcanza, ¿con qué crédito vas a comprar (Infonavit, Fovissste o bancario) y más o menos de cuánto es tu monto?`,
    },
    {
      id: 'seg3', dia: 3, tipo: 'mensaje', titulo: 'Seguimiento día 3: recorrido + cita con 2 horarios',
      tip: 'Nunca preguntes "¿cuándo puedes?". Dale dos opciones.', adjunto: 'Video del recorrido',
      texto: (x) => `${x.hola}, te comparto el recorrido de ${x.lugar} para que lo veas por dentro 🏡 Lo mejor es conocerlo en persona: ¿te queda mejor el sábado a las 11 o el domingo a las 12?`,
    },
    {
      id: 'seg5', dia: 5, tipo: 'mensaje', titulo: 'Seguimiento día 5: historia de un cliente que ya compró',
      tip: 'La prueba de que alguien como él ya pudo.', adjunto: 'Foto de entrega de llaves',
      texto: (x) => `Mira${x.nombre ? ' ' + x.nombre : ''}, él es [nombre del cliente]: compró con su crédito ${x.credito || '[tipo de crédito]'} y ya tiene las llaves de su ${x.tipo} 🔑 ¿Revisamos tu caso igual que el suyo? ¿Qué día te queda para vernos?`,
    },
    {
      id: 'seg7', dia: 7, tipo: 'llamada', titulo: 'Seguimiento día 7: llámale (no mensaje)',
      tip: 'Mucha gente que no contesta mensajes sí contesta el teléfono.',
      texto: (x) => `Guion: "${x.hola}, soy Juan Crisanto, te escribí por ${x.lugar}. ¿Pudiste ver la información? Para saber qué te alcanza, ¿de cuánto es tu monto de crédito?" → Cierra con cita: "¿Sábado o domingo?"`,
    },
    {
      id: 'seg15', dia: 15, tipo: 'mensaje', titulo: 'Seguimiento día 15: razón real para no esperar',
      tip: 'Solo si es cierto. Cambia lo de los corchetes por el dato real.',
      texto: (x) => `${x.hola}, te aviso porque me preguntaste: [quedan pocas unidades de ese nivel / el precio sube en enero]. ¿Te aparto una visita esta semana para que no te quedes sin opción?`,
    },
    {
      id: 'seg30', dia: 30, tipo: 'mensaje', titulo: 'Seguimiento día 30: cierre de ciclo',
      tip: 'Suele ser el mensaje que más respuestas saca.',
      texto: (x) => `${x.hola}, no te quiero estar molestando 🙂 ¿Lo dejo para más adelante o seguimos viendo tu opción ${x.en}?`,
    },
    { id: 'a_mensual', dia: 31, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual', tip: 'Ya completó los seguimientos de 3, 5, 7, 15 y 30 días: un mensaje al mes.' },
  ],

  contactado: [
    {
      id: 'seg3', dia: 3, tipo: 'mensaje', titulo: 'Seguimiento día 3: recorrido + cita con 2 horarios',
      tip: 'Nunca preguntes "¿cuándo puedes?". Dale dos opciones.', adjunto: 'Video del recorrido',
      texto: (x) => `${x.hola}, te comparto el recorrido de ${x.lugar} para que lo veas por dentro 🏡 Lo mejor es conocerlo en persona: ¿te queda mejor el sábado a las 11 o el domingo a las 12?`,
    },
    {
      id: 'seg5', dia: 5, tipo: 'mensaje', titulo: 'Seguimiento día 5: historia de un cliente que ya compró',
      tip: 'La prueba de que alguien como él ya pudo.', adjunto: 'Foto de entrega de llaves',
      texto: (x) => `Mira${x.nombre ? ' ' + x.nombre : ''}, él es [nombre del cliente]: compró con su crédito ${x.credito || '[tipo de crédito]'} y ya tiene las llaves de su ${x.tipo} 🔑 ¿Revisamos tu caso igual que el suyo? ¿Qué día te queda para vernos?`,
    },
    {
      id: 'seg7', dia: 7, tipo: 'llamada', titulo: 'Seguimiento día 7: llámale (no mensaje)',
      tip: 'Mucha gente que no contesta mensajes sí contesta el teléfono.',
      texto: (x) => `Guion: "${x.hola}, soy Juan Crisanto, te escribí por ${x.lugar}. ¿Pudiste ver la información? Para saber qué te alcanza, ¿de cuánto es tu monto de crédito?" → Cierra con cita: "¿Sábado o domingo?"`,
    },
    {
      id: 'seg15', dia: 15, tipo: 'mensaje', titulo: 'Seguimiento día 15: razón real para no esperar',
      tip: 'Solo si es cierto. Cambia lo de los corchetes por el dato real.',
      texto: (x) => `${x.hola}, te aviso porque me preguntaste: [quedan pocas unidades de ese nivel / el precio sube en enero]. ¿Te aparto una visita esta semana para que no te quedes sin opción?`,
    },
    {
      id: 'seg30', dia: 30, tipo: 'mensaje', titulo: 'Seguimiento día 30: cierre de ciclo',
      tip: 'Suele ser el mensaje que más respuestas saca.',
      texto: (x) => `${x.hola}, no te quiero estar molestando 🙂 ¿Lo dejo para más adelante o seguimos viendo tu opción ${x.en}?`,
    },
    { id: 'a_mensual_c', dia: 31, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual', tip: 'Ya completó los seguimientos de 3, 5, 7, 15 y 30 días: un mensaje al mes.' },
  ],

  negociacion: [
    {
      id: 'seg3', dia: 3, tipo: 'mensaje', titulo: 'Seguimiento día 3: resolver lo que lo frena',
      texto: (x) => `${x.nombre ? x.nombre + ', ¿q' : '¿Q'}ué es lo que más te hace dudar: el precio, la ubicación o los trámites? Dime y lo resolvemos.`,
    },
    {
      id: 'seg5', dia: 5, tipo: 'llamada', titulo: 'Seguimiento día 5: llámale',
      texto: (x) => `Guion: "${x.hola}, ¿cómo vas con la decisión? ¿Qué necesitas para dar el paso con ${x.lugar}?"`,
    },
    {
      id: 'seg7', dia: 7, tipo: 'mensaje', titulo: 'Seguimiento día 7: invitar a apartar',
      tip: 'Pon el monto real de apartado.',
      texto: (x) => `${x.nombre ? x.nombre + ', p' : 'P'}ara asegurar tu ${x.tipo} lo puedes apartar con [monto de apartado] pesos y yo me encargo de todo el trámite. ¿Lo apartamos esta semana?`,
    },
    {
      id: 'seg15', dia: 15, tipo: 'mensaje', titulo: 'Seguimiento día 15: promoción vigente', tip: 'Solo con una promoción real.',
      texto: (x) => `${x.hola}, este mes [promoción vigente] ${x.en}. ¿Te la aparto?`,
    },
    {
      id: 'seg30', dia: 30, tipo: 'mensaje', titulo: 'Seguimiento día 30: cierre de ciclo',
      texto: (x) => `${x.hola}, ¿seguimos con tu opción ${x.en} o lo dejamos para más adelante? Dime con confianza y lo acomodo 🙂`,
    },
    { id: 'a_mensual_n', dia: 31, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual', tip: 'Ya completó los seguimientos de 3, 5, 7, 15 y 30 días: un mensaje al mes.' },
  ],

  analizando: [
    {
      id: 'seg3', dia: 3, tipo: 'mensaje', titulo: 'Seguimiento día 3: ¿pudo revisar la propuesta?',
      tip: 'Ya le mandaste la corrida o propuesta. Pregunta qué le pareció y ofrece resolver dudas.',
      texto: (x) => `${x.hola}, ¿pudiste revisar la propuesta que te mandé de ${x.lugar}? ¿Qué te pareció? Si algo no te queda claro, te lo explico en una llamada de 5 minutos.`,
    },
    {
      id: 'seg5', dia: 5, tipo: 'llamada', titulo: 'Seguimiento día 5: llámale',
      texto: (x) => `Guion: "${x.hola}, soy Juan Crisanto. ¿Qué tal la propuesta? ¿Hay algo del precio, la mensualidad o los trámites que te haga dudar?"`,
    },
    {
      id: 'seg7', dia: 7, tipo: 'mensaje', titulo: 'Seguimiento día 7: invitar a visitar o apartar',
      tip: 'Pon el monto real de apartado.',
      texto: (x) => `${x.hola}, para que termines de decidir lo mejor es verlo en persona: ¿te agendo visita en ${x.lugar}? Y si ya lo tienes claro, lo puedes apartar con [monto de apartado] pesos.`,
    },
    {
      id: 'seg15', dia: 15, tipo: 'mensaje', titulo: 'Seguimiento día 15: promoción vigente', tip: 'Solo con una promoción real.',
      texto: (x) => `${x.hola}, este mes [promoción vigente] ${x.en}. ¿Actualizo tu propuesta con eso?`,
    },
    {
      id: 'seg30', dia: 30, tipo: 'mensaje', titulo: 'Seguimiento día 30: cierre de ciclo',
      texto: (x) => `${x.hola}, ¿seguimos con tu propuesta ${x.en} o lo dejamos para más adelante? Dime con confianza y lo acomodo 🙂`,
    },
    { id: 'a_mensual_a', dia: 31, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual', tip: 'Un mes sin decidir: un mensaje al mes.' },
  ],

  a_futuro: [
    {
      id: 'f30', dia: 30, tipo: 'mensaje', titulo: 'A 1 mes: ¿cómo va su plan?',
      tip: 'Dijo que compra más adelante. Anota en Notas cuándo piensa comprar.',
      texto: (x) => `${x.hola} 👋 ¿cómo vas con tus planes de comprar tu ${x.tipo}? Si ya cambió algo (monto, trabajo o fecha), dime y lo vemos ${x.en}.`,
    },
    {
      id: 'f90', dia: 90, tipo: 'mensaje', titulo: 'A 3 meses: novedades',
      texto: (x) => `${x.hola}, hay novedades ${x.en}: [novedad]. ¿Te mando la información actualizada para cuando estés listo?`,
    },
    {
      id: 'f180', dia: 180, tipo: 'llamada', titulo: 'A 6 meses: llámale',
      texto: (x) => `Guion: "${x.hola}, soy Juan Crisanto. Hace unos meses platicamos de tu ${x.tipo}. ¿Cómo vas con tus planes? ¿Ya es buen momento para revisar tu monto?"`,
    },
    {
      id: 'f270', dia: 270, tipo: 'mensaje', titulo: 'A 9 meses: ¿ya es momento?',
      texto: (x) => `${x.hola} 👋 ¿ya es buen momento para retomar lo de tu ${x.tipo}? Te hago el cálculo actualizado sin compromiso.`,
    },
    { id: 'f365', dia: 365, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual', tip: 'Un año: pasa a un mensaje al mes.' },
  ],

  cita: [
    {
      id: 'confirmar', dia: -1, tipo: 'mensaje', titulo: 'Confirmar cita de mañana', adjunto: 'Ubicación 📍',
      tip: 'Un día antes, con la ubicación.',
      texto: (x) => `${x.hola} 👋 te confirmo tu cita del ${x.hora} ${x.en}. Te mando la ubicación 📍 ¿Seguimos en pie?`,
    },
    {
      id: 'en_camino', dia: 0, tipo: 'mensaje', titulo: '2 horas antes: "¿vas en camino?"',
      texto: (x) => `${x.hola}, ya te espero 🙌 ¿Vas en camino?`,
    },
    {
      id: 'resultado', dia: 0, despues: true, tipo: 'tarea', titulo: '¿Llegó a la cita?',
      tip: 'Si llegó, márcalo como "Ya visitó". Si no, manda el mensaje para reagendar.',
      texto: (x) => `${x.hola}, hoy no pudimos vernos. ¿Reagendamos? ¿Te queda mejor entre semana o el fin de semana?`,
    },
  ],

  visito: [
    {
      id: 'opinion', dia: 0, tipo: 'mensaje', titulo: 'Mismo día: ¿qué te pareció? + corrida',
      adjunto: 'Corrida de su crédito',
      texto: (x) => `${x.hola}, ¿qué te pareció ${x.visto}? Te mando la corrida con tu crédito para que veas cuánto te queda de mensualidad.`,
    },
    {
      id: 'duda', dia: 1, tipo: 'mensaje', titulo: 'Resolver lo que lo frena',
      texto: (x) => `${x.nombre ? x.nombre + ', ¿q' : '¿Q'}ué es lo que más te hace dudar: el precio, la ubicación o los trámites? Dime y lo resolvemos.`,
    },
    {
      id: 'apartar', dia: 3, tipo: 'mensaje', titulo: 'Invitar a apartar',
      tip: 'Pon el monto real de apartado.',
      texto: (x) => `${x.nombre ? x.nombre + ', p' : 'P'}ara asegurar tu ${x.tipo} lo puedes apartar con [monto de apartado] pesos y yo me encargo de todo el trámite. ¿Lo apartamos esta semana?`,
    },
    {
      id: 'llamada_v', dia: 7, tipo: 'llamada', titulo: 'Llámale',
      texto: (x) => `Guion: "${x.hola}, ¿cómo vas con la decisión? ¿Qué necesitas para dar el paso?"`,
    },
    {
      id: 'promo_v', dia: 14, tipo: 'mensaje', titulo: 'Promoción vigente',
      tip: 'Solo con una promoción real.',
      texto: (x) => `${x.hola}, este mes [promoción vigente] ${x.en}. ¿Te la aparto?`,
    },
    {
      id: 'a_mensual_v', dia: 21, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual',
      tip: 'Visitó pero no decidió en 3 semanas.',
    },
  ],

  apartado: [
    {
      id: 'documentos', dia: 0, tipo: 'mensaje', titulo: 'Mandar lista de documentos',
      adjunto: 'Lista de documentos',
      texto: (x) => `¡Felicidades${x.nombre ? ' ' + x.nombre : ''}! 🎉 Ya estás a nada de tu ${x.tipo}. Te mando la lista de documentos para arrancar tu trámite. Cualquier duda aquí estoy.`,
    },
    { id: 'estatus3', dia: 3, tipo: 'mensaje', titulo: 'Avance del trámite', texto: (x) => `${x.hola}, ¿cómo vas con los documentos? Si te falta alguno, dime y te ayudo a conseguirlo.` },
    { id: 'estatus7', dia: 7, tipo: 'mensaje', titulo: 'Avance del trámite', texto: (x) => `${x.hola}, te actualizo cómo va tu trámite: [estatus]. ¿Tienes alguna duda?` },
    { id: 'estatus14', dia: 14, tipo: 'mensaje', titulo: 'Avance del trámite', texto: (x) => `${x.hola}, tu trámite va así: [estatus]. Vamos muy bien 💪` },
    { id: 'estatus21', dia: 21, tipo: 'mensaje', titulo: 'Avance del trámite', texto: (x) => `${x.hola}, siguiente paso de tu trámite: [estatus]. Te aviso en cuanto tengamos fecha de firma.` },
  ],

  cerrado: [
    { id: 'gracias', dia: 7, tipo: 'mensaje', titulo: '¿Cómo va todo con su casa?', texto: (x) => `${x.hola} 👋 ¿cómo va todo con tu ${x.tipo}? Cualquier cosa que necesites, aquí sigo.` },
    {
      id: 'referidos', dia: 30, tipo: 'mensaje', titulo: 'Pedir recomendados',
      tip: 'Un cliente feliz es tu anuncio más barato.',
      texto: (x) => `${x.hola}, ¿conoces a alguien que también quiera su casa o depa en Cancún? Por cada recomendado que compre te doy [premio]. Pásame su número y yo lo atiendo igual que a ti.`,
    },
    { id: 'referidos2', dia: 180, tipo: 'mensaje', titulo: 'Pedir recomendados otra vez', texto: (x) => `${x.hola} 👋 ¿Algún familiar o amigo que esté buscando casa? Sigue en pie [premio] por cada recomendado que compre.` },
  ],

  monto_bajo: [
    {
      id: 'unir', dia: 0, tipo: 'mensaje', titulo: 'Explicar unión de créditos y pasar al otro número',
      texto: (x) => `${x.hola}, con tu monto la mejor opción es unir tu crédito con alguien: pareja, familiar o amigo. Juntos les alcanza para más. Para revisar tu caso con calma te escribo desde mi número 998 636 9319. ¿Te parece?`,
    },
    { id: 'con_quien', dia: 3, tipo: 'mensaje', titulo: '¿Ya tiene con quién unir?', texto: (x) => `${x.hola}, ¿ya tienes con quién unir tu crédito? Si me pasas su monto, te calculo cuánto les alcanzaría juntos.` },
    { id: 'a_mensual_m', dia: 10, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual' },
  ],

  credito_no_liberado: [
    {
      id: 'estatus', dia: 2, tipo: 'mensaje', titulo: '¿Cómo va la liberación de su crédito?',
      tip: 'Sí tiene seguro, pero su crédito todavía no está liberado. Pregunta qué le falta y ayúdalo a destrabarlo.',
      texto: (x) => `${x.hola} 👋 ¿cómo vas con la liberación de tu crédito? Cuéntame qué te dicen o qué es lo que te falta y te ayudo a revisarlo para que puedas avanzar con ${x.lugar}.`,
    },
    {
      id: 'revisar', dia: 10, tipo: 'mensaje', titulo: 'Revisar su estatus juntos',
      texto: (x) => `${x.hola}, ¿ya cambió algo en el estatus de tu crédito? Si quieres lo vemos juntos en una llamada de 5 minutos y te digo cuál es el siguiente paso.`,
    },
    {
      id: 'llamada_cl', dia: 20, tipo: 'llamada', titulo: 'Llámale',
      texto: (x) => `Guion: "${x.hola}, soy Juan Crisanto. ¿Cómo va tu crédito? ¿Ya te lo liberaron o qué te falta?" → Si ya está liberado, cierra con cita: "¿Sábado o domingo?" y pásalo a Nuevo o Agendó cita.`,
    },
    {
      id: 'mes_cl', dia: 30, tipo: 'mensaje', titulo: 'Seguimiento del mes',
      texto: (x) => `${x.hola}, te escribo para saber si ya quedó liberado tu crédito. En cuanto esté listo, te armo tu opción ${x.en} sin esperar.`,
    },
    {
      id: 'a_mensual_cl', dia: 60, tipo: 'mover', destino: 'nutricion', titulo: 'Pasar a lista mensual',
      tip: 'Dos meses sin avance: pásalo a un mensaje al mes.',
    },
  ],

  no_califica: [
    {
      id: 'explicar', dia: 3, tipo: 'mensaje', titulo: 'Explicar qué necesita para calificar',
      tip: 'No tiene seguro ni cotiza. Dile con calma qué tendría que cambiar para poder comprar.',
      texto: (x) => `${x.hola}, por ahora no se puede avanzar con el crédito porque no estás cotizando. Si más adelante empiezas a cotizar en un trabajo con seguro, avísame y revisamos juntos cuánto te alcanzaría. ¿Te late?`,
    },
    {
      id: 'ver_cambio', dia: 60, tipo: 'mensaje', titulo: '¿Cambió su situación?',
      texto: (x) => `${x.hola} 👋 ¿cómo vas? ¿Ya cambió tu situación de trabajo o tu seguro? Si ya cotizas, te hago el cálculo de tu monto sin compromiso.`,
    },
    {
      id: 'ver_cambio2', dia: 150, tipo: 'mensaje', titulo: '¿Cambió su situación?',
      texto: (x) => `${x.hola}, paso a saludarte. Si ya empezaste a cotizar o te cambiaste de trabajo, con gusto revisamos tu caso para ${x.lugar}.`,
    },
  ],

  nutricion: [],
  perdido: [],
};

// Lista mensual: un mensaje cada 30 días, rotando temas (hasta 2 años).
const TEMAS_MES = [
  { titulo: 'Contenido: unir créditos', texto: (x) => `${x.hola} 👋 ¿sabías que puedes unir tu crédito con tu pareja, un familiar o un amigo para comprar algo más grande? Si quieres, te calculo cuánto les alcanzaría juntos.` },
  { titulo: 'Contenido: tu monto puede subir', texto: (x) => `${x.hola}, tu monto de crédito puede subir con tu salario y tus puntos. ¿Lo revisamos juntos en 5 minutos para ver cuánto te alcanza hoy?` },
  { titulo: 'Novedades del desarrollo', texto: (x) => `${x.hola} 👋 hay novedades ${x.en}: [novedad]. ¿Te mando la información actualizada?` },
  { titulo: 'Contenido: rentar vs comprar', texto: (x) => `${x.hola}, lo que pagas de renta en un año se va y no regresa. Con tu crédito, ese dinero puede ser tu propia ${x.tipo}. ¿Vemos cuánto quedaría tu mensualidad?` },
];
for (let k = 1; k <= 24; k++) {
  const t = TEMAS_MES[(k - 1) % TEMAS_MES.length];
  PASOS.nutricion.push({ id: 'mes' + k, dia: 30 * k, tipo: 'mensaje', titulo: t.titulo, tip: 'Un mensaje al mes para que te tenga presente.', texto: t.texto });
}

module.exports = { ETAPAS, PASOS, DESARROLLOS, ctx };
