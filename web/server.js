// Web local de presentaciones. Uso: npm run web  (o doble clic en Iniciar-web.bat)
// Escucha solo en 127.0.0.1:3001. Lanza `claude -p` (Claude Code sin pantalla, con la sesión ya iniciada en este PC)
// y el motor Python (.venv) dentro de la carpeta del proyecto. Contrato: docs/superpowers/specs/2026-12-01-presentaciones-fase3-design.md
const http = require('http');
const path = require('path');
const {execFile} = require('child_process');
const jobs = require('./jobs');
const est = require('./estado');
const requisitos = require('./requisitos');
const {crearFlujo} = require('./flujo');
const {crearPapelera} = require('./papelera');
const {crearRutas} = require('./rutas');
const {crearFondo, avisarWindows} = require('./fondo');

/** Al arrancar: lo que estaba en curso cuando se cerró la web queda `interrumpido`. */
const alArrancar = (root) => est.marcarInterrumpidos(root);

/**
 * Servidor HTTP sin listen. deps: {root, publicDir, host, port, gestor, flujo, revisarRequisitos, abrirCarpeta}.
 * port 0 = el que asigne listen (Host/Origin se comparan con el real).
 */
function crearServidor(deps) {
  let server = null;
  const port = () => deps.port || (server && server.address() ? server.address().port : 0);
  const rutas = crearRutas({...deps, port});
  server = http.createServer((req, res) => rutas.manejar(req, res));
  server.requestTimeout = 0; // subidas grandes: el tope es el tamaño, no el tiempo
  return server;
}

if (require.main === module) {
  const ROOT = path.join(__dirname, '..');
  const HOST = '127.0.0.1';
  const PORT = Number(process.env.PORT) || 3001;
  const gestor = new jobs.Gestor();

  // verify abre PowerPoint: se cachea 2 minutos
  let cache = null;
  const revisarRequisitos = async () => {
    if (!cache || Date.now() - cache.en > 2 * 60 * 1000) cache = {en: Date.now(), lista: await requisitos.comprobar(ROOT)};
    return cache.lista;
  };
  const faltantes = async (ids) => (await revisarRequisitos()).filter((r) => !r.ok && ids.includes(r.id));
  const flujo = crearFlujo({root: ROOT, gestor, faltantes, papelera: crearPapelera()});
  const abrirCarpeta = (dir) => execFile('explorer.exe', [dir], {windowsHide: false}, () => {});

  const cambiados = alArrancar(ROOT);
  const fondo = crearFondo({root: ROOT, flujo, avisar: avisarWindows(ROOT), base: `http://localhost:${PORT}/`});
  if (cambiados.length) console.log(`Quedaron interrumpidos: ${cambiados.join(', ')}`);
  const server = crearServidor({root: ROOT, publicDir: path.join(__dirname, 'public'), host: HOST, port: PORT, gestor, flujo, revisarRequisitos, abrirCarpeta});
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`La web ya está abierta en otra ventana: http://localhost:${PORT}`);
      process.exit(0);
    }
    throw e;
  });
  server.listen(PORT, HOST, () => {
    console.log(`Presentaciones: http://localhost:${PORT}  (Ctrl+C para cerrar)`);
    console.log('Sigue trabajando en segundo plano mientras esta ventana esté abierta.');
    fondo.iniciar();
  });
}

module.exports = {crearServidor, alArrancar};
