/**
 * tareas.js - Recordatorios y escalamiento automáticos (RF-08, RNF-07).
 *
 * Se ejecuta solo cada cierto tiempo mientras el servidor está encendido,
 * y también con  npm run tareas  (por ejemplo, desde el Programador de
 * tareas de Windows). Recibe "hoy" para poder probarlo con un reloj
 * simulado:  npm run tareas -- --fecha=2026-12-10
 */
const db = require('../db');
const { hoyMexico, diasHabilesEntre } = require('./fechas');
const { registrarAviso, despacharPendientes } = require('./avisos');
const { obtenerConfiguracion } = require('./solicitudes');

async function revisarPlazos(hoy = hoyMexico()) {
  const resultado = { recordatorios: 0, escalamientos: 0 };

  await db.transaccion(async (cliente) => {
    const cfg = await obtenerConfiguracion(cliente);

    // FOR UPDATE SKIP LOCKED: si dos procesos revisan a la vez, no se duplican avisos.
    const { rows } = await cliente.query(
      `SELECT s.id, s.folio, s.tipo, s.fecha_limite, s.urgente,
              s.recordatorio_enviado, s.escalada, a.nombre AS area, a.correo
       FROM solicitudes s JOIN areas a ON a.id = s.area_id
       WHERE s.estado IN ('Turnada', 'En proceso')
         AND (NOT s.recordatorio_enviado OR NOT s.escalada)
       FOR UPDATE OF s SKIP LOCKED`,
    );

    for (const s of rows) {
      const faltan = diasHabilesEntre(hoy, s.fecha_limite);

      if (hoy > s.fecha_limite && !s.escalada) {
        await cliente.query(
          'UPDATE solicitudes SET escalada = TRUE, recordatorio_enviado = TRUE WHERE id = $1', [s.id],
        );
        await cliente.query(
          `INSERT INTO historial (solicitud_id, accion, detalle, rol)
           VALUES ($1, 'Escalada', $2, 'sistema')`,
          [s.id, `Venció el ${s.fecha_limite} sin respuesta de ${s.urgente ? 'la autoridad' : s.area}`],
        );
        await registrarAviso(cliente, {
          tipo: 'escalamiento', solicitudId: s.id, destinatario: cfg.correoCoordinacion,
          asunto: `VozTec: solicitud ${s.folio} vencida`,
          cuerpo: s.urgente
            ? `El caso delicado ${s.folio} venció el ${s.fecha_limite} sin respuesta. Comunícate con la autoridad responsable.`
            : `La solicitud ${s.folio} turnada a ${s.area} venció el ${s.fecha_limite} sin respuesta. Revísala en la bandeja de excepciones.`,
        });
        resultado.escalamientos += 1;
      } else if (faltan >= 0 && faltan <= cfg.diasRecordatorio && !s.recordatorio_enviado) {
        await cliente.query('UPDATE solicitudes SET recordatorio_enviado = TRUE WHERE id = $1', [s.id]);
        await cliente.query(
          `INSERT INTO historial (solicitud_id, accion, detalle, rol)
           VALUES ($1, 'Recordatorio', $2, 'sistema')`,
          [s.id, `Aviso a ${s.urgente ? 'la autoridad' : s.area}: vence el ${s.fecha_limite}`],
        );
        await registrarAviso(cliente, {
          tipo: 'recordatorio', solicitudId: s.id, destinatario: s.correo,
          asunto: `VozTec: la solicitud ${s.folio} vence pronto`,
          cuerpo: `Recordatorio: la solicitud ${s.folio} (${s.tipo}) vence el ${s.fecha_limite}. Respóndela desde el panel de VozTec.`,
        });
        resultado.recordatorios += 1;
      }
    }
  });

  const envio = await despacharPendientes();
  return { ...resultado, ...envio };
}

module.exports = { revisarPlazos };
