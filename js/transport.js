// Demo sin servidor: reemplaza a public/js/transport.js y ejecuta la misma lógica dentro del navegador.
// Parte del grupo que venía guardado (seed.json) y guarda los cambios solo en el navegador de quien la visita.
import { createApi } from '../lib/api.js';
import { ApiError, RULESETS } from '../lib/blizzard.js';
import seed from '../data/seed.json' with { type: 'json' };
import { t } from './i18n.js';
import { h } from './ui.js';

const KEY = `rlh-demo-${seed.id}-`;
const memory = {};
const store = {
  get(name, fallback) {
    if (name in memory) return memory[name];
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY + name)); } catch { /* sin almacenamiento: queda en memoria */ }
    return (memory[name] = saved ?? structuredClone(seed.data[name] ?? fallback));
  },
  set(name, value) {
    memory[name] = value;
    try { localStorage.setItem(KEY + name, JSON.stringify(value)); } catch { /* idem */ }
  },
};

/** En lugar de la API de Blizzard, responde con la lectura guardada de cada personaje. El resto de la guild se descarga recién al necesitarlo. */
let others = null;
async function last(slug) {
  if (seed.data.scans[slug]) return seed.data.scans[slug][0];
  others ??= fetch('data/guild-scans.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  try { return (await others)[slug] ?? { active: null, other: null, gear: null }; }
  catch { others = null; throw new ApiError(502, 'No se pudo descargar el equipo de la guild. Revisa la conexión.'); }
}
const blizzard = {
  ready: true,
  forget() {},
  rulesets: async () => RULESETS,
  guild: async () => seed.guild,
  talents: async (region, slug) => { const { active, other } = await last(slug); return { active, other }; },
  character: async (region, slug) => { const { active, other, gear } = await last(slug); return { seen: null, active, other, gear }; },
};
const api = createApi({ store, blizzard });

export async function send(method, url, body) {
  if (/^\/api\/bis\/[\w-]+\/import$/.test(url)) throw new Error('La demo ya trae las listas de wowtbc.gg. Actualizarlas solo funciona en la versión instalada.');
  // copia, como si hubiera viajado por la red: nadie modifica lo guardado por accidente
  return structuredClone(await api(method, url, body && structuredClone(body)));
}

const footer = h('footer.demo');
function restart() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('rlh-demo-')) localStorage.removeItem(k); } catch { /* nada que borrar */ }
  location.href = document.baseURI;
}
const drawFooter = () => footer.replaceChildren(t`Demo: los cambios quedan solo en este navegador.`, ' ', h('button.link', { type: 'button', onclick: restart }, t`Empezar de nuevo`), h('a', { href: 'creditos.txt' }, t`Créditos`));
drawFooter(); document.body.append(footer);
window.addEventListener('rlh:lang', drawFooter);
