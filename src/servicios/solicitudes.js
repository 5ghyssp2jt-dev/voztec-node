/**
 * solicitudes.js - Registro, turno, respuesta y consulta de solicitudes.
 */
const db = require('../db');
const { clasificar } = require('./clasificador');
const { sumarDiasHabiles, hoyMexico } = require('./fechas');
const { registrarAviso } = require('./avisos');

const ESTADOS = ['Sin turnar', 'Turnada', 'En proceso', 'Atendida'];

// ---------------------------------------------------------------------
// Catálogos y configuración
// ---------------------------------------------------------------------

async function obtenerConfiguracion(cliente = db) {
  const { rows } = await cliente.query('SELECT clave, valor FROM configuracion');
  const cfg = Object.fromEntries(rows.map((r) => [r.clave, r.valor]));
  return {
    palabrasUrgentes: (cfg.palabras_urgentes || '').split(',').map((p) => p.trim()).filter(Boolean),
    correoCoordinacion: cfg.correo_coordinacion || '',
    diasRecordatorio: Number(cfg.dias_recordatorio || 1),
  };
}

async function listarTemas() {
  const { rows } = await db.query('SELECT id, nombre, area_id FROM temas ORDER BY orden, nombre');
  return rows;
}

async function listarAreas({ soloActivas = true } = {}) {
  const { rows } = await db.query(
    `SELECT id, nombre, correo, plazo_dias, palabras_clave, es_autoridad, activa
     FROM areas ${soloActivas ? 'WHERE activa' : ''} ORDER BY es_autoridad, nombre`,
  );
  return rows;
}

// ---------------------------------------------------------------------
// Registro (RF-01 a RF-07, RF-12)
// ---------------------------------------------------------------------

async function siguienteFolio(cliente, anio) {
  // UPSERT: crea el contador del año o lo incrementa, bloqueando la fila.
  const { rows } = await cliente.query(
    `INSERT INTO folio_contador (anio, ultimo) VALUES ($1, 1)
     ON CONFLICT (anio) DO UPDATE SET ultimo = folio_contador.ultimo + 1
     RETURNING ultimo`,
    [anio],
  );
  return `VT-${anio}-${String(rows[0].ultimo).padStart(5, '0')}`;
}

function textoAviso(s, area) {
  return [
    `Se turnó a ${area.nombre} la solicitud ${s.folio} (${s.tipo}).`,
    `Fecha límite de respuesta: ${s.fecha_limite}.`,
    '',
    'Descripción:',
    s.descripcion,
    '',
    'Responde desde el panel de VozTec. Este aviso no contiene datos de quien la envió.',
  ].join('\n');
}

/**
 * Registra una solicitud, la clasifica, la turna y crea los avisos.
 * @param {object} d {tipo, temaId, descripcion, anonima, nombre, correo, foto, canal}
 * @param {string} hoy 'AAAA-MM-DD' (se puede simular en pruebas)
 */
async function crearSolicitud(d, hoy = hoyMexico()) {
  return db.transaccion(async (cliente) => {
    const cfg = await obtenerConfiguracion(cliente);
    const { rows: areas } = await cliente.query(
      'SELECT id, nombre, correo, plazo_dias, palabras_clave, es_autoridad FROM areas WHERE activa',
    );
    const { rows: temaRows } = await cliente.query(
      'SELECT id, nombre, area_id FROM temas WHERE id = $1', [d.temaId],
    );
    const tema = temaRows[0];

    const c = clasificar({
      descripcion: d.descripcion,
      temaAreaId: tema.area_id,
      areas,
      palabrasUrgentes: cfg.palabrasUrgentes,
    });
    const area = areas.find((a) => a.id === c.areaId) || null;
    const folio = await siguienteFolio(cliente, Number(hoy.slice(0, 4)));
    const fechaLimite = area ? sumarDiasHabiles(hoy, area.plazo_dias) : null;

    const { rows } = await cliente.query(
      `INSERT INTO solicitudes
         (folio, canal, tipo, tema_id, area_id, clasificacion, descripcion,
          anonima, nombre, correo, foto, urgente, estado, fecha_limite)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id, folio, fecha, tipo, estado, fecha_limite, urgente, descripcion`,
      [folio, d.canal, d.tipo, tema.id, c.areaId, c.metodo, d.descripcion,
        d.anonima, d.anonima ? null : (d.nombre || null), d.anonima ? null : (d.correo || null),
        d.foto || null, c.urgente, area ? 'Turnada' : 'Sin turnar', fechaLimite],
    );
    const s = rows[0];

    await cliente.query(
      `INSERT INTO historial (solicitud_id, accion, detalle, rol)
       VALUES ($1, 'Registrada', $2, 'usuario')`,
      [s.id, `Canal ${d.canal}, tema «${tema.nombre}»${d.anonima ? ', anónima' : ''}`],
    );

    if (area) {
      await cliente.query(
        `INSERT INTO historial (solicitud_id, accion, detalle, rol)
         VALUES ($1, 'Turnada', $2, 'sistema')`,
        [s.id, `A ${area.nombre} (${c.metodo === 'urgente' ? 'caso urgente' : 'por ' + c.metodo}); límite ${fechaLimite}`],
      );
      await registrarAviso(cliente, {
        tipo: c.urgente ? 'urgente' : 'turno',
        solicitudId: s.id,
        destinatario: area.correo,
        asunto: `${c.urgente ? '[URGENTE] ' : ''}VozTec: nueva solicitud ${s.folio}`,
        cuerpo: textoAviso(s, area),
      });
    } else {
      await cliente.query(
        `INSERT INTO historial (solicitud_id, accion, detalle, rol)
         VALUES ($1, 'Sin clasificar', 'Enviada a la bandeja de excepciones de la Coordinación', 'sistema')`,
        [s.id],
      );
    }

    return {
      folio: s.folio,
      tipo: s.tipo,
      tema: tema.nombre,
      area: area ? (c.urgente ? 'Área correspondiente' : area.nombre) : 'En revisión por la Coordinación del SGC',
      estado: s.estado,
      fechaLimite: s.fecha_limite,
      fecha: s.fecha,
    };
  });
}

// ---------------------------------------------------------------------
// Consulta pública y calificación (RF-04, RF-09, RF-10)
// ---------------------------------------------------------------------

async function consultaPublica(folio) {
  const { rows } = await db.query(
    `SELECT s.folio, s.tipo, s.fecha, s.estado, s.fecha_limite, s.respuesta,
            s.fecha_respuesta, s.calificacion, s.urgente,
            t.nombre AS tema, a.nombre AS area
     FROM solicitudes s
     LEFT JOIN temas t ON t.id = s.tema_id
     LEFT JOIN areas a ON a.id = s.area_id
     WHERE s.folio = $1`,
    [folio],
  );
  const s = rows[0];
  if (!s) return null;
  // Casos delicados: no se revela a qué autoridad se turnó (RN-04).
  if (s.urgente) s.area = 'Área correspondiente';
  if (!s.area) s.area = 'En revisión por la Coordinación del SGC';
  delete s.urgente;
  return s;
}

/** Guarda la calificación una sola vez y solo si ya fue atendida. */
async function calificar(folio, valor) {
  return db.transaccion(async (cliente) => {
    const { rows } = await cliente.query(
      `UPDATE solicitudes SET calificacion = $2, fecha_calificacion = NOW()
       WHERE folio = $1 AND estado = 'Atendida' AND calificacion IS NULL
       RETURNING id`,
      [folio, valor],
    );
    if (!rows[0]) return false;
    await cliente.query(
      `INSERT INTO historial (solicitud_id, accion, detalle, rol)
       VALUES ($1, 'Calificada', $2, 'usuario')`,
      [rows[0].id, `${valor} de 5`],
    );
    return true;
  });
}

// ---------------------------------------------------------------------
// Panel (RF-09, RF-11, RF-15, RF-16)
// ---------------------------------------------------------------------

/**
 * Condiciones según el rol (RN-04, RN-06):
 *  - área: solo lo turnado a su área (incluye sus urgentes si es la autoridad)
 *  - coordinación: todo, excepto los casos delicados
 */
function alcance(usuario, parametros) {
  if (usuario.rol === 'area') {
    parametros.push(usuario.area_id);
    return `s.area_id = $${parametros.length}`;
  }
  return 's.urgente = FALSE';
}

async function listarSolicitudes(usuario, filtros = {}, hoy = hoyMexico()) {
  const parametros = [];
  const condiciones = [alcance(usuario, parametros)];

  if (filtros.folio) {
    parametros.push(`%${filtros.folio}%`);
    condiciones.push(`s.folio ILIKE $${parametros.length}`);
  }
  if (['Queja', 'Sugerencia'].includes(filtros.tipo)) {
    parametros.push(filtros.tipo);
    condiciones.push(`s.tipo = $${parametros.length}`);
  }
  if (ESTADOS.includes(filtros.estado)) {
    parametros.push(filtros.estado);
    condiciones.push(`s.estado = $${parametros.length}`);
  }
  if (Number.isInteger(filtros.areaId)) {
    parametros.push(filtros.areaId);
    condiciones.push(`s.area_id = $${parametros.length}`);
  }
  if (Number.isInteger(filtros.temaId)) {
    parametros.push(filtros.temaId);
    condiciones.push(`s.tema_id = $${parametros.length}`);
  }
  if (filtros.vencidas) {
    parametros.push(hoy);
    condiciones.push(`s.estado <> 'Atendida' AND s.fecha_limite < $${parametros.length}::date`);
  }

  const where = `WHERE ${condiciones.join(' AND ')}`;
  const porPagina = 20;
  const pagina = Math.max(1, Math.min(Number(filtros.pagina) || 1, 10000));

  const total = Number((await db.query(
    `SELECT COUNT(*) AS n FROM solicitudes s ${where}`, parametros,
  )).rows[0].n);

  const { rows } = await db.query(
    `SELECT s.id, s.folio, s.fecha, s.tipo, s.estado, s.fecha_limite, s.urgente,
            LEFT(s.descripcion, 120) AS resumen, char_length(s.descripcion) > 120 AS recortada,
            t.nombre AS tema, a.nombre AS area
     FROM solicitudes s
     LEFT JOIN temas t ON t.id = s.tema_id
     LEFT JOIN areas a ON a.id = s.area_id
     ${where}
     ORDER BY (s.estado = 'Atendida'), s.fecha_limite NULLS FIRST, s.id DESC
     LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`,
    parametros,
  );
  return { filas: rows, total, pagina, paginas: Math.max(1, Math.ceil(total / porPagina)) };
}

/** Todas las solicitudes abiertas del usuario (para el semáforo del inicio). */
async function listarAbiertas(usuario) {
  const parametros = [];
  const condicion = alcance(usuario, parametros);
  const { rows } = await db.query(
    `SELECT s.id, s.folio, s.fecha, s.tipo, s.estado, s.fecha_limite, s.urgente,
            LEFT(s.descripcion, 120) AS resumen, char_length(s.descripcion) > 120 AS recortada,
            t.nombre AS tema, a.nombre AS area
     FROM solicitudes s
     LEFT JOIN temas t ON t.id = s.tema_id
     LEFT JOIN areas a ON a.id = s.area_id
     WHERE ${condicion} AND s.estado <> 'Atendida'
     ORDER BY s.fecha_limite NULLS FIRST, s.id`,
    parametros,
  );
  return rows;
}

/** Bandeja de excepciones: sin turnar y vencidas (RF-11). */
async function excepciones(hoy = hoyMexico()) {
  const { rows } = await db.query(
    `SELECT s.id, s.folio, s.fecha, s.tipo, s.estado, s.fecha_limite, s.escalada,
            LEFT(s.descripcion, 120) AS resumen, char_length(s.descripcion) > 120 AS recortada,
            t.nombre AS tema, a.nombre AS area,
            CASE WHEN s.estado = 'Sin turnar' THEN 'Sin clasificar' ELSE 'Vencida' END AS motivo
     FROM solicitudes s
     LEFT JOIN temas t ON t.id = s.tema_id
     LEFT JOIN areas a ON a.id = s.area_id
     WHERE NOT s.urgente
       AND (s.estado = 'Sin turnar' OR (s.estado <> 'Atendida' AND s.fecha_limite < $1::date))
     ORDER BY s.fecha`,
    [hoy],
  );
  return rows;
}

/** Devuelve la solicitud si el usuario puede verla; si no, null. */
async function obtenerSolicitud(id, usuario) {
  const { rows } = await db.query(
    `SELECT s.*, t.nombre AS tema, a.nombre AS area, u.nombre AS respondio
     FROM solicitudes s
     LEFT JOIN temas t ON t.id = s.tema_id
     LEFT JOIN areas a ON a.id = s.area_id
     LEFT JOIN usuarios u ON u.id = s.respondido_por
     WHERE s.id = $1`,
    [id],
  );
  const s = rows[0];
  if (!s) return null;
  if (usuario.rol === 'area' && s.area_id !== usuario.area_id) return null;
  if (usuario.rol === 'coordinacion' && s.urgente) return null;
  if (usuario.rol === 'direccion') return null;
  return s;
}

async function historial(id) {
  const { rows } = await db.query(
    `SELECT h.fecha, h.accion, h.detalle, h.rol, u.nombre AS usuario
     FROM historial h LEFT JOIN usuarios u ON u.id = h.usuario_id
     WHERE h.solicitud_id = $1 ORDER BY h.fecha, h.id`,
    [id],
  );
  return rows;
}

/** El área o la Coordinación responde (RF-09, RN-06). */
async function responder(id, usuario, { estado, respuesta }) {
  return db.transaccion(async (cliente) => {
    const { rows } = await cliente.query(
      `UPDATE solicitudes
       SET estado = $2,
           respuesta = $3,
           respondido_por = $4,
           fecha_respuesta = CASE WHEN $5::boolean THEN COALESCE(fecha_respuesta, NOW()) ELSE NULL END
       WHERE id = $1 AND estado <> 'Sin turnar'
       RETURNING id, folio, correo, tipo`,
      [id, estado, respuesta || null, usuario.id, estado === 'Atendida'],
    );
    const s = rows[0];
    if (!s) return null;

    await cliente.query(
      `INSERT INTO historial (solicitud_id, accion, detalle, rol, usuario_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, estado === 'Atendida' ? 'Respondida' : 'En proceso',
        estado === 'Atendida' ? 'Respuesta publicada para consulta por folio' : 'El área trabaja en la solicitud',
        usuario.rol, usuario.id],
    );

    if (estado === 'Atendida' && s.correo) {
      await registrarAviso(cliente, {
        tipo: 'respuesta', solicitudId: id, destinatario: s.correo,
        asunto: `VozTec: tu ${s.tipo.toLowerCase()} ${s.folio} fue atendida`,
        cuerpo: `Tu solicitud ${s.folio} ya tiene respuesta. Consúltala con tu folio en VozTec y califica la atención.`,
      });
    }
    return s;
  });
}

/** La Coordinación turna a mano una solicitud (RF-11, RN-05). */
async function reasignar(id, usuario, areaId, hoy = hoyMexico()) {
  return db.transaccion(async (cliente) => {
    const { rows: areaRows } = await cliente.query(
      'SELECT id, nombre, correo, plazo_dias FROM areas WHERE id = $1 AND activa AND NOT es_autoridad',
      [areaId],
    );
    const area = areaRows[0];
    if (!area) return null;
    const fechaLimite = sumarDiasHabiles(hoy, area.plazo_dias);

    const { rows } = await cliente.query(
      `UPDATE solicitudes
       SET area_id = $2, fecha_limite = $3, clasificacion = 'manual',
           estado = CASE WHEN estado = 'Sin turnar' THEN 'Turnada' ELSE estado END,
           recordatorio_enviado = FALSE, escalada = FALSE
       WHERE id = $1 AND estado <> 'Atendida' AND NOT urgente
       RETURNING id, folio, tipo, descripcion, fecha_limite`,
      [id, area.id, fechaLimite],
    );
    const s = rows[0];
    if (!s) return null;

    await cliente.query(
      `INSERT INTO historial (solicitud_id, accion, detalle, rol, usuario_id)
       VALUES ($1, 'Turnada', $2, 'coordinacion', $3)`,
      [id, `Reasignada a ${area.nombre}; límite ${fechaLimite}`, usuario.id],
    );
    await registrarAviso(cliente, {
      tipo: 'turno', solicitudId: id, destinatario: area.correo,
      asunto: `VozTec: nueva solicitud ${s.folio}`, cuerpo: textoAviso(s, area),
    });
    return s;
  });
}

module.exports = {
  ESTADOS, obtenerConfiguracion, listarTemas, listarAreas, crearSolicitud,
  consultaPublica, calificar, listarSolicitudes, listarAbiertas, excepciones, obtenerSolicitud,
  historial, responder, reasignar,
};
