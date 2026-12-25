import { bisSlot, catalogById, catalogByName, norm } from './game.js';

const clean = (cell) => norm(cell).replace(/^[#(]?\d{1,2}[.):]?\s+(?=\S)/, '').replace(/^\[(.+?)\]/, '$1');

/** Busca un ítem en una celda: nombre exacto, o el nombre más largo con el que empieza (hasta 2 palabras después). */
function findItem(cell) {
  const text = clean(cell);
  if (!text) return null;
  const exact = catalogByName.get(text) ?? catalogByName.get(norm(cell));
  if (exact) return exact;
  const words = text.split(' ');
  for (let start = 0; start <= Math.min(2, words.length - 2); start++) {
    for (let end = Math.min(words.length, start + 10); end - start >= 2; end--) {
      const hit = catalogByName.get(words.slice(start, end).join(' ').replace(/[,;:(–-]+$/, '').trim());
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Convierte el texto copiado de una lista BiS en un ranking por slot.
 * El orden de aparición es el ranking, y el slot sale del propio ítem, así que
 * no depende de cómo esté maquetada la página. Las líneas `item:123` valen como ID.
 */
export function parseBis(text) {
  const slots = {}, ignored = [], seen = new Set();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const found = [];
    for (const cell of line.split(/\t|\||\s{2,}/)) {
      const byId = /^item:(\d+)$/.exec(cell.trim());
      const it = byId ? catalogById.get(+byId[1]) : findItem(cell);
      if (it) found.push(it);
    }
    if (!found.length) { ignored.push(line); continue; }
    for (const it of found) {
      if (seen.has(norm(it.name))) continue;
      seen.add(norm(it.name));
      (slots[bisSlot(it.slot)] ??= []).push({ id: it.id, name: it.name });
    }
  }
  return { slots, count: seen.size, ignored };
}
