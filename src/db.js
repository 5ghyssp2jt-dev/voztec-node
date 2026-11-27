/**
 * db.js - Conexión con PostgreSQL.
 *
 * Reglas:
 *  - Siempre consultas parametrizadas ($1, $2...). Lo que escribe el
 *    usuario viaja aparte del SQL, así se evita la inyección SQL.
 *  - Las operaciones de varios pasos van dentro de una transacción:
 *    o se guarda todo, o no se guarda nada.
 */
const { Pool, types } = require('pg');
const config = require('./config');

// Las columnas DATE (como fecha_limite) se reciben como texto 'AAAA-MM-DD'
// para evitar cambios de día por la zona horaria.
types.setTypeParser(1082, (valor) => valor);

let pool = null;

function crearPool(opciones) {
  pool = new Pool({
    ...opciones,
    max: 10,
    connectionTimeoutMillis: 5000,
    // Las fechas se calculan en la hora de México.
    options: `-c TimeZone=${config.zonaHoraria}`,
  });
  pool.on('error', () => { /* una conexión inactiva falló; el Pool crea otra */ });
  return pool;
}

function obtenerPool() {
  if (!pool) crearPool(config.conexion());
  return pool;
}

async function query(texto, parametros = []) {
  return obtenerPool().query(texto, parametros);
}

/** Ejecuta fn(cliente) dentro de BEGIN ... COMMIT (o ROLLBACK si falla). */
async function transaccion(fn) {
  const cliente = await obtenerPool().connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
}

async function cerrar() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = { crearPool, query, transaccion, cerrar };
