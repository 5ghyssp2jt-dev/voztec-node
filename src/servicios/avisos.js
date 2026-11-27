/**
 * avisos.js - Avisos por correo (RF-07, RF-08).
 *
 * Cada aviso se guarda primero en la tabla "avisos". Si hay un servidor
 * de correo configurado en .env (SMTP_*), se envía de verdad; si no, se
 * queda como "simulado" y se puede revisar en el panel (Avisos).
 */
const config = require('../config');
const db = require('../db');

let transporte = null;
function obtenerTransporte() {
  if (!config.smtp) return null;
  if (!transporte) {
    const nodemailer = require('nodemailer');
    transporte = nodemailer.createTransport(config.smtp);
  }
  return transporte;
}

/** Registra un aviso dentro de la transacción actual. */
async function registrarAviso(cliente, { tipo, solicitudId, destinatario, asunto, cuerpo }) {
  await cliente.query(
    `INSERT INTO avisos (tipo, solicitud_id, destinatario, asunto, cuerpo)
     VALUES ($1, $2, $3, $4, $5)`,
    [tipo, solicitudId, destinatario, asunto, cuerpo],
  );
}

/** Envía los avisos simulados pendientes si hay correo configurado. */
async function despacharPendientes() {
  const t = obtenerTransporte();
  if (!t) return { enviados: 0, modo: 'simulado' };

  const { rows } = await db.query(
    `SELECT id, destinatario, asunto, cuerpo FROM avisos
     WHERE estado = 'simulado' ORDER BY id LIMIT 50`,
  );
  let enviados = 0;
  for (const aviso of rows) {
    try {
      await t.sendMail({
        from: config.smtp.from, to: aviso.destinatario,
        subject: aviso.asunto, text: aviso.cuerpo,
      });
      await db.query(`UPDATE avisos SET estado = 'enviado' WHERE id = $1`, [aviso.id]);
      enviados += 1;
    } catch {
      await db.query(`UPDATE avisos SET estado = 'error' WHERE id = $1`, [aviso.id]);
    }
  }
  return { enviados, modo: 'smtp' };
}

async function listarAvisos(limite = 100) {
  const { rows } = await db.query(
    `SELECT a.id, a.fecha, a.tipo, a.destinatario, a.asunto, a.cuerpo, a.estado, s.folio
     FROM avisos a LEFT JOIN solicitudes s ON s.id = a.solicitud_id
     ORDER BY a.id DESC LIMIT $1`,
    [limite],
  );
  return rows;
}

module.exports = { registrarAviso, despacharPendientes, listarAvisos };
