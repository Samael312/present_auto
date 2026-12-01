// Requisitos del PC para la web (sin efectos salvo `verify`, que se inyecta). Se prueba en web/requisitos.test.ts.
const fs = require('fs');
const path = require('path');
const {execFile} = require('child_process');
const lib = require('./lib');

const PLACEHOLDER = /^(tu_|your_|xxx|changeme|sk-\.\.\.)/i;

/** `python -m engine verify` real: devuelve su salida (stdout+stderr) aunque falle. */
function verifyReal(python, root) {
  return new Promise((resolve) => {
    execFile(python, ['-m', 'engine', 'verify'], {cwd: root, windowsHide: true, timeout: 90 * 1000}, (err, stdout, stderr) => {
      resolve(`${stdout || ''}${stderr || ''}${err && !stdout ? String(err.message) : ''}`);
    });
  });
}

/**
 * Lista de requisitos: [{id, ok, texto, arreglo}]. ids: claude, sesion, python, engine, env.
 * Inyectables para probar: resolveClaude, detectClaudeConfig, exists, readFile, verify.
 */
async function comprobar(root, opts = {}) {
  const {
    resolveClaude = () => lib.resolveClaude(),
    detectClaudeConfig = () => lib.detectClaudeConfig(),
    exists = fs.existsSync,
    readFile = (f) => fs.readFileSync(f, 'utf8'),
    verify = null,
  } = opts;
  const item = (id, ok, texto, arreglo) => ({id, ok: Boolean(ok), texto, arreglo: ok ? '' : arreglo});
  const python = path.join(root, '.venv', 'Scripts', 'python.exe');
  const hayPython = exists(python);

  let engineOk = false;
  let engineTexto = 'Motor de presentaciones';
  if (hayPython) {
    const out = await (verify ? verify() : verifyReal(python, root));
    const faltas = String(out).split(/\r?\n/).filter((l) => /^FALTA\b/.test(l.trim())).map((l) => l.trim().replace(/^FALTA\s+/, '')).filter((l) => !/^\.env/.test(l)); // la clave es opcional: la cubre el item env
    engineOk = faltas.length === 0 && !/FALLO en el paso/.test(out);
    if (!engineOk) engineTexto = faltas.length ? `Falta: ${faltas.join(' · ')}` : 'El motor no pasó la verificación';
  }

  let clave = '';
  try {
    const m = /^\s*OPENAI_API_KEY\s*=\s*["']?([^\s"']+)/m.exec(readFile(path.join(root, '.env')));
    clave = m ? m[1] : '';
  } catch {
    clave = '';
  }

  return [
    item('claude', resolveClaude(), 'Claude Code', 'No encuentro Claude Code. Cierra la web y abre Iniciar-web.bat para que lo instale.'),
    item('sesion', detectClaudeConfig().profile !== 'ninguno', 'Sesión de Claude', 'Abre una terminal, escribe claude e inicia sesión una vez. Luego recarga esta página.'),
    item('python', hayPython, 'Python del motor (.venv)', 'Falta el entorno de Python. Cierra la web y abre Iniciar-web.bat.'),
    item('engine', engineOk, engineTexto, 'Instala las fuentes de assets/fonts (o abre Iniciar-web.bat) y comprueba que PowerPoint está instalado.'),
    item('env', clave && !PLACEHOLDER.test(clave), 'Clave de OpenAI para imágenes', 'Sin OPENAI_API_KEY en .env las imágenes salen de Openverse (menos a medida). Ponla en el archivo .env si quieres ilustraciones propias.'),
  ];
}

module.exports = {comprobar};
