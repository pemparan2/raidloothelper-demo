import { ApiError } from './blizzard.js';
import { SPECS } from './game.js';
import { baseline, fitWeights, median, score, siteStats } from './value.js';

export const pageUrl = (spec) => `https://wowtbc.gg/warcraftforever/bis-list/${SPECS[spec].page}/`;
export const dataUrl = (page) => `https://wowtbc.gg/page-data/warcraftforever/bis-list/${page}/page-data.json`;

// Slots de wowtbc.gg -> slots del asignador. Anillos y trinkets vienen en dos listas, una por hueco.
const SLOT = {
  head: 'head', neck: 'neck', shoulder: 'shoulder', back: 'back', chest: 'chest', wrist: 'wrist', hands: 'hands', waist: 'waist', legs: 'legs', feet: 'feet',
  'finger 1': 'finger', 'finger 2': 'finger', 'trinket 1': 'trinket', 'trinket 2': 'trinket', weapon: 'weapon', 'off hand': 'offhand', ranged: 'ranged',
};

// wowtbc.gg no publica porcentajes para los healers, solo el orden. Se les asigna la caída típica por puesto: la mediana de las
// 9 specs de casters, en cada slot. Probado en esas mismas specs sin mirar su porcentaje real, se desvía unos 0,7 puntos.
const TYPICAL = {
  head: [0, -2, -2.5, -3, -3, -3.5, -3.5, -3.5, -3.5, -4], neck: [0, -0.5, -1, -1, -1, -1.5], shoulder: [0, -1, -1.5, -1.5, -2, -2, -2, -2.5],
  back: [0, -2, -2, -2, -2, -2, -2.5], chest: [0, -0.5, -2, -2.5, -2.5, -3, -3, -3.5], wrist: [0, 0, -0.5, -0.5, -1, -1, -1, -1.5],
  hands: [0, -0.5, -1.5, -1.5, -2, -2, -2, -2.5], waist: [0, -0.5, -1, -1, -1.5, -1.5, -1.5, -1.5, -2], legs: [0, -1, -1.5, -1.5, -1.5, -2, -2.5, -2.5, -2.5, -3],
  feet: [0, -0.5, -1, -1, -1.5, -1.5, -1.5, -1.5, -2], 'finger 1': [0, -1, -1, -1, -1, -1.5, -1.5, -1.5, -1.5, -2], 'finger 2': [0, -0.5, -0.5, -1, -1, -1, -1, -1, -1.5],
  'trinket 1': [0, -0.5, -1, -1, -1, -1, -1, -1.5], 'trinket 2': [0, 0, -0.5, -0.5, -1], weapon: [0, 0, -0.5, -1, -1.5, -2, -2, -2, -2.5],
  ranged: [0, -0.25, -0.5, -0.5, -0.5, -0.5, -0.5, -1], 'off hand': [0, -0.5, -0.75, -1, -1.25, -1.5, -1.5, -1.5, -2],
};

/**
 * Lee el ranking de la fase de raid más reciente (t1, t2...) de una spec.
 *  - slots[slot] = [{ id, name, value }], con `value` en % respecto al BiS. En los slots dobles quedan primero los dos BiS y después
 *    las alternativas, en su orden, todos medidos contra el primer BiS.
 *  - model = pesos por estadística para valorar lo que no está en la lista (ver lib/value.js).
 */
export function readRanking(page) {
  const { bisList: list, gearData = [] } = page?.result?.pageContext ?? {};
  const phase = Object.keys(list ?? {}).filter((k) => /^t\d+$/.test(k) && list[k]?.gear).sort((a, b) => b.slice(1) - a.slice(1))[0];
  if (!phase) throw new ApiError(502, 'wowtbc.gg cambió el formato de sus listas; hay que actualizar lib/wowtbc.js.');
  const known = new Map(gearData.map((x) => [x.id, { ...siteStats(x), set: Boolean(x.set) }]));
  const rough = !Object.values(list[phase].gear).some((l) => Array.isArray(l) && l.some((x) => typeof x.delta === 'number'));
  const delta = (name, x, i) => (i === 0 ? 0 : rough ? TYPICAL[name]?.[i] ?? TYPICAL[name]?.at(-1) : x.delta);
  // Fuera del ajuste: ítems con efectos y BiS que son de set, porque parte de su valor no está en sus estadísticas.
  const sample = (name, ranked) => ranked.flatMap((x, i) => {
    const s = known.get(x.id), d = delta(name, x, i);
    return !s || s.fx || (i === 0 && s.set) || typeof d !== 'number' ? [] : [{ stats: s.stats, delta: d }];
  });
  const groups = ['pre-raid', 'pre-raid-realistic', phase].flatMap((p) => Object.entries(list[p]?.gear ?? {}).filter(([name, l]) => SLOT[name] && Array.isArray(l)).map(([name, l]) => sample(name, l)));
  const weights = groups.flat().length >= 60 ? fitWeights(groups.filter((g) => g.length > 1)) : null;

  const merged = {}, base = {}; let total = 0;
  for (const [name, ranked] of Object.entries(list[phase].gear)) {
    const slot = SLOT[name];
    if (!slot || !Array.isArray(ranked) || !ranked.length) continue;
    let rows = ranked.map((x, i) => ({ id: x.id, name: x.name, value: delta(name, x, i) }));
    const first = merged[slot];
    if (first) {
      // la segunda lista mide contra su propio BiS; los ítems que están en ambas dan la diferencia
      const at = new Map(first.map((x) => [x.id, x.value])), gaps = rows.filter((x) => at.has(x.id)).map((x) => x.value - at.get(x.id)).filter(Number.isFinite);
      const shift = gaps.length ? median(gaps) : 0;
      rows = rows.map((x) => ({ ...x, value: x.value - shift }));
      merged[slot] = [first[0], rows[0], ...first.slice(1), ...rows.slice(1)];
    } else {
      merged[slot] = rows;
      if (weights) base[slot] = baseline(weights, sample(name, ranked));
    }
    if (weights) total += score(weights, known.get(ranked[0].id)?.stats ?? {});
  }
  const slots = {}; let count = 0;
  for (const [slot, rows] of Object.entries(merged)) {
    const seen = new Set(); let floor = 0;
    // El orden del sitio manda: nada vale más que lo que tiene por encima.
    slots[slot] = rows.filter((x) => !seen.has(x.id) && seen.add(x.id)).map((x) => ({ ...x, value: (floor = Math.min(floor, Number.isFinite(x.value) ? x.value : floor)) }));
    count += slots[slot].length;
  }
  if (!count) throw new ApiError(502, 'La lista de wowtbc.gg llegó vacía.');
  return { slots, count, phase, ...(weights && { model: { weights, base, total: Math.round(total * 100) / 100, rough } }) };
}

export async function fetchRanking(spec, fetch = globalThis.fetch) {
  let res;
  try { res = await fetch(dataUrl(SPECS[spec].page), { signal: AbortSignal.timeout(20_000) }); }
  catch { throw new ApiError(502, 'No se pudo conectar con wowtbc.gg. Revisa la conexión o si la red lo bloquea.'); }
  const text = await res.text();
  if (res.status === 403 || !text.trimStart().startsWith('{')) throw new ApiError(502, `wowtbc.gg no entregó la lista (HTTP ${res.status}). Si estás en la red de la empresa, puede estar bloqueado.`);
  return readRanking(JSON.parse(text));
}
