/**
 * validaciones.js - Revisión de datos en el servidor (no solo en HTML).
 */

const LIMITES = {
  nombre: 100,
  correo: 120,
  descripcionMin: 10,
  descripcionMax: 1000,   // RF-01
  respuestaMin: 10,
  respuestaMax: 2000,
};

const PATRON_CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const PATRON_FOLIO = /^VT-\d{4}-\d{5}$/;

// Primeros bytes ("firma") de las imágenes permitidas (RNF-05).
const FIRMAS = {
  'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': Buffer.from([0xff, 0xd8, 0xff]),
};

/** Quita espacios sobrantes y caracteres de control invisibles. */
function limpiar(texto) {
  return String(texto ?? '')
    .replace(/\r\n/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
}

/**
 * Valida el formulario público. Devuelve {campo: mensaje}.
 * @param {object} d {tipo, temaId, descripcion, anonima, nombre, correo}
 * @param {number[]} temasValidos
 */
function validarRegistro(d, temasValidos) {
  const errores = {};

  if (!['Queja', 'Sugerencia'].includes(d.tipo)) {
    errores.tipo = 'Elige si es una queja o una sugerencia.';
  }
  if (!temasValidos.includes(d.temaId)) {
    errores.temaId = 'Elige el tema de tu solicitud.';
  }

  if (!d.descripcion) {
    errores.descripcion = 'La descripción es obligatoria.';
  } else if (d.descripcion.length < LIMITES.descripcionMin) {
    errores.descripcion = `La descripción debe tener al menos ${LIMITES.descripcionMin} caracteres.`;
  } else if (d.descripcion.length > LIMITES.descripcionMax) {
    errores.descripcion = `La descripción no puede superar ${LIMITES.descripcionMax} caracteres.`;
  } else if (!/\p{L}/u.test(d.descripcion)) {
    errores.descripcion = 'La descripción debe contener texto.';
  }

  if (!d.anonima) {
    if (d.nombre.length > LIMITES.nombre) {
      errores.nombre = `El nombre no puede superar ${LIMITES.nombre} caracteres.`;
    }
    if (d.correo && (d.correo.length > LIMITES.correo || !PATRON_CORREO.test(d.correo))) {
      errores.correo = 'Escribe un correo válido, por ejemplo: nombre@correo.com';
    }
  }
  return errores;
}

/** Revisa que la foto sea de verdad PNG o JPG (no solo por su nombre). */
function validarFoto(archivo) {
  if (!archivo) return { ok: true, extension: null };
  const firma = FIRMAS[archivo.mimetype];
  if (!firma || !archivo.buffer.subarray(0, firma.length).equals(firma)) {
    return { ok: false, error: 'La foto debe ser una imagen PNG o JPG.' };
  }
  return { ok: true, extension: archivo.mimetype === 'image/png' ? 'png' : 'jpg' };
}

function validarRespuesta(respuesta, estado) {
  const errores = {};
  if (!['En proceso', 'Atendida'].includes(estado)) {
    errores.estado = 'Elige un estado válido.';
  }
  if (respuesta.length > LIMITES.respuestaMax) {
    errores.respuesta = `La respuesta no puede superar ${LIMITES.respuestaMax} caracteres.`;
  } else if (estado === 'Atendida' && respuesta.length < LIMITES.respuestaMin) {
    errores.respuesta = 'Para marcarla como Atendida escribe la respuesta (mínimo 10 caracteres).';
  }
  return errores;
}

module.exports = { LIMITES, PATRON_FOLIO, limpiar, validarRegistro, validarFoto, validarRespuesta };
