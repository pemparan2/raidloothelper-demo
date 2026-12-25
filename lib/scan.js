import { CLASSES, SPECS, sameTree, specsFor } from './game.js';
import { score } from './value.js';

// Con dual spec, Blizzard solo muestra la spec y el equipo con que cada personaje se desconectó. Por eso cada lectura se guarda,
// y de cada personaje se conserva la última y la más reciente que sirva para cada una de sus specs.

/**
 * Diferencia a partir de la cual el equipo "es de otra spec". Calibrado con 221 personajes reales de nivel 60: quien lleva el
 * equipo de su spec queda a menos de 0,05 de la mejor; quien lleva el de otra, a 0,12 o más.
 */
const MARGIN = 0.1;
const specsOf = (cls) => Object.keys(SPECS).filter((k) => SPECS[k].cls === +cls);
// Las clases que solo hacen DPS comparten el equipo entre sus specs.
const HYBRID = new Set(Object.keys(CLASSES).filter((c) => new Set(specsOf(c).map((k) => SPECS[k].role)).size > 1).map(Number));

/** Qué parte del equipo BiS de cada spec representa lo que lleva puesto, de mayor a menor. */
export function gearShares(cls, gear, bis) {
  return specsOf(cls).filter((k) => bis[k]?.model?.total > 0)
    .map((spec) => ({ spec, share: gear.reduce((s, i) => s + score(bis[spec].model.weights, i.stats), 0) / bis[spec].model.total }))
    .sort((a, b) => b.share - a.share);
}

/** Specs a las que les sirve como referencia el equipo de una lectura. */
export function specsServed(cls, scan, bis) {
  const all = specsOf(cls);
  if (!scan.gear?.length) return [];
  if (!HYBRID.has(+cls)) return all;
  const shares = gearShares(cls, scan.gear, bis);
  // sin las listas de todas sus specs no se puede comparar el equipo: queda lo que digan los talentos
  if (shares.length < all.length) return all.filter((k) => sameTree(SPECS[k].tree, scan.active));
  return shares.filter((x) => x.share >= shares[0].share - MARGIN).map((x) => x.spec);
}

/** De qué spec parece el equipo. Si varias quedan parejas, la de los talentos activos. */
function looksLike(cls, scan, bis) {
  if (!HYBRID.has(cls)) return null;
  const served = specsServed(cls, scan, bis);
  return served.find((k) => sameTree(SPECS[k].tree, scan.active)) ?? served[0] ?? null;
}

/** Agrega una lectura y descarta las que ya no aportan nada. */
export function keep(cls, scans, scan, bis) {
  const covered = new Set();
  return [scan, ...scans].filter((s, i) => {
    const fresh = specsServed(cls, s, bis).filter((k) => !covered.has(k));
    fresh.forEach((k) => covered.add(k));
    return i === 0 || fresh.length > 0;
  });
}

/**
 * Qué lectura usar para un jugador del grupo:
 *  ok        spec y equipo corresponden a su rol
 *  talents   el equipo corresponde, los talentos activos no
 *  trusted   no corresponde, pero alguien confirmó que ese es su equipo
 *  saved     la última no corresponde; se usa una anterior que sí
 *  mismatch  no corresponde y no hay otra: no se compara su equipo
 *  missing   Blizzard no entregó su equipo
 */
export function gearOf(player, scans = [], bis = {}) {
  const wanted = player.spec ? [player.spec] : specsFor(player.cls, player.role);
  const serves = (scan) => specsServed(player.cls, scan, bis).some((k) => wanted.includes(k));
  const inRole = (tree) => Boolean(tree) && specsFor(player.cls, player.role).some((k) => sameTree(SPECS[k].tree, tree));
  const last = scans[0], older = scans.slice(1).find(serves);
  if (!last?.gear?.length) return { state: older ? 'saved' : 'missing', scan: older ?? null, last: last ?? null };
  const info = { last, second: inRole(last.other), looks: looksLike(player.cls, last, bis) };
  if (serves(last)) return { ...info, state: !last.active || inRole(last.active) ? 'ok' : 'talents', scan: last };
  if (player.trust) return { ...info, state: 'trusted', scan: last };
  return older ? { ...info, state: 'saved', scan: older } : { ...info, state: 'mismatch', scan: null };
}
