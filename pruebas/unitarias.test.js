/**
 * Pruebas unitarias (no necesitan base de datos):  npm test
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { clasificar, contiene, normalizar } = require('../src/servicios/clasificador');
const { sumarDiasHabiles, diasHabilesEntre, semaforo } = require('../src/servicios/fechas');
const { validarRegistro, validarFoto, validarRespuesta, limpiar, PATRON_FOLIO } = require('../src/servicios/validaciones');
const { aCsv, semestreDe } = require('../src/servicios/indicadores');

const AREAS = [
  { id: 1, palabras_clave: ['inscripcion', 'constancia', 'tramite'], es_autoridad: false },
  { id: 2, palabras_clave: ['maestro', 'clase', 'calificacion'], es_autoridad: false },
  { id: 3, palabras_clave: ['bano', 'salon', 'aire acondicionado', 'luz'], es_autoridad: false },
  { id: 5, palabras_clave: ['internet', 'computadora'], es_autoridad: false },
  { id: 9, palabras_clave: [], es_autoridad: true },
];
const URGENTES = ['acoso', 'violencia', 'amenaza'];

test('[RF-05] el tema elegido decide el área', () => {
  const r = clasificar({ descripcion: 'La comida está fría', temaAreaId: 6, areas: AREAS, palabrasUrgentes: URGENTES });
  assert.deepEqual(r, { areaId: 6, urgente: false, metodo: 'tema' });
});

test('[RF-05] con tema "Otro" clasifica por palabras clave (acentos y plurales)', () => {
  const r = clasificar({ descripcion: 'Los baños y los salones del edificio C no tienen luz', temaAreaId: null, areas: AREAS, palabrasUrgentes: URGENTES });
  assert.equal(r.areaId, 3);
  assert.equal(r.metodo, 'palabras');
});

test('[RN-05] sin coincidencias o con empate queda sin clasificar', () => {
  const sin = clasificar({ descripcion: 'Quisiera más eventos culturales', temaAreaId: null, areas: AREAS, palabrasUrgentes: URGENTES });
  assert.equal(sin.areaId, null);
  const empate = clasificar({ descripcion: 'El maestro dice que no hay internet', temaAreaId: null, areas: AREAS, palabrasUrgentes: URGENTES });
  assert.equal(empate.metodo, 'sin clasificar');
});

test('[RF-12] palabras de acoso o riesgo la vuelven urgente aunque haya tema', () => {
  const r = clasificar({ descripcion: 'Un compañero me hace acoso en el salón', temaAreaId: 3, areas: AREAS, palabrasUrgentes: URGENTES });
  assert.deepEqual(r, { areaId: 9, urgente: true, metodo: 'urgente' });
});

test('las palabras clave no coinciden dentro de otras palabras', () => {
  assert.equal(contiene(normalizar('Se ve luminoso'), 'luz'), false);
  assert.equal(contiene(normalizar('No hay luz'), 'luz'), true);
  assert.equal(contiene(normalizar('Las clases'), 'clase'), true);
});

test('[RF-06] suma días hábiles saltando fin de semana', () => {
  assert.equal(sumarDiasHabiles('2026-11-26', 5), '2026-12-03'); // jueves + 5 hábiles = jueves siguiente
  assert.equal(sumarDiasHabiles('2026-11-27', 1), '2026-11-30'); // viernes + 1 = lunes
  assert.equal(sumarDiasHabiles('2026-11-28', 1), '2026-11-30'); // sábado + 1 = lunes
});

test('[RF-08] días hábiles entre fechas y semáforo', () => {
  assert.equal(diasHabilesEntre('2026-12-02', '2026-12-03'), 1);
  assert.equal(diasHabilesEntre('2026-12-03', '2026-12-03'), 0);
  assert.equal(diasHabilesEntre('2026-12-04', '2026-12-03'), -1);
  assert.equal(diasHabilesEntre('2026-11-27', '2026-11-30'), 1); // viernes -> lunes
  assert.equal(semaforo('2026-12-03', 'Turnada', '2026-11-26', 1), 'verde');
  assert.equal(semaforo('2026-12-03', 'Turnada', '2026-12-02', 1), 'amarillo');
  assert.equal(semaforo('2026-12-03', 'En proceso', '2026-12-04', 1), 'rojo');
  assert.equal(semaforo('2026-12-03', 'Atendida', '2026-12-04', 1), 'ninguno');
});

test('[RF-01] valida descripción, tema, tipo y correo', () => {
  const base = { tipo: 'Queja', temaId: 1, descripcion: 'Descripción válida', anonima: true, nombre: '', correo: '' };
  assert.deepEqual(validarRegistro(base, [1, 2]), {});
  assert.ok(validarRegistro({ ...base, descripcion: '' }, [1]).descripcion);
  assert.ok(validarRegistro({ ...base, descripcion: 'corta' }, [1]).descripcion);
  assert.ok(validarRegistro({ ...base, descripcion: 'x'.repeat(1001) }, [1]).descripcion);
  assert.ok(validarRegistro({ ...base, descripcion: '1234567890' }, [1]).descripcion);
  assert.ok(validarRegistro({ ...base, temaId: 99 }, [1]).temaId);
  assert.ok(validarRegistro({ ...base, tipo: 'Otro' }, [1]).tipo);
  assert.ok(validarRegistro({ ...base, anonima: false, correo: 'no-es-correo' }, [1]).correo);
  // Si es anónima, un correo mal escrito se ignora (no se guarda).
  assert.deepEqual(validarRegistro({ ...base, correo: 'no-es-correo' }, [1]), {});
});

test('[RNF-05] la foto se valida por su contenido real', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  assert.equal(validarFoto({ mimetype: 'image/png', buffer: png }).extension, 'png');
  assert.equal(validarFoto({ mimetype: 'image/png', buffer: Buffer.from('MZ ejecutable') }).ok, false);
  assert.equal(validarFoto({ mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }).ok, false);
  assert.equal(validarFoto(undefined).ok, true);
});

test('respuesta obligatoria para marcar como Atendida', () => {
  assert.ok(validarRespuesta('', 'Atendida').respuesta);
  assert.deepEqual(validarRespuesta('', 'En proceso'), {});
  assert.ok(validarRespuesta('ok', 'Cerrada').estado);
});

test('folio con formato VT-AAAA-00000 y limpieza de texto', () => {
  assert.ok(PATRON_FOLIO.test('VT-2026-00001'));
  assert.equal(PATRON_FOLIO.test('VT-2026-1'), false);
  assert.equal(limpiar('  hola\u0000 '), 'hola');
});

test('[RF-14] CSV escapa comas, comillas y fórmulas', () => {
  const csv = aCsv([{ titulo: 'A', campo: 'a' }], [{ a: 'x, "y"' }, { a: '=SUMA(1)' }]);
  assert.equal(csv, '﻿A\r\n"x, ""y"""\r\n\'=SUMA(1)');
  assert.deepEqual(semestreDe('2026-11-26'), { desde: '2026-07-01', hasta: '2026-12-31', nombre: 'Julio-diciembre 2026' });
});
