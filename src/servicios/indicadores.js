/**
 * indicadores.js - Indicadores para el SGC y la revisión por la
 * dirección (RF-13, RF-14). Se filtran por periodo (RN-07).
 * Los casos delicados solo se cuentan, sin detalle (RN-04).
 */
const db = require('../db');

/** Semestre que contiene la fecha: ene-jun o jul-dic. */
function semestreDe(hoy) {
  const anio = hoy.slice(0, 4);
  return Number(hoy.slice(5, 7)) <= 6
    ? { desde: `${anio}-01-01`, hasta: `${anio}-06-30`, nombre: `Enero-junio ${anio}` }
    : { desde: `${anio}-07-01`, hasta: `${anio}-12-31`, nombre: `Julio-diciembre ${anio}` };
}

async function calcular(desde, hasta, hoy) {
  // $1 desde, $2 hasta (inclusive), $3 hoy: todas fechas.
  const p = [desde, hasta, hoy];
  const filtro = `s.fecha >= $1::date AND s.fecha < ($2::date + 1)`;

  const general = (await db.query(
    `SELECT
       COUNT(*)::int                                              AS total,
       COUNT(*) FILTER (WHERE s.tipo = 'Queja')::int              AS quejas,
       COUNT(*) FILTER (WHERE s.tipo = 'Sugerencia')::int         AS sugerencias,
       COUNT(*) FILTER (WHERE s.estado = 'Atendida')::int         AS atendidas,
       COUNT(*) FILTER (WHERE s.estado <> 'Atendida')::int        AS abiertas,
       COUNT(*) FILTER (WHERE s.estado = 'Sin turnar')::int       AS sin_turnar,
       COUNT(*) FILTER (WHERE s.urgente)::int                     AS urgentes,
       COUNT(*) FILTER (WHERE s.fecha_limite IS NOT NULL AND (
           (s.estado = 'Atendida' AND s.fecha_respuesta::date > s.fecha_limite) OR
           (s.estado <> 'Atendida' AND s.fecha_limite < $3::date)))::int AS vencidas,
       COUNT(*) FILTER (WHERE s.estado = 'Atendida'
                        AND s.fecha_respuesta::date <= s.fecha_limite)::int AS en_plazo,
       ROUND(AVG(EXTRACT(EPOCH FROM (s.fecha_respuesta - s.fecha)) / 86400)
             FILTER (WHERE s.estado = 'Atendida'), 1)::float     AS dias_respuesta,
       ROUND(AVG(s.calificacion), 2)::float                      AS satisfaccion,
       COUNT(s.calificacion)::int                                AS calificadas
     FROM solicitudes s WHERE ${filtro}`, p,
  )).rows[0];

  const porTema = (await db.query(
    `SELECT COALESCE(t.nombre, 'Sin tema') AS nombre, COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE s.tipo = 'Queja')::int AS quejas
     FROM solicitudes s LEFT JOIN temas t ON t.id = s.tema_id
     WHERE ${filtro} AND NOT s.urgente
     GROUP BY 1 ORDER BY 2 DESC, 1`, [desde, hasta],
  )).rows;

  const porArea = (await db.query(
    `SELECT COALESCE(a.nombre, 'Sin turnar') AS nombre, COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE s.estado = 'Atendida')::int AS atendidas,
            COUNT(*) FILTER (WHERE s.fecha_limite IS NOT NULL AND (
                (s.estado = 'Atendida' AND s.fecha_respuesta::date > s.fecha_limite) OR
                (s.estado <> 'Atendida' AND s.fecha_limite < $3::date)))::int AS vencidas,
            ROUND(AVG(EXTRACT(EPOCH FROM (s.fecha_respuesta - s.fecha)) / 86400)
                  FILTER (WHERE s.estado = 'Atendida'), 1)::float AS dias_respuesta,
            ROUND(AVG(s.calificacion), 2)::float AS satisfaccion
     FROM solicitudes s LEFT JOIN areas a ON a.id = s.area_id
     WHERE ${filtro} AND NOT s.urgente
     GROUP BY 1 ORDER BY 2 DESC, 1`, p,
  )).rows;

  return { general, porTema, porArea };
}

/** Lista para el reporte: sin nombre, correo ni descripción (privacidad). */
async function listaReporte(desde, hasta) {
  const { rows } = await db.query(
    `SELECT s.folio, s.fecha, s.tipo, t.nombre AS tema, a.nombre AS area, s.estado,
            s.fecha_limite, s.fecha_respuesta, s.calificacion
     FROM solicitudes s
     LEFT JOIN temas t ON t.id = s.tema_id
     LEFT JOIN areas a ON a.id = s.area_id
     WHERE s.fecha >= $1::date AND s.fecha < ($2::date + 1) AND NOT s.urgente
     ORDER BY s.fecha`,
    [desde, hasta],
  );
  return rows;
}

/** Convierte filas a CSV (separado por comas, con BOM para que Excel lea acentos). */
function aCsv(columnas, filas) {
  const celda = (v) => {
    if (v === null || v === undefined) return '';
    let texto = v instanceof Date ? v.toISOString() : String(v);
    // Evita que Excel interprete fórmulas (inyección CSV).
    if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
    return /[",\n;]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
  };
  const lineas = [columnas.map((c) => celda(c.titulo)).join(',')];
  for (const f of filas) lineas.push(columnas.map((c) => celda(f[c.campo])).join(','));
  return '﻿' + lineas.join('\r\n');
}

module.exports = { semestreDe, calcular, listaReporte, aCsv };
