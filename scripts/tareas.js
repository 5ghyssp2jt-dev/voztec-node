/**
 * tareas.js - Revisa plazos una vez:  npm run tareas
 *
 * Con reloj simulado (para las pruebas CP-07 y CP-08):
 *   npm run tareas -- --fecha=2026-12-10
 */
const db = require('../src/db');
const { revisarPlazos } = require('../src/servicios/tareas');

const argumento = process.argv.find((a) => a.startsWith('--fecha='));
const fecha = argumento ? argumento.split('=')[1] : undefined;

if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
  console.error('La fecha debe tener el formato AAAA-MM-DD');
  process.exit(1);
}

revisarPlazos(fecha)
  .then((r) => {
    console.log(`Fecha usada: ${fecha || 'hoy'}`);
    console.log(`Recordatorios: ${r.recordatorios} · Escalamientos: ${r.escalamientos}`);
    console.log(r.modo === 'smtp' ? `Correos enviados: ${r.enviados}` : 'Correo no configurado: los avisos quedaron como simulados (ver Panel > Avisos).');
  })
  .catch((e) => { console.error('[ERROR]', e.code || '', e.message); process.exitCode = 1; })
  .finally(() => db.cerrar());
