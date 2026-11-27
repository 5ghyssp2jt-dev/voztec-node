/**
 * usuarios.js - Personal del panel y sus contraseñas (bcrypt).
 */
const bcrypt = require('bcryptjs');
const db = require('../db');

const COSTO_BCRYPT = 12;
// Hash falso: así el login tarda lo mismo exista o no el usuario.
const HASH_FALSO = bcrypt.hashSync('voztec-usuario-inexistente', COSTO_BCRYPT);

async function autenticar(usuario, contrasena) {
  const { rows } = await db.query(
    `SELECT u.id, u.usuario, u.nombre, u.rol, u.area_id, u.password_hash, a.nombre AS area
     FROM usuarios u LEFT JOIN areas a ON a.id = u.area_id
     WHERE u.usuario = $1 AND u.activo`,
    [usuario],
  );
  const encontrado = rows[0];
  const correcta = await bcrypt.compare(contrasena, encontrado ? encontrado.password_hash : HASH_FALSO);
  if (!encontrado || !correcta) return null;

  await db.query('UPDATE usuarios SET ultimo_acceso = NOW() WHERE id = $1', [encontrado.id]);
  delete encontrado.password_hash;
  return encontrado;
}

async function guardarUsuario({ usuario, nombre, contrasena, rol, areaId }) {
  const hash = await bcrypt.hash(contrasena, COSTO_BCRYPT);
  const { rows } = await db.query(
    `INSERT INTO usuarios (usuario, nombre, password_hash, rol, area_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (usuario) DO UPDATE
       SET nombre = EXCLUDED.nombre, password_hash = EXCLUDED.password_hash,
           rol = EXCLUDED.rol, area_id = EXCLUDED.area_id, activo = TRUE
     RETURNING (xmax = 0) AS nuevo`,
    [usuario, nombre, hash, rol, rol === 'area' ? areaId : null],
  );
  return rows[0].nuevo;
}

module.exports = { autenticar, guardarUsuario };
