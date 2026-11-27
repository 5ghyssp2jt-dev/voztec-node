/**
 * init-db.js - Crea la base de datos y sus tablas:  npm run init-db
 *
 *  1. Si la base (DB_NAME, por defecto voztec_node) no existe, la crea.
 *  2. Crea las tablas que falten (db/schema.sql). No borra datos.
 *  3. Carga las áreas, temas y ajustes de ejemplo si no existen.
 */
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const config = require('../src/config');

async function main() {
  const datos = config.conexion();
  const nombreBase = datos.database || new URL(datos.connectionString).pathname.slice(1);

  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(nombreBase)) {
    throw new Error(`Nombre de base no válido: ${nombreBase}`);
  }

  console.log('Conectando a PostgreSQL...');
  // Paso 1: conectarse a la base "postgres" para crear la nuestra si falta.
  const admin = new Client({ ...config.conexion('postgres'), connectionTimeoutMillis: 5000 });
  await admin.connect();
  const existe = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [nombreBase]);
  if (existe.rowCount === 0) {
    // El nombre ya se validó arriba (no se puede pasar como parámetro).
    await admin.query(`CREATE DATABASE ${nombreBase} ENCODING 'UTF8'`);
    console.log(`  Base de datos "${nombreBase}" creada.`);
  } else {
    console.log(`  Base de datos "${nombreBase}" encontrada.`);
  }
  await admin.end();

  // Paso 2 y 3: tablas y datos iniciales.
  const cliente = new Client({ ...datos, connectionTimeoutMillis: 5000 });
  await cliente.connect();
  for (const archivo of ['schema.sql', 'datos_iniciales.sql']) {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'db', archivo), 'utf8');
    await cliente.query(sql);
  }

  const conteo = async (tabla) => (await cliente.query(`SELECT COUNT(*)::int AS n FROM ${tabla}`)).rows[0].n;
  console.log('  Tablas listas:');
  for (const tabla of ['areas', 'temas', 'usuarios', 'solicitudes', 'historial', 'avisos']) {
    console.log(`    - ${tabla}: ${await conteo(tabla)} registros`);
  }
  const usuarios = await conteo('usuarios');
  await cliente.end();

  console.log('\nListo. La base de datos está preparada.');
  if (usuarios === 0) console.log('Siguiente paso: crea un usuario con  npm run crear-usuario');
}

main().catch((error) => {
  console.error('\n[ERROR] No se pudo preparar la base de datos.');
  if (error.code === '28P01' || /password/i.test(error.message)) {
    console.error('Revisa DB_USER y DB_PASSWORD en tu archivo .env.');
  } else if (error.code === 'ECONNREFUSED') {
    console.error('PostgreSQL no responde: revisa que el servicio esté encendido y el puerto (DB_PORT).');
  }
  console.error('Detalle técnico:', error.code || '', error.message);
  process.exit(1);
});
