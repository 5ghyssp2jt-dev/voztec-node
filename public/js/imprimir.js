// Botón "Imprimir o guardar como PDF" del reporte.
// Está en un archivo aparte porque la política de seguridad (CSP) no
// permite JavaScript escrito dentro del HTML.
document.getElementById('imprimir')?.addEventListener('click', () => window.print());
