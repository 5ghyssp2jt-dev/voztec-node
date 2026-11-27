/**
 * rutas/publicas.js - Páginas que cualquiera puede usar (sin iniciar sesión).
 *
 *   GET  /                      Inicio
 *   GET  /registro/:tipo        Formulario (Queja o Sugerencia). ?canal=qr si viene del QR
 *   POST /registro/:tipo        Guarda la solicitud
 *   GET  /confirmacion          Folio generado
 *   GET  /seguimiento           Consulta por folio
 *   POST /seguimiento/calificar Calificación de 1 a 5
 *   GET  /qr                    Cartel con el código QR para imprimir
 */
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');

const config = require('../config');
const sol = require('../servicios/solicitudes');
const { limpiar, validarRegistro, validarFoto, PATRON_FOLIO } = require('../servicios/validaciones');
const { verificarCsrf, limite } = require('../seguridad');

const router = express.Router();

// La foto se recibe en memoria para revisarla ANTES de guardarla.
const subir = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.tamanoMaxFoto, files: 1, fields: 10 },
});

const TIPOS = ['Queja', 'Sugerencia'];

router.get('/', (req, res) => {
  // Si llegó escaneando el QR, el formulario lo registra como canal "QR".
  res.render('inicio', { titulo: 'Inicio', sufijo: req.query.canal === 'qr' ? '?canal=qr' : '' });
});

router.get('/registro/:tipo', async (req, res, next) => {
  if (!TIPOS.includes(req.params.tipo)) return next();
  res.render('registro', {
    titulo: req.params.tipo === 'Queja' ? 'Registrar una queja' : 'Enviar una sugerencia',
    tipo: req.params.tipo,
    canal: req.query.canal === 'qr' ? 'QR' : 'Web',
    temas: await sol.listarTemas(),
    datos: { anonima: true, nombre: '', correo: '', descripcion: '', temaId: null },
    errores: {},
  });
});

router.post(
  '/registro/:tipo',
  limite(10),
  subir.single('foto'),
  verificarCsrf,
  async (req, res, next) => {
    if (!TIPOS.includes(req.params.tipo)) return next();
    const temas = await sol.listarTemas();

    const datos = {
      tipo: req.params.tipo,
      canal: req.body.canal === 'QR' ? 'QR' : 'Web',
      temaId: Number.parseInt(req.body.temaId, 10),
      descripcion: limpiar(req.body.descripcion),
      anonima: req.body.anonima === 'si',
      nombre: limpiar(req.body.nombre),
      correo: limpiar(req.body.correo).toLowerCase(),
    };
    // Sin nombre ni correo, se trata como anónima.
    if (!datos.nombre && !datos.correo) datos.anonima = true;

    const errores = validarRegistro(datos, temas.map((t) => t.id));
    const foto = validarFoto(req.file);
    if (!foto.ok) errores.foto = foto.error;

    if (Object.keys(errores).length) {
      return res.status(400).render('registro', {
        titulo: datos.tipo === 'Queja' ? 'Registrar una queja' : 'Enviar una sugerencia',
        tipo: datos.tipo, canal: datos.canal, temas, datos, errores,
      });
    }

    // Nombre aleatorio para la foto: nunca se usa el nombre original.
    let rutaFoto = null;
    if (foto.extension) {
      datos.foto = `${crypto.randomUUID()}.${foto.extension}`;
      rutaFoto = path.join(config.carpetaFotos, datos.foto);
      await fs.writeFile(rutaFoto, req.file.buffer);
    }

    let resultado;
    try {
      resultado = await sol.crearSolicitud(datos);
    } catch (error) {
      if (rutaFoto) await fs.rm(rutaFoto, { force: true });
      throw error;
    }

    // Patrón PRG: se redirige para que al recargar no se registre dos veces.
    req.session.ultimoRegistro = resultado;
    res.redirect('/confirmacion');
  },
);

router.get('/confirmacion', (req, res) => {
  const registro = req.session.ultimoRegistro;
  if (!registro) return res.redirect('/');
  res.render('confirmacion', { titulo: 'Solicitud registrada', registro });
});

router.get('/seguimiento', limite(30), async (req, res) => {
  const folio = limpiar(req.query.folio).toUpperCase().slice(0, 20);
  let solicitud = null;
  let error = null;

  if (folio) {
    if (!PATRON_FOLIO.test(folio)) {
      error = 'El folio debe tener el formato VT-2026-00001.';
    } else {
      solicitud = await sol.consultaPublica(folio);
      if (!solicitud) error = `No se encontró ninguna solicitud con el folio ${folio}.`;
    }
  }
  res.render('seguimiento', { titulo: 'Consultar seguimiento', folio, solicitud, error });
});

router.post('/seguimiento/calificar', limite(10), express.urlencoded({ extended: false }),
  verificarCsrf, async (req, res) => {
    const folio = limpiar(req.body.folio).toUpperCase();
    const valor = Number.parseInt(req.body.calificacion, 10);
    const valido = PATRON_FOLIO.test(folio) && valor >= 1 && valor <= 5;
    const guardada = valido && await sol.calificar(folio, valor);
    req.session.aviso = guardada
      ? { tipo: 'exito', texto: '¡Gracias! Tu calificación quedó registrada.' }
      : { tipo: 'error', texto: 'No fue posible registrar la calificación (solo se califica una vez y cuando ya fue atendida).' };
    res.redirect(`/seguimiento?folio=${encodeURIComponent(folio)}`);
  });

router.get('/qr', async (req, res) => {
  const url = `${config.urlPublica.replace(/\/$/, '')}/?canal=qr`;
  const svg = await QRCode.toString(url, {
    type: 'svg', errorCorrectionLevel: 'M', margin: 1,
    color: { dark: '#153B50', light: '#FFFFFF' },
  });
  res.render('qr', { titulo: 'Código QR', svg, url });
});

module.exports = router;
