import { ApiError, Blizzard, REGIONS, RULESETS } from './blizzard.js';
import { CLASSES, classCan, game, bisSlot, itemCard, raidById, ROLES, SPECS, specFromTree, specsFor, norm } from './game.js';
import { lockoutOf, weeksAround } from './lockout.js';
import { parseBis } from './bis.js';
import { parseRoster } from './roster.js';
import { fetchRanking, pageUrl } from './wowtbc.js';
import { piecesFor, recommend } from './recommend.js';
import { gearOf, keep } from './scan.js';

const DEFAULT_CONFIG = { region: 'us', ruleset: 2, faction: 'HORDE', guild: '' };
const MAX_LEVEL = 60, MAX_NAME = 40;

export const need = (value, status, message) => { if (!value) throw new ApiError(status, message); return value; };

let sheets = null;
const cards = () => (sheets ??= Object.fromEntries(Object.keys(game.items).map((id) => [id, itemCard(+id)])));

/**
 * Toda la lógica de la web, sin HTTP ni disco: el servidor la usa con archivos y la API de Blizzard; la demo y la versión compartida la
 * ejecutan dentro del navegador. store = { get(nombre, porDefecto), set(nombre, valor) }. canEdit: si quien pide puede hacer cambios.
 */
export function createApi({ store, blizzard = new Blizzard({}), fetch = globalThis.fetch, now = () => new Date(), canEdit = () => true }) {
  const config = () => ({ ...DEFAULT_CONFIG, ...store.get('config', {}) });
  const runs = () => store.get('runs', []);
  const bis = () => store.get('bis', {});
  const manual = () => store.get('roster', []);
  const scans = () => store.get('scans', {});
  const canScan = () => blizzard.ready && !manual().length;
  const saveRuns = () => store.set('runs', runs());
  const findRun = (id) => need(runs().find((r) => r.id === id), 404, 'Esa raid ya no existe.');
  const sameLockout = (run) => runs().filter((r) => r.raid === run.raid && r.lockout.id === run.lockout.id);

  const thisWeek = () => lockoutOf(now(), config().region);
  const weeks = () => weeksAround(now(), config().region);
  const pickWeek = (id) => need(weeks().find((w) => w.id === id), 400, 'Esa semana no se puede elegir.');
  const runName = (text) => {
    const name = String(text ?? '').replace(/\s+/g, ' ').trim();
    need(name.length <= MAX_NAME, 400, `El nombre puede tener hasta ${MAX_NAME} letras.`);
    return name;
  };

  /** Personajes que ya mataron algún jefe de esta raid, en este lockout, con otro grupo. */
  const savedIn = (raid, lockoutId, exceptId) => new Set(runs()
    .filter((r) => r.raid === raid && r.lockout.id === lockoutId && r.id !== exceptId && r.drops.length)
    .flatMap((r) => r.players.map((p) => p.slug)));

  // sin lectura desde que se confirmó el grupo
  const unread = (run) => (canScan() ? run.players.filter((p) => !(scans()[p.slug]?.[0]?.at >= (run.confirmed ?? run.created))).map((p) => p.slug) : []);

  const view = (run) => ({
    ...run, unread: unread(run).length, size: raidById(run.raid).size, group: sameLockout(run).findIndex((r) => r.id === run.id) + 1, groups: sameLockout(run).length,
    current: run.lockout.id === thisWeek().id,
  });

  async function guildPlayers() {
    if (manual().length) return { source: 'manual', players: manual() };
    const c = config();
    need(c.guild, 409, 'Todavía no hay una guild configurada.');
    return { source: 'api', players: await blizzard.guild(c) };
  }

  /** Lee en Blizzard a los personajes indicados y guarda cada lectura. Devuelve el error si no se pudo leer a ninguno. */
  async function scanPlayers(players) {
    const queue = [...players], done = {}; let failure = null;
    const work = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        try { done[p.slug] = { cls: p.cls, scan: { at: now().toISOString(), ...await blizzard.character(config().region, p.slug) } }; }
        catch (e) { failure = e; }
      }
    };
    await Promise.all(Array.from({ length: 8 }, work));
    const all = { ...scans() };
    for (const [slug, { cls, scan }] of Object.entries(done)) all[slug] = keep(cls, all[slug] ?? [], scan, bis());
    if (Object.keys(done).length) store.set('scans', all);
    return Object.keys(done).length ? null : failure;
  }

  /** Vista previa al loot: de cada jugador, qué se leyó y si corresponde al rol con que entró al grupo. */
  const review = (run) => ({
    canScan: canScan(), run: view(run), pending: unread(run),
    players: run.players.map((p) => {
      const g = gearOf(p, scans()[p.slug], bis());
      return { slug: p.slug, state: g.state, second: g.second ?? false, looks: g.looks ?? null, active: g.last?.active ?? null, other: g.last?.other ?? null, at: g.last?.at ?? null, seen: g.last?.seen ?? null, using: g.scan?.at ?? null };
    }),
  });

  /** Equipo con que se compara a cada jugador: su última lectura válida para el rol, más lo que ya recibió aquí. */
  function gearFor(run) {
    const gear = Object.fromEntries(run.players.map((p) => {
      const g = gearOf(p, scans()[p.slug], bis());
      return [p.slug, { equipped: g.scan?.gear ?? null, awarded: [], state: g.state, looks: g.looks ?? null }];
    }));
    // Lo ya repartido aquí cuenta como suyo, aunque la lectura sea anterior.
    for (const r of runs()) for (const d of r.drops) {
      const p = d.player && run.players.find((x) => x.slug === d.player);
      if (!p || !game.items[d.item]) continue;
      const pieces = piecesFor(game.items[d.item], p.cls);
      const listed = specsFor(p.cls, p.role).flatMap((k) => pieces.filter((x) => bis()[k]?.slots[bisSlot(x.slot)]?.some((y) => norm(y.name) === norm(x.name))));
      gear[p.slug].awarded.push(...(listed.length ? listed : pieces));
    }
    return gear;
  }

  const lootCount = (run) => {
    const count = {};
    for (const r of runs()) if (r.lockout.id === run.lockout.id) for (const d of r.drops) if (d.player) count[d.player] = (count[d.player] ?? 0) + 1;
    return count;
  };

  const bisSummary = () => Object.fromEntries(Object.entries(bis()).map(([k, v]) => [k, { count: Object.values(v.slots).flat().length, updated: v.updated, source: v.source ?? 'manual', valued: Boolean(v.model) }]));

  const routes = {
    'GET /api/bootstrap': () => ({
      raids: game.raids, items: game.items, cards: cards(), classes: CLASSES, specs: SPECS, lockout: thisWeek(), weeks: weeks(),
      guild: config().guild, faction: config().faction, bis: bisSummary(), canScan: canScan(), canEdit: canEdit(),
    }),
    'GET /api/config': async () => {
      let rulesets = RULESETS;
      if (blizzard.ready) { try { rulesets = await blizzard.rulesets(config().region); } catch { /* quedan los conocidos */ } }
      return { config: config(), rulesets, regions: REGIONS, credentials: blizzard.ready, manual: manual(), bis: bisSummary(), catalogBuild: game.build };
    },
    'PUT /api/config': ({ body }) => {
      need(REGIONS.includes(body.region), 400, 'Región inválida.');
      need(Number.isInteger(body.ruleset), 400, 'Ruleset inválido.');
      need(['HORDE', 'ALLIANCE'].includes(body.faction), 400, 'Facción inválida.');
      const guild = String(body.guild ?? '').trim();
      need(guild && guild.length <= 48, 400, 'Escribe el nombre de la guild.');
      store.set('config', { region: body.region, ruleset: body.ruleset, faction: body.faction, guild });
      blizzard.forget();
      return { config: config() };
    },
    'PUT /api/roster': ({ body }) => {
      const { players, ignored } = parseRoster(body.text ?? '', MAX_LEVEL);
      store.set('roster', players);
      return { count: players.length, ignored };
    },
    'GET /api/guild': async ({ query }) => {
      const { source, players } = await guildPlayers();
      const run = runs().find((r) => r.id === query.get('run')), week = run?.lockout.id ?? (query.get('week') || thisWeek().id);
      const saved = query.get('raid') ? savedIn(query.get('raid'), week, run?.id) : new Set();
      return { source, players: players.map((p) => ({ ...p, ready: p.level >= MAX_LEVEL, saved: saved.has(p.slug) })) };
    },
    'PUT /api/bis/:spec': ({ params, body }) => {
      need(SPECS[params.spec], 404, 'Spec desconocida.');
      const parsed = parseBis(String(body.text ?? ''));
      if (body.save) {
        need(parsed.count, 400, 'No se reconoció ningún ítem en el texto.');
        store.set('bis', { ...bis(), [params.spec]: { slots: parsed.slots, updated: now().toISOString() } });
      }
      return { ...parsed, ignored: parsed.ignored.slice(0, 40), ignoredCount: parsed.ignored.length };
    },
    'POST /api/bis/:spec/import': async ({ params }) => {
      need(SPECS[params.spec], 404, 'Spec desconocida.');
      const { slots, count, phase, model } = await fetchRanking(params.spec, fetch);
      store.set('bis', { ...bis(), [params.spec]: { slots, model, phase, source: pageUrl(params.spec), updated: now().toISOString() } });
      return { count, phase };
    },
    // la semana más nueva primero y, dentro de cada una, la última raid creada
    'GET /api/runs': () => runs().map(view).reverse().sort((a, b) => b.lockout.start.localeCompare(a.lockout.start)),
    'POST /api/runs': ({ body }) => {
      need(raidById(body.raid), 400, 'Raid desconocida.');
      const run = { id: crypto.randomUUID().slice(0, 8), raid: body.raid, name: runName(body.name), lockout: body.week ? pickWeek(body.week) : thisWeek(), guild: config().guild, created: now().toISOString(), complete: false, players: [], drops: [] };
      runs().push(run); saveRuns();
      return view(run);
    },
    'GET /api/runs/:id': ({ params }) => view(findRun(params.id)),
    'PATCH /api/runs/:id': ({ params, body }) => {
      const run = findRun(params.id);
      need(!body.complete || run.players.length, 409, 'El grupo está vacío.');
      const name = 'name' in body ? runName(body.name) : run.name;
      if ('week' in body && body.week !== run.lockout.id) {
        const lockout = pickWeek(body.week), saved = savedIn(run.raid, lockout.id, run.id), clash = run.players.find((p) => saved.has(p.slug));
        need(!clash, 409, `${clash?.name} ya hizo esta raid con otro grupo en esa semana.`);
        run.lockout = lockout;
      }
      run.name = name;
      if ('complete' in body) {
        run.complete = Boolean(body.complete);
        if (run.complete) run.confirmed = now().toISOString();
      }
      saveRuns();
      return view(run);
    },
    'DELETE /api/runs/:id': ({ params }) => {
      findRun(params.id);
      store.set('runs', runs().filter((r) => r.id !== params.id));
      return { ok: true };
    },
    'POST /api/runs/:id/players': async ({ params, body }) => {
      const run = findRun(params.id), size = raidById(run.raid).size;
      const { source, players } = await guildPlayers();
      const p = need(players.find((x) => x.slug === body.slug), 404, 'Ese personaje no está en la guild.');
      need(ROLES.includes(body.role) && classCan(p.cls, body.role), 400, `${CLASSES[p.cls]?.name ?? 'Esa clase'} no puede ir en ese rol.`);
      need(p.level >= MAX_LEVEL, 409, `${p.name} es nivel ${p.level}.`);
      need(!savedIn(run.raid, run.lockout.id, run.id).has(p.slug), 409, `${p.name} ya hizo esta raid con otro grupo en este lockout.`);
      const options = specsFor(p.cls, body.role);
      let spec = options.length === 1 ? options[0] : null;
      if (!spec && source === 'api') { try { spec = specFromTree(p.cls, body.role, (await blizzard.talents(config().region, p.slug)).active); } catch { /* queda sin confirmar */ } }
      // Si la API no la da, se usa la última que se eligió para este personaje en este rol.
      spec ??= runs().findLast((r) => r.players.some((x) => x.slug === p.slug && x.role === body.role && x.spec))
        ?.players.find((x) => x.slug === p.slug).spec ?? null;
      // Se valida después de los await: dos altas a la vez no pueden pasarse del cupo.
      need(!run.players.some((x) => x.slug === p.slug), 409, `${p.name} ya está en el grupo.`);
      need(run.players.length < size, 409, `El grupo ya tiene ${size} jugadores.`);
      run.players.push({ slug: p.slug, name: p.name, cls: p.cls, role: body.role, spec }); saveRuns();
      return view(run);
    },
    'PATCH /api/runs/:id/players/:slug': ({ params, body }) => {
      const run = findRun(params.id);
      const p = need(run.players.find((x) => x.slug === params.slug), 404, 'Ese personaje no está en el grupo.');
      if ('spec' in body) {
        need(body.spec === null || specsFor(p.cls, p.role).includes(body.spec), 400, 'Esa spec no corresponde a su rol.');
        p.spec = body.spec;
      }
      if ('trust' in body) p.trust = Boolean(body.trust);
      saveRuns();
      return view(run);
    },
    'DELETE /api/runs/:id/players/:slug': ({ params }) => {
      const run = findRun(params.id);
      need(!run.drops.some((d) => d.player === params.slug), 409, 'Ya tiene loot asignado; quítaselo antes de sacarlo del grupo.');
      run.players = run.players.filter((x) => x.slug !== params.slug);
      if (!run.players.length) run.complete = false;
      saveRuns();
      return view(run);
    },
    'GET /api/runs/:id/review': ({ params }) => review(findRun(params.id)),
    'POST /api/runs/:id/scan': async ({ params, body }) => {
      const run = findRun(params.id);
      need(canScan(), 409, 'Con la lista de personajes pegada a mano no hay de dónde leer el equipo.');
      const failure = await scanPlayers(run.players.filter((p) => !body.players || body.players.includes(p.slug)));
      if (failure) throw failure;
      return review(run);
    },
    'GET /api/runs/:id/recommend/:item': ({ params }) => {
      const run = findRun(params.id), item = need(game.items[params.item], 404, 'Ítem desconocido.'), gear = gearFor(run);
      return { ranking: recommend({ item, players: run.players, bis: bis(), gear, received: lootCount(run) }).map((r) => ({
        ...r, gear: gear[r.player].state, looks: gear[r.player].looks,
        worn: r.worn && itemCard(r.worn.id, r.worn), pieceCard: r.pieceId && r.pieceId !== item.id ? itemCard(r.pieceId) : null,
      })) };
    },
    'POST /api/runs/:id/drops': ({ params, body }) => {
      const run = findRun(params.id);
      const boss = need(raidById(run.raid).bosses.find((b) => b.id === body.boss), 400, 'Ese jefe no es de esta raid.');
      need(boss.loot.includes(body.item), 400, 'Ese ítem no lo suelta este jefe.');
      need(body.player === null || run.players.some((p) => p.slug === body.player), 400, 'Ese personaje no está en el grupo.');
      run.drops.push({ id: crypto.randomUUID().slice(0, 8), boss: boss.id, item: body.item, player: body.player, at: now().toISOString() }); saveRuns();
      return view(run);
    },
    'DELETE /api/runs/:id/drops/:drop': ({ params }) => {
      const run = findRun(params.id);
      run.drops = run.drops.filter((d) => d.id !== params.drop); saveRuns();
      return view(run);
    },
  };

  const table = Object.entries(routes).map(([key, handler]) => {
    const [method, pattern] = key.split(' ');
    return { method, parts: pattern.split('/'), handler };
  });
  function match(method, pathname) {
    const parts = pathname.split('/');
    for (const r of table) {
      if (r.method !== method || r.parts.length !== parts.length) continue;
      const params = {};
      if (r.parts.every((p, i) => (p[0] === ':' ? ((params[p.slice(1)] = decodeURIComponent(parts[i])), true) : p === parts[i]))) return { handler: r.handler, params };
    }
    return null;
  }

  /** Ejecuta una ruta. Lanza ApiError si algo no se puede hacer. */
  return async (method, url, body = {}) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    const hit = need(match(method, pathname), 404, 'Ruta desconocida.');
    need(method === 'GET' || canEdit(), 403, 'Solo los oficiales pueden hacer cambios.');
    return hit.handler({ params: hit.params, query: searchParams, body });
  };
}
