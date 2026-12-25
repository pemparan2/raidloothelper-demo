import { api, card, cards, h, icon, itemType, lockoutLabel, plural, question, ROLE, say, SLOTS, when } from './ui.js';
import { withTip } from './tooltip.js';

const art = (name) => `img/art/${name}.webp`;
const raidOf = (ctx, id) => ctx.boot.raids.find((r) => r.id === id);
const who = (ctx, p, tag = 'span') => h(`${tag}.who`, { style: { '--c': ctx.boot.classes[p.cls].color } }, p.name);
const groupName = (raid, run) => (run.groups > 1 ? `${raid.name}, grupo ${run.group}` : raid.name);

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
  return {
    hue: 'home',
    body: [question('¿Qué quieres hacer?'), cards([
      { title: 'Nueva Raid', image: art('nueva'), onclick: () => ctx.go('/nueva') },
      { title: 'Ver Raids', image: art('historial'), onclick: () => ctx.go('/raids') },
    ], '.big')],
  };
}

export function pickRaid(ctx) {
  return {
    hue: 'home', back: '/', title: 'Nueva raid', context: `Lockout del ${lockoutLabel(ctx.boot.lockout)}`,
    body: [question('¿A qué raid van?'), cards(ctx.boot.raids.map((r) => ({
      title: r.name, note: `${r.size} jugadores`, image: art(r.id), onclick: () => ctx.go(`/nueva/${r.id}`),
    })))],
  };
}

// --- Armado del grupo -------------------------------------------------------

function rosterPanel(ctx, state, { change, close }) {
  const { classes, specs } = ctx.boot, players = state.run?.players ?? [];
  const specPicker = (p) => {
    const options = Object.entries(specs).filter(([, s]) => s.cls === p.cls && s.role === p.role);
    if (options.length === 1) return h('span.spec', options[0][1].name);
    return h('select.spec', { 'aria-label': `Spec de ${p.name}`, onchange: (e) => change(api('PATCH', `/api/runs/${state.run.id}/players/${encodeURIComponent(p.slug)}`, { spec: e.target.value || null })) },
      h('option', { value: '', selected: !p.spec }, '¿Qué spec?'), options.map(([k, s]) => h('option', { value: k, selected: p.spec === k }, s.name)));
  };
  return h('aside.panel', { 'aria-label': 'Grupo' },
    h('h2', 'Grupo ', h('span.count', `${players.length} de ${state.raid.size}`)),
    h('div.pips', { 'aria-hidden': 'true' }, Array.from({ length: state.raid.size }, (_, i) => h('i', players[i] && { style: { background: classes[players[i].cls].color } }))),
    !players.length && h('p.quiet', 'Aquí aparecerán los personajes que vayas sumando.'),
    h('div.scroll', Object.keys(ROLE).map((role) => {
      const list = players.filter((p) => p.role === role);
      return list.length > 0 && h('section', h('h3', `${ROLE[role]} `, h('span.count', list.length)), h('ul', list.map((p) => h('li', { 'data-slug': p.slug },
        icon(classes[p.cls].icon, 24), who(ctx, p), specPicker(p),
        h('button.x', { type: 'button', 'aria-label': `Quitar a ${p.name}`, title: 'Quitar', onclick: () => change(api('DELETE', `/api/runs/${state.run.id}/players/${encodeURIComponent(p.slug)}`)) }, '×')))));
    })),
    players.length === state.raid.size && h('button.primary', { type: 'button', onclick: close }, 'Confirmar grupo'),
    h('p.error', { role: 'alert' }));
}

export async function roster(ctx, { id, raid: raidId, role }) {
  const run = id ? await api('GET', `/api/runs/${id}`) : null;
  const raid = raidOf(ctx, run?.raid ?? raidId);
  if (!raid) throw new Error('Esa raid no existe.');
  const state = { run, raid };
  const base = () => (state.run ? `/raid/${state.run.id}/grupo` : `/nueva/${raid.id}`);
  let panel, refreshSearch = () => {};

  const full = h('p.full.quiet');
  const draw = () => { full.textContent = state.run?.players.length === raid.size ? `El grupo ya tiene ${raid.size}. Para cambiar a alguien, quítalo primero de la lista.` : ''; const next = rosterPanel(ctx, state, { change, close: () => ctx.go(`/raid/${state.run.id}/completo`) }); panel?.replaceWith(next); panel = next; };
  async function change(promise) {
    try { state.run = await promise; draw(); refreshSearch(); return true; }
    catch (e) { draw(); panel.querySelector('.error').textContent = e.message; return false; }
  }
  async function add(p) {
    const isNew = !state.run;
    const ok = await change((async () => {
      // La raid recién se guarda cuando entra el primer personaje.
      const target = state.run ?? await api('POST', '/api/runs', { raid: raid.id });
      try { return await api('POST', `/api/runs/${target.id}/players`, { slug: p.slug, role }); }
      catch (e) { if (isNew) await api('DELETE', `/api/runs/${target.id}`); throw e; }
    })());
    if (!ok) return;
    say(`${p.name} entró al grupo. ${state.run.players.length} de ${raid.size}.`);
    if (isNew) ctx.mark(`${base()}/${role}`);
    panel.querySelector(`[data-slug="${CSS.escape(p.slug)}"]`)?.classList.add('fresh');
    if (state.run.players.length === raid.size) ctx.go(`/raid/${state.run.id}/completo`);
  }

  let ask;
  if (!role) {
    ask = [question('¿Qué rol vas a sumar?'), full, cards(Object.keys(ROLE).map((r) => ({
      title: ROLE[r], image: art(r), emblem: emblem(EMBLEM[r]), onclick: () => ctx.go(`${base()}/${r}`),
    })), '.three')];
  } else {
    const search = await searchBox(ctx, state, role, add);
    refreshSearch = search.refresh;
    ask = [question({ tank: '¿Quién va de tanque?', healer: '¿Quién va de healer?', dps: '¿Quién va de DPS?' }[role]), full, search.el];
  }
  draw();
  return {
    hue: raid.id, title: raid.name, context: run ? `${groupName(raid, run)}, lockout del ${lockoutLabel(run.lockout)}` : `${raid.name}, lockout del ${lockoutLabel(ctx.boot.lockout)}`,
    get back() { return role ? base() : state.run ? `/raid/${state.run.id}` : '/nueva'; },
    body: h('div.split', h('div.ask', ask), panel),
  };
}

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function searchBox(ctx, state, role, add) {
  const { classes, specs } = ctx.boot;
  const able = new Set(Object.values(specs).filter((s) => s.role === role).map((s) => s.cls));
  let guild;
  try { guild = (await api('GET', `/api/guild?raid=${state.raid.id}&run=${state.run?.id ?? ''}`)).players; }
  catch (e) { return { el: h('p.notice', e.message, ' Quien administra el sitio puede resolverlo en la página de configuración.'), refresh() {} }; }
  const pool = guild.filter((p) => able.has(p.cls)).sort((a, b) => a.name.localeCompare(b.name));
  const results = h('ul.results');
  let busy = false;
  const pick = async (p) => { if (busy) return; busy = true; input.value = ''; await add(p); busy = false; refresh(); input.focus(); };
  const input = h('input.search', {
    type: 'search', placeholder: 'Nombre del personaje', 'aria-label': 'Nombre del personaje', autocomplete: 'off', spellcheck: false, 'data-focus': true,
    oninput: () => refresh(), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button:not(:disabled)')?.click(); } },
  });
  function refresh() {
    const inGroup = new Set(state.run?.players.map((p) => p.slug));
    const q = plain(input.value.trim());
    const list = pool.filter((p) => !inGroup.has(p.slug) && plain(p.name).includes(q))
      .sort((a, b) => (b.ready && !b.saved) - (a.ready && !a.saved) || plain(b.name).startsWith(q) - plain(a.name).startsWith(q));
    results.replaceChildren(...(list.length ? list.slice(0, 60).map((p) => h('li', h('button', { type: 'button', disabled: !p.ready || p.saved, onclick: () => pick(p) },
      icon(classes[p.cls].icon, 32), who(ctx, p),
      h('span.quiet', p.saved ? 'Ya la hizo en este lockout' : !p.ready ? `Nivel ${p.level}` : classes[p.cls].name)))) :
      [h('li.quiet', q ? `Nadie se llama así entre las clases que pueden ir de ${ROLE[role]}.` : `No queda nadie en la guild que pueda ir de ${ROLE[role]}.`)]));
  }
  refresh();
  return { el: h('div.finder', input, results), refresh };
}

/** Confirmación final: solo existe con el grupo lleno. */
export async function complete(ctx, id) {
  const run = await api('GET', `/api/runs/${id}`), raid = raidOf(ctx, run.raid);
  if (run.players.length < raid.size) return void ctx.go(`/raid/${id}/grupo`, { replace: true });
  return {
    hue: raid.id, back: `/raid/${id}/grupo`, title: raid.name, context: groupName(raid, run),
    body: [question('¿Ya está completo el grupo?', `Están los ${raid.size}.`), cards([
      { title: 'Sí', image: art('si'), onclick: async () => { await api('PATCH', `/api/runs/${id}`, { complete: true }); ctx.go(`/raid/${id}/revision`); } },
      { title: 'No', image: art('no'), onclick: () => ctx.go(`/raid/${id}/grupo`) },
    ], '.big')],
  };
}

// --- Vista previa: ¿cada uno trae el equipo de su rol? ----------------------

const OPEN = new Set(['mismatch', 'missing']);
const AS_ROLE = { tank: 'de tanque', healer: 'de healer', dps: 'de DPS' };

function finding(ctx, p, r) {
  const { specs } = ctx.boot, role = AS_ROLE[p.role], looks = r.looks && specs[r.looks], worn = looks ? `equipo de ${looks.name}` : 'otro equipo';
  const inRole = Object.values(specs).some((s) => s.cls === p.cls && s.role === p.role && s.tree.split(' ')[0] === (r.active ?? '').split(' ')[0]);
  if (r.state === 'missing') return ['Blizzard no entregó su equipo.', 'Suele resolverse cuando entra al juego y vuelve a salir.'];
  if (r.state === 'talents') return [`Sus talentos activos son de ${r.active}, pero lleva equipo ${role}.`, 'Se usa ese equipo para comparar.'];
  if (r.state === 'saved') return [r.active ? `Se desconectó en ${r.active}${looks ? `, con ${worn}` : ''}.` : 'Blizzard no entregó su equipo actual.', `Se usa su equipo ${role} leído ${when(r.using)}.`];
  if (r.state === 'trusted') return [`Se desconectó en ${r.active}, con ${worn}.`, 'Confirmaste que lo use para comparar.'];
  return [inRole ? `Está en ${r.active}, pero lleva ${worn}.` : `Se desconectó en ${r.active ?? 'otra spec'}, con ${worn}.`,
    inRole ? `Pídele que se ponga su equipo ${role} y se desconecte.`
      : r.second ? `Su otra spec sí es ${role}: pídele que se cambie a ella con su equipo y se desconecte.`
        : `${r.other ? 'Ninguna de sus dos specs es' : 'No tiene una spec'} ${role}. ¿Es el rol correcto?`];
}

export async function revision(ctx, id) {
  let data = await api('GET', `/api/runs/${id}/review`);
  if (!data.canScan) return void ctx.go(`/raid/${id}/jefes`, { replace: true });
  const raid = raidOf(ctx, data.run.raid), { classes, specs } = ctx.boot, stage = h('div.review');
  const next = (text, cls = 'primary') => h(`button.${cls}`, { type: 'button', onclick: () => ctx.go(`/raid/${id}/jefes`) }, text);

  async function read(players) {
    const n = players?.length ?? data.players.length;
    stage.replaceChildren(question(n === 1 ? 'Leyendo su equipo…' : `Leyendo el equipo de los ${n}…`, 'Talentos y equipo, desde Blizzard.'));
    try { data = await api('POST', `/api/runs/${id}/scan`, { players }); draw(); }
    catch (e) {
      stage.replaceChildren(question('No se pudo leer el equipo.', e.message),
        h('div.actions', h('button.primary', { type: 'button', onclick: () => read(players) }, 'Intentar de nuevo'), next('Continuar sin comparar', 'secondary')));
    }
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
        h('div.text', h('p', who(ctx, p), h('span.quiet', ` va ${AS_ROLE[p.role]}${p.spec ? `, ${specs[p.spec].name}` : ''}${r.seen ? `; última conexión ${when(r.seen)}` : ''}`)), h('p', what), h('p.quiet', then)),
        r.state === 'mismatch' && h('button.link', { type: 'button', onclick: () => trust(r.slug, true) }, 'Usar este equipo igual'),
        r.state === 'trusted' && h('button.link', { type: 'button', onclick: () => trust(r.slug, false) }, 'Deshacer'));
    };
    const title = open.length ? `${plural(open.length, 'personaje quizá no trae', 'personajes quizá no traen')} el equipo de su rol`
      : notes.length ? 'Hay equipo de su rol para comparar a todos' : `Los ${data.players.length} traen el equipo de su rol`;
    say(title);
    stage.replaceChildren(...[
      question(title, `${at ? `Leído ${when(at)}. ` : ''}Blizzard muestra a cada uno como estaba al desconectarse.`),
      open.length > 0 && h('ul.checks', open.map(row)),
      open.length > 0 && h('p.quiet.aside', 'Puedes seguir igual: aparecerán en las recomendaciones, pero sin porcentaje de mejora.'),
      h('div.actions', next('Continuar al loot'), h('button.secondary', { type: 'button', onclick: () => read(open.length ? open.map((r) => r.slug) : undefined) }, 'Volver a leer')),
      notes.length > 0 && h('details.more', { open: !open.length }, h('summary', 'Con equipo de su rol, pero ojo ', h('span.count', notes.length)), h('ul.checks', notes.map(row))),
      fine.length > 0 && (open.length > 0 || notes.length > 0) && h('details.more', h('summary', 'Sin observaciones ', h('span.count', fine.length)),
        h('ul.names', fine.map((r) => h('li', icon(classes[of[r.slug].cls].icon, 22), who(ctx, of[r.slug]))))),
    ].filter(Boolean));
  }

  if (data.pending.length) read(data.pending.length === data.players.length ? undefined : data.pending);
  else draw();
  return { hue: raid.id, back: `/raid/${id}`, title: 'Equipo del grupo', context: groupName(raid, data.run), body: stage };
}

// --- Asignador de loot ------------------------------------------------------

export async function bosses(ctx, id) {
  const { run, canScan, players } = await api('GET', `/api/runs/${id}/review`), raid = raidOf(ctx, run.raid), blind = canScan ? players.filter((r) => OPEN.has(r.state)).length : 0;
  return {
    hue: raid.id, back: `/raid/${id}`, title: 'Asignador de loot', context: `Asignador de loot, ${groupName(raid, run)}`,
    body: [question('¿Qué jefe derrotaron?', blind > 0 && [`${plural(blind, 'personaje', 'personajes')} sin equipo de su rol para comparar. `, h('button.link', { type: 'button', onclick: () => ctx.go(`/raid/${id}/revision`) }, 'Revisar')]), cards(raid.bosses.map((b) => {
      const n = run.drops.filter((d) => d.boss === b.id).length;
      return { small: true, title: b.name, image: `img/bosses/${b.id}.webp`, emblem: raid.bosses.length > 1 && icon(b.icon, 64, '.sigil'), badge: n > 0 && plural(n, 'ítem', 'ítems'), onclick: () => ctx.go(`/raid/${id}/jefes/${b.id}`) };
    }), raid.bosses.length > 1 ? '.many' : '.big')],
  };
}

const number = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
/** "+2,5%"; "≈" si se calculó por estadísticas; "o más" si lo que lleva tiene un efecto que no se puede medir. */
const gain = (r) => (r.gain > 0 && r.status !== 'covered' ? `${r.how === 'about' ? '≈ ' : ''}+${number.format(r.gain)}%${r.how === 'atleast' ? ' o más' : ''}` : '');

/** Por qué está en la lista: su puesto en el ranking BiS y lo que ya recibió. */
function reason(r) {
  const out = [];
  if (r.rank) out.push(`${r.rank === 1 ? 'BiS' : `Opción ${r.rank} de ${r.of}`} en ${SLOTS[r.slot].toLowerCase()} para ${r.specName}${r.assumed ? ' (spec sin confirmar)' : ''}`);
  else if (r.status === 'upgrade' || r.status === 'unlisted') out.push(`Fuera de la lista BiS de ${r.specName ?? 'su spec'}`);
  if (r.received) out.push(`${plural(r.received, 'ítem recibido', 'ítems recibidos')} este lockout`);
  return out.join('; ');
}

const gear = (label, card) => h('span.gear', { 'data-q': card.quality }, h('span.verb', label), withTip(icon(card.icon, 26), card, { focusable: true }), h('span.name', card.name));
/** Lo que lleva puesto en ese hueco, o por qué no se sabe. */
function wearing(ctx, r) {
  if (r.status === 'owned') return 'Ya lo tiene';
  if (r.worn) return gear('Lleva', r.worn);
  if (r.versus === null) return 'No lleva nada ahí';
  if (r.status === 'nodata') return '';
  if (r.gear === 'mismatch') return r.looks ? `Se leyó su equipo de ${ctx.boot.specs[r.looks].name}` : 'Se leyó su equipo de otra spec';
  if (r.gear === 'missing') return 'Sin equipo leído';
  return r.slot === 'offhand' ? 'Lleva un arma de dos manos' : '';
}

export async function loot(ctx, id, bossId) {
  let run = await api('GET', `/api/runs/${id}`);
  const raid = raidOf(ctx, run.raid), boss = raid.bosses.find((b) => b.id === +bossId), { items, cards: sheets, faction, classes, specs, bis } = ctx.boot;
  if (!boss) throw new Error('Ese jefe no es de esta raid.');
  const byslug = (slug) => run.players.find((p) => p.slug === slug);
  const list = boss.loot.map((i) => items[i]).filter((i) => !i.faction || i.faction === faction);
  const grid = h('div.loot'), panel = h('aside.panel.advice', { 'aria-label': 'Recomendación' });
  let selected = null, asked = 0, chosen = null;

  const receiver = (d) => (d.player ? (byslug(d.player) ? who(ctx, byslug(d.player)) : d.player) : h('span.quiet', 'Nadie lo quiso'));
  function drawGrid() {
    grid.replaceChildren(...list.map((it) => {
      const drops = run.drops.filter((d) => d.boss === boss.id && d.item === it.id);
      return h('button.item', { type: 'button', 'aria-pressed': String(selected === it.id), 'data-q': it.quality, onclick: () => select(it.id) },
        withTip(icon(it.icon, 48), sheets[it.id]), h('span.text', h('span.name', it.name), h('span.quiet', itemType(it)), drops.map((d) => h('span.given', 'Para ', receiver(d)))));
    }));
  }
  const act = async (promise, done) => {
    try { run = await promise; say(done); drawGrid(); await select(selected); }
    catch (e) { panel.querySelector('.error').textContent = e.message; }
  };
  const assign = (it, slug) => act(api('POST', `/api/runs/${id}/drops`, { boss: boss.id, item: it.id, player: slug }), slug ? `${it.name} para ${byslug(slug).name}.` : `${it.name} queda sin asignar.`);

  async function select(itemId) {
    const mine = ++asked, it = items[itemId];
    chosen = null;
    if (selected !== itemId) { selected = itemId; drawGrid(); grid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); panel.replaceChildren(h('p.quiet', 'Comparando con el grupo…')); }
    let ranking;
    try { ({ ranking } = await api('GET', `/api/runs/${id}/recommend/${itemId}`)); }
    catch (e) { if (mine === asked) panel.replaceChildren(h('p.error', e.message)); return; }
    if (mine !== asked) return;
    const drops = run.drops.filter((d) => d.boss === boss.id && d.item === itemId);
    const of = (...states) => ranking.filter((r) => states.includes(r.status)), better = of('upgrade');
    const person = (r) => {
      const p = byslug(r.player), assignTo = h('button.primary.assign', { type: 'button', 'aria-label': `Asignar ${it.name} a ${p.name}`, onclick: (e) => { e.stopPropagation(); assign(it, p.slug); } }, 'Asignar');
      const pick = h('button.pick', { type: 'button', 'aria-expanded': 'false' }, icon(classes[p.cls].icon, 32), h('span.text', who(ctx, p), h('span.quiet', reason(r) || classes[p.cls].name)), gain(r) && h('span.gain', gain(r)));
      const lines = [r.pieceCard && gear('Recibe', r.pieceCard), wearing(ctx, r)].filter(Boolean);
      const row = h('li.person', { onclick: () => {
        const again = chosen === row;
        if (chosen) { chosen.classList.remove('chosen'); chosen.querySelector('.pick').setAttribute('aria-expanded', 'false'); chosen.querySelector('.assign').remove(); chosen = null; }
        if (again) return;
        chosen = row; row.classList.add('chosen'); pick.setAttribute('aria-expanded', 'true'); row.append(assignTo); row.scrollIntoView({ block: 'nearest' });
      } }, pick, lines.map((l) => h('p.quiet.line', l)));
      return row;
    };
    const people = (title, rows) => rows.length > 0 && h('section', h('h3', title), h('ul.people', rows.map(person)));
    const equippable = it.slot || it.token || it.rewards;
    const missing = [...new Set(of('nodata').flatMap((r) => { const p = byslug(r.player); return Object.entries(specs).filter(([k, s]) => (p.spec ? k === p.spec : s.cls === p.cls && s.role === p.role) && !bis[k]).map(([, s]) => `${classes[s.cls].name} ${s.name}`); }))];

    panel.replaceChildren(...[
      h('div.subject', { 'data-q': it.quality }, withTip(icon(it.icon, 56), sheets[it.id], { focusable: true }), h('div', h('h2', it.name), h('p.quiet', `${itemType(it)}${it.slot || it.token ? `, nivel ${it.ilvl}` : ''}`))),
      drops.length > 0 && h('ul.done', drops.map((d) => h('li', h('span', 'Asignado a ', receiver(d)), h('button.link', { type: 'button', onclick: () => act(api('DELETE', `/api/runs/${id}/drops/${d.id}`), `Se deshizo la asignación de ${it.name}.`) }, 'Deshacer')))),
      drops.length > 0 && h('p.quiet', '¿Cayó otra copia? Elige a quién va.'),
      equippable && !better.length && h('p.notice', !ranking.length ? 'Nadie del grupo puede usarlo.' : of('nodata').length ? 'Todavía no puedo recomendar a nadie: faltan listas BiS.' : 'No es upgrade para nadie del grupo.'),
      people('Es upgrade para', better),
      people(equippable ? 'Sin lista BiS para comparar' : 'Elige a quién va', of('nodata')),
      equippable && missing.length > 0 && h('p.quiet.gap', `Falta cargar: ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` y ${missing.length - 4} más` : ''}.`),
      people('No es upgrade para', of('unlisted', 'covered', 'owned')),
      better.some((r) => r.how === 'about') && h('p.quiet.gap', '≈ calculado por estadísticas; el resto lo publica wowtbc.gg.'),
      h('button.link', { type: 'button', onclick: () => assign(it, null) }, 'Nadie lo quiso'),
      h('p.error', { role: 'alert' }),
    ].filter(Boolean));
    if (matchMedia('(max-width: 900px)').matches) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  drawGrid();
  panel.append(h('p.quiet', 'Elige un ítem para ver a quién le sirve más.'));
  return {
    hue: raid.id, back: `/raid/${id}/jefes`, title: boss.name, context: `Asignador de loot, ${groupName(raid, run)}`,
    body: h('div.split', h('div.ask', question(`¿Qué cayó de ${boss.name}?`), grid), panel),
  };
}

// --- Ver raids --------------------------------------------------------------

export async function runList(ctx) {
  const runs = await api('GET', '/api/runs');
  if (!runs.length) return { hue: 'raids', back: '/', title: 'Raids', body: [question('Todavía no hay raids registradas.'), cards([{ title: 'Nueva Raid', image: art('nueva'), onclick: () => ctx.go('/nueva') }])] };
  const weeks = Map.groupBy(runs, (r) => r.lockout.id);
  return {
    hue: 'raids', back: '/', title: 'Raids',
    body: [question('¿Qué raid quieres ver?'), ...[...weeks.values()].map((list) => h('section.week',
      h('h2', list[0].current ? 'Este lockout' : 'Lockout', h('span.quiet', ` ${list[0].current ? '' : 'del '}${lockoutLabel(list[0].lockout)}`)),
      cards(list.map((r) => { const raid = raidOf(ctx, r.raid); return { title: groupName(raid, r), note: r.drops.length ? plural(r.drops.length, 'ítem repartido', 'ítems repartidos') : 'Sin loot todavía', image: art(raid.id), onclick: () => ctx.go(`/raid/${r.id}`) }; }))))],
  };
}

export async function summary(ctx, id) {
  const run = await api('GET', `/api/runs/${id}`), raid = raidOf(ctx, run.raid), { items } = ctx.boot;
  const killed = raid.bosses.filter((b) => run.drops.some((d) => d.boss === b.id));
  const drop = h('button.link.danger', { type: 'button', onclick: async () => {
    if (!drop.dataset.sure) { drop.dataset.sure = '1'; drop.textContent = 'Confirmar: eliminar la raid y su loot'; return; }
    await api('DELETE', `/api/runs/${id}`); ctx.go('/raids', { replace: true });
  } }, 'Eliminar raid');
  return {
    hue: raid.id, back: '/raids', title: raid.name, context: `Lockout del ${lockoutLabel(run.lockout)}`,
    body: [
      question(groupName(raid, run), `${plural(run.players.length, 'jugador', 'jugadores')} de ${raid.size}, ${plural(run.drops.length, 'ítem repartido', 'ítems repartidos')}`),
      run.complete ? h('div.actions', h('button.primary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/${run.unread ? 'revision' : 'jefes'}`) }, 'Asignar loot'),
        h('button.secondary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/grupo`) }, 'Editar grupo'),
        ctx.boot.canScan && h('button.secondary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/revision`) }, 'Revisar equipo'))
        : run.players.length === raid.size ? h('div.actions', h('button.primary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/completo`) }, 'Confirmar grupo'), h('button.secondary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/grupo`) }, 'Editar grupo'))
          : h('div.actions', h('button.primary', { type: 'button', onclick: () => ctx.go(`/raid/${id}/grupo`) }, 'Seguir armando el grupo'),
            run.players.length > 0 && h('button.secondary', { type: 'button', onclick: async () => { await api('PATCH', `/api/runs/${id}`, { complete: true }); ctx.go(`/raid/${id}/revision`); } }, `Ir con ${run.players.length}`)),
      killed.length ? h('div.log', killed.map((b) => h('section', h('h2', b.name), h('ul', run.drops.filter((d) => d.boss === b.id).map((d) => {
        const it = items[d.item], p = run.players.find((x) => x.slug === d.player);
        return h('li', { 'data-q': it.quality }, icon(it.icon, 32), h('span.name', it.name), p ? who(ctx, p) : h('span.quiet', 'Nadie lo quiso'));
      }))))) : h('p.quiet', 'Cuando asignes loot, aparecerá aquí por jefe.'),
      drop,
    ],
  };
}
