/**
 * registro.js - Guarda eventos y errores en logs/voztec.log.
 * No se registran datos personales ni contraseñas.
 */
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

fs.mkdirSync(config.carpetaLogs, { recursive: true });
const ARCHIVO = path.join(config.carpetaLogs, 'voztec.log');

function escribir(nivel, mensaje) {
  const linea = `${new Date().toISOString()} [${nivel}] ${mensaje}\n`;
  fs.appendFile(ARCHIVO, linea, () => {});
  if (nivel === 'ERROR') console.error(linea.trim());
}

module.exports = {
  info: (m) => escribir('INFO', m),
  error: (m) => escribir('ERROR', m),
};
