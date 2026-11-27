/**
 * app.js - Arma la aplicación Express: seguridad, sesiones, vistas y rutas.
 */
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const multer = require('multer');

const config = require('./config');
const { prepararCsrf, ROLES } = require('./seguridad');
const { semaforo } = require('./servicios/fechas');
const { LIMITES } = require('./servicios/validaciones');
const registro = require('./registro');

function crearApp() {
  if (!config.secretoSesion || config.secretoSesion.length < 32) {
    throw new Error('Falta SESSION_SECRET en el archivo .env (mínimo 32 caracteres).');
  }
  fs.mkdirSync(config.carpetaFotos, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  app.set('views', path.join(config.RAIZ, 'views'));

  // --- Encabezados de seguridad (Helmet) ---
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        // Sin HTTPS en tu computadora, no se fuerza la mejora a https.
        upgradeInsecureRequests: config.cookieSegura ? [] : null,
      },
    },
    strictTransportSecurity: config.cookieSegura,
  }));

  app.use(express.static(path.join(config.RAIZ, 'public'), { maxAge: '1h' }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));

  // --- Sesiones (cookie firmada, HttpOnly, expira en 30 min sin uso) ---
  app.use(session({
    name: 'voztec.sid',
    secret: config.secretoSesion,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSegura,
      maxAge: 30 * 60 * 1000,
    },
  }));

  app.use(prepararCsrf);

  // Datos que usan todas las vistas.
  app.use((req, res, next) => {
    res.locals.aviso = req.session.aviso || null;
    delete req.session.aviso;
    res.locals.usuario = req.session.usuario || null;
    res.locals.ROLES = ROLES;
    res.locals.LIMITES = LIMITES;
    res.locals.ruta = req.path;
    res.locals.semaforo = semaforo;
    res.locals.fecha = (v) => (v ? new Date(v).toLocaleString('es-MX', {
      timeZone: config.zonaHoraria, dateStyle: 'short', timeStyle: 'short',
    }) : '—');
    res.locals.dia = (v) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '—');
    next();
  });

  app.use('/', require('./rutas/publicas'));
  app.use('/panel', require('./rutas/panel'));

  // --- 404 ---
  app.use((req, res) => {
    res.status(404).render('error', {
      titulo: 'Página no encontrada', codigo: 404,
      mensaje: 'La dirección que buscas no existe o no tienes permiso para verla.',
    });
  });

  // --- Errores: nunca se muestran detalles internos al usuario ---
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    // Por si el error ocurrió antes de preparar los datos de las vistas.
    res.locals.usuario ??= null;
    res.locals.aviso ??= null;
    res.locals.ruta ??= req.path;
    res.locals.csrfToken ??= '';
    let codigo = error.status || error.statusCode || 500;
    let titulo = 'Ocurrió un error';
    let mensaje = 'Algo salió mal. El problema quedó registrado para su revisión.';

    if (error.codigo === 'csrf') {
      titulo = 'El formulario expiró';
      mensaje = 'Por seguridad el formulario dejó de ser válido. Regresa, recarga la página e inténtalo de nuevo.';
    } else if (error instanceof multer.MulterError) {
      codigo = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      titulo = codigo === 413 ? 'Foto demasiado grande' : 'Archivo no válido';
      mensaje = codigo === 413 ? 'La foto no debe superar 5 MB.' : 'Solo se acepta una foto PNG o JPG.';
    } else if (codigo === 403) {
      titulo = 'Acceso no permitido';
      mensaje = 'Tu rol no tiene permiso para esta sección.';
    } else if (codigo === 429) {
      titulo = 'Demasiadas solicitudes';
      mensaje = 'Hiciste muchas acciones en poco tiempo. Espera un minuto e inténtalo de nuevo.';
    } else if (codigo === 413 || error.type === 'entity.too.large') {
      codigo = 413;
      titulo = 'Datos demasiado grandes';
      mensaje = 'El formulario envió más información de la permitida.';
    } else if (codigo >= 500) {
      const esBd = error.code && /^[0-9A-Z]{5}$/.test(error.code);
      if (esBd || error.code === 'ECONNREFUSED') {
        codigo = 503;
        titulo = 'Servicio no disponible';
        mensaje = 'Ocurrió un problema con la base de datos. Intenta de nuevo en unos minutos.';
      }
      // Se registra la ruta y el tipo de error, nunca los datos enviados.
      registro.error(`${req.method} ${req.path}: ${error.name} ${error.code || ''} ${error.message}`);
    }
    res.status(codigo).render('error', { titulo, codigo, mensaje });
  });

  return app;
}

module.exports = { crearApp };
