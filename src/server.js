/**
 * server.js - Enciende VozTec:  npm start
 *
 * Además, cada cierto tiempo revisa los plazos para mandar recordatorios
 * y escalar las solicitudes vencidas (RF-08, RNF-07).
 */
const config = require('./config');
const { crearApp } = require('./app');
const { revisarPlazos } = require('./servicios/tareas');
const registro = require('./registro');

const app = crearApp();

app.listen(config.puerto, config.host, () => {
  console.log(`VozTec funcionando en http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.puerto}`);
  console.log('Para detenerlo presiona Ctrl + C');
});

async function ciclo() {
  try {
    const r = await revisarPlazos();
    if (r.recordatorios || r.escalamientos) {
      registro.info(`Plazos revisados: ${r.recordatorios} recordatorios, ${r.escalamientos} escalamientos`);
    }
  } catch (error) {
    registro.error(`Revisión de plazos: ${error.name} ${error.code || ''} ${error.message}`);
  }
}

ciclo();
setInterval(ciclo, config.minutosTareas * 60 * 1000).unref();
