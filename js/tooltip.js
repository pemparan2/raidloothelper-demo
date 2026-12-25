import { h, SLOTS } from './ui.js';

// Ficha de un ítem al pasar el mouse (o al enfocarlo con el teclado o tocarlo) sobre cualquier elemento marcado con withTip().
const KIND = {
  '4.1': 'tela', '4.2': 'cuero', '4.3': 'malla', '4.4': 'placa', '4.6': 'escudo', '4.7': 'libram', '4.8': 'ídolo', '4.9': 'tótem',
  '2.0': 'hacha', '2.1': 'hacha', '2.2': 'arco', '2.3': 'arma de fuego', '2.4': 'maza', '2.5': 'maza', '2.6': 'arma de asta', '2.7': 'espada', '2.8': 'espada',
  '2.10': 'bastón', '2.13': 'arma de puño', '2.15': 'daga', '2.16': 'arrojadiza', '2.18': 'ballesta', '2.19': 'varita',
};
const number = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
// '+' + número + texto. Los que terminan en % van pegados al número.
const STAT = {
  strength: 'Fuerza', agility: 'Agilidad', stamina: 'Aguante', intellect: 'Intelecto', spirit: 'Espíritu',
  attack_power: 'poder de ataque', crit: '% de crítico', hit: '% de golpe', haste: 'celeridad', expertise: 'pericia',
  spell_power: 'poder con hechizos', spell_damage: 'daño con hechizos', spell_healing: 'sanación con hechizos', mp5: 'maná cada 5 s', hp5: 'salud cada 5 s',
  defense: 'defensa', dodge: '% de esquivar', parry: '% de parar', block: 'bloqueo', block_rating: 'índice de bloqueo', block_value: 'valor de bloqueo', spell_penetration: 'penetración de hechizos',
  shadow_damage: 'daño de Sombras', fire_damage: 'daño de Fuego', frost_damage: 'daño de Escarcha', arcane_damage: 'daño Arcano', nature_damage: 'daño de Naturaleza', holy_damage: 'daño Sagrado',
  all_resistances: 'a todas las resistencias', fire_resistance: 'resistencia al Fuego', frost_resistance: 'resistencia a la Escarcha', shadow_resistance: 'resistencia a las Sombras', nature_resistance: 'resistencia a la Naturaleza', arcane_resistance: 'resistencia a lo Arcano',
};
const WHEN = { equip: 'Equip', use: 'Use', hit: 'Chance on hit' };

function sheet(c) {
  const stats = c.stats ?? {}, lines = Object.keys(STAT).filter((k) => stats[k]).map((k) => h('p', `+${number.format(stats[k])}${STAT[k][0] === '%' ? '' : ' '}${STAT[k]}`));
  const type = [SLOTS[c.slot], KIND[c.kind]].filter(Boolean).join(', '), empty = c.slot && !lines.length && !stats.armor && !c.damage && !c.effects?.length;
  return [
    h('p.name', c.name),
    h('p.quiet', [type, c.ilvl && `nivel ${c.ilvl}`].filter(Boolean).join(', ')),
    c.damage && h('p', `${c.damage} de daño, velocidad ${number.format(c.speed)}${stats.weapon_dps ? ` (${number.format(stats.weapon_dps)} por segundo)` : ''}`),
    stats.armor && h('p', `${number.format(stats.armor)} de armadura`),
    lines,
    c.enchant && h('p.good', `Encantamiento: ${c.enchant}`),
    c.effects?.map(([on, text]) => h('p.good', `${WHEN[on]}: ${text}`)),
    c.set && h('div.set', h('p', c.set.name), c.set.bonus.map(([n, text]) => h('p.quiet', `(${n}) ${text}`))),
    empty && h('p.quiet', 'Sus estadísticas todavía no están publicadas.'),
  ].flat().filter(Boolean);
}

const cards = new WeakMap(), box = h('div', { id: 'tip', role: 'tooltip', hidden: true });
document.body.append(box);
let on = null;

function hide() { on?.removeAttribute('aria-describedby'); on = null; box.hidden = true; }
function show(el) {
  if (el === on) return;
  hide(); on = el;
  const card = cards.get(el);
  box.dataset.q = card.quality; box.replaceChildren(...sheet(card)); box.hidden = false;
  el.setAttribute('aria-describedby', 'tip');
  const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(), gap = 10, edge = 8;
  // en el panel se abre a su costado, para no tapar los nombres ni el botón de asignar
  const side = (el.closest('.panel') ?? el).getBoundingClientRect();
  const fits = { right: side.right + gap + b.width + edge <= innerWidth, left: side.left - gap - b.width >= edge };
  const x = fits.right ? side.right + gap : fits.left ? side.left - gap - b.width : Math.max(edge, Math.min(a.left, innerWidth - b.width - edge));
  // sin espacio a los lados (móvil) va debajo, o encima si no cabe
  const y = fits.right || fits.left ? a.top : a.bottom + gap + b.height + edge <= innerHeight ? a.bottom + gap : a.top - gap - b.height;
  box.style.left = `${x}px`; box.style.top = `${Math.max(edge, Math.min(y, innerHeight - b.height - edge))}px`;
}
const target = (e) => { const el = e.target.closest?.('.tipped'); return el && cards.has(el) ? el : null; };
document.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const el = target(e); if (el) show(el); else hide(); });
document.addEventListener('focusin', (e) => { const el = target(e); if (el) show(el); else hide(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
document.addEventListener('scroll', hide, { capture: true, passive: true });
document.addEventListener('pointerdown', (e) => { if (!target(e)) hide(); });

/** Le agrega la ficha a un elemento. `focusable` lo hace alcanzable con teclado y táctil; no usarlo dentro de un botón. */
export function withTip(el, card, { focusable = false } = {}) {
  if (!card) return el;
  cards.set(el, card); el.classList.add('tipped');
  if (focusable) { el.tabIndex = 0; if (el.tagName === 'IMG') el.alt = card.name; }
  return el;
}
