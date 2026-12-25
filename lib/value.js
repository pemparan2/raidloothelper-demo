// Cuánto vale un ítem para una spec, en % de rendimiento respecto a su BiS.
//
// wowtbc.gg publica ese porcentaje ("Estimated value vs BiS shown") para cada alternativa de sus listas. Para lo que
// no está en la lista se deduce de ahí mismo: con ~380 pares (estadísticas, porcentaje) por spec se ajusta cuánto pesa
// cada estadística. En ítems dejados fuera del ajuste el error medio es de 0,25 puntos, la mitad del redondeo del sitio.

export const STATS = ['strength', 'agility', 'stamina', 'intellect', 'spirit', 'attack_power', 'crit', 'hit', 'haste', 'expertise',
  'spell_power', 'spell_damage', 'spell_healing', 'mp5', 'defense', 'dodge', 'parry', 'block', 'block_value', 'block_rating', 'armor', 'weapon_dps',
  'shadow_damage', 'fire_damage', 'frost_damage', 'arcane_damage', 'nature_damage', 'holy_damage', 'spell_penetration'];

// Solo se muestran en la ficha del ítem; no entran en el cálculo.
const SHOWN = ['hp5', 'all_resistances', 'fire_resistance', 'frost_resistance', 'shadow_resistance', 'nature_resistance', 'arcane_resistance'];

// Estadística de la API -> [la de wowtbc.gg, factor]. Factores comprobados contra 988 ítems presentes en ambas fuentes.
const FROM_API = {
  STRENGTH: ['strength', 1], AGILITY: ['agility', 1], STAMINA: ['stamina', 1], INTELLECT: ['intellect', 1], SPIRIT: ['spirit', 1],
  ATTACK_POWER: ['attack_power', 1], CRIT_RATING: ['crit', 1 / 14], HIT_RATING: ['hit', 1 / 10], HASTE_RATING: ['haste', 1], EXPERTISE_RATING: ['expertise', 1],
  SPELL_POWER: ['spell_power', 1], SPELL_DAMAGE_DONE: ['spell_damage', 1], SPELL_HEALING_DONE: ['spell_healing', 1], MANA_REGENERATION: ['mp5', 1],
  DEFENSE_SKILL_RATING: ['defense', 1], DODGE_RATING: ['dodge', 1 / 12], PARRY_RATING: ['parry', 1 / 15], BLOCK_RATING: ['block_rating', 1], BLOCK_VALUE: ['block_value', 1],
  EXTRA_ARMOR: ['armor', 1], SPELL_PENETRATION: ['spell_penetration', 1],
  BONUS_STAT_SHADOW_DAMAGE_DONE: ['shadow_damage', 1], BONUS_STAT_FIRE_DAMAGE_DONE: ['fire_damage', 1], BONUS_STAT_FROST_DAMAGE_DONE: ['frost_damage', 1],
  HEALTH_REGEN: ['hp5', 1], FIRE_RESISTANCE: ['fire_resistance', 1], FROST_RESISTANCE: ['frost_resistance', 1], SHADOW_RESISTANCE: ['shadow_resistance', 1],
  NATURE_RESISTANCE: ['nature_resistance', 1], ARCANE_RESISTANCE: ['arcane_resistance', 1],
  BONUS_STAT_ARCANE_DAMAGE_DONE: ['arcane_damage', 1], BONUS_STAT_NATURE_DAMAGE_DONE: ['nature_damage', 1], BONUS_STAT_HOLY_DAMAGE_DONE: ['holy_damage', 1],
};
const EFFECTS = ['equip_1', 'equip_2', 'use_1', 'onhit_1'];
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

/** Estadísticas de un ítem de wowtbc.gg. `fx`: tiene un efecto cuyo valor no se ve en las estadísticas. */
export function siteStats(x) {
  const stats = {};
  for (const group of [x.primary_stats, x.secondary_stats, x.special_stats]) for (const k of [...STATS, ...SHOWN]) if (typeof group?.[k] === 'number') stats[k] = round((stats[k] ?? 0) + group[k]);
  return { stats, fx: EFFECTS.some((k) => x.secondary_stats?.[k]) };
}

/** Lo mismo para una pieza de /equipment en la API de Blizzard. */
export function apiStats(x) {
  const stats = {}, add = (k, v) => { stats[k] = round((stats[k] ?? 0) + v); };
  for (const s of x.stats ?? []) { const to = FROM_API[s.type?.type]; if (to && s.value) add(to[0], s.value * to[1]); }
  if (x.armor?.value) add('armor', x.armor.value);
  if (x.weapon?.dps?.value) add('weapon_dps', x.weapon.dps.value);
  return { stats, fx: Boolean(x.spells?.length) };
}

export const score = (weights, stats) => Object.entries(stats).reduce((sum, [k, v]) => sum + (weights[k] ?? 0) * v, 0);
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
export const median = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * groups: [[{ stats, delta }]], un grupo por lista (cada una mide contra su propio BiS, así que cada una tiene su propio cero).
 * Mínimos cuadrados con pesos no negativos y una penalización leve, por descenso coordinado.
 */
export function fitWeights(groups, { ridge = 0.3, rounds = 300 } = {}) {
  const rows = [];
  for (const group of groups) {
    const y = mean(group.map((i) => i.delta)), x = STATS.map((k) => mean(group.map((i) => i.stats[k] ?? 0)));
    for (const i of group) rows.push({ x: STATS.map((k, j) => (i.stats[k] ?? 0) - x[j]), y: i.delta - y });
  }
  const scale = STATS.map((_, j) => rows.reduce((m, r) => Math.max(m, Math.abs(r.x[j])), 0));
  const used = STATS.map((_, j) => j).filter((j) => scale[j] > 0);
  const gram = used.map((a) => used.map((b) => rows.reduce((s, r) => s + (r.x[a] / scale[a]) * (r.x[b] / scale[b]), a === b ? ridge : 0)));
  const target = used.map((a) => rows.reduce((s, r) => s + (r.x[a] / scale[a]) * r.y, 0));
  const w = used.map(() => 0);
  for (let n = 0; n < rounds; n++) for (let a = 0; a < w.length; a++) {
    let g = target[a];
    for (let b = 0; b < w.length; b++) g -= gram[a][b] * w[b];
    w[a] = Math.max(0, w[a] + g / gram[a][a]);
  }
  return Object.fromEntries(used.map((j, a) => [STATS[j], round(w[a] / scale[j], 5)]).filter(([, v]) => v > 0));
}

/** Cero de una lista: cuánto vale (en %, contra su BiS) un ítem sin ninguna estadística. */
export const baseline = (weights, group) => (group.length ? round(median(group.map((i) => i.delta - score(weights, i.stats)))) : null);
