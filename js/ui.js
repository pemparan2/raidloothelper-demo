import { send } from './transport.js';
import { date, explain, t } from './i18n.js';

/** Pide algo a la API. Los errores salen en el idioma elegido. */
export async function api(...args) {
  try { return await send(...args); } catch (e) { throw new Error(explain(e.message), { cause: e }); }
}

/** h('button.card', { onclick }, 'texto', nodo) — crea DOM sin innerHTML, así los nombres nunca se interpretan como HTML. */
export function h(tag, props, ...kids) {
  if (props == null || props instanceof Node || typeof props !== 'object' || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x != null && x !== false && x !== ''));
  return el;
}

export const say = (text) => { document.getElementById('live').textContent = text; };
export const icon = (id, size = 40, cls = '') => h(`img.icon${cls}`, { src: `img/icons/${id}.webp`, alt: '', width: size, height: size, loading: 'lazy', onerror: (e) => e.target.classList.add('missing') });
export const question = (text, note) => h('div.question', h('h1', text), note && h('p', note));

/** La pieza central de la web: una opción con imagen y título. */
export function card({ title, note, image, emblem, badge, onclick, small }) {
  return h(`button.card${small ? '.small' : ''}`, { type: 'button', onclick },
    h('span.art', h('img', { src: image, alt: '' }), emblem),
    h('span.label', h('span.title', title), note && h('span.note', note)),
    badge && h('span.badge', badge));
}
export const cards = (items, cls = '') => h(`div.cards${cls}`, items.map((c, i) => { const el = card(c); el.style.setProperty('--i', i); return el; }));

export const lockoutLabel = (l) => t`${date(l.start)} al ${date(l.end)}`;
/** "hoy a las 19:40", "el 23 dic a las 21:05" */
export const when = (iso) => { const at = date(iso, 'clock'); return new Date(iso).toDateString() === new Date().toDateString() ? t`hoy a las ${at}` : t`el ${date(iso)} a las ${at}`; };

// En español, como todo el código: se muestran con t().
export const SLOTS = {
  head: 'Cabeza', neck: 'Cuello', shoulder: 'Hombros', back: 'Espalda', chest: 'Pecho', wrist: 'Muñecas', hands: 'Manos', waist: 'Cintura',
  legs: 'Piernas', feet: 'Pies', finger: 'Anillo', trinket: 'Trinket', mainhand: 'Una mano', twohand: 'Dos manos', weapon: 'Arma', offhand: 'Mano secundaria', ranged: 'Distancia o reliquia',
};
const KIND = { '4.1': 'tela', '4.2': 'cuero', '4.3': 'malla', '4.4': 'placa', '4.6': 'escudo' };
export function itemType(it) {
  if (it.token) return t`Token de ${t(SLOTS[it.token]).toLowerCase()}`;
  if (it.rewards) return t`Se canjea por una recompensa`;
  if (!it.slot) return it.kind.startsWith('9.') ? t`Receta` : it.kind.startsWith('1.') ? t`Bolsa` : t`No equipable`;
  return [SLOTS[it.slot], it.slot !== 'back' && KIND[it.kind]].filter(Boolean).map((x) => t(x)).join(', ');
}
export const ROLE = { tank: 'Tanque', healer: 'Healer', dps: 'DPS' };
