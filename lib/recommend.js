import { bisSlot, catalogById, classMask, game, knownStats, norm, SPECS, specsFor } from './game.js';
import { score } from './value.js';

const DOUBLE = new Set(['finger', 'trinket']);
const same = (a, b) => (a.id != null && a.id === b.id) || norm(a.name) === norm(b.name);

/** Lo que el jugador termina equipando si recibe el ítem: el ítem mismo, la pieza de su token o la recompensa de misión. */
export function piecesFor(item, cls) {
  const pieces = item.token ? (game.tier[item.token]?.[classMask(cls)] ?? []).map((p) => ({ ...p, slot: item.token }))
    : item.rewards ? item.rewards.map((id) => catalogById.get(id)).filter(Boolean)
      : item.slot ? [{ id: item.id, name: item.name, slot: item.slot }] : [];
  return pieces.map((p) => ({ ...p, ...knownStats(p.id) }));
}

/** Puesto de un ítem en la lista de un slot. En anillos y trinkets los dos primeros son BiS, uno por hueco. */
function position(list, piece, slot) {
  const i = (list ?? []).findIndex((x) => same(x, piece));
  return i < 0 ? null : DOUBLE.has(slot) ? Math.max(1, i) : i + 1;
}

/**
 * Valor de una pieza en un slot, en % respecto al BiS. `piece` null = hueco vacío.
 * how: 'exact' lo publica wowtbc.gg; 'estimate' sale de sus estadísticas; 'ceiling' vale eso o menos (tiene un efecto que no se
 * puede medir, pero no alcanza a entrar en la lista). null = la lista no trae valores (pegada a mano).
 */
function worth({ slots, model }, slot, piece) {
  const list = slots[slot] ?? [], hit = piece && list.find((x) => same(x, piece)), floor = list.at(-1)?.value;
  if (hit) return Number.isFinite(hit.value) ? { value: hit.value, how: 'exact' } : null;
  if (!model || !Number.isFinite(floor)) return null;
  const base = model.base[slot];
  if (piece && !piece.stats) return { value: floor, how: 'ceiling' };
  if (base == null || piece?.fx) return { value: floor, how: 'ceiling' };
  return { value: Math.min(floor, base + score(model.weights, piece?.stats ?? {})), how: 'estimate' };
}

/** Lo que dejaría de usar en ese slot. undefined = no se sabe; { piece: null } = hueco vacío. */
function replaced(ranking, slot, gear) {
  const inSlot = (list) => (list ?? []).filter((x) => bisSlot(x.slot) === slot);
  const worn = [...inSlot(gear?.equipped), ...inSlot(gear?.awarded)].filter((x, i, all) => all.findIndex((y) => same(x, y)) === i);
  const known = Boolean(gear?.equipped);
  if (slot === 'offhand' && !worn.length && gear?.equipped?.some((x) => x.slot === 'twohand')) return undefined;
  const rated = worn.map((piece) => ({ piece, worth: worth(ranking, slot, piece), rank: position(ranking.slots[slot], piece, slot) ?? Infinity }))
    .sort((a, b) => (b.worth?.value ?? -Infinity) - (a.worth?.value ?? -Infinity) || a.rank - b.rank);
  // con dos huecos se reemplaza el peor de los dos
  const out = DOUBLE.has(slot) ? rated[1] : rated[0];
  return out ?? (known ? { piece: null, worth: worth(ranking, slot, null), rank: Infinity } : undefined);
}

/** Mejora en %, redondeada a lo que da la fuente: de a 0,5, o de a 1 en los healers (wowtbc.gg solo publica su orden). */
function improvement(ranking, slot, piece, old) {
  const next = worth(ranking, slot, piece), now = old?.worth;
  if (!next || !now || next.how === 'ceiling') return { gain: null, how: null };
  const rough = Boolean(ranking.model?.rough), step = rough ? 1 : 0.5;
  const gain = Math.round((((100 + next.value) / (100 + now.value) - 1) * 100) / step) * step;
  return { gain: gain || 0, how: now.how === 'ceiling' ? 'atleast' : rough || next.how === 'estimate' || now.how === 'estimate' ? 'about' : 'exact' };
}

function evaluate(item, player, bis, gear) {
  const pieces = piecesFor(item, player.cls);
  const specs = (player.spec ? [player.spec] : specsFor(player.cls, player.role));
  const loaded = specs.filter((k) => bis[k]);
  const out = { player: player.slug, spec: player.spec ?? null, assumed: false, rank: null, of: null, slot: null, piece: null, current: null, gain: null, how: null, versus: undefined, worn: null, pieceId: null };
  if (!pieces.length) return { ...out, status: 'nodata' };
  const has = [...(gear?.equipped ?? []), ...(gear?.awarded ?? [])];
  const owned = pieces.some((p) => has.some((x) => same(x, p)));

  const options = loaded.flatMap((key) => pieces.flatMap((p) => {
    // un arma de una mano puede estar rankeada en la mano principal y en la secundaria
    const own = bisSlot(p.slot), where = own === 'weapon' ? ['weapon', 'offhand'] : [own];
    return where.filter((slot) => slot === own || bis[key].slots[slot]?.some((x) => same(x, p))).map((slot) => {
      const list = bis[key].slots[slot], rank = position(list, p, slot), old = replaced(bis[key], slot, gear);
      return { rank, of: rank && position(list, list.at(-1), slot), slot, piece: p.name, pieceId: p.id, spec: key, assumed: !player.spec && specs.length > 1,
        current: old ? old.rank : null, versus: old && (old.piece?.name ?? null), worn: old?.piece ?? null, ...improvement(bis[key], slot, p, old) };
    });
  }));
  const [best] = options.sort((a, b) => (a.rank === null) - (b.rank === null)
    || (b.gain ?? -Infinity) - (a.gain ?? -Infinity)
    || a.rank - b.rank
    || (b.current ?? Infinity) - (a.current ?? Infinity));
  Object.assign(out, best);
  if (owned) return { ...out, gain: null, status: 'owned' };
  // fuera de su lista BiS también puede mejorar a alguien que lleva algo bastante peor
  if (out.rank === null) return { ...out, status: !loaded.length ? 'nodata' : out.gain > 0 ? 'upgrade' : 'unlisted' };
  const better = out.gain !== null ? out.gain > 0 : out.current === null || out.current > out.rank;
  return { ...out, status: better ? 'upgrade' : 'covered' };
}

const ORDER = { upgrade: 0, nodata: 1, unlisted: 2, covered: 3, owned: 4 };

/**
 * Ordena a los jugadores que pueden usar `item`, del que más lo aprovecha al que menos:
 *  1. mayor % de mejora frente a lo que lleva puesto (quien no tiene un equipo confiable para comparar va después);
 *  2. a igual mejora, mejor puesto del ítem en la lista BiS de su spec;
 *  3. después, quien hoy tiene algo peor en ese slot, y quien recibió menos loot en este lockout.
 * `versus` es el nombre de lo que dejaría de usar: null si el hueco está vacío, undefined si no se sabe.
 * gear[slug] = { equipped: [{ slot, id, name, stats, fx }] | null, awarded: [...] }.
 * `current` Infinity se entrega como 0 ("fuera de la lista") porque JSON no lo soporta.
 */
export function recommend({ item, players, bis, gear = {}, received = {} }) {
  const badly = (c) => (c === null ? 1e6 : c === Infinity ? 1e5 : c);
  return players
    .filter((p) => item.classes & classMask(p.cls))
    .map((p) => ({ ...evaluate(item, p, bis, gear[p.slug]), received: received[p.slug] ?? 0, name: p.name }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status]
      || (b.gain ?? -Infinity) - (a.gain ?? -Infinity) || 0
      || (a.rank ?? 1e6) - (b.rank ?? 1e6)
      || badly(b.current) - badly(a.current)
      || a.received - b.received
      || a.name.localeCompare(b.name))
    .map((r) => ({ ...r, current: r.current === Infinity ? 0 : r.current, specName: r.spec ? SPECS[r.spec].name : null }));
}
