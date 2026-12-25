import { api, h, question } from './ui.js';
import * as views from './views.js';
import { configView } from './config.js';

const stage = document.getElementById('stage'), bar = document.getElementById('bar');
const HUE = { home: 32, raids: 330, config: 250, 'barrow-deeps': 285, 'hyjal-summit': 105, 'onyxias-lair': 172 };

const routes = [
  [/^\/$/, views.home],
  [/^\/nueva$/, views.pickRaid],
  [/^\/nueva\/([\w-]+)(?:\/(tank|healer|dps))?$/, (ctx, raid, role) => views.roster(ctx, { raid, role })],
  [/^\/raid\/(\w+)\/grupo(?:\/(tank|healer|dps))?$/, (ctx, id, role) => views.roster(ctx, { id, role })],
  [/^\/raid\/(\w+)\/completo$/, views.complete],
  [/^\/raid\/(\w+)\/revision$/, views.revision],
  [/^\/raid\/(\w+)\/jefes$/, views.bosses],
  [/^\/raid\/(\w+)\/jefes\/(\d+)$/, views.loot],
  [/^\/raid\/(\w+)$/, views.summary],
  [/^\/raids$/, views.runList],
  [/^\/config$/, configView],
];

// La web puede vivir bajo una subruta; la define <base> en index.html.
const root = new URL(document.baseURI).pathname;
const here = () => `/${location.pathname.slice(root.length)}`.replace(/(.)\/$/, '$1');
const url = (path) => root + path.slice(1);

let boot = null, turn = 0;
const ctx = {
  get boot() { return boot; },
  go(path, { replace = false } = {}) { history[replace ? 'replaceState' : 'pushState'](null, '', url(path)); return render(); },
  /** Cambia la dirección sin volver a dibujar. */
  mark(path) { history.replaceState(null, '', url(path)); },
  async reload() { boot = await api('GET', '/api/bootstrap'); },
};

/** Cada vista devuelve { hue, back, context, body }. La anterior se va antes de que entre la nueva. */
async function render() {
  const mine = ++turn;
  let view;
  try {
    if (!boot) await ctx.reload();
    const hit = routes.map(([re, fn]) => [re.exec(here()), fn]).find(([m]) => m);
    view = hit ? await hit[1](ctx, ...hit[0].slice(1)) : { hue: 'home', back: '/', body: question('Esta página no existe.') };
  } catch (e) {
    view = { hue: 'home', back: '/', body: question('Algo no salió bien.', e.message) };
  }
  if (mine !== turn || !view) return;
  if (stage.firstChild) {
    stage.classList.add('leaving');
    await Promise.all(stage.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
    if (mine !== turn) return;
  }
  stage.classList.remove('leaving');
  document.documentElement.style.setProperty('--h', HUE[view.hue] ?? HUE.home);
  document.title = view.title ? `${view.title} · RaidLootHelper` : 'RaidLootHelper';
  bar.replaceChildren(
    view.back ? h('button.back', { type: 'button', onclick: () => ctx.go(view.back) }, 'Volver') : h('span'),
    h('p', view.context ?? ''), h('span'));
  stage.replaceChildren(...[view.body].flat());
  window.scrollTo(0, 0);
  (stage.querySelector('[data-focus]') ?? stage).focus({ preventScroll: true });
}
window.addEventListener('popstate', render);
render();
