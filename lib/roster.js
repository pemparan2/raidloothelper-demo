import { CLASSES, norm } from './game.js';

// Nombres en inglés, en español (el addon exporta la clase en el idioma del juego) y en mayúsculas (classFileName).
const CLASS_ID = Object.fromEntries(Object.entries(CLASSES).map(([id, c]) => [norm(c.name), +id]));
Object.assign(CLASS_ID, {
  guerrero: 1, guerrera: 1, paladin: 2, cazador: 3, cazadora: 3, picaro: 4, picara: 4, sacerdote: 5, sacerdotisa: 5,
  chaman: 7, mago: 8, maga: 8, brujo: 9, bruja: 9, druida: 11,
});

/** Celdas de una línea CSV, con comillas dobles y separador coma, punto y coma o tabulación. */
function cells(line) {
  const out = []; let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (line[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === ';' || c === '\t') { out.push(cell.trim()); cell = ''; } else cell += c;
  }
  return [...out, cell.trim()];
}

/**
 * Lee la lista de personajes. Acepta dos formatos:
 *  - el CSV del addon GuildRosterExport, con su encabezado (name, rankName, rankIndex, level, class...);
 *  - líneas escritas a mano: Nombre Apellido, Clase[, nivel].
 */
export function parseRoster(text, maxLevel) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = lines.length ? cells(lines[0]).map(norm) : [];
  const classAt = head.includes('classfilename') ? head.indexOf('classfilename') : head.indexOf('class');
  const exported = head.includes('name') && classAt >= 0;
  const at = exported ? { name: head.indexOf('name'), cls: classAt, level: head.indexOf('level') } : { name: 0, cls: 1, level: 2 };
  const players = [], ignored = [], seen = new Set();
  for (const line of exported ? lines.slice(1) : lines) {
    const row = cells(line), name = row[at.name], cls = CLASS_ID[norm(row[at.cls] ?? '')];
    const slug = norm(name ?? '').replace(/\s+/g, '-');
    if (!name || !cls || seen.has(slug)) { ignored.push(line); continue; }
    seen.add(slug);
    players.push({ slug, name, cls, level: Number(row[at.level]) || maxLevel });
  }
  return { players, ignored };
}
