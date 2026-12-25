// Módulos JSON, para que este archivo sirva igual en Node y en el navegador.
import game from '../data/game.json' with { type: 'json' };
import catalogRows from '../data/items.json' with { type: 'json' };
import statRows from '../data/stats.json' with { type: 'json' };
import details from '../data/details.json' with { type: 'json' };

export { game };
export const iconIds = new Set(Object.values(details.items).map((d) => d[2]).filter(Boolean));

/** { stats, fx } de un ítem según wowtbc.gg, o {} si no lo tiene. */
export const knownStats = (id) => (statRows[id] ? { stats: statRows[id][0], fx: Boolean(statRows[id][1]) } : {});

// Los roles por clase son los del propio cliente (ChrClasses.RolesMask).
export const CLASSES = {
  1: { name: 'Warrior', color: '#c69b6d', icon: 626008 },
  2: { name: 'Paladin', color: '#f48cba', icon: 626003 },
  3: { name: 'Hunter', color: '#aad372', icon: 626000 },
  4: { name: 'Rogue', color: '#fff468', icon: 626005 },
  5: { name: 'Priest', color: '#ffffff', icon: 626004 },
  7: { name: 'Shaman', color: '#4a9bff', icon: 626006 },
  8: { name: 'Mage', color: '#3fc7eb', icon: 626001 },
  9: { name: 'Warlock', color: '#a3a4ff', icon: 626007 },
  11: { name: 'Druid', color: '#ff7c0a', icon: 625999 },
};

export const ROLES = ['tank', 'healer', 'dps'];

// `page` es la página de la spec en wowtbc.gg
const S = (cls, role, tree, page, name = tree) => ({ cls, role, tree, name, page });
export const SPECS = {
  'warrior-protection': S(1, 'tank', 'Protection', 'protection-warrior'),
  'paladin-protection': S(2, 'tank', 'Protection', 'protection-paladin'),
  'druid-feral-tank': S(11, 'tank', 'Feral Combat', 'feral-tank-druid', 'Feral (oso)'),
  'paladin-holy': S(2, 'healer', 'Holy', 'holy-paladin'),
  'priest-discipline': S(5, 'healer', 'Discipline', 'discipline-priest'),
  'priest-holy': S(5, 'healer', 'Holy', 'holy-priest'),
  'shaman-restoration': S(7, 'healer', 'Restoration', 'restoration-shaman'),
  'druid-restoration': S(11, 'healer', 'Restoration', 'restoration-druid'),
  'warrior-arms': S(1, 'dps', 'Arms', 'arms-warrior'),
  'warrior-fury': S(1, 'dps', 'Fury', 'fury-warrior'),
  'paladin-retribution': S(2, 'dps', 'Retribution', 'retribution-paladin'),
  'paladin-shockadin': S(2, 'dps', 'Holy', 'shockadin-paladin', 'Shockadin'),
  'hunter-beast-mastery': S(3, 'dps', 'Beast Mastery', 'beast-mastery-hunter'),
  'hunter-marksmanship': S(3, 'dps', 'Marksmanship', 'marksmanship-hunter'),
  'hunter-survival': S(3, 'dps', 'Survival', 'survival-hunter'),
  'hunter-survival-melee': S(3, 'dps', 'Survival', 'survival-melee-hunter', 'Survival melee'),
  'rogue-assassination': S(4, 'dps', 'Assassination', 'assassination-rogue'),
  'rogue-combat': S(4, 'dps', 'Combat', 'combat-rogue'),
  'rogue-subtlety': S(4, 'dps', 'Subtlety', 'subtlety-rogue'),
  'priest-shadow': S(5, 'dps', 'Shadow', 'shadow-priest'),
  'shaman-elemental': S(7, 'dps', 'Elemental', 'elemental-shaman'),
  'shaman-enhancement': S(7, 'dps', 'Enhancement', 'enhancement-shaman'),
  'mage-arcane': S(8, 'dps', 'Arcane', 'arcane-mage'),
  'mage-fire': S(8, 'dps', 'Fire', 'fire-mage'),
  'mage-frost': S(8, 'dps', 'Frost', 'frost-mage'),
  'warlock-affliction': S(9, 'dps', 'Affliction', 'affliction-warlock'),
  'warlock-demonology': S(9, 'dps', 'Demonology', 'demonology-warlock'),
  'warlock-destruction': S(9, 'dps', 'Destruction', 'destruction-warlock'),
  'druid-balance': S(11, 'dps', 'Balance', 'balance-druid'),
  'druid-feral-dps': S(11, 'dps', 'Feral Combat', 'feral-dps-druid', 'Feral (gato)'),
};

export const classMask = (cls) => 1 << (cls - 1);
export const specsFor = (cls, role) => Object.keys(SPECS).filter((k) => SPECS[k].cls === cls && SPECS[k].role === role);
export const classCan = (cls, role) => specsFor(cls, role).length > 0;

/** La API nombra algunos árboles distinto que las listas ("Shadow Magic", "Elemental Combat"). */
export const sameTree = (a, b) => String(a ?? '').toLowerCase().split(' ')[0] === String(b ?? '').toLowerCase().split(' ')[0];

/** Árbol de talentos (nombre que da la API) -> spec, según el rol. null si no alcanza para distinguirla (Survival a distancia o melee). */
export function specFromTree(cls, role, tree) {
  const hits = specsFor(cls, role).filter((k) => sameTree(SPECS[k].tree, tree));
  return hits.length === 1 ? hits[0] : null;
}

/** En las listas BiS, armas de una y dos manos compiten en el mismo ranking. */
export const bisSlot = (slot) => (slot === 'mainhand' || slot === 'twohand' ? 'weapon' : slot);

export const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019`´]/g, "'")
  .toLowerCase().replace(/\s+/g, ' ').trim();

export const catalogById = new Map();
export const catalogByName = new Map();
for (const [id, name, slot] of catalogRows) {
  const it = { id, name, slot };
  catalogById.set(id, it);
  if (!catalogByName.has(norm(name))) catalogByName.set(norm(name), it);
}

/** Ficha de un ítem para mostrar. `worn`: la pieza leída de un personaje, que puede traer encantamiento o estadísticas propias. */
export function itemCard(id, worn = {}) {
  const [quality, ilvl, icon, kind, extra = {}] = details.items[id] ?? [], own = game.items[id] ?? catalogById.get(id);
  const { set, ...shown } = { effects: worn.effects ?? [], ...extra };
  return { id, name: own?.name ?? worn.name, slot: worn.slot ?? own?.slot ?? null, quality: quality ?? 1, ilvl, icon, kind, stats: worn.stats ?? knownStats(id).stats ?? null,
    ...shown, ...(worn.enchant && { enchant: worn.enchant }), ...(set && details.sets[set] && { set: details.sets[set] }) };
}

export const raidById = (id) => game.raids.find((r) => r.id === id);
