/**
 * Pruebas de integración: el sistema completo (Express + PostgreSQL).
 * Usan una base de datos SEPARADA llamada voztec_test (se crea sola),
 * con el mismo usuario y contraseña de tu .env. Tus datos reales no se tocan.
 *
 *   npm test
 *
 * Cada prueba indica entre corchetes el caso de prueba del libro (CP-xx).
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.VOZTEC_SIN_LIMITES = '1';   // sin límites de peticiones durante las pruebas
process.env.SESSION_SECRET ||= 'clave-solo-para-pruebas-automaticas-0123456789';

const config = require('../src/config');
const db = require('../src/db');
const { Client } = require('pg');

const BASE_PRUEBAS = process.env.DB_NAME_TEST || 'voztec_node_test';
if (!BASE_PRUEBAS.includes('test')) throw new Error('Por seguridad, la base de pruebas debe llevar "test" en su nombre.');

let servidor;
let URL_BASE;
let sol;
let tareas;
const T = {};   // temas por nombre
const A = {};   // áreas por nombre

// ---------------------------------------------------------------------
// Preparación
// ---------------------------------------------------------------------

async function prepararBase() {
  const admin = new Client(config.conexion('postgres'));
  await admin.connect();
  const existe = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [BASE_PRUEBAS]);
  if (!existe.rowCount) await admin.query(`CREATE DATABASE ${BASE_PRUEBAS}`);
  await admin.end();

  db.crearPool(config.conexion(BASE_PRUEBAS));
  for (const archivo of ['schema.sql', 'datos_iniciales.sql']) {
    await db.query(fs.readFileSync(path.join(__dirname, '..', 'db', archivo), 'utf8'));
  }
  await db.query('TRUNCATE avisos, historial, solicitudes, usuarios, folio_contador RESTART IDENTITY CASCADE');
}

before(async () => {
  await prepararBase();
  sol = require('../src/servicios/solicitudes');
  tareas = require('../src/servicios/tareas');
  const { guardarUsuario } = require('../src/servicios/usuarios');

  for (const t of await sol.listarTemas()) T[t.nombre] = t.id;
  for (const a of await sol.listarAreas()) A[a.nombre] = a.id;

  await guardarUsuario({ usuario: 'coord', nombre: 'Coordinación SGC', contrasena: 'ClaveSegura123', rol: 'coordinacion' });
  await guardarUsuario({ usuario: 'materiales', nombre: 'Recursos Materiales', contrasena: 'ClaveSegura123', rol: 'area', areaId: A['Recursos Materiales y Servicios'] });
  await guardarUsuario({ usuario: 'escolares', nombre: 'Servicios Escolares', contrasena: 'ClaveSegura123', rol: 'area', areaId: A['Servicios Escolares'] });
  await guardarUsuario({ usuario: 'direccion', nombre: 'Dirección', contrasena: 'ClaveSegura123', rol: 'direccion' });

  const { crearApp } = require('../src/app');
  servidor = crearApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  URL_BASE = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  servidor?.close();
  await db.cerrar();
});

// ---------------------------------------------------------------------
// Un "navegador" mínimo que guarda la cookie de sesión
// ---------------------------------------------------------------------

function navegador() {
  let cookie = '';
  async function pedir(ruta, opciones = {}) {
    const r = await fetch(URL_BASE + ruta, {
      redirect: 'manual', ...opciones, headers: { ...(opciones.headers || {}), cookie },
    });
    const nueva = r.headers.get('set-cookie');
    if (nueva) cookie = nueva.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), texto: await r.text() };
  }
  return {
    get: (ruta) => pedir(ruta),
    async csrf(ruta) {
      const { texto } = await pedir(ruta);
      return texto.match(/name="_csrf" value="([^"]+)"/)[1];
    },
    post: (ruta, datos) => pedir(ruta, {
      method: 'POST',
      body: datos instanceof FormData ? datos : new URLSearchParams(datos),
    }),
    async entrar(usuario) {
      const _csrf = await this.csrf('/panel/login');
      return this.post('/panel/login', { _csrf, usuario, contrasena: 'ClaveSegura123' });
    },
  };
}

async function registrar(nav, tipo, campos, foto) {
  const _csrf = await nav.csrf(`/registro/${tipo}`);
  const datos = new FormData();
  for (const [k, v] of Object.entries({ _csrf, canal: 'Web', anonima: 'si', ...campos })) datos.append(k, String(v));
  if (foto) datos.append('foto', new Blob([foto.contenido], { type: foto.tipo }), foto.nombre);
  const r = await nav.post(`/registro/${tipo}`, datos);
  if (r.status !== 302) return { ...r, folio: null };
  const conf = await nav.get('/confirmacion');
  return { ...r, folio: conf.texto.match(/VT-\d{4}-\d{5}/)[0], confirmacion: conf.texto };
}

const fila = async (folio) => (await db.query('SELECT * FROM solicitudes WHERE folio = $1', [folio])).rows[0];

// ---------------------------------------------------------------------
// Pruebas
// ---------------------------------------------------------------------

test('[CP-01] registrar una queja desde el QR, sin iniciar sesión', async () => {
  const nav = navegador();
  const inicio = await nav.get('/?canal=qr');
  assert.match(inicio.texto, /\/registro\/Queja\?canal=qr/);
  const r = await registrar(nav, 'Queja', {
    canal: 'QR', temaId: T.Sanitarios, descripcion: 'El baño del edificio B no tiene agua desde el lunes',
  });
  assert.equal(r.status, 302);
  assert.match(r.folio, /^VT-\d{4}-00001$/);
  assert.match(r.confirmacion, /Recursos Materiales y Servicios/);
  assert.equal((await fila(r.folio)).canal, 'QR');
});

test('[CP-02] una queja anónima no guarda nombre ni correo', async () => {
  const r = await registrar(navegador(), 'Queja', {
    anonima: 'si', nombre: 'Persona Secreta', correo: 'secreto@correo.com',
    temaId: T.Cafeteria ?? T['Cafetería'], descripcion: 'La comida de la cafetería llega fría',
  });
  const s = await fila(r.folio);
  assert.equal(s.anonima, true);
  assert.equal(s.nombre, null);
  assert.equal(s.correo, null);
});

test('rechaza descripción vacía, corta, larga, tema inválido y foto falsa', async () => {
  const nav = navegador();
  for (const campos of [
    { temaId: T.Limpieza, descripcion: '   ' },
    { temaId: T.Limpieza, descripcion: 'Mal' },
    { temaId: T.Limpieza, descripcion: 'x'.repeat(1001) },
    { temaId: 9999, descripcion: 'Descripción válida de prueba' },
    { temaId: T.Limpieza, descripcion: 'Descripción válida', anonima: 'no', correo: 'no-es-correo' },
  ]) {
    const r = await registrar(nav, 'Queja', campos);
    assert.equal(r.status, 400, JSON.stringify(campos).slice(0, 80));
  }
  const falsa = await registrar(nav, 'Queja', { temaId: T.Limpieza, descripcion: 'Adjunto foto del pasillo' },
    { contenido: 'MZ esto no es una imagen', tipo: 'image/png', nombre: 'foto.png' });
  assert.equal(falsa.status, 400);
});

test('acepta una foto PNG real y solo el personal autorizado la ve', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
    '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  const r = await registrar(navegador(), 'Queja', { temaId: T.Sanitarios, descripcion: 'Foto de la fuga en el baño' },
    { contenido: png, tipo: 'image/png', nombre: 'fuga.png' });
  assert.equal(r.status, 302);
  const s = await fila(r.folio);
  assert.match(s.foto, /^[0-9a-f-]{36}\.png$/);
  assert.equal((await navegador().get(`/panel/solicitudes/${s.id}/foto`)).status, 302);   // sin sesión
  const materiales = navegador();
  await materiales.entrar('materiales');
  assert.equal((await materiales.get(`/panel/solicitudes/${s.id}/foto`)).status, 200);
});

test('[CP-03] 1000 registros simultáneos reciben folios distintos', async () => {
  const folios = [];
  for (let lote = 0; lote < 20; lote++) {
    const promesas = [];
    for (let i = 0; i < 50; i++) {
      promesas.push(sol.crearSolicitud({
        tipo: 'Queja', canal: 'Web', temaId: T.Limpieza, anonima: true,
        descripcion: `Prueba de folio ${lote}-${i} en el pasillo`,
      }));
    }
    folios.push(...(await Promise.all(promesas)).map((x) => x.folio));
  }
  assert.equal(new Set(folios).size, 1000);
});

test('[CP-04] consulta por folio válido e inválido, sin datos personales', async () => {
  const nav = navegador();
  const r = await registrar(nav, 'Sugerencia', {
    anonima: 'no', nombre: 'Ana López', correo: 'ana@correo.com',
    temaId: T.Biblioteca, descripcion: 'Ampliar el horario de la biblioteca en exámenes',
  });
  const consulta = await nav.get(`/seguimiento?folio=${r.folio}`);
  assert.match(consulta.texto, /Centro de Información/);
  assert.doesNotMatch(consulta.texto, /Ana López|ana@correo\.com|Ampliar el horario/);
  assert.match((await nav.get('/seguimiento?folio=VT-2026-99999')).texto, /No se encontró/);
  assert.match((await nav.get('/seguimiento?folio=hola')).texto, /formato/);
});

test('[CP-05] de 30 quejas con tema «Otro», al menos 24 llegan al área correcta', async () => {
  const casos = [
    ['El aire acondicionado del salón 5 no enfría', 'Recursos Materiales y Servicios'],
    ['Las bancas del aula 3 están rotas', 'Recursos Materiales y Servicios'],
    ['No hay luz en el pasillo del edificio C', 'Recursos Materiales y Servicios'],
    ['El bebedero de la explanada no sirve', 'Recursos Materiales y Servicios'],
    ['Hay una gotera en el techo del laboratorio de química', 'Recursos Materiales y Servicios'],
    ['La puerta del salón 12 no cierra', 'Recursos Materiales y Servicios'],
    ['El ventilador del aula hace ruido', 'Recursos Materiales y Servicios'],
    ['La constancia de estudios tarda mucho', 'Servicios Escolares'],
    ['No me dejan hacer la reinscripción en línea', 'Servicios Escolares'],
    ['El trámite de titulación es muy lento', 'Servicios Escolares'],
    ['Perdí mi credencial y no me dan reposición', 'Servicios Escolares'],
    ['Mi kardex tiene un error', 'Servicios Escolares'],
    ['El certificado no llega', 'Servicios Escolares'],
    ['El profesor no ha subido las calificaciones', 'División de Estudios Profesionales'],
    ['El examen se cambió sin avisar', 'División de Estudios Profesionales'],
    ['La maestra falta seguido a clase', 'División de Estudios Profesionales'],
    ['La materia no tiene docente asignado', 'División de Estudios Profesionales'],
    ['No hay asesoría para cálculo', 'División de Estudios Profesionales'],
    ['El internet no funciona en la tarde', 'Centro de Cómputo'],
    ['La impresora siempre está sin tinta', 'Centro de Cómputo'],
    ['El wifi se desconecta', 'Centro de Cómputo'],
    ['El proyector del aula audiovisual falla', 'Centro de Cómputo'],
    ['Las computadoras tardan mucho en encender', 'Centro de Cómputo'],
    ['Faltan libros de programación', 'Centro de Información'],
    ['El préstamo de libros es muy corto', 'Centro de Información'],
    ['La biblioteca cierra muy temprano', 'Centro de Información'],
    ['La comida es cara', 'Cafetería'],
    ['El menú casi no cambia', 'Cafetería'],
    ['El precio del refresco subió', 'Cafetería'],
    ['Quisiera que hubiera más eventos culturales', null],
  ];
  let correctas = 0;
  for (const [descripcion, area] of casos) {
    const r = await sol.crearSolicitud({ tipo: 'Queja', canal: 'Web', temaId: T.Otro, anonima: true, descripcion });
    const s = await fila(r.folio);
    if (s.area_id === (area ? A[area] : null)) correctas += 1;
  }
  assert.ok(correctas >= 24, `Solo ${correctas} de 30 correctas`);
  console.log(`      CP-05: ${correctas} de 30 asignadas correctamente`);
});

test('[CP-06] al turnar se calcula la fecha límite y se genera el aviso', async () => {
  const r = await registrar(navegador(), 'Queja', { temaId: T['Trámites escolares'], descripcion: 'La ventanilla abre tarde todos los días' });
  const s = await fila(r.folio);
  assert.equal(s.estado, 'Turnada');
  assert.ok(s.fecha_limite);
  const avisos = await db.query("SELECT * FROM avisos WHERE solicitud_id = $1 AND tipo = 'turno'", [s.id]);
  assert.equal(avisos.rowCount, 1);
  assert.match(avisos.rows[0].cuerpo, new RegExp(s.folio));
});

test('[CP-07][CP-08] recordatorio antes del vencimiento y escalamiento al vencer (reloj simulado)', async () => {
  const r = await sol.crearSolicitud({ tipo: 'Queja', canal: 'Web', temaId: T['Trámites escolares'], anonima: true, descripcion: 'Prueba de plazos con reloj simulado' }, '2030-03-04');
  const s = await fila(r.folio);
  assert.equal(s.fecha_limite, '2030-03-11');   // lunes + 5 hábiles

  await tareas.revisarPlazos('2030-03-08');      // viernes: 1 día hábil antes
  assert.equal((await fila(r.folio)).recordatorio_enviado, true);
  await tareas.revisarPlazos('2030-03-12');      // ya venció
  assert.equal((await fila(r.folio)).escalada, true);

  const tipos = (await db.query('SELECT tipo FROM avisos WHERE solicitud_id = $1 ORDER BY id', [s.id])).rows.map((x) => x.tipo);
  assert.deepEqual(tipos, ['turno', 'recordatorio', 'escalamiento']);
});

test('[CP-09][CP-10] el área responde, el usuario ve la respuesta y califica una sola vez', async () => {
  const usuario = navegador();
  const r = await registrar(usuario, 'Queja', { temaId: T.Sanitarios, descripcion: 'No hay papel en los baños del edificio A' });
  const s = await fila(r.folio);

  const area = navegador();
  await area.entrar('materiales');
  const _csrf = await area.csrf(`/panel/solicitudes/${s.id}`);
  const sinRespuesta = await area.post(`/panel/solicitudes/${s.id}/responder`, { _csrf, estado: 'Atendida', respuesta: '' });
  assert.equal(sinRespuesta.status, 400);
  const ok = await area.post(`/panel/solicitudes/${s.id}/responder`, { _csrf, estado: 'Atendida', respuesta: 'Se surtió papel en todos los baños.' });
  assert.equal(ok.status, 302);

  const consulta = await usuario.get(`/seguimiento?folio=${r.folio}`);
  assert.match(consulta.texto, /Se surtió papel/);
  const historial = await sol.historial(s.id);
  assert.deepEqual(historial.map((h) => h.accion), ['Registrada', 'Turnada', 'Respondida']);

  const csrfUsuario = consulta.texto.match(/name="_csrf" value="([^"]+)"/)[1];
  await usuario.post('/seguimiento/calificar', { _csrf: csrfUsuario, folio: r.folio, calificacion: '4' });
  await usuario.post('/seguimiento/calificar', { _csrf: csrfUsuario, folio: r.folio, calificacion: '1' });
  assert.equal((await fila(r.folio)).calificacion, 4);
});

test('[CP-11] lo que no se clasifica va a la bandeja y la Coordinación lo turna', async () => {
  const r = await registrar(navegador(), 'Sugerencia', { temaId: T.Otro, descripcion: 'Quisiera más torneos deportivos' });
  const s = await fila(r.folio);
  assert.equal(s.estado, 'Sin turnar');

  const coord = navegador();
  await coord.entrar('coord');
  assert.match((await coord.get('/panel/excepciones')).texto, new RegExp(r.folio));
  const _csrf = await coord.csrf(`/panel/solicitudes/${s.id}`);
  await coord.post(`/panel/solicitudes/${s.id}/reasignar`, { _csrf, areaId: String(A['División de Estudios Profesionales']) });
  const despues = await fila(r.folio);
  assert.equal(despues.estado, 'Turnada');
  assert.equal(despues.clasificacion, 'manual');
    assert.doesNotMatch((await coord.get('/panel/excepciones')).texto, new RegExp(`celda-folio">${r.folio}<`));
});

test('[CP-12] un caso de acoso queda urgente y no aparece en listas generales', async () => {
  const r = await registrar(navegador(), 'Queja', { temaId: T['Docentes y clases'], descripcion: 'Un docente comete acoso contra estudiantes' });
  const s = await fila(r.folio);
  assert.equal(s.urgente, true);
  const autoridad = (await db.query('SELECT id FROM areas WHERE es_autoridad')).rows[0].id;
  assert.equal(s.area_id, autoridad);

  const coord = navegador();
  await coord.entrar('coord');
  assert.doesNotMatch((await coord.get(`/panel/solicitudes?folio=${r.folio}`)).texto, new RegExp(`${r.folio}</td>`));
  assert.equal((await coord.get(`/panel/solicitudes/${s.id}`)).status, 404);
  assert.match((await navegador().get(`/seguimiento?folio=${r.folio}`)).texto, /Área correspondiente/);
});

test('[CP-13] los indicadores coinciden con un conteo manual', async () => {
  const coord = navegador();
  await coord.entrar('coord');
  const pagina = await coord.get('/panel/indicadores?desde=2000-01-01&hasta=2100-12-31');
  const manual = (await db.query("SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE tipo = 'Queja')::int AS q FROM solicitudes")).rows[0];
  assert.match(pagina.texto, new RegExp(`>${manual.n}</span>`));
  assert.match(pagina.texto, new RegExp(`\\(${manual.q} quejas`));

  const csv = await coord.get('/panel/reporte.csv?desde=2000-01-01&hasta=2100-12-31');
  const urgentes = (await db.query('SELECT COUNT(*)::int AS n FROM solicitudes WHERE urgente')).rows[0].n;
  assert.equal(csv.texto.trim().split('\r\n').length - 1, manual.n - urgentes);
  assert.doesNotMatch(csv.texto, /ana@correo\.com/);
});

test('[CP-14] cada rol ve solo lo suyo y lo prohibido se rechaza', async () => {
  assert.equal((await navegador().get('/panel')).location, '/panel/login');

  const direccion = navegador();
  await direccion.entrar('direccion');
  assert.equal((await direccion.get('/panel/solicitudes')).status, 403);
  assert.equal((await direccion.get('/panel/indicadores')).status, 200);

  const escolares = navegador();
  await escolares.entrar('escolares');
  const ajena = (await db.query("SELECT id FROM solicitudes WHERE area_id = $1 LIMIT 1", [A['Recursos Materiales y Servicios']])).rows[0].id;
  assert.equal((await escolares.get(`/panel/solicitudes/${ajena}`)).status, 404);
  assert.equal((await escolares.get('/panel/configuracion')).status, 403);

  const malo = navegador();
  const _csrf = await malo.csrf('/panel/login');
  assert.equal((await malo.post('/panel/login', { _csrf, usuario: 'coord', contrasena: 'incorrecta' })).status, 401);
});

test('[CSRF] un formulario sin token válido se rechaza', async () => {
  const nav = navegador();
  await nav.get('/registro/Queja');
  const datos = new FormData();
  datos.append('temaId', String(T.Limpieza));
  datos.append('descripcion', 'Intento sin token CSRF válido');
  const r = await nav.post('/registro/Queja', datos);
  assert.equal(r.status, 403);
  assert.match(r.texto, /formulario expiró/);
});

test('[Persistencia] los datos siguen ahí con una conexión nueva', async () => {
  const antes = (await db.query('SELECT COUNT(*)::int AS n FROM solicitudes')).rows[0].n;
  const cliente = new Client(config.conexion(BASE_PRUEBAS));
  await cliente.connect();
  const despues = (await cliente.query('SELECT COUNT(*)::int AS n FROM solicitudes')).rows[0].n;
  await cliente.end();
  assert.equal(despues, antes);
  assert.ok(despues > 1000);
});
