# VozTec 2.0 (Node.js)

**Tecnología que escucha, soluciones que mejoran.**
Sistema de quejas y sugerencias del SGC del Instituto Tecnológico de Matehuala (TecNM).

Tecnologías: **Node.js + Express**, **PostgreSQL**, plantillas **EJS**, HTML5 y CSS3.

---

## 1. Qué hace (según la propuesta)

| Propuesta (PDF y libro) | Dónde está |
|---|---|
| QR en el buzón y oficinas (RF-01) | `/qr`: cartel imprimible; quien escanea queda registrado con canal «QR» |
| Formulario corto, anónimo si se quiere, con foto opcional (RF-01, RF-02) | `/registro/Queja`, `/registro/Sugerencia` |
| Folio al momento (RF-03) | Formato `VT-2026-00001`, generado por la base de datos |
| Clasificar por la opción elegida y palabras clave (RF-05) | `src/servicios/clasificador.js` (reglas, no es IA) |
| Turnar al área con su plazo (RF-06) y avisarle por correo (RF-07) | Al registrar: área + fecha límite en días hábiles + aviso |
| Recordar antes del vencimiento y escalar si vence (RF-08) | `src/servicios/tareas.js` (cada 10 min y con `npm run tareas`) |
| El área contesta en el sistema y la respuesta llega por el folio (RF-09) | Panel del área → «Responder»; `/seguimiento` |
| Calificación de 1 a 5 (RF-10) | En `/seguimiento`, una sola vez, cuando ya está atendida |
| Bandeja de excepciones de la Coordinación (RF-11) | `/panel/excepciones` (sin clasificar y vencidas) + «Turnar» |
| Casos delicados urgentes, sin publicarlos (RF-12) | Palabras urgentes → autoridad configurada; ocultos en listas |
| Indicadores por tema, área, tiempo, vencidas y satisfacción (RF-13) | `/panel/indicadores` con filtro de periodo |
| Reporte para la revisión por la dirección (RF-14) | `/panel/reporte` (imprimir/PDF) y `/panel/reporte.csv` |
| Roles: área, Coordinación y Dirección (RF-15) | Usuarios con rol; cada uno ve solo lo suyo |
| Bitácora de cambios (RF-16) | Historial en el detalle de cada solicitud |
| Plazos, correos y palabras sin tocar código (RNF-08) | `/panel/configuracion` |

## 2. Para qué sirve cada archivo

| Archivo / carpeta | Para qué sirve |
|---|---|
| `package.json` | Nombre del proyecto, dependencias y comandos (`npm start`, `npm test`…) |
| `src/server.js` | Enciende el servidor y la revisión automática de plazos |
| `src/app.js` | Arma Express: seguridad, sesiones, vistas, rutas y páginas de error |
| `src/config.js` | Lee el `.env` |
| `src/db.js` | Conexión a PostgreSQL y transacciones |
| `src/seguridad.js` | CSRF, roles y límites de peticiones |
| `src/registro.js` | Escribe `logs/voztec.log` sin datos personales |
| `src/rutas/publicas.js` | Páginas públicas: inicio, formulario, folio, seguimiento, QR |
| `src/rutas/panel.js` | Panel del personal |
| `src/servicios/*.js` | La lógica: clasificar, fechas hábiles, validar, turnar, avisos, tareas, indicadores, usuarios |
| `views/` | Páginas (EJS). `partials/` = encabezado y pie comunes |
| `public/` | CSS, logotipo y el pequeño script del botón «Imprimir» |
| `db/schema.sql` | Tablas |
| `db/datos_iniciales.sql` | Áreas, temas y ajustes de ejemplo (correos de ejemplo: cámbialos) |
| `scripts/` | `init-db`, `crear-usuario`, `tareas` |
| `pruebas/` | Pruebas automáticas (`npm test`) |

## 3. Puesta en marcha (Windows)

```powershell
npm install                 # descarga las dependencias (una sola vez)
copy .env.example .env      # luego edita .env con tu contraseña de PostgreSQL
npm run init-db             # crea la base voztec_node y sus tablas
npm run crear-usuario       # crea al personal (repite para cada rol)
npm start                   # abre http://localhost:3000
```

Para que un celular abra el QR: en `.env` pon `HOST=0.0.0.0` y en `URL_PUBLICA` la IP de tu computadora
(`ipconfig` → «Dirección IPv4»), por ejemplo `http://192.168.1.50:3000`. El celular debe estar en la misma red WiFi
y Windows puede pedir permiso en el firewall.

## 4. Seguridad implementada

| Medida | Qué protege |
|---|---|
| Token CSRF propio en todos los formularios | Envíos falsos desde otros sitios |
| Consultas parametrizadas (`$1, $2`) y transacciones | Inyección SQL y datos a medias |
| Validación en servidor + restricciones `CHECK` en PostgreSQL | Datos vacíos, largos o inválidos |
| bcrypt (costo 12) | Contraseñas legibles si alguien ve la base |
| Sesión `HttpOnly`, `SameSite=Lax`, 30 min, nueva al iniciar sesión | Robo y fijación de sesión |
| Roles con verificación en cada ruta | Acceso de un rol a lo que no le toca |
| Helmet (CSP, anti-iframe, nosniff…) | Scripts inyectados, clickjacking |
| express-rate-limit | Envíos masivos y adivinar contraseñas (5 intentos/min) |
| Fotos: solo PNG/JPG reales, 5 MB, nombre aleatorio, fuera de `public` | Archivos peligrosos |
| Anónimas sin nombre, correo ni IP | Privacidad (RNF-06) |
| Errores genéricos + log sin datos personales | Fuga de información interna |
| CSV protegido contra fórmulas | Inyección en Excel |

**Ningún sistema es imposible de atacar.** Para producción haría falta: HTTPS (y `COOKIE_SEGURA=true`),
un almacén de sesiones persistente (por ejemplo `connect-pg-simple`; hoy las sesiones viven en memoria y se
cierran al reiniciar), un gestor de procesos (PM2 o servicio de Windows) detrás de un proxy (IIS/Nginx),
correo institucional configurado, copias de seguridad con `pg_dump`, monitoreo de `logs/` y `npm audit`.

Limitaciones conocidas: los folios son consecutivos (alguien podría consultar un folio ajeno, pero solo vería
estado, tema, área y respuesta, sin datos personales); los días festivos no se descuentan del plazo.

## 5. Pruebas

```powershell
npm test
```

Ejecuta las pruebas unitarias y las de integración (CP-01 a CP-14, CSRF y persistencia). Las de integración
crean y usan una base aparte llamada `voztec_test`; no tocan tus datos.
