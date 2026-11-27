/**
 * clasificador.js - Decide a qué área se turna cada queja (RF-05, RF-12).
 *
 * NO es inteligencia artificial: son reglas.
 *  1. Si la descripción tiene palabras de acoso o riesgo -> urgente,
 *     se turna a la autoridad de casos delicados (RF-12, RN-04).
 *  2. Si el usuario eligió un tema con área -> esa área.
 *  3. Si eligió "Otro" -> se cuentan palabras clave por área.
 *     Gana el área con más coincidencias. Si nadie coincide o hay
 *     empate, queda "sin clasificar" para la Coordinación (RN-05).
 */

/** Minúsculas y sin acentos: "Baño" -> "bano". */
function normalizar(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function escaparRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** ¿Aparece la palabra completa (o su plural) en el texto? */
function contiene(texto, palabra) {
  const p = normalizar(palabra).trim();
  if (!p) return false;
  // (?<![a-z0-9]) y (?![a-z0-9]) = límites de palabra que aceptan la ñ normalizada
  const patron = new RegExp(`(?<![a-z0-9])${escaparRegex(p)}(?:s|es)?(?![a-z0-9])`);
  return patron.test(texto);
}

function contarCoincidencias(descripcion, areas) {
  const texto = normalizar(descripcion);
  return areas.map((area) => ({
    areaId: area.id,
    coincidencias: (area.palabras_clave || []).filter((p) => contiene(texto, p)).length,
  }));
}

function esUrgente(descripcion, palabrasUrgentes) {
  const texto = normalizar(descripcion);
  return palabrasUrgentes.some((p) => contiene(texto, p));
}

/**
 * @param {object} datos
 * @param {string} datos.descripcion
 * @param {number|null} datos.temaAreaId  área del tema elegido (null = "Otro")
 * @param {Array} datos.areas             [{id, palabras_clave, es_autoridad}]
 * @param {string[]} datos.palabrasUrgentes
 * @returns {{areaId: number|null, urgente: boolean, metodo: string}}
 */
function clasificar({ descripcion, temaAreaId, areas, palabrasUrgentes }) {
  if (esUrgente(descripcion, palabrasUrgentes)) {
    const autoridad = areas.find((a) => a.es_autoridad);
    return { areaId: autoridad ? autoridad.id : null, urgente: true, metodo: 'urgente' };
  }

  if (temaAreaId) {
    return { areaId: temaAreaId, urgente: false, metodo: 'tema' };
  }

  const normales = areas.filter((a) => !a.es_autoridad);
  const conteo = contarCoincidencias(descripcion, normales);
  const maximo = Math.max(0, ...conteo.map((c) => c.coincidencias));
  const ganadoras = conteo.filter((c) => c.coincidencias === maximo);

  if (maximo === 0 || ganadoras.length > 1) {
    return { areaId: null, urgente: false, metodo: 'sin clasificar' };
  }
  return { areaId: ganadoras[0].areaId, urgente: false, metodo: 'palabras' };
}

module.exports = { normalizar, contiene, contarCoincidencias, esUrgente, clasificar };
