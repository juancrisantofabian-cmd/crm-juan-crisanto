# CRM Juan Crisanto – servidor de WhatsApp + chatbot

Recibe los mensajes de WhatsApp (API oficial de Meta, en coexistencia con la app del celular),
los contesta con un chatbot de Claude y se los pasa al CRM.

## Qué hace el bot
1. **Perfila al cliente:** nombre → vivir o invertir → ciudad → forma de pago. Nunca da montos de crédito.
2. **Agenda la cita:** presencial si vive en Cancún, videollamada si no. Recordatorio 24 h antes.
3. **Seguimientos:** al que deja de contestar le escribe aprox. el día 1, 3, 7 y 15, solo de 9 a.m. a 9 p.m. (hora de Cancún).
4. **Te pasa al cliente** (y se calla con él) cuando: pregunta montos de crédito, quiere apartar, pide hablar con una persona, o **tú le escribes desde el celular**.

Precios y datos de los desarrollos: `conocimiento.md`. El bot solo usa lo que está ahí.

## Variables en Render (Environment)
| Variable | Qué es |
|---|---|
| `VERIFY_TOKEN` | El mismo que pusiste en Meta for Developers (ya la tienes) |
| `CRM_API_KEY` | La clave que pegas en el CRM (ya la tienes) |
| `WHATSAPP_TOKEN` | Token permanente de un usuario del sistema en Meta Business, con permiso `whatsapp_business_messaging` |
| `PHONE_NUMBER_ID` | En Meta for Developers → WhatsApp → Configuración de la API (no es tu número) |
| `ANTHROPIC_API_KEY` | Clave de console.anthropic.com |
| `BOT_ACTIVO` | `true` para encenderlo. Si la borras o pones `false`, el bot se apaga y todo sigue como antes |
| `DATABASE_URL` | Postgres (Neon o Supabase gratis). Sin esto, las conversaciones se borran cuando Render reinicia |
| `HORARIO_CITAS` | Opcional. Ej: `lunes a sábado de 10:00 a 18:00` |
| `TEMPLATE_SEGUIMIENTO` | Nombre de la plantilla aprobada para seguimientos (ej. `seguimiento_cliente`) |
| `TEMPLATE_RECORDATORIO` | Nombre de la plantilla aprobada para recordatorio de cita (ej. `recordatorio_cita`) |
| `CLAUDE_MODEL` | Opcional. Default `claude-sonnet-5-5` |

## Plantillas que hay que dar de alta en Meta (WhatsApp Manager → Plantillas)
WhatsApp no deja escribir texto libre si el cliente no te escribió en las últimas 24 h; para eso son las plantillas.

**seguimiento_cliente** (categoría Marketing, español México)
> Hola {{1}} 👋 ¿Sigues buscando depa o casa en Cancún? Esta semana todavía tengo opciones disponibles. ¿Te comparto la información?

**recordatorio_cita** (categoría Utilidad, español México)
> Hola {{1}}, te recuerdo tu cita con Juan Crisanto el {{2}} ({{3}}). Si necesitas cambiar el horario, contéstame por aquí.

## En Meta for Developers → WhatsApp → Configuración → Webhook
Suscribe los campos **messages** y **smb_message_echoes** (este último es el que avisa cuando tú contestas desde el celular).

## Seguimientos con Render gratis
El plan gratis de Render se duerme si nadie lo usa. Para que los seguimientos salgan a tiempo,
crea un ping cada 10 minutos en cron-job.org a:
`https://TU-SERVIDOR.onrender.com/cron?key=TU_CRM_API_KEY`

## Panel de seguimiento: `/hoy`
Ábrelo en el celular: `https://TU-SERVIDOR.onrender.com/hoy?key=TU_CRM_API_KEY` (la clave se guarda; después basta con `/hoy`).
Agrégalo a la pantalla de inicio para usarlo como app. Funciona con el bot apagado: tú mandas desde tu WhatsApp con un toque.

- **Hoy:** primero los clientes que te escribieron y no les has contestado; luego el paso que le toca a cada quien, con el mensaje listo para mandar (lo puedes editar). Lo que va entre [corchetes] lo cambias tú.
- **Etapas:** Nuevo → Cita agendada → Ya visitó → Apartó → Vendido. También Monto bajo, Lista mensual y No le interesa. Cada etapa tiene su secuencia por días (en `secuencias.js`).
- **Clientes:** buscar, filtrar por etapa, editar nombre, desarrollo, crédito, monto y notas.
- **Promo:** escribe una promoción y mándala uno por uno a los clientes de las etapas que elijas.
- **Nuevo:** da de alta a los clientes que te llegan por llamada, referido, Marketplace, etc.

Los clientes con más de 15 días al instalar esto pasan a la Lista mensual, repartidos en las próximas 2 semanas para no saturarte.
**Importante:** sin `DATABASE_URL` el seguimiento se borra cada vez que Render reinicia.

## Rutas
- `GET /api/leads` – leads para el CRM (incluye etapa, cita y si el bot está activo)
- `GET /api/conversacion/:telefono` – la conversación completa
- `POST /api/bot/:telefono` `{"activo": true|false}` – prender o apagar el bot con un cliente
- `GET /cron?key=...` – dispara seguimientos y recordatorios
- `GET /api/seguimiento/hoy`, `/api/seguimiento/clientes` y `POST /api/seguimiento/...` – ver `seguimiento.js`
