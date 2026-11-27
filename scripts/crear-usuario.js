/**
 * crear-usuario.js - Crea (o actualiza) a una persona del panel:
 *   npm run crear-usuario
 *
 * Roles:
 *   coordinacion -> Coordinación del SGC (ve todo, turna excepciones, configura)
 *   area         -> un área responsable (responde lo que le turnan)
 *   direccion    -> Dirección (solo indicadores y reporte)
 *
 * La contraseña no se muestra al escribirla y se guarda con bcrypt.
 */
const readline = require('node:readline');
const db = require('../src/db');
const { guardarUsuario } = require('../src/servicios/usuarios');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const preguntar = (texto) => new Promise((resolver) => rl.question(texto, (r) => resolver(r.trim())));

/** Pregunta sin mostrar lo que se escribe (para contraseñas). */
function preguntarOculto(texto) {
  return new Promise((resolver) => {
    const escribirOriginal = rl._writeToOutput;
    rl._writeToOutput = (s) => { if (s.includes(texto)) process.stdout.write(s); };
    rl.question(texto, (r) => {
      rl._writeToOutput = escribirOriginal;
      process.stdout.write('\n');
      resolver(r);
    });
  });
}

async function main() {
  console.log('=== Crear usuario del panel de VozTec ===\n');

  const usuario = (await preguntar('Usuario (ej. calidad): ')).toLowerCase();
  if (!/^[a-z0-9._-]{3,50}$/.test(usuario)) throw new Error('El usuario debe tener de 3 a 50 letras, números, punto o guion.');

  const nombre = await preguntar('Nombre o cargo (ej. Coordinación del SGC): ');
  if (nombre.length < 3 || nombre.length > 100) throw new Error('El nombre debe tener entre 3 y 100 caracteres.');

  console.log('\nRoles: 1) coordinacion   2) area   3) direccion');
  const rol = { 1: 'coordinacion', 2: 'area', 3: 'direccion' }[await preguntar('Elige el número del rol: ')];
  if (!rol) throw new Error('Rol no válido.');

  let areaId = null;
  if (rol === 'area') {
    const { rows } = await db.query('SELECT id, nombre FROM areas WHERE activa ORDER BY id');
    console.log('\nÁreas:');
    rows.forEach((a) => console.log(`  ${a.id}) ${a.nombre}`));
    areaId = Number(await preguntar('Número del área: '));
    if (!rows.some((a) => a.id === areaId)) throw new Error('Área no válida.');
  }

  let contrasena;
  for (;;) {
    contrasena = await preguntarOculto('Contraseña (mínimo 10 caracteres, con letras y números): ');
    if (contrasena.length < 10 || !/[A-Za-z]/.test(contrasena) || !/\d/.test(contrasena)) {
      console.log('  La contraseña debe tener al menos 10 caracteres, letras y números.');
      continue;
    }
    if (contrasena !== await preguntarOculto('Repite la contraseña: ')) {
      console.log('  Las contraseñas no coinciden.');
      continue;
    }
    break;
  }

  const nuevo = await guardarUsuario({ usuario, nombre, contrasena, rol, areaId });
  console.log(nuevo ? `\nUsuario "${usuario}" creado como ${rol}.` : `\nEl usuario "${usuario}" ya existía: se actualizaron sus datos.`);
  console.log('Entra en  http://localhost:3000/panel/login');
}

main()
  .catch((error) => {
    console.error(`\n[ERROR] ${error.message}`);
    if (error.code === '42P01') console.error('¿Ya ejecutaste  npm run init-db ?');
    process.exitCode = 1;
  })
  .finally(async () => { rl.close(); await db.cerrar(); });
