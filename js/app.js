import { LANGS, language, setLanguage, t } from './i18n.js';
import { api, h, question } from './ui.js';
import * as views from './views.js';
import { configView } from './config.js';

const stage = document.getElementById('stage'), bar = document.getElementById('bar');
const HUE = { home: 32, raids: 330, config: 250, 'barrow-deeps': 285, 'hyjal-summit': 105, 'onyxias-lair': 172 };

// true: solo para quien puede hacer cambios. En la versión compartida, a los demás se les pide la clave ahí mismo.
const routes = [
  [/^\/$/, views.home],
  [/^\/oficial$/, (ctx) => void ctx.go('/', { replace: true }), true],
  [/^\/nueva$/, views.pickRaid, true],
  [/^\/nueva\/([\w-]+)(?:\/(tank|healer|dps))?$/, (ctx, raid, role) => views.roster(ctx, { raid, role }), true],
  [/^\/raid\/(\w+)\/grupo(?:\/(tank|healer|dps))?$/, (ctx, id, role) => views.roster(ctx, { id, role }), true],
  [/^\/raid\/(\w+)\/completo$/, views.complete, true],
  [/^\/raid\/(\w+)\/revision$/, views.revision, true],
  [/^\/raid\/(\w+)\/jefes$/, views.bosses],
  [/^\/raid\/(\w+)\/jefes\/(\d+)$/, views.loot],
  [/^\/raid\/(\w+)$/, views.summary],
  [/^\/raids$/, views.runList],
  [/^\/config$/, configView, true],
];

// La web puede vivir bajo una subruta; la define <base> en index.html.
const root = new URL(document.baseURI).pathname;
const here = () => `/${location.pathname.slice(root.length)}`.replace(/(.)\/$/, '$1');
const url = (path) => root + path.slice(1);

let boot = null, turn = 0, current = null, drawing = false, stale = false;
const ctx = {
  get boot() { return boot; },
  get canEdit() { return boot.canEdit !== false; },
  go(path, { replace = false } = {}) { history[replace ? 'replaceState' : 'pushState'](null, '', url(path)); return render(); },
  /** Cambia el texto al centro de la barra sin volver a dibujar. */
  describe(text) { bar.querySelector('p').textContent = text; },
  /** Cambia la dirección sin volver a dibujar. */
  mark(path) { history.replaceState(null, '', url(path)); },
  async reload() { boot = await api('GET', '/api/bootstrap'); },
  /** Al cambiar de idioma, lo que la vista quiso conservar con keep(). Se lee al empezar, antes de cualquier await. */
  kept: null,
};

/**
 * Cada vista devuelve { hue, back, context, body, live, keep }. La anterior se va antes de que entre la nueva.
 * quiet: se redibuja en el lugar, sin animar ni mover la página, porque cambiaron los datos.
 */
async function render({ quiet = false, kept = null } = {}) {
  const mine = ++turn;
  let view;
  drawing = true;
  try {
    if (!boot) await ctx.reload();
    ctx.kept = kept;
    const hit = routes.map(([re, ...rest]) => [re.exec(here()), ...rest]).find(([m]) => m);
    view = hit ? await (hit[2] && !ctx.canEdit ? views.officer(ctx) : hit[1](ctx, ...hit[0].slice(1))) : { hue: 'home', back: '/', body: question(t`Esta página no existe.`) };
  } catch (e) {
    view = { hue: 'home', back: '/', body: question(t`Algo no salió bien.`, e.message) };
  }
  if (mine !== turn || !view) return;
  if (stage.firstChild && !quiet) {
    stage.classList.add('leaving');
    await Promise.all(stage.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
    if (mine !== turn) return;
  }
  stage.classList.remove('leaving'); stage.classList.toggle('still', quiet);
  document.documentElement.style.setProperty('--h', HUE[view.hue] ?? HUE.home);
  document.title = view.title ? `${view.title} · RaidLootHelper` : 'RaidLootHelper';
  bar.replaceChildren(
    view.back ? h('button.back', { type: 'button', onclick: () => ctx.go(view.back) }, t`Volver`) : h('span'),
    h('p', view.context ?? ''), languages());
  stage.replaceChildren(...[view.body].flat());
  current = view; drawing = false;
  if (!quiet) {
    window.scrollTo(0, 0);
    (stage.querySelector('[data-focus]') ?? stage).focus({ preventScroll: true });
  }
  if (stale) { stale = false; refresh(); }
}

/** Selector de idioma, a la derecha de la barra. En pantallas angostas muestra solo ES y EN. */
const languages = () => h('div.lang', { role: 'group', 'aria-label': 'Idioma / Language' }, Object.entries(LANGS).map(([code, name]) =>
  h('button', { type: 'button', lang: code, 'aria-label': name, 'aria-pressed': String(code === language()), onclick: () => setLanguage(code) }, h('span', name), h('abbr', code.toUpperCase()))));

/** Vuelve a dibujar la vista en el otro idioma, sin perder lo que estaba escrito o elegido ni moverse de lugar. */
window.addEventListener('rlh:lang', async () => {
  // la página todavía se está armando: no hay nada que conservar
  if (drawing) return void render();
  const mine = turn, at = scrollY, inBar = bar.contains(document.activeElement), kept = await current.keep?.();
  // mientras tanto se pasó a otra página, que ya salió en el idioma nuevo
  if (mine !== turn) return;
  const typed = [...stage.querySelectorAll('input[name], textarea[name], select[name]')].map((el) => [el.name, el.value]);
  await render({ quiet: true, kept });
  for (const [name, value] of typed) {
    const el = stage.querySelector(`[name="${name}"]`);
    if (el && el.value !== value) { el.value = value; el.dispatchEvent(new Event('input')); }
  }
  if (inBar) bar.querySelector(`.lang [lang="${language()}"]`)?.focus({ preventScroll: true });
  window.scrollTo(0, at);
});

/** Otra persona cambió algo. live: true si basta con volver a dibujar la vista, o una función si tiene algo a medias que conservar. */
async function refresh() {
  if (drawing) { stale = true; return; }
  if (!current?.live) return;
  if (current.live === true) return render({ quiet: true });
  try { await current.live(); } catch { render({ quiet: true }); }
}
window.addEventListener('rlh:changed', async ({ detail: keys }) => {
  try { if (keys.some((k) => !/^(run|scan)\//.test(k))) await ctx.reload(); } catch { return; }
  if (keys.includes('session')) render(); else refresh();
});
window.addEventListener('popstate', () => render());
render();
