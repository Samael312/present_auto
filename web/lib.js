// Lógica pura de la web local (sin red ni procesos): se prueba en web/lib.test.ts
// Copiado y adaptado de video-automation/web/lib.js (claude, sesión, progreso, errores) + nombres de decks.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Misma regla que engine/paths.safe_name (solo se quita una extensión real).
const FILE_EXTENSIONS = new Set(['pdf', 'pptx', 'ppt', 'potx', 'md', 'txt', 'json', 'docx', 'key', 'png', 'jpg']);
const MAX_NOMBRE = 60;

/** Nombre seguro para archivos: [A-Za-z0-9_], sin acentos, máx. 60. Lanza si queda vacío. */
function safeName(s) {
  let base = String(s == null ? '' : s).trim();
  const i = base.lastIndexOf('.');
  if (i > 0 && FILE_EXTENSIONS.has(base.slice(i + 1).toLowerCase())) base = base.slice(0, i);
  base = base.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  base = base.replace(/[^A-Za-z0-9]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, MAX_NOMBRE).replace(/_$/, '');
  if (!base) throw new Error(`no se puede crear un nombre válido a partir de '${s}'`);
  return base;
}

/**
 * Nombre del deck a partir del tema pegado: "Unidad N" + línea siguiente, o la primera línea.
 * existe(nombre) -> bool; si ya existe se añade _2, _3…
 */
function nombreDeTema(texto, existe) {
  const lineas = String(texto == null ? '' : texto).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lineas.length) throw new Error('el tema está vacío');
  const base = safeName(/^unidad\s+\d+/i.test(lineas[0]) && lineas[1] ? `${lineas[0]} ${lineas[1]}` : lineas[0]);
  let nombre = base;
  for (let n = 2; existe(nombre); n++) nombre = `${base}_${n}`;
  return nombre;
}

/** Mensaje de progreso en español para un evento de `claude --output-format stream-json`; null si no aporta. */
function progressMessage(ev) {
  if (!ev || typeof ev !== 'object') return null;
  if (ev.type === 'system' && ev.subtype === 'init') return 'Claude está listo…';
  if (ev.type !== 'assistant' || !ev.message || !Array.isArray(ev.message.content)) return null;
  for (const part of ev.message.content) {
    if (part.type === 'tool_use') {
      const input = part.input || {};
      const target = String(input.file_path || input.path || input.pattern || '');
      const base = target.split(/[\\/]/).pop();
      if (part.name === 'Read') return base ? `Leyendo ${base}…` : 'Leyendo instrucciones…';
      if (part.name === 'Write') return base ? `Escribiendo ${base}…` : 'Escribiendo un archivo…';
      if (part.name === 'Edit') return base ? `Ajustando ${base}…` : 'Ajustando un archivo…';
      if (part.name === 'Glob' || part.name === 'Grep') return 'Revisando archivos…';
      if (part.name === 'Bash') {
        const c = String(input.command || '');
        if (/engine\s+preview/.test(c)) return 'Construyendo el preview…';
        if (/engine\s+validate/.test(c)) return 'Revisando el plan…';
        if (/engine\s+extract/.test(c)) return 'Leyendo la presentación original…';
        return 'Trabajando…';
      }
      return 'Trabajando…';
    }
    if (part.type === 'text' && part.text && part.text.trim()) return 'Redactando…';
  }
  return null;
}

// ---------- progreso estimado (porcentaje por hitos) ----------
/** Hito (pct) que marca un evento de Claude, o null. Solo para la fase de planificar. */
function hitoDeEvento(ev) {
  if (!ev || ev.type !== 'assistant' || !ev.message || !Array.isArray(ev.message.content)) return null;
  let h = null;
  for (const part of ev.message.content) {
    if (part.type !== 'tool_use') continue;
    const input = part.input || {};
    if ((part.name === 'Write' || part.name === 'Edit') && /decks[\\/][^\\/]+\.deck\.json$/.test(String(input.file_path || ''))) h = Math.max(h || 0, 30);
    if (part.name === 'Bash') {
      const c = String(input.command || '');
      if (/engine\s+validate\b/.test(c)) h = Math.max(h || 0, 38);
      if (/engine\s+preview\b/.test(c)) h = Math.max(h || 0, 42);
    }
  }
  return h;
}

const PASOS_MOTOR = {
  preview: {validar: [42, 'Revisando el plan…'], imágenes: [45, 'Preparando imágenes…'], construir: [78, 'Montando las diapositivas…'], preview: [86, 'Sacando las imágenes del preview…']},
  export: {validar: [10, 'Revisando el plan…'], imágenes: [15, 'Preparando imágenes…'], construir: [50, 'Montando las diapositivas…'], exportar: [65, 'Exportando el PDF con PowerPoint…']},
};

/** {pct, mensaje} a partir de media/work/<N>/progress.json del motor, o null. */
function hitoDeMotor(prog) {
  if (!prog || typeof prog !== 'object') return null;
  const tabla = PASOS_MOTOR[prog.cmd === 'export' ? 'export' : 'preview'];
  if (prog.paso === 'fin') return prog.ok ? {pct: prog.cmd === 'export' ? 100 : 92, mensaje: 'Casi listo…'} : null;
  const p = tabla[prog.paso];
  if (!p) return null;
  if (prog.paso === 'imágenes' && Number(prog.n) > 0) {
    const i = Math.min(Number(prog.i) || 0, Number(prog.n));
    const fin = tabla.construir[0] - 3;
    return {pct: Math.round(p[0] + ((fin - p[0]) * i) / Number(prog.n)), mensaje: `Generando imagen ${i} de ${prog.n}…`};
  }
  return {pct: p[0], mensaje: p[1]};
}

/** Texto amigable para errores comunes de la CLI. */
function friendlyError(text) {
  const t = String(text || '');
  if (/not logged in|please run \/login|invalid api key|authentication|401/i.test(t)) {
    return 'Claude Code no tiene la sesión iniciada en este PC (busqué en .claude-personal, .claude y .claude-work). Abre Claude Code una vez, inicia sesión y vuelve a intentar.';
  }
  if (/limit|quota|rate/i.test(t)) return 'Se alcanzó el límite de uso de Claude. Espera un rato y vuelve a intentar.';
  return t.trim().split('\n').slice(-3).join(' ').slice(0, 300) || 'Algo falló. Vuelve a intentar.';
}

/** ¿Hay una sesion de Claude Code iniciada en esta carpeta de configuracion? (credenciales o cuenta guardada) */
function hasSession(dir, home) {
  try {
    if (fs.existsSync(path.join(dir, '.credentials.json'))) return true;
    // la carpeta por defecto (~/.claude) guarda la cuenta en ~/.claude.json; las demas, dentro de su carpeta
    for (const f of [path.join(dir, '.claude.json'), ...(path.resolve(dir) === path.resolve(home, '.claude') ? [path.join(home, '.claude.json')] : [])]) {
      if (fs.existsSync(f) && /"oauthAccount"/.test(fs.readFileSync(f, 'utf8'))) return true;
    }
  } catch {
    /* ilegible: se trata como sin sesion */
  }
  return false;
}

/**
 * Elige la carpeta de configuracion de Claude Code con sesion iniciada, por prioridad:
 * 1) CLAUDE_CONFIG_DIR ya definida en el entorno, 2) ~/.claude-work (claude-w), 3) ~/.claude-personal, 4) ~/.claude (la normal).
 * Devuelve {dir, profile}; dir es null si no hace falta definirla (o no se encontro ninguna sesion).
 */
function detectClaudeConfig(home = os.homedir(), env = process.env) {
  if (env.CLAUDE_CONFIG_DIR) return {dir: env.CLAUDE_CONFIG_DIR, profile: 'entorno'};
  const candidatos = [
    ['work', path.join(home, '.claude-work')],
    ['personal', path.join(home, '.claude-personal')],
    ['normal', path.join(home, '.claude')],
  ];
  for (const [profile, dir] of candidatos) {
    if (hasSession(dir, home)) return {dir: profile === 'normal' ? null : dir, profile};
  }
  return {dir: null, profile: 'ninguno'};
}

/** Entorno para lanzar `claude`: el actual mas CLAUDE_CONFIG_DIR si hay que apuntar a otro perfil. */
function claudeEnv(base = process.env, home = os.homedir()) {
  const {dir} = detectClaudeConfig(home, base);
  return dir ? {...base, CLAUDE_CONFIG_DIR: dir} : base;
}

/**
 * Localiza el ejecutable de Claude Code para lanzarlo SIN shell (con `shell: true` cmd.exe rompe los argumentos
 * con espacios, parentesis o `*`, como las reglas de --allowedTools). Devuelve {cmd, prefijo} o null.
 * Windows: claude.exe nativo; si solo hay claude.cmd (instalacion npm), se corre su cli.js con node.
 */
function resolveClaude(env = process.env, platform = process.platform, exists = fs.existsSync) {
  if (platform !== 'win32') return {cmd: 'claude', prefijo: []};
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    const exe = path.join(d, 'claude.exe');
    if (exists(exe)) return {cmd: exe, prefijo: []};
  }
  for (const d of dirs) {
    if (exists(path.join(d, 'claude.cmd'))) {
      const cli = path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
      if (exists(cli)) return {cmd: process.execPath, prefijo: [cli]};
      // versiones nuevas del paquete npm traen un binario en vez de cli.js
      const bin = path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
      if (exists(bin)) return {cmd: bin, prefijo: []};
    }
  }
  // instalador nativo: ~/.local/bin, aunque no esté en el PATH
  if (env.USERPROFILE) {
    const nativo = path.join(env.USERPROFILE, '.local', 'bin', 'claude.exe');
    if (exists(nativo)) return {cmd: nativo, prefijo: []};
  }
  return null;
}

module.exports = {safeName, nombreDeTema, progressMessage, hitoDeEvento, hitoDeMotor, friendlyError, hasSession, detectClaudeConfig, claudeEnv, resolveClaude};
