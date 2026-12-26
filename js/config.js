import { date, plural, t } from './i18n.js';
import { api, h, icon, question, ROLE, SLOTS } from './ui.js';

const field = (label, control, hint) => h('label.field', h('span', label), control, hint && h('small', hint));
const select = (name, options, value) => h('select', { name }, options.map(([v, text]) => h('option', { value: v, selected: String(v) === String(value) }, text)));

// Traer las 30 listas toma un rato y sigue aunque la página se vuelva a dibujar.
let importing = null, onImport = () => {};

export async function configView(ctx) {
  const { kept } = ctx;
  const data = await api('GET', '/api/config'), c = data.config, { specs, classes } = ctx.boot;

  // --- Guild
  const status = h('p.status', { role: 'status' });
  async function probe() {
    status.className = 'status'; status.textContent = t`Consultando la guild…`;
    try {
      const { players, source } = await api('GET', '/api/guild');
      status.classList.add('ok');
      const all = plural(players.length, 'personaje', 'personajes'), ready = players.filter((p) => p.ready).length;
      status.textContent = source === 'manual' ? t`${all} de la lista pegada, ${ready} al nivel 60.` : t`${all} desde Blizzard, ${ready} al nivel 60.`;
    } catch (e) { status.classList.add('bad'); status.textContent = e.message; }
  }
  const guild = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const f = new FormData(guild);
    try { await api('PUT', '/api/config', { region: f.get('region'), ruleset: +f.get('ruleset'), faction: f.get('faction'), guild: f.get('guild') }); await ctx.reload(); await probe(); }
    catch (err) { status.className = 'status bad'; status.textContent = err.message; }
  } },
    h('h2', t`Guild`),
    h('div.grid',
      field(t`Región`, select('region', data.regions.map((r) => [r, { us: t`América (US)`, eu: t`Europa (EU)`, kr: t`Corea (KR)`, tw: t`Taiwán (TW)` }[r]]), c.region)),
      field(t`Ruleset`, select('ruleset', data.rulesets.map((r) => [r.id, r.name]), c.ruleset)),
      field(t`Facción`, select('faction', [['HORDE', t`Horda`], ['ALLIANCE', t`Alianza`]], c.faction)),
      field(t`Nombre de la guild`, h('input', { name: 'guild', value: c.guild, required: true, maxLength: 48, autocomplete: 'off' }))),
    h('button.primary', t`Guardar y probar`), status,
    !data.credentials && h('p.notice', t`El servidor no tiene credenciales de Blizzard. Agrégalas en el archivo .env y reinícialo, o pega más abajo la lista exportada desde el juego.`));

  // --- Listas BiS
  const specName = (s) => `${classes[s.cls].name} ${t(s.name)}`;
  let summary = data.bis, spec = null, linkIds = [];
  const specGrid = h('div.specs'), editor = h('div.editor');
  const bisStatus = h('p.status', { role: 'status' });
  const describe = () => {
    const have = Object.values(summary), last = have.map((x) => x.updated).sort().at(-1), total = Object.keys(specs).length;
    const old = have.filter((x) => x.source !== 'manual' && !x.valued).length;
    bisStatus.className = `status ${old ? 'bad' : have.length === total ? 'ok' : ''}`;
    bisStatus.textContent = have.length ? t`${have.length} de ${total} listas cargadas. Última actualización: ${date(last, 'long')}.` : t`Todavía no hay listas cargadas.`;
    if (old) bisStatus.textContent += ` ${t`Se trajeron antes de que existiera el porcentaje de mejora: vuelve a traerlas para verlo.`}`;
  };
  const importAll = h('button.primary', { type: 'button', onclick: async () => {
    const keys = Object.keys(specs); let failure = null;
    try {
      // de a una, para no cargar el sitio
      for (const [i, k] of keys.entries()) { importing = { spec: k, at: i + 1, total: keys.length }; onImport(); await api('POST', `/api/bis/${k}/import`, {}); }
    } catch (e) { failure = e; }
    importing = null;
    await ctx.reload(); onImport(failure);
  } }, t`Traer listas de wowtbc.gg`);
  const drawSpecs = () => specGrid.replaceChildren(...Object.keys(ROLE).map((role) => h('div', h('h3', t(ROLE[role])), Object.entries(specs).filter(([, s]) => s.role === role).map(([k, s]) =>
    h('button.chip', { type: 'button', 'aria-pressed': String(k === spec), onclick: () => { spec = k; drawSpecs(); drawEditor(); } }, icon(classes[s.cls].icon, 20), h('span', specName(s)), h('span.quiet', summary[k] ? summary[k].count : t`falta`))))));
  function drawEditor() {
    const s = specs[spec], out = h('div.preview'); linkIds = [];
    const text = h('textarea', { name: 'bis', rows: 9, spellcheck: false, 'aria-label': t`Lista BiS copiada`, placeholder: t`Pega aquí la lista, de la mejor opción a la peor en cada slot.`, onpaste: (e) => {
      // Si la página solo muestra iconos, los enlaces igual traen el ID de cada ítem.
      const html = e.clipboardData.getData('text/html');
      linkIds = [...html.matchAll(/href="[^"]*item[=/:](\d+)/g)].map((m) => m[1]);
    } });
    const send = async (save) => {
      try {
        let body = text.value, r = await api('PUT', `/api/bis/${spec}`, { text: body });
        if (new Set(linkIds).size > r.count) { body = linkIds.map((i) => `item:${i}`).join('\n'); r = await api('PUT', `/api/bis/${spec}`, { text: body }); }
        if (save) { await api('PUT', `/api/bis/${spec}`, { text: body, save: true }); await ctx.reload(); summary = ctx.boot.bis; drawSpecs(); describe(); }
        out.replaceChildren(
          h(`p.status.${r.count ? 'ok' : 'bad'}`, save ? t`Guardada: ${plural(r.count, 'ítem', 'ítems')}.` : r.count ? t`Se reconocieron ${plural(r.count, 'ítem', 'ítems')}. Revisa el orden antes de guardar.` : t`No se reconoció ningún ítem. Los nombres deben estar en inglés, como en el sitio.`),
          h('div.slots', Object.entries(r.slots).map(([slot, l]) => h('section', h('h4', t(SLOTS[slot])), h('ol', l.map((i) => h('li', i.name)))))),
          r.ignoredCount > 0 && h('details', h('summary', plural(r.ignoredCount, 'línea sin ítem', 'líneas sin ítem')), h('pre', r.ignored.join('\n'))));
      } catch (e) { out.replaceChildren(h('p.status.bad', e.message)); }
    };
    editor.replaceChildren(h('h3', specName(s)), text,
      h('div.actions.left', h('button.secondary', { type: 'button', onclick: () => send(false) }, t`Revisar`), h('button.primary', { type: 'button', onclick: () => send(true) }, t`Guardar lista`)), out);
  }
  if (kept?.spec) { ({ spec } = kept); drawEditor(); ({ links: linkIds } = kept); }
  onImport = (failure) => {
    importAll.disabled = Boolean(importing);
    if (importing) { bisStatus.className = 'status'; bisStatus.textContent = t`Trayendo ${specName(specs[importing.spec])} (${importing.at} de ${importing.total})…`; return; }
    summary = ctx.boot.bis; drawSpecs(); describe();
    if (failure) { bisStatus.className = 'status bad'; bisStatus.textContent = failure.message; }
  };
  onImport();

  // --- Lista manual
  const manualStatus = h('p.status', { role: 'status' });
  const manual = h('textarea', { name: 'roster', rows: 7, spellcheck: false, 'aria-label': t`Lista de personajes`, placeholder: t('Nombre Apellido, Warrior\nOtro Nombre, Priest'), value: data.manual.map((p) => `${p.name}, ${classes[p.cls].name}${p.level < 60 ? `, ${p.level}` : ''}`).join('\n') });

  const more = h('details.manual', { open: Boolean(kept?.open) }, h('summary', t`Ver el detalle o cargar una lista a mano`), h('p.quiet', t`Elige una spec y pega los nombres de los ítems en inglés, uno por línea, de mejor a peor en cada slot.`), specGrid, editor);

  if (c.guild || data.manual.length) probe();
  return {
    keep: () => ({ spec, links: linkIds, open: more.open }), hue: 'config', title: t`Configuración`, back: '/',
    body: h('div.config', question(t`Configuración`), guild,
      h('section', h('h2', t`Listas BiS`),
        h('p', t`El ranking sale de`, ' ', h('a', { href: 'https://wowtbc.gg/warcraftforever/bis-list/', target: '_blank', rel: 'noopener' }, 'wowtbc.gg'), t`, con todas las alternativas de cada slot en su orden. Vuelve a traerlo cuando el sitio actualice sus listas.`),
        importAll, bisStatus,
        more),
      h('section', h('h2', t`Personajes sin la API de Blizzard`),
        h('p', t`Instala el addon`, ' ', h('a', { href: 'https://www.curseforge.com/wow/addons/guildrosterexport', target: '_blank', rel: 'noopener' }, 'GuildRosterExport'), t`, escribe en el juego`, ' ', h('code', '/guildrosterexport export csv'), ' ', t`y pega aquí el resultado completo.`),
        h('p', t`También puedes escribirla: un personaje por línea con nombre, clase y, si no es 60, nivel. Mientras tenga contenido, esta lista reemplaza a la guild de Blizzard.`),
        manual, h('button.secondary', { type: 'button', onclick: async () => {
          try { const r = await api('PUT', '/api/roster', { text: manual.value }); manualStatus.className = `status ${r.ignored.length ? 'bad' : 'ok'}`; manualStatus.textContent = `${plural(r.count, 'personaje guardado', 'personajes guardados')}.${r.ignored.length ? ` ${t`No se entendió: ${r.ignored.slice(0, 5).join(' / ')}`}` : ''}`; probe(); }
          catch (e) { manualStatus.className = 'status bad'; manualStatus.textContent = e.message; }
        } }, t`Guardar lista`), manualStatus)),
  };
}
