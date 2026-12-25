import { api, h, icon, plural, question, ROLE, SLOTS } from './ui.js';

const field = (label, control, hint) => h('label.field', h('span', label), control, hint && h('small', hint));
const select = (name, options, value) => h('select', { name }, options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t)));

export async function configView(ctx) {
  const data = await api('GET', '/api/config'), c = data.config, { specs, classes } = ctx.boot;

  // --- Guild
  const status = h('p.status', { role: 'status' });
  async function probe() {
    status.className = 'status'; status.textContent = 'Consultando la guild…';
    try {
      const { players, source } = await api('GET', '/api/guild');
      status.classList.add('ok');
      status.textContent = `${plural(players.length, 'personaje', 'personajes')} ${source === 'manual' ? 'de la lista pegada' : 'desde Blizzard'}, ${players.filter((p) => p.ready).length} al nivel 60.`;
    } catch (e) { status.classList.add('bad'); status.textContent = e.message; }
  }
  const guild = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const f = new FormData(guild);
    try { await api('PUT', '/api/config', { region: f.get('region'), ruleset: +f.get('ruleset'), faction: f.get('faction'), guild: f.get('guild') }); await ctx.reload(); await probe(); }
    catch (err) { status.className = 'status bad'; status.textContent = err.message; }
  } },
    h('h2', 'Guild'),
    h('div.grid',
      field('Región', select('region', data.regions.map((r) => [r, { us: 'América (US)', eu: 'Europa (EU)', kr: 'Corea (KR)', tw: 'Taiwán (TW)' }[r]]), c.region)),
      field('Ruleset', select('ruleset', data.rulesets.map((r) => [r.id, r.name]), c.ruleset)),
      field('Facción', select('faction', [['HORDE', 'Horda'], ['ALLIANCE', 'Alianza']], c.faction)),
      field('Nombre de la guild', h('input', { name: 'guild', value: c.guild, required: true, maxLength: 48, autocomplete: 'off' }))),
    h('button.primary', 'Guardar y probar'), status,
    !data.credentials && h('p.notice', 'El servidor no tiene credenciales de Blizzard. Agrégalas en el archivo .env y reinícialo, o pega más abajo la lista exportada desde el juego.'));

  // --- Listas BiS
  let summary = data.bis, spec = null, linkIds = [];
  const specGrid = h('div.specs'), editor = h('div.editor');
  const bisStatus = h('p.status', { role: 'status' });
  const describe = () => {
    const have = Object.values(summary), last = have.map((x) => x.updated).sort().at(-1), total = Object.keys(specs).length;
    const old = have.filter((x) => x.source !== 'manual' && !x.valued).length;
    bisStatus.className = `status ${old ? 'bad' : have.length === total ? 'ok' : ''}`;
    bisStatus.textContent = have.length ? `${have.length} de ${total} listas cargadas. Última actualización: ${new Date(last).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'Todavía no hay listas cargadas.';
    if (old) bisStatus.textContent += ' Se trajeron antes de que existiera el porcentaje de mejora: vuelve a traerlas para verlo.';
  };
  const importAll = h('button.primary', { type: 'button', onclick: async () => {
    importAll.disabled = true;
    const keys = Object.keys(specs);
    try {
      // de a una, para no cargar el sitio
      for (const [i, k] of keys.entries()) { bisStatus.className = 'status'; bisStatus.textContent = `Trayendo ${classes[specs[k].cls].name} ${specs[k].name} (${i + 1} de ${keys.length})…`; await api('POST', `/api/bis/${k}/import`, {}); }
      await ctx.reload(); summary = ctx.boot.bis; describe();
    } catch (e) { await ctx.reload(); summary = ctx.boot.bis; bisStatus.className = 'status bad'; bisStatus.textContent = e.message; }
    drawSpecs(); importAll.disabled = false;
  } }, 'Traer listas de wowtbc.gg');
  const drawSpecs = () => specGrid.replaceChildren(...Object.keys(ROLE).map((role) => h('div', h('h3', ROLE[role]), Object.entries(specs).filter(([, s]) => s.role === role).map(([k, s]) =>
    h('button.chip', { type: 'button', 'aria-pressed': String(k === spec), onclick: () => { spec = k; drawSpecs(); drawEditor(); } }, icon(classes[s.cls].icon, 20), h('span', `${classes[s.cls].name} ${s.name}`), h('span.quiet', summary[k] ? summary[k].count : 'falta'))))));
  function drawEditor() {
    const s = specs[spec], out = h('div.preview'); linkIds = [];
    const text = h('textarea', { rows: 9, spellcheck: false, 'aria-label': 'Lista BiS copiada', placeholder: 'Pega aquí la lista, de la mejor opción a la peor en cada slot.', onpaste: (e) => {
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
          h(`p.status.${r.count ? 'ok' : 'bad'}`, save ? `Guardada: ${plural(r.count, 'ítem', 'ítems')}.` : r.count ? `Se reconocieron ${plural(r.count, 'ítem', 'ítems')}. Revisa el orden antes de guardar.` : 'No se reconoció ningún ítem. Los nombres deben estar en inglés, como en el sitio.'),
          h('div.slots', Object.entries(r.slots).map(([slot, l]) => h('section', h('h4', SLOTS[slot]), h('ol', l.map((i) => h('li', i.name)))))),
          r.ignoredCount > 0 && h('details', h('summary', `${plural(r.ignoredCount, 'línea sin ítem', 'líneas sin ítem')}`), h('pre', r.ignored.join('\n'))));
      } catch (e) { out.replaceChildren(h('p.status.bad', e.message)); }
    };
    editor.replaceChildren(h('h3', `${classes[s.cls].name} ${s.name}`), text,
      h('div.actions.left', h('button.secondary', { type: 'button', onclick: () => send(false) }, 'Revisar'), h('button.primary', { type: 'button', onclick: () => send(true) }, 'Guardar lista')), out);
  }
  drawSpecs(); describe();

  // --- Lista manual
  const manualStatus = h('p.status', { role: 'status' });
  const manual = h('textarea', { rows: 7, spellcheck: false, 'aria-label': 'Lista de personajes', placeholder: 'Nombre Apellido, Warrior\nOtro Nombre, Priest', value: data.manual.map((p) => `${p.name}, ${classes[p.cls].name}${p.level < 60 ? `, ${p.level}` : ''}`).join('\n') });

  if (c.guild || data.manual.length) probe();
  return {
    hue: 'config', title: 'Configuración', back: '/',
    body: h('div.config', question('Configuración'), guild,
      h('section', h('h2', 'Listas BiS'),
        h('p', 'El ranking sale de ', h('a', { href: 'https://wowtbc.gg/warcraftforever/bis-list/', target: '_blank', rel: 'noopener' }, 'wowtbc.gg'), ', con todas las alternativas de cada slot en su orden. Vuelve a traerlo cuando el sitio actualice sus listas.'),
        importAll, bisStatus,
        h('details.manual', h('summary', 'Ver el detalle o cargar una lista a mano'), h('p.quiet', 'Elige una spec y pega los nombres de los ítems en inglés, uno por línea, de mejor a peor en cada slot.'), specGrid, editor)),
      h('section', h('h2', 'Personajes sin la API de Blizzard'),
        h('p', 'Instala el addon ', h('a', { href: 'https://www.curseforge.com/wow/addons/guildrosterexport', target: '_blank', rel: 'noopener' }, 'GuildRosterExport'), ', escribe en el juego ', h('code', '/guildrosterexport export csv'), ' y pega aquí el resultado completo.'),
        h('p', 'También puedes escribirla: un personaje por línea con nombre, clase y, si no es 60, nivel. Mientras tenga contenido, esta lista reemplaza a la guild de Blizzard.'),
        manual, h('button.secondary', { type: 'button', onclick: async () => {
          try { const r = await api('PUT', '/api/roster', { text: manual.value }); manualStatus.className = `status ${r.ignored.length ? 'bad' : 'ok'}`; manualStatus.textContent = `${plural(r.count, 'personaje guardado', 'personajes guardados')}.${r.ignored.length ? ` No se entendió: ${r.ignored.slice(0, 5).join(' / ')}` : ''}`; probe(); }
          catch (e) { manualStatus.className = 'status bad'; manualStatus.textContent = e.message; }
        } }, 'Guardar lista'), manualStatus)),
  };
}
