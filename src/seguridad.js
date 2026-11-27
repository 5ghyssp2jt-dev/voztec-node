/**
 * seguridad.js - Protecciones del sistema.
 *
 *  - CSRF: cada formulario lleva un token secreto guardado en la sesión.
 *    Una página de otro sitio no lo conoce, así que no puede enviar
 *    formularios haciéndose pasar por el usuario.
 *  - Control de acceso por rol (RF-15, RN-06).
 *  - Límites de peticiones para evitar abuso.
 */
const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');

// ---------------------------------------------------------------------
// CSRF
// ---------------------------------------------------------------------

function tokenCsrf(req) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(32).toString('hex');
  return req.session.csrf;
}

/** Pone csrfToken a disposición de todas las vistas. */
function prepararCsrf(req, res, next) {
  res.locals.csrfToken = tokenCsrf(req);
  next();
}

/** Verifica el token en formularios POST. */
function verificarCsrf(req, res, next) {
  const enviado = req.body && typeof req.body._csrf === 'string' ? req.body._csrf : '';
  const guardado = req.session.csrf || '';
  const valido = enviado.length === guardado.length && guardado.length > 0
    && crypto.timingSafeEqual(Buffer.from(enviado), Buffer.from(guardado));
  if (!valido) {
    const error = new Error('Token CSRF inválido');
    error.status = 403;
    error.codigo = 'csrf';
    return next(error);
  }
  next();
}

// ---------------------------------------------------------------------
// Sesión y roles
// ---------------------------------------------------------------------

const ROLES = {
  coordinacion: 'Coordinación del SGC',
  area: 'Área responsable',
  direccion: 'Dirección',
};

function requiereSesion(req, res, next) {
  if (!req.session.usuario) {
    req.session.aviso = { tipo: 'aviso', texto: 'Inicia sesión para entrar al panel.' };
    return res.redirect('/panel/login');
  }
  next();
}

/** Permite el paso solo a los roles indicados. */
function soloRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.session.usuario.rol)) {
      const error = new Error('Acceso no permitido para este rol');
      error.status = 403;
      return next(error);
    }
    next();
  };
}

// ---------------------------------------------------------------------
// Límites de peticiones
// ---------------------------------------------------------------------

function limite(maximo, minutos = 1) {
  return rateLimit({
    windowMs: minutos * 60 * 1000,
    limit: maximo,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => process.env.VOZTEC_SIN_LIMITES === '1',   // solo para pruebas automáticas
    handler: (req, res, next) => {
      const error = new Error('Demasiadas peticiones');
      error.status = 429;
      next(error);
    },
  });
}

module.exports = { prepararCsrf, verificarCsrf, requiereSesion, soloRoles, limite, ROLES };
