-- =====================================================================
-- VozTec - Datos iniciales de ejemplo (áreas, temas y configuración)
-- Solo se insertan si no existen. Los correos son de EJEMPLO:
-- cámbialos en el panel (Configuración) por los institucionales reales.
-- Los nombres de área son cargos, no personas.
-- =====================================================================

INSERT INTO areas (nombre, correo, plazo_dias, palabras_clave, es_autoridad) VALUES
 ('Servicios Escolares', 'servicios.escolares@ejemplo.edu.mx', 5,
  ARRAY['inscripcion','reinscripcion','constancia','tramite','kardex','certificado','titulacion','credencial','ficha','control escolar','boleta'], FALSE),
 ('División de Estudios Profesionales', 'division.estudios@ejemplo.edu.mx', 5,
  ARRAY['maestro','maestra','profesor','profesora','docente','clase','calificacion','examen','materia','horario','asesoria','tarea'], FALSE),
 ('Recursos Materiales y Servicios', 'recursos.materiales@ejemplo.edu.mx', 5,
  ARRAY['bano','sanitario','salon','aula','mobiliario','banca','silla','aire acondicionado','ventilador','luz','iluminacion','puerta','techo','gotera','limpieza','basura','bebedero','agua'], FALSE),
 ('Centro de Información', 'centro.informacion@ejemplo.edu.mx', 5,
  ARRAY['biblioteca','libro','prestamo','sala de lectura','acervo'], FALSE),
 ('Centro de Cómputo', 'centro.computo@ejemplo.edu.mx', 5,
  ARRAY['internet','wifi','red','computadora','equipo de computo','impresora','proyector','laboratorio de computo','plataforma'], FALSE),
 ('Cafetería', 'cafeteria@ejemplo.edu.mx', 5,
  ARRAY['cafeteria','comida','precio','alimento','menu','refresco'], FALSE),
 ('Atención de casos delicados (cargo por confirmar)', 'casos.delicados@ejemplo.edu.mx', 2,
  '{}', TRUE)
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO temas (nombre, area_id, orden)
SELECT t.nombre, a.id, t.orden
FROM (VALUES
    ('Cafetería',                              'Cafetería',                           1),
    ('Sanitarios',                             'Recursos Materiales y Servicios',     2),
    ('Trámites escolares',                     'Servicios Escolares',                 3),
    ('Docentes y clases',                      'División de Estudios Profesionales',  4),
    ('Salones, mobiliario e instalaciones',    'Recursos Materiales y Servicios',     5),
    ('Limpieza',                               'Recursos Materiales y Servicios',     6),
    ('Biblioteca',                             'Centro de Información',               7),
    ('Internet y equipo de cómputo',           'Centro de Cómputo',                   8)
) AS t(nombre, area, orden)
JOIN areas a ON a.nombre = t.area
ON CONFLICT (nombre) DO NOTHING;

-- "Otro": sin área fija, se clasifica por palabras clave.
INSERT INTO temas (nombre, area_id, orden) VALUES ('Otro', NULL, 99)
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO configuracion (clave, valor) VALUES
 ('palabras_urgentes', 'acoso,hostigamiento,abuso,violencia,amenaza,agresion,discriminacion,riesgo,peligro,arma,drogas'),
 ('correo_coordinacion', 'coordinacion.sgc@ejemplo.edu.mx'),
 ('dias_recordatorio', '1')
ON CONFLICT (clave) DO NOTHING;
