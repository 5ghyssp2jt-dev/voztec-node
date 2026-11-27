/**
 * config.js - Lee el archivo .env y reúne toda la configuración.
 * Así las contraseñas y llaves NUNCA quedan escritas en el código.
 */
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const RAIZ = path.join(__dirname, '..');

function bool(nombre, porDefecto = false) {
  const v = process.env[nombre];
  if (v === undefined) return porDefecto;
  return ['1', 'true', 'si', 'sí', 'yes'].includes(v.trim().toLowerCase());
}

/** Datos de conexión: DATABASE_URL o variables sueltas DB_*. */
function conexion(nombreBase) {
  if (process.env.DATABASE_URL && !nombreBase) {
    return { connectionString: process.env.DATABASE_URL };
  }
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database: nombreBase || process.env.DB_NAME || 'voztec_node',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  };
}

module.exports = {
  RAIZ,
  conexion,
  puerto: Number(process.env.PUERTO || 3000),
  // 0.0.0.0 permite que un celular de la misma red WiFi entre (para el QR).
  host: process.env.HOST || '127.0.0.1',
  // Dirección que se pone dentro del código QR.
  urlPublica: process.env.URL_PUBLICA || `http://localhost:${process.env.PUERTO || 3000}`,
  secretoSesion: process.env.SESSION_SECRET,
  cookieSegura: bool('COOKIE_SEGURA', false),     // true solo con HTTPS
  zonaHoraria: process.env.ZONA_HORARIA || 'America/Mexico_City',
  carpetaFotos: path.join(RAIZ, 'uploads'),        // fuera de "public": no es pública
  carpetaLogs: path.join(RAIZ, 'logs'),
  tamanoMaxFoto: 5 * 1024 * 1024,                  // 5 MB (RNF-05)
  minutosTareas: Number(process.env.MINUTOS_TAREAS || 10),
  smtp: process.env.SMTP_HOST
    ? {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: bool('SMTP_SECURE', false),
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
      }
    : null,
};
