/**
 * fechas.js - Días hábiles y semáforo de plazos (RF-06, RF-08).
 *
 * Se trabaja con textos 'AAAA-MM-DD' para que la zona horaria no mueva
 * los días. Días hábiles = lunes a viernes (los días festivos no se
 * consideran en el prototipo).
 */

const ZONA = 'America/Mexico_City';

/** Fecha de hoy en México como 'AAAA-MM-DD'. */
function hoyMexico(ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(ahora);
}

function aFecha(texto) {
  const [a, m, d] = texto.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

function aTexto(fecha) {
  return fecha.toISOString().slice(0, 10);
}

function esHabil(fecha) {
  const dia = fecha.getUTCDay();   // 0 = domingo, 6 = sábado
  return dia !== 0 && dia !== 6;
}

/** Suma n días hábiles a 'AAAA-MM-DD'. */
function sumarDiasHabiles(texto, n) {
  const fecha = aFecha(texto);
  let sumados = 0;
  while (sumados < n) {
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    if (esHabil(fecha)) sumados += 1;
  }
  return aTexto(fecha);
}

/**
 * Días hábiles que faltan desde "hoy" hasta "limite".
 * 0 = vence hoy; negativo = ya venció (número de días hábiles de atraso).
 */
function diasHabilesEntre(hoy, limite) {
  if (hoy === limite) return 0;
  const adelante = hoy < limite;
  const fecha = aFecha(hoy);
  const fin = aFecha(limite);
  let cuenta = 0;
  while (adelante ? fecha < fin : fecha > fin) {
    fecha.setUTCDate(fecha.getUTCDate() + (adelante ? 1 : -1));
    if (esHabil(fecha)) cuenta += 1;
  }
  return adelante ? cuenta : -cuenta;
}

/**
 * Semáforo del plazo:
 *  verde    -> faltan más días que el aviso de recordatorio
 *  amarillo -> está dentro del recordatorio o vence hoy
 *  rojo     -> ya venció
 *  ninguno  -> atendida o sin fecha límite
 */
function semaforo(limite, estado, hoy, diasRecordatorio = 1) {
  if (!limite || estado === 'Atendida') return 'ninguno';
  if (hoy > limite) return 'rojo';
  return diasHabilesEntre(hoy, limite) <= diasRecordatorio ? 'amarillo' : 'verde';
}

module.exports = { hoyMexico, sumarDiasHabiles, diasHabilesEntre, semaforo, esHabil, aFecha };
