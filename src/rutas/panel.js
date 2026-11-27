/**
 * rutas/panel.js - Panel del personal (requiere iniciar sesión).
 *
 *  Rol "area":          sus solicitudes, responderlas
 *  Rol "coordinacion":  todo (menos casos delicados), bandeja de excepciones,
 *                       reasignar, avisos, configuración, indicadores
 *  Rol "direccion":     solo indicadores y reporte (RN-06)
 */
const path = require('node:path');
const express = require('express');

const config = require('../config');
const db = require('../db');
const sol = require('../servicios/solicitudes');
const ind = require('../servicios/indicadores');
const { listarAvisos } = require('../servicios/avisos');
const { autenticar } = require('../servicios/usuarios');
const { hoyMexico, semaforo } = require('../servicios/fechas');
const { limpiar, validarRespuesta } = require('../servicios/validaciones');
const { verificarCsrf, requiereSesion, soloRoles, limite } = require('../seguridad');

const router = express.Router();
const formulario = express.urlencoded({ extended: false, limit: '20kb' });
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function aviso(req, tipo, texto) {
  req.session.aviso = { tipo, texto };
}

// ---------------------------------------------------------------------
// Inicio de sesión
// ---------------------------------------------------------------------

router.get('/login', (req, res) => {
  if (req.session.usuario) return res.redirect('/panel');
  res.render('panel/login', { titulo: 'Acceso del personal', usuarioEscrito: '' });
});

router.post('/login', limite(5), formulario, verificarCsrf, async (req, res, next) => {
  const usuario = limpiar(req.body.usuario).toLowerCase().slice(0, 50);
  const contrasena = String(req.body.contrasena || '').slice(0, 200);
  const encontrado = usuario ? await autenticar(usuario, contrasena) : null;

  if (!encontrado) {
    res.locals.aviso = { tipo: 'error', texto: 'Usuario o contraseña incorrectos.' };
    return res.status(401).render('panel/login', { titulo: 'Acceso del personal', usuarioEscrito: usuario });
  }
  // Nueva sesión al entrar: evita la "fijación de sesión".
  req.session.regenerate((error) => {
    if (error) return next(error);
    req.session.usuario = encontrado;
    res.redirect('/panel');
  });
});

router.post('/logout', formulario, verificarCsrf, (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('voztec.sid');
    res.redirect('/panel/login');
  });
});

// Todo lo de abajo exige sesión.
router.use(requiereSesion);
router.use((req, res, next) => {
  res.locals.usuario = req.session.usuario;
  res.set('Cache-Control', 'no-store');   // tras cerrar sesión, "Atrás" no muestra datos
  next();
});

// ---------------------------------------------------------------------
// Inicio del panel
// ---------------------------------------------------------------------

router.get('/', async (req, res) => {
  const u = req.session.usuario;
  if (u.rol === 'direccion') return res.redirect('/panel/indicadores');

  const hoy = hoyMexico();
  const cfg = await sol.obtenerConfiguracion();
  const abiertas = await sol.listarAbiertas(u);
  const resumen = { verde: 0, amarillo: 0, rojo: 0 };
  for (const f of abiertas) {
    const color = semaforo(f.fecha_limite, f.estado, hoy, cfg.diasRecordatorio);
    if (resumen[color] !== undefined) resumen[color] += 1;
  }
  const excepciones = u.rol === 'coordinacion' ? await sol.excepciones(hoy) : [];

  res.render('panel/inicio', {
    titulo: 'Panel', abiertas: abiertas.slice(0, 8), resumen,
    excepciones: excepciones.length, hoy, diasRecordatorio: cfg.diasRecordatorio,
  });
});

// ---------------------------------------------------------------------
// Solicitudes (RF-09, RF-16)
// ---------------------------------------------------------------------

function filtrosDe(query) {
  const entero = (v) => (/^\d+$/.test(v || '') ? Number(v) : undefined);
  return {
    folio: limpiar(query.folio).toUpperCase().slice(0, 20),
    tipo: query.tipo || '',
    estado: query.estado || '',
    areaId: entero(query.area),
    temaId: entero(query.tema),
    vencidas: query.vencidas === '1',
    pagina: entero(query.pagina) || 1,
  };
}

router.get('/solicitudes', soloRoles('area', 'coordinacion'), async (req, res) => {
  const hoy = hoyMexico();
  const filtros = filtrosDe(req.query);
  const resultado = await sol.listarSolicitudes(req.session.usuario, filtros, hoy);
  const cfg = await sol.obtenerConfiguracion();
  // Parámetros actuales para armar los enlaces de paginación.
  const consulta = new URLSearchParams(
    Object.entries(req.query).filter(([k, v]) => k !== 'pagina' && typeof v === 'string' && v),
  ).toString();
  res.render('panel/solicitudes', {
    titulo: 'Solicitudes', ...resultado, filtros, consulta, hoy,
    diasRecordatorio: cfg.diasRecordatorio,
    areas: await sol.listarAreas(), temas: await sol.listarTemas(), estados: sol.ESTADOS,
  });
});

async function mostrarDetalle(req, res, next, extra = {}) {
  const id = Number(req.params.id);
  const s = Number.isInteger(id) ? await sol.obtenerSolicitud(id, req.session.usuario) : null;
  if (!s) return next();   // 404: no existe o no le corresponde (no se revela cuál)
  const cfg = await sol.obtenerConfiguracion();
  res.status(extra.errores && Object.keys(extra.errores).length ? 400 : 200).render('panel/detalle', {
    titulo: `Solicitud ${s.folio}`, s, hoy: hoyMexico(), diasRecordatorio: cfg.diasRecordatorio,
    historial: await sol.historial(id),
    areas: (await sol.listarAreas()).filter((a) => !a.es_autoridad),
    errores: {}, formulario: { estado: s.estado === 'Atendida' ? 'Atendida' : 'En proceso', respuesta: s.respuesta || '' },
    ...extra,
  });
}

router.get('/solicitudes/:id', soloRoles('area', 'coordinacion'), (req, res, next) => mostrarDetalle(req, res, next));

router.post('/solicitudes/:id/responder', soloRoles('area', 'coordinacion'), formulario, verificarCsrf,
  async (req, res, next) => {
    const id = Number(req.params.id);
    const s = Number.isInteger(id) ? await sol.obtenerSolicitud(id, req.session.usuario) : null;
    if (!s) return next();

    const datos = { estado: req.body.estado, respuesta: limpiar(req.body.respuesta) };
    const errores = validarRespuesta(datos.respuesta, datos.estado);
    if (s.estado === 'Sin turnar') errores.estado = 'Primero turna la solicitud a un área.';
    if (Object.keys(errores).length) return mostrarDetalle(req, res, next, { errores, formulario: datos });

    await sol.responder(id, req.session.usuario, datos);
    aviso(req, 'exito', `Solicitud ${s.folio} actualizada correctamente.`);
    res.redirect(`/panel/solicitudes/${id}`);
  });

router.post('/solicitudes/:id/reasignar', soloRoles('coordinacion'), formulario, verificarCsrf,
  async (req, res, next) => {
    const id = Number(req.params.id);
    const areaId = Number(req.body.areaId);
    const r = Number.isInteger(id) && Number.isInteger(areaId)
      ? await sol.reasignar(id, req.session.usuario, areaId) : null;
    if (!r) return next();
    aviso(req, 'exito', `Solicitud ${r.folio} turnada. Nueva fecha límite: ${r.fecha_limite}.`);
    res.redirect(`/panel/solicitudes/${id}`);
  });

router.get('/solicitudes/:id/foto', soloRoles('area', 'coordinacion'), async (req, res, next) => {
  const id = Number(req.params.id);
  const s = Number.isInteger(id) ? await sol.obtenerSolicitud(id, req.session.usuario) : null;
  if (!s || !s.foto || !/^[\w-]+\.(png|jpg)$/.test(s.foto)) return next();
  res.sendFile(path.join(config.carpetaFotos, s.foto), {
    headers: { 'Content-Disposition': `inline; filename="${s.folio}.${s.foto.split('.').pop()}"` },
  });
});

// ---------------------------------------------------------------------
// Coordinación: excepciones, avisos y configuración (RF-11, RNF-08)
// ---------------------------------------------------------------------

router.get('/excepciones', soloRoles('coordinacion'), async (req, res) => {
  res.render('panel/excepciones', {
    titulo: 'Bandeja de excepciones', filas: await sol.excepciones(hoyMexico()),
  });
});

router.get('/avisos', soloRoles('coordinacion'), async (req, res) => {
  res.render('panel/avisos', {
    titulo: 'Avisos por correo', avisos: await listarAvisos(), smtp: Boolean(config.smtp),
  });
});

router.get('/configuracion', soloRoles('coordinacion'), async (req, res) => {
  res.render('panel/configuracion', {
    titulo: 'Configuración', areas: await sol.listarAreas({ soloActivas: false }),
    cfg: await sol.obtenerConfiguracion(), errores: {},
  });
});

router.post('/configuracion/areas/:id', soloRoles('coordinacion'), formulario, verificarCsrf,
  async (req, res, next) => {
    const id = Number(req.params.id);
    const correo = limpiar(req.body.correo).toLowerCase();
    const plazo = Number.parseInt(req.body.plazo, 10);
    const palabras = limpiar(req.body.palabras).split(',')
      .map((p) => p.trim().toLowerCase()).filter(Boolean).slice(0, 60);

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(correo) || correo.length > 120
        || !(plazo >= 1 && plazo <= 30) || palabras.some((p) => p.length > 40)) {
      aviso(req, 'error', 'Revisa los datos: correo válido, plazo de 1 a 30 días y palabras de máximo 40 letras.');
      return res.redirect('/panel/configuracion');
    }
    const { rowCount } = await db.query(
      'UPDATE areas SET correo = $2, plazo_dias = $3, palabras_clave = $4 WHERE id = $1',
      [id, correo, plazo, palabras],
    );
    if (!rowCount) return next();
    aviso(req, 'exito', 'Área actualizada. Los nuevos plazos aplican a las solicitudes que se turnen desde ahora.');
    res.redirect('/panel/configuracion');
  });

router.post('/configuracion/general', soloRoles('coordinacion'), formulario, verificarCsrf, async (req, res) => {
  const correo = limpiar(req.body.correo_coordinacion).toLowerCase();
  const urgentes = limpiar(req.body.palabras_urgentes).split(',')
    .map((p) => p.trim().toLowerCase()).filter(Boolean).join(',');
  const dias = Number.parseInt(req.body.dias_recordatorio, 10);

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(correo) || !(dias >= 0 && dias <= 5) || urgentes.length > 2000) {
    aviso(req, 'error', 'Revisa los datos: correo válido y días de recordatorio entre 0 y 5.');
    return res.redirect('/panel/configuracion');
  }
  await db.transaccion(async (c) => {
    for (const [clave, valor] of [['correo_coordinacion', correo],
      ['palabras_urgentes', urgentes], ['dias_recordatorio', String(dias)]]) {
      await c.query(
        `INSERT INTO configuracion (clave, valor) VALUES ($1, $2)
         ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`, [clave, valor],
      );
    }
  });
  aviso(req, 'exito', 'Configuración guardada.');
  res.redirect('/panel/configuracion');
});

// ---------------------------------------------------------------------
// Indicadores y reporte (RF-13, RF-14)
// ---------------------------------------------------------------------

function periodoDe(query) {
  const hoy = hoyMexico();
  const semestre = ind.semestreDe(hoy);
  let desde = FECHA.test(query.desde || '') ? query.desde : semestre.desde;
  let hasta = FECHA.test(query.hasta || '') ? query.hasta : semestre.hasta;
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  return { desde, hasta, hoy };
}

router.get('/indicadores', soloRoles('coordinacion', 'direccion'), async (req, res) => {
  const p = periodoDe(req.query);
  res.render('panel/indicadores', {
    titulo: 'Indicadores', ...p, datos: await ind.calcular(p.desde, p.hasta, p.hoy),
  });
});

router.get('/reporte', soloRoles('coordinacion', 'direccion'), async (req, res) => {
  const p = periodoDe(req.query);
  res.render('panel/reporte', {
    titulo: 'Reporte del periodo', ...p,
    datos: await ind.calcular(p.desde, p.hasta, p.hoy),
    lista: await ind.listaReporte(p.desde, p.hasta),
  });
});

router.get('/reporte.csv', soloRoles('coordinacion', 'direccion'), async (req, res) => {
  const p = periodoDe(req.query);
  const lista = await ind.listaReporte(p.desde, p.hasta);
  const csv = ind.aCsv([
    { titulo: 'Folio', campo: 'folio' }, { titulo: 'Fecha', campo: 'fecha' },
    { titulo: 'Tipo', campo: 'tipo' }, { titulo: 'Tema', campo: 'tema' },
    { titulo: 'Área', campo: 'area' }, { titulo: 'Estado', campo: 'estado' },
    { titulo: 'Fecha límite', campo: 'fecha_limite' }, { titulo: 'Fecha de respuesta', campo: 'fecha_respuesta' },
    { titulo: 'Calificación', campo: 'calificacion' },
  ], lista);
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="voztec_${p.desde}_${p.hasta}.csv"`,
  });
  res.send(csv);
});

module.exports = router;
