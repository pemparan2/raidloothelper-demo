import { number, plural, t } from './i18n.js';
import { api, cards, h, icon, itemType, lockoutLabel, question, ROLE, say, SLOTS, when } from './ui.js';
import { withTip } from './tooltip.js';

const art = (name) => `img/art/${name}.webp`;
const raidOf = (ctx, id) => ctx.boot.raids.find((r) => r.id === id);
const who = (ctx, p, tag = 'span') => h(`${tag}.who`, { style: { '--c': ctx.boot.classes[p.cls].color } }, p.name);
/** El nombre que le pusieron o, si no tiene, el de la raid con su número de grupo. */
const runName = (raid, run) => run.name || (run.groups > 1 ? t`${raid.name}, grupo ${run.group}` : raid.name);
const fullName = (raid, run) => (run.name ? `${run.name}, ${raid.name}` : runName(raid, run));

// Lo que se eligió para una raid que todavía no se guarda. Se olvida al crearla o al volver al inicio.
const draft = { name: '', week: null };
const forget = () => Object.assign(draft, { name: '', week: null });

const weekLabel = (ctx, w) => (w.id === ctx.boot.lockout.id ? t`${lockoutLabel(w)} (este lockout)` : lockoutLabel(w));
/** Selector de semana. `chosen` puede ser anterior a las que se ofrecen, si la raid es vieja. */
function weekSelect(ctx, chosen, onpick) {
  const { weeks } = ctx.boot, all = weeks.some((w) => w.id === chosen.id) ? weeks : [chosen, ...weeks];
  return h('select', { name: 'week', onchange: (e) => onpick(all.find((w) => w.id === e.target.value)) }, all.map((w) => h('option', { value: w.id, selected: w.id === chosen.id }, weekLabel(ctx, w))));
}

// Emblemas dibujados con el mismo trazo que las láminas.
const EMBLEM = {
  tank: 'M32 6 54 13v17c0 14-9 23-22 28C19 53 10 44 10 30V13zM32 6v52M10 28h44',
  healer: 'M25 8h14v17h17v14H39v17H25V39H8V25h17z',
  dps: 'M10 8l30 30M8 10l4-4M34 44l10-10M41 41l13 13M54 8 24 38M56 10l-4-4M30 44 20 34M23 41 10 54',
};
const emblem = (d) => {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('class', 'emblem'); p.setAttribute('d', d); svg.append(p);
  return svg;
};

export function home(ctx) {
  forget();
  return {
    hue: 'home',
    body: [question(t`¿Qué quieres hacer?`), cards([
      { title: t`Nueva Raid`, image: art('nueva'), onclick: () => ctx.go('/nueva') },
      { title: t`Ver Raids`, image: art('historial'), onclick: () => ctx.go('/raids') },
    ], '.big')],
  };
}

/** Lo que ve quien quiere hacer cambios sin ser oficial. Al aceptar la clave, la aplicación sigue en la página que pidió. */
export function officer(ctx) {
  const error = h('p.error', { role: 'alert' });
  const input = h('input.search', { type: 'password', name: 'key', placeholder: t`Clave de oficiales`, 'aria-label': t`Clave de oficiales`, autocomplete: 'current-password', required: true, 'data-focus': true });
  const enter = h('button.primary', t`Entrar`);
  return {
    hue: 'home', back: '/', title: t`Oficiales`,
    body: [question(t`¿Eres oficial?`, t`Solo los oficiales arman grupos y asignan loot. Para ver las raids no hace falta clave.`),
      h('form.enter', { onsubmit: async (e) => {
        e.preventDefault(); error.textContent = ''; enter.disabled = true;
        try { await api('POST', '/api/session', { key: input.value }); } catch (err) { error.textContent = err.message; input.select(); }
        enter.disabled = false;
      } }, input, enter, error)],
  };
}

export function pickRaid(ctx) {
  return {
    hue: 'home', back: '/', title: t`Nueva raid`,
    body: [h('div.question', h('h1', t`¿A qué raid van?`), ctx.boot.weeks && h('label.when', t`Semana`, ' ', weekSelect(ctx, draft.week ?? ctx.boot.lockout, (w) => { draft.week = w; }))), cards(ctx.boot.raids.map((r) => ({
      title: r.name, note: t`${r.size} jugadores`, image: art(r.id), onclick: () => ctx.go(`/nueva/${r.id}`),
    })))],
  };
}

// --- Armado del grupo -------------------------------------------------------

function rosterList(ctx, state, { change, close }) {
  const { classes, specs } = ctx.boot, players = state.run?.players ?? [];
  const specPicker = (p) => {
    const options = Object.entries(specs).filter(([, s]) => s.cls === p.cls && s.role === p.role);
    if (options.length === 1) return h('span.spec', t(options[0][1].name));
    return h('select.spec', { 'aria-label': t`Spec de ${p.name}`, onchange: (e) => change(() => api('PATCH', `/api/runs/${state.run.id}/players/${encodeURIComponent(p.slug)}`, { spec: e.target.value || null })) },
      h('option', { value: '', selected: !p.spec }, t`¿Qué spec?`), options.map(([k, s]) => h('option', { value: k, selected: p.spec === k }, t(s.name))));
  };
  return [
    h('h2', t`Grupo`, ' ', h('span.count', t`${players.length} de ${state.raid.size}`)),
    h('div.pips', { 'aria-hidden': 'true' }, Array.from({ length: state.raid.size }, (_, i) => h('i', players[i] && { style: { background: classes[players[i].cls].color } }))),
    !players.length && h('p.quiet', t`Aquí aparecerán los personajes que vayas sumando.`),
    h('div.scroll', Object.keys(ROLE).map((role) => {
      const list = players.filter((p) => p.role === role);
      return list.length > 0 && h('section', h('h3', t(ROLE[role]), ' ', h('span.count', list.length)), h('ul', list.map((p) => h('li', { 'data-slug': p.slug },
        icon(classes[p.cls].icon, 24), who(ctx, p), specPicker(p),
        h('button.x', { type: 'button', 'aria-label': t`Quitar a ${p.name}`, title: t`Quitar`, onclick: () => change(() => api('DELETE', `/api/runs/${state.run.id}/players/${encodeURIComponent(p.slug)}`)) }, '×')))));
    })),
    players.length === state.raid.size && h('button.primary', { type: 'button', onclick: close }, t`Confirmar grupo`),
    h('p.error', { role: 'alert' }),
  ].filter(Boolean);
}

/** Nombre y semana de la raid. Se dibujan una sola vez, para no interrumpir a quien está escribiendo cuando cambia la lista. */
function rosterDetails(ctx, state, { rename, move }) {
  const name = h('input', { name: 'title', 'aria-label': t`Nombre de la raid`, value: state.run ? state.run.name ?? '' : draft.name, maxLength: 40, autocomplete: 'off', placeholder: t`Ej.: Core del martes`,
    oninput: () => { if (!state.run) draft.name = name.value; },
    onchange: () => rename(name.value.trim()),
    onkeydown: (e) => { if (e.key === 'Enter') name.blur(); } });
  const week = weekSelect(ctx, state.run?.lockout ?? draft.week ?? ctx.boot.lockout, move);
  return {
    el: h('div.details', h('label', h('span', t`Nombre`), name), h('label', h('span', t`Semana`), week)),
    /** Muestra lo guardado, salvo lo que se esté escribiendo en este momento. */
    sync() {
      if (!state.run) return;
      if (document.activeElement !== name) name.value = state.run.name ?? '';
      week.value = state.run.lockout.id;
    },
  };
}

export async function roster(ctx, { id, raid: raidId, role }) {
  const run = id ? await api('GET', `/api/runs/${id}`) : null;
  const raid = raidOf(ctx, run?.raid ?? raidId);
  if (!raid) throw new Error(t`Esa raid no existe.`);
  const state = { run, raid };
  const base = () => (state.run ? `/raid/${state.run.id}/grupo` : `/nueva/${raid.id}`);
  const lockout = () => state.run?.lockout ?? draft.week ?? ctx.boot.lockout;
  const context = () => t`${state.run ? fullName(raid, state.run) : raid.name}, lockout del ${lockoutLabel(lockout())}`;
  let search = { refresh() {}, reload() {} };

  const full = h('p.full.quiet'), list = h('div.list');
  // De a un cambio a la vez, en el orden en que se hicieron: cada uno parte de la respuesta del anterior.
  let queue = Promise.resolve();
  const inTurn = (work) => { const job = queue.then(work); queue = job.catch(() => {}); return job; };
  const fail = (e) => { list.querySelector('.error').textContent = e.message; };
  const change = (work) => inTurn(async () => {
    try { state.run = await work(); draw(); search.refresh(); return true; }
    catch (e) { draw(); fail(e); return false; }
  });
  // un servidor que todavía no se reinició con esta versión no guarda nombre ni semana
  const details = ctx.boot.weeks && rosterDetails(ctx, state, {
    // Se guarda al salir del campo, que puede ser con un clic en otro botón: por eso no se vuelve a dibujar nada que se pueda pulsar.
    rename: (name) => inTurn(async () => {
      if (!state.run || name === (state.run.name ?? '')) return;
      try { state.run = await api('PATCH', `/api/runs/${state.run.id}`, { name }); details.sync(); if (panel.isConnected) ctx.describe(context()); } catch (e) { fail(e); }
    }),
    move: async (w) => {
      if (await change(() => { if (state.run) return api('PATCH', `/api/runs/${state.run.id}`, { week: w.id }); draft.week = w; return null; })) await search.reload();
    },
  });
  const panel = h('aside.panel.roster', { 'aria-label': t`Grupo` }, details?.el, list);
  function draw() {
    full.textContent = state.run?.players.length === raid.size ? t`El grupo ya tiene ${raid.size}. Para cambiar a alguien, quítalo primero de la lista.` : '';
    list.replaceChildren(...rosterList(ctx, state, { change, close: () => ctx.go(`/raid/${state.run.id}/completo`) }));
    details?.sync(); if (panel.isConnected) ctx.describe(context());
  }
  async function add(p) {
    let isNew;
    const ok = await change(async () => {
      isNew = !state.run;
      // La raid recién se guarda cuando entra el primer personaje.
      const target = state.run ?? await api('POST', '/api/runs', { raid: raid.id, name: draft.name, week: draft.week?.id });
      try { return await api('POST', `/api/runs/${target.id}/players`, { slug: p.slug, role }); }
      catch (e) { if (isNew) await api('DELETE', `/api/runs/${target.id}`); throw e; }
    });
    if (!ok) return;
    if (isNew) forget();
    say(t`${p.name} entró al grupo. ${state.run.players.length} de ${raid.size}.`);
    if (isNew) ctx.mark(`${base()}/${role}`);
    list.querySelector(`[data-slug="${CSS.escape(p.slug)}"]`)?.classList.add('fresh');
    if (state.run.players.length === raid.size) ctx.go(`/raid/${state.run.id}/completo`);
  }

  let ask;
  if (!role) {
    ask = [question(t`¿Qué rol vas a sumar?`), full, cards(Object.keys(ROLE).map((r) => ({
      title: t(ROLE[r]), image: art(r), emblem: emblem(EMBLEM[r]), onclick: () => ctx.go(`${base()}/${r}`),
    })), '.three')];
  } else {
    search = await searchBox(ctx, state, role, add, () => lockout().id);
    ask = [question({ tank: t`¿Quién va de tanque?`, healer: t`¿Quién va de healer?`, dps: t`¿Quién va de DPS?` }[role]), full, search.el];
  }
  draw();
  const live = () => inTurn(async () => {
    if (!state.run) return;
    const next = await api('GET', `/api/runs/${state.run.id}`), before = state.run;
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    state.run = next; draw(); search.refresh();
    if (next.lockout.id !== before.lockout.id) await search.reload();
  });
  return {
    live, keep: () => queue, hue: raid.id, title: run ? runName(raid, run) : raid.name, context: context(),
    get back() { return role ? base() : state.run ? `/raid/${state.run.id}` : '/nueva'; },
    body: h('div.split', h('div.ask', ask), panel),
  };
}

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function searchBox(ctx, state, role, add, week) {
  const { classes, specs } = ctx.boot;
  const able = new Set(Object.values(specs).filter((s) => s.role === role).map((s) => s.cls));
  let pool;
  // quién ya hizo la raid depende de la semana
  const load = async () => {
    const { players } = await api('GET', `/api/guild?raid=${state.raid.id}&run=${state.run?.id ?? ''}&week=${week()}`);
    pool = players.filter((p) => able.has(p.cls)).sort((a, b) => a.name.localeCompare(b.name));
  };
  try { await load(); }
  catch (e) { return { el: h('p.notice', e.message, ' ', t`Quien administra el sitio puede resolverlo en la página de configuración.`), refresh() {}, reload() {} }; }
  const results = h('ul.results');
  let busy = false;
  const pick = async (p) => { if (busy) return; busy = true; input.value = ''; await add(p); busy = false; refresh(); input.focus(); };
  const input = h('input.search', {
    type: 'search', name: 'q', placeholder: t`Nombre del personaje`, 'aria-label': t`Nombre del personaje`, autocomplete: 'off', spellcheck: false, 'data-focus': true,
    oninput: () => refresh(), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button:not(:disabled)')?.click(); } },
  });
  function refresh() {
    const inGroup = new Set(state.run?.players.map((p) => p.slug));
    const q = plain(input.value.trim());
    const list = pool.filter((p) => !inGroup.has(p.slug) && plain(p.name).includes(q))
      .sort((a, b) => (b.ready && !b.saved) - (a.ready && !a.saved) || plain(b.name).startsWith(q) - plain(a.name).startsWith(q));
    results.replaceChildren(...(list.length ? list.slice(0, 60).map((p) => h('li', h('button', { type: 'button', disabled: !p.ready || p.saved, onclick: () => pick(p) },
      icon(classes[p.cls].icon, 32), who(ctx, p),
      h('span.quiet', p.saved ? t`Ya la hizo en este lockout` : !p.ready ? t`Nivel ${p.level}` : classes[p.cls].name)))) :
      [h('li.quiet', q ? t`Nadie se llama así entre las clases que pueden ir de ${t(ROLE[role])}.` : t`No queda nadie en la guild que pueda ir de ${t(ROLE[role])}.`)]));
  }
  refresh();
  return { el: h('div.finder', input, results), refresh, reload: async () => { try { await load(); refresh(); } catch (e) { say(e.message); } } };
}

/** Confirmación final: solo existe con el grupo lleno. */
export async function complete(ctx, id) {
  const run = await api('GET', `/api/runs/${id}`), raid = raidOf(ctx, run.raid);
  if (run.players.length < raid.size) return void ctx.go(`/raid/${id}/grupo`, { replace: true });
  return {
    live: true, hue: raid.id, back: `/raid/${id}/grupo`, title: raid.name, context: fullName(raid, run),
    body: [question(t`¿Ya está completo el grupo?`, t`Están los ${raid.size}.`), cards([
      { title: t`Sí`, image: art('si'), onclick: async () => { await api('PATCH', `/api/runs/${id}`, { complete: true }); ctx.go(`/raid/${id}/revision`); } },
      { title: t`No`, image: art('no'), onclick: () => ctx.go(`/raid/${id}/grupo`) },
    ], '.big')],
  };
}

// --- Vista previa: ¿cada uno trae el equipo de su rol? ----------------------

const OPEN = new Set(['mismatch', 'missing']);
const AS_ROLE = { tank: 'de tanque', healer: 'de healer', dps: 'de DPS' };

function finding(ctx, p, r) {
  const { specs } = ctx.boot, role = t(AS_ROLE[p.role]), looks = r.looks && specs[r.looks], worn = looks ? t`equipo de ${t(looks.name)}` : t`otro equipo`;
  const inRole = Object.values(specs).some((s) => s.cls === p.cls && s.role === p.role && s.tree.split(' ')[0] === (r.active ?? '').split(' ')[0]);
  if (r.state === 'missing') return [t`Blizzard no entregó su equipo.`, t`Suele resolverse cuando entra al juego y vuelve a salir.`];
  if (r.state === 'talents') return [t`Sus talentos activos son de ${r.active}, pero lleva equipo ${role}.`, t`Se usa ese equipo para comparar.`];
  if (r.state === 'saved') return [!r.active ? t`Blizzard no entregó su equipo actual.` : looks ? t`Se desconectó en ${r.active}, con ${worn}.` : t`Se desconectó en ${r.active}.`, t`Se usa su equipo ${role} leído ${when(r.using)}.`];
  if (r.state === 'trusted') return [t`Se desconectó en ${r.active}, con ${worn}.`, t`Confirmaste que lo use para comparar.`];
  return [inRole ? t`Está en ${r.active}, pero lleva ${worn}.` : t`Se desconectó en ${r.active ?? t`otra spec`}, con ${worn}.`,
    inRole ? t`Pídele que se ponga su equipo ${role} y se desconecte.`
      : r.second ? t`Su otra spec sí es ${role}: pídele que se cambie a ella con su equipo y se desconecte.`
        : r.other ? t`Ninguna de sus dos specs es ${role}. ¿Es el rol correcto?` : t`No tiene una spec ${role}. ¿Es el rol correcto?`];
}

export async function revision(ctx, id) {
  const { kept } = ctx;
  let data = await api('GET', `/api/runs/${id}/review`);
  if (!data.canScan) return void ctx.go(`/raid/${id}/jefes`, { replace: true });
  const raid = raidOf(ctx, data.run.raid), { classes, specs } = ctx.boot, stage = h('div.review');
  let reading = null, asked;
  const next = (text, cls = 'primary') => h(`button.${cls}`, { type: 'button', onclick: () => ctx.go(`/raid/${id}/jefes`) }, text);

  async function read(players, already = null) {
    const n = players?.length ?? data.players.length;
    asked = players; reading = already ?? api('POST', `/api/runs/${id}/scan`, { players });
    stage.replaceChildren(question(n === 1 ? t`Leyendo su equipo…` : t`Leyendo el equipo de los ${n}…`, t`Talentos y equipo, desde Blizzard.`));
    try { data = await reading; draw(); }
    catch (e) {
      stage.replaceChildren(question(t`No se pudo leer el equipo.`, e.message),
        h('div.actions', h('button.primary', { type: 'button', onclick: () => read(players) }, t`Intentar de nuevo`), next(t`Continuar sin comparar`, 'secondary')));
    }
    reading = null;
  }
  async function trust(slug, value) {
    try { await api('PATCH', `/api/runs/${id}/players/${encodeURIComponent(slug)}`, { trust: value }); data = await api('GET', `/api/runs/${id}/review`); draw(); }
    catch (e) { say(e.message); }
  }
  function draw() {
    const of = Object.fromEntries(data.run.players.map((p) => [p.slug, p]));
    const open = data.players.filter((r) => OPEN.has(r.state)), notes = data.players.filter((r) => !OPEN.has(r.state) && r.state !== 'ok'), fine = data.players.filter((r) => r.state === 'ok');
    const at = data.players.map((r) => r.at).filter(Boolean).sort().at(-1);
    const row = (r) => {
      const p = of[r.slug], [what, then] = finding(ctx, p, r);
      return h('li', icon(classes[p.cls].icon, 44),
        h('div.text', h('p', who(ctx, p), h('span.quiet', ` ${t`va ${t(AS_ROLE[p.role])}`}${p.spec ? `, ${t(specs[p.spec].name)}` : ''}${r.seen ? `; ${t`última conexión ${when(r.seen)}`}` : ''}`)), h('p', what), h('p.quiet', then)),
        r.state === 'mismatch' && h('button.link', { type: 'button', onclick: () => trust(r.slug, true) }, t`Usar este equipo igual`),
        r.state === 'trusted' && h('button.link', { type: 'button', onclick: () => trust(r.slug, false) }, t`Deshacer`));
    };
    const title = open.length ? plural(open.length, 'personaje quizá no trae el equipo de su rol', 'personajes quizá no traen el equipo de su rol')
      : notes.length ? t`Hay equipo de su rol para comparar a todos` : t`Los ${data.players.length} traen el equipo de su rol`;
    say(title);
    stage.replaceChildren(...[
      question(title, [at && t`Leído ${when(at)}.`, t`Blizzard muestra a cada uno como estaba al desconectarse.`].filter(Boolean).join(' ')),
      open.length > 0 && h('ul.checks', open.map(row)),
      open.length > 0 && h('p.quiet.aside', t`Puedes seguir igual: aparecerán en las recomendaciones, pero sin porcentaje de mejora.`),
      h('div.actions', next(t`Continuar al loot`), h('button.secondary', { type: 'button', onclick: () => read(open.length ? open.map((r) => r.slug) : undefined) }, t`Volver a leer`)),
      notes.length > 0 && h('details.more', { open: !open.length }, h('summary', t`Con equipo de su rol, pero ojo`, ' ', h('span.count', notes.length)), h('ul.checks', notes.map(row))),
      fine.length > 0 && (open.length > 0 || notes.length > 0) && h('details.more', h('summary', t`Sin observaciones`, ' ', h('span.count', fine.length)),
        h('ul.names', fine.map((r) => h('li', icon(classes[of[r.slug].cls].icon, 22), who(ctx, of[r.slug]))))),
    ].filter(Boolean));
  }

  if (kept?.reading) read(kept.players, kept.reading);
  else if (data.pending.length) read(data.pending.length === data.players.length ? undefined : data.pending);
  else draw();
  async function live() {
    const now = await api('GET', `/api/runs/${id}/review`);
    if (reading || JSON.stringify(now) === JSON.stringify(data)) return;
    data = now; draw();
  }
  return { live, keep: () => reading && { reading, players: asked }, hue: raid.id, back: `/raid/${id}`, title: t`Equipo del grupo`, context: fullName(raid, data.run), body: stage };
}

// --- Asignador de loot ------------------------------------------------------

export async function bosses(ctx, id) {
  const { run, canScan, players } = await api('GET', `/api/runs/${id}/review`), raid = raidOf(ctx, run.raid), blind = canScan && ctx.canEdit ? players.filter((r) => OPEN.has(r.state)).length : 0;
  return {
    live: true, hue: raid.id, back: `/raid/${id}`, title: t`Asignador de loot`, context: t`Asignador de loot, ${fullName(raid, run)}`,
    body: [question(ctx.canEdit ? t`¿Qué jefe derrotaron?` : t`¿Qué jefe quieres ver?`, blind > 0 && [plural(blind, 'personaje sin equipo de su rol para comparar.', 'personajes sin equipo de su rol para comparar.'), ' ', h('button.link', { type: 'button', onclick: () => ctx.go(`/raid/${id}/revision`) }, t`Revisar`)]), cards(raid.bosses.map((b) => {
      const n = run.drops.filter((d) => d.boss === b.id).length;
      return { small: true, title: b.name, image: `img/bosses/${b.id}.webp`, emblem: raid.bosses.length > 1 && icon(b.icon, 64, '.sigil'), badge: n > 0 && plural(n, 'ítem', 'ítems'), onclick: () => ctx.go(`/raid/${id}/jefes/${b.id}`) };
    }), raid.bosses.length > 1 ? '.many' : '.big')],
  };
}

/** "+2,5%"; "≈" si se calculó por estadísticas; "o más" si lo que lleva tiene un efecto que no se puede medir. */
function gain(r) {
  if (!(r.gain > 0) || r.status === 'covered') return '';
  const n = `+${number(r.gain)}%`;
  return r.how === 'about' ? `≈ ${n}` : r.how === 'atleast' ? t`${n} o más` : n;
}

/** Por qué está en la lista: su puesto en el ranking BiS y lo que ya recibió. */
function reason(r) {
  const out = [];
  if (r.rank) out.push(t`${r.rank === 1 ? 'BiS' : t`Opción ${r.rank} de ${r.of}`} en ${t(SLOTS[r.slot]).toLowerCase()} para ${t(r.specName)}` + (r.assumed ? ` ${t`(spec sin confirmar)`}` : ''));
  else if (r.status === 'upgrade' || r.status === 'unlisted') out.push(r.specName ? t`Fuera de la lista BiS de ${t(r.specName)}` : t`Fuera de la lista BiS de su spec`);
  if (r.received) out.push(plural(r.received, 'ítem recibido este lockout', 'ítems recibidos este lockout'));
  return out.join('; ');
}

const gear = (label, card) => h('span.gear', { 'data-q': card.quality }, h('span.verb', label), withTip(icon(card.icon, 26), card, { focusable: true }), h('span.name', card.name));
/** Lo que lleva puesto en ese hueco, o por qué no se sabe. */
function wearing(ctx, r) {
  if (r.status === 'owned') return t`Ya lo tiene`;
  if (r.worn) return gear(t`Lleva`, r.worn);
  if (r.versus === null) return t`No lleva nada ahí`;
  if (r.status === 'nodata') return '';
  if (r.gear === 'mismatch') return r.looks ? t`Se leyó su equipo de ${t(ctx.boot.specs[r.looks].name)}` : t`Se leyó su equipo de otra spec`;
  if (r.gear === 'missing') return t`Sin equipo leído`;
  return r.slot === 'offhand' ? t`Lleva un arma de dos manos` : '';
}

export async function loot(ctx, id, bossId) {
  const { kept } = ctx;
  let run = await api('GET', `/api/runs/${id}`);
  const raid = raidOf(ctx, run.raid), boss = raid.bosses.find((b) => b.id === +bossId), { items, cards: sheets, faction, classes, specs, bis } = ctx.boot;
  if (!boss) throw new Error(t`Ese jefe no es de esta raid.`);
  const { canEdit } = ctx;
  const byslug = (slug) => run.players.find((p) => p.slug === slug);
  const list = boss.loot.map((i) => items[i]).filter((i) => !i.faction || i.faction === faction);
  const grid = h('div.loot'), panel = h('aside.panel.advice', { 'aria-label': t`Recomendación` });
  let selected = null, asked = 0, chosen = null;

  const receiver = (d) => (d.player ? (byslug(d.player) ? who(ctx, byslug(d.player)) : d.player) : h('span.quiet', t`Nadie lo quiso`));
  function drawGrid() {
    grid.replaceChildren(...list.map((it) => {
      const drops = run.drops.filter((d) => d.boss === boss.id && d.item === it.id);
      return h('button.item', { type: 'button', 'aria-pressed': String(selected === it.id), 'data-q': it.quality, onclick: () => select(it.id) },
        withTip(icon(it.icon, 48), sheets[it.id]), h('span.text', h('span.name', it.name), h('span.quiet', itemType(it)), drops.map((d) => h('span.given', t`Para`, ' ', receiver(d)))));
    }));
  }
  const act = async (promise, done) => {
    try { run = await promise; say(done); drawGrid(); await select(selected); }
    catch (e) { panel.querySelector('.error').textContent = e.message; }
  };
  const assign = (it, slug) => act(api('POST', `/api/runs/${id}/drops`, { boss: boss.id, item: it.id, player: slug }), slug ? t`${it.name} para ${byslug(slug).name}.` : t`${it.name} queda sin asignar.`);

  async function select(itemId, quiet = false, keep = quiet && chosen?.dataset.slug) {
    const mine = ++asked, it = items[itemId];
    chosen = null;
    if (selected !== itemId) { selected = itemId; drawGrid(); grid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); panel.replaceChildren(h('p.quiet', t`Comparando con el grupo…`)); }
    let ranking;
    try { ({ ranking } = await api('GET', `/api/runs/${id}/recommend/${itemId}`)); }
    catch (e) { if (mine === asked) panel.replaceChildren(h('p.error', e.message)); return; }
    if (mine !== asked) return;
    const drops = run.drops.filter((d) => d.boss === boss.id && d.item === itemId);
    const of = (...states) => ranking.filter((r) => states.includes(r.status)), better = of('upgrade');
    const person = (r) => {
      const p = byslug(r.player), assignTo = h('button.primary.assign', { type: 'button', 'aria-label': t`Asignar ${it.name} a ${p.name}`, onclick: (e) => { e.stopPropagation(); assign(it, p.slug); } }, t`Asignar`);
      const pick = h(canEdit ? 'button.pick' : 'div.pick', canEdit ? { type: 'button', 'aria-expanded': 'false' } : {}, icon(classes[p.cls].icon, 32), h('span.text', who(ctx, p), h('span.quiet', reason(r) || classes[p.cls].name)), gain(r) && h('span.gain', gain(r)));
      const lines = [r.pieceCard && gear(t`Recibe`, r.pieceCard), wearing(ctx, r)].filter(Boolean);
      const row = h(`li.person${canEdit ? '' : '.readonly'}`, { 'data-slug': p.slug, onclick: canEdit && (() => {
        const again = chosen === row;
        if (chosen) { chosen.classList.remove('chosen'); chosen.querySelector('.pick').setAttribute('aria-expanded', 'false'); chosen.querySelector('.assign').remove(); chosen = null; }
        if (again) return;
        chosen = row; row.classList.add('chosen'); pick.setAttribute('aria-expanded', 'true'); row.append(assignTo); if (!quiet) row.scrollIntoView({ block: 'nearest' });
      }) }, pick, lines.map((l) => h('p.quiet.line', l)));
      return row;
    };
    const people = (title, rows) => rows.length > 0 && h('section', h('h3', title), h('ul.people', rows.map(person)));
    const equippable = it.slot || it.token || it.rewards;
    const missing = [...new Set(of('nodata').flatMap((r) => { const p = byslug(r.player); return Object.entries(specs).filter(([k, s]) => (p.spec ? k === p.spec : s.cls === p.cls && s.role === p.role) && !bis[k]).map(([, s]) => `${classes[s.cls].name} ${t(s.name)}`); }))];

    panel.replaceChildren(...[
      h('div.subject', { 'data-q': it.quality }, withTip(icon(it.icon, 56), sheets[it.id], { focusable: true }), h('div', h('h2', it.name), h('p.quiet', `${itemType(it)}${it.slot || it.token ? `, ${t`nivel ${it.ilvl}`}` : ''}`))),
      drops.length > 0 && h('ul.done', drops.map((d) => h('li', h('span', t`Asignado a`, ' ', receiver(d)), canEdit && h('button.link', { type: 'button', onclick: () => act(api('DELETE', `/api/runs/${id}/drops/${d.id}`), t`Se deshizo la asignación de ${it.name}.`) }, t`Deshacer`)))),
      canEdit && drops.length > 0 && h('p.quiet', t`¿Cayó otra copia? Elige a quién va.`),
      equippable && !better.length && h('p.notice', !ranking.length ? t`Nadie del grupo puede usarlo.` : of('nodata').length ? t`Todavía no puedo recomendar a nadie: faltan listas BiS.` : t`No es upgrade para nadie del grupo.`),
      people(t`Es upgrade para`, better),
      (equippable || canEdit) && people(equippable ? t`Sin lista BiS para comparar` : t`Elige a quién va`, of('nodata')),
      equippable && missing.length > 0 && h('p.quiet.gap', missing.length > 4 ? t`Falta cargar: ${missing.slice(0, 4).join(', ')} y ${missing.length - 4} más.` : t`Falta cargar: ${missing.join(', ')}.`),
      people(t`No es upgrade para`, of('unlisted', 'covered', 'owned')),
      better.some((r) => r.how === 'about') && h('p.quiet.gap', t`≈ calculado por estadísticas; el resto lo publica wowtbc.gg.`),
      canEdit && h('button.link', { type: 'button', onclick: () => assign(it, null) }, t`Nadie lo quiso`),
      h('p.error', { role: 'alert' }),
    ].filter(Boolean));
    if (keep) panel.querySelector(`[data-slug="${CSS.escape(keep)}"]`)?.click();
    if (!quiet && matchMedia('(max-width: 900px)').matches) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  drawGrid();
  if (kept?.item) await select(kept.item, true, kept.person); else panel.append(h('p.quiet', t`Elige un ítem para ver a quién le sirve más.`));
  async function live() {
    run = await api('GET', `/api/runs/${id}`);
    drawGrid();
    if (selected) await select(selected, true);
  }
  return {
    live, keep: () => ({ item: selected, person: chosen?.dataset.slug }), hue: raid.id, back: `/raid/${id}/jefes`, title: boss.name, context: t`Asignador de loot, ${fullName(raid, run)}`,
    body: h('div.split', h('div.ask', question(t`¿Qué cayó de ${boss.name}?`), grid), panel),
  };
}

// --- Ver raids --------------------------------------------------------------

export async function runList(ctx) {
  const runs = await api('GET', '/api/runs');
  if (!runs.length) return { live: true, hue: 'raids', back: '/', title: 'Raids', body: [question(t`Todavía no hay raids registradas.`), cards([{ title: t`Nueva Raid`, image: art('nueva'), onclick: () => ctx.go('/nueva') }])] };
  const weeks = Map.groupBy(runs, (r) => r.lockout.id);
  return {
    live: true, hue: 'raids', back: '/', title: 'Raids',
    body: [question(t`¿Qué raid quieres ver?`), ...[...weeks.values()].map((list) => h('section.week',
      h('h2', list[0].current ? t`Este lockout` : 'Lockout', h('span.quiet', ' ', list[0].current ? lockoutLabel(list[0].lockout) : t`del ${lockoutLabel(list[0].lockout)}`)),
      cards(list.map((r) => { const raid = raidOf(ctx, r.raid); return { title: runName(raid, r), note: [r.name && raid.name, r.drops.length ? plural(r.drops.length, 'ítem repartido', 'ítems repartidos') : t`Sin loot todavía`].filter(Boolean).join('. '), image: art(raid.id), onclick: () => ctx.go(`/raid/${r.id}`) }; }))))],
  };
}

export async function summary(ctx, id) {
  const run = await api('GET', `/api/runs/${id}`), raid = raidOf(ctx, run.raid), { items } = ctx.boot;
  const killed = raid.bosses.filter((b) => run.drops.some((d) => d.boss === b.id));
  const drop = h('button.link.danger', { type: 'button', onclick: async () => {
    if (!drop.dataset.sure) { drop.dataset.sure = '1'; drop.textContent = t`Confirmar: eliminar la raid y su loot`; return; }
    await api('DELETE', `/api/runs/${id}`); ctx.go('/raids', { replace: true });
  } }, t`Eliminar raid`);
  return {
    live: true, hue: raid.id, back: '/raids', title: runName(raid, run), context: t`Lockout del ${lockoutLabel(run.lockout)}`,
    body: [
      question(runName(raid, run), `${run.name ? `${raid.name}. ` : ''}${t`${plural(run.players.length, 'jugador', 'jugadores')} de ${raid.size}, ${plural(run.drops.length, 'ítem repartido', 'ítems repartidos')}`}`),
      !ctx.canEdit ? run.players.length > 0 && h('div.actions', h('button.secondary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/jefes`) }, t`Ver a quién le sirve el loot`))
        : run.complete ? h('div.actions', h('button.primary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/${run.unread ? 'revision' : 'jefes'}`) }, t`Asignar loot`),
        h('button.secondary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/grupo`) }, t`Editar grupo`),
        ctx.boot.canScan && h('button.secondary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/revision`) }, t`Revisar equipo`))
        : run.players.length === raid.size ? h('div.actions', h('button.primary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/completo`) }, t`Confirmar grupo`), h('button.secondary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/grupo`) }, t`Editar grupo`))
          : h('div.actions', h('button.primary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/grupo`) }, t`Seguir armando el grupo`),
            run.players.length > 0 && h('button.secondary', { type: 'button', onclick: async () => { await api('PATCH', `/api/runs/${id}`, { complete: true }); ctx.go(`/raid/${id}/revision`); } }, t`Ir con ${run.players.length}`)),
      killed.length ? h('div.log', killed.map((b) => h('section', h('h2', b.name), h('ul', run.drops.filter((d) => d.boss === b.id).map((d) => {
        const it = items[d.item], p = run.players.find((x) => x.slug === d.player);
        return h('li', { 'data-q': it.quality }, icon(it.icon, 32), h('span.name', it.name), p ? who(ctx, p) : h('span.quiet', t`Nadie lo quiso`));
      }))))) : h('p.quiet', ctx.canEdit ? t`Cuando asignes loot, aparecerá aquí por jefe.` : t`Cuando se asigne loot, aparecerá aquí por jefe.`),
      ctx.canEdit && drop,
    ].filter(Boolean),
  };
}
