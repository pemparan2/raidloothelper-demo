import { knownStats, norm } from './game.js';
import { ApiError, blizzardUrl, iconUrl, tokenRequest } from './sources.js';
import { apiStats } from './value.js';

export { ApiError, iconUrl };

// La API de WoW Forever no tiene documentación oficial todavía. Rutas y namespaces según
// https://us.forums.blizzard.com/en/blizzard/t/60334 (no hay reinos: hay "rulesets").
export const RULESETS = [{ id: 2, name: 'Normal' }, { id: 1, name: 'PvP' }, { id: 3, name: 'Roleplay' }, { id: 15, name: 'Roleplay PvP' }];
export const REGIONS = ['us', 'eu', 'kr', 'tw'];

const PREFIX = { Equip: 'equip', Use: 'use', 'Chance on hit': 'hit' };
const effectsOf = (it) => (it.spells ?? []).map((s) => /^(Equip|Use|Chance on hit): ([^]*)$/.exec(s.description ?? '')).filter(Boolean).map(([, on, text]) => [PREFIX[on], text.trim()]);

export const guildSlug = (name) => String(name).trim().toLowerCase().replace(/['’`]/g, '').replace(/\s+/g, '-');

const SLOT = {
  HEAD: 'head', NECK: 'neck', SHOULDER: 'shoulder', BACK: 'back', CHEST: 'chest', WRIST: 'wrist', HANDS: 'hands', WAIST: 'waist',
  LEGS: 'legs', FEET: 'feet', FINGER_1: 'finger', FINGER_2: 'finger', TRINKET_1: 'trinket', TRINKET_2: 'trinket',
  MAIN_HAND: 'mainhand', OFF_HAND: 'offhand', RANGED: 'ranged',
};

export class Blizzard {
  #token = null; #cache = new Map();
  /** `relay(región, ruta, namespace)`: dirección propia que consulta por nosotros, para no llevar las credenciales al navegador. */
  constructor({ clientId, clientSecret, relay = null, fetch = globalThis.fetch, pause = 1000 }) {
    this.pause = pause; this.id = clientId; this.secret = clientSecret; this.relay = relay; this.fetch = (...args) => fetch(...args);
  }
  get ready() { return Boolean(this.relay || (this.id && this.secret)); }

  async #request(url, init, tries = 5) {
    let res;
    try { res = await this.fetch(url, { ...init, signal: AbortSignal.timeout(12_000) }); }
    catch { throw new ApiError(502, `No se pudo conectar con ${new URL(url).host}. Revisa la conexión o si la red lo bloquea.`); }
    // Blizzard limita las consultas por segundo, y leer a una raid de 40 puede pasarse: se espera y se repite.
    if (res.status === 429) {
      if (tries === 1) throw new ApiError(503, 'Blizzard recibió demasiadas consultas seguidas. Espera un minuto e inténtalo otra vez.');
      await new Promise((ok) => setTimeout(ok, this.pause * (1 + Math.random() / 2)));
      return this.#request(url, init, tries - 1);
    }
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); }
    catch { throw new ApiError(502, `${new URL(url).host} respondió con una página en vez de datos (HTTP ${res.status}). Suele ser un filtro de red que bloquea la API.`); }
    return { status: res.status, ok: res.ok, body };
  }

  async #auth() {
    if (!this.ready) throw new ApiError(503, 'Faltan las credenciales de Blizzard en el archivo .env.');
    if (this.#token && this.#token.until > Date.now()) return this.#token.value;
    const { ok, body } = await this.#request(...tokenRequest(this.id, this.secret));
    if (!ok || !body.access_token) throw new ApiError(502, 'Blizzard rechazó las credenciales del archivo .env.');
    this.#token = { value: body.access_token, until: Date.now() + (body.expires_in - 120) * 1000 };
    return this.#token.value;
  }

  /** GET con caché en memoria. Devuelve null si el recurso no existe. */
  async get(region, path, namespace, { ttl = 600_000, fresh = false } = {}) {
    const url = blizzardUrl(region, path, namespace);
    const hit = this.#cache.get(url);
    if (!fresh && hit && hit.until > Date.now()) return hit.body;
    const { status, ok, body } = this.relay ? await this.#request(this.relay(region, path, namespace))
      : await this.#request(url, { headers: { authorization: `Bearer ${await this.#auth()}` } });
    if (status === 404) return null;
    if (!ok) throw new ApiError(502, typeof body.error === 'string' ? body.error : `La API de Blizzard respondió ${status}.`);
    this.#cache.set(url, { body, until: Date.now() + ttl });
    return body;
  }
  forget() { this.#cache.clear(); }

  async rulesets(region) {
    const body = await this.get(region, '/data/wow/ruleset/index', 'dynamic', { ttl: 86_400_000 });
    // el índice solo trae IDs; el nombre está en el detalle de cada ruleset
    const full = await Promise.all((body?.rulesets ?? []).map((r) => this.get(region, `/data/wow/ruleset/${r.id}`, 'dynamic', { ttl: 86_400_000 })));
    const list = full.filter((r) => r?.id && r.name).map((r) => ({ id: r.id, name: r.name }));
    return list.length ? list : RULESETS;
  }

  async guild({ region, ruleset, faction, guild }) {
    const base = `/data/wow/guild/${encodeURIComponent(guildSlug(guild))}`;
    const [info, roster] = await Promise.all([this.get(region, base, 'profile'), this.get(region, `${base}/roster`, 'profile')]);
    if (!info || !roster) throw new ApiError(404, `No existe la guild «${guild}» en ${region.toUpperCase()}, o Blizzard todavía no la publica.`);
    if (info.faction?.type && info.faction.type !== faction) {
      throw new ApiError(409, `«${info.name}» es de ${info.faction.type === 'HORDE' ? 'la Horda' : 'la Alianza'}; la configuración dice otra facción.`);
    }
    if (info.ruleset?.id && info.ruleset.id !== ruleset) {
      throw new ApiError(409, `«${info.name}» juega en el ruleset ${info.ruleset.name ?? info.ruleset.id}, no en el configurado.`);
    }
    return roster.members.map(({ character: c }) => ({
      slug: c.slug ?? norm(`${c.name}-${c.surname}`), name: [c.name, c.surname].filter(Boolean).join(' '), cls: c.playable_class?.id, level: c.level,
    })).filter((p) => p.cls);
  }

  /** Árbol con más puntos de cada grupo de talentos: el activo y, si tiene dual spec, el otro. */
  async talents(region, slug, options) {
    const body = await this.get(region, `/profile/wow/character/${encodeURIComponent(slug)}/specializations`, 'profile', options);
    const groups = body?.specialization_groups ?? [], active = groups.find((g) => g.is_active) ?? groups[0];
    const main = (group) => {
      const best = (group?.specializations ?? []).reduce((a, b) => ((b.spent_points ?? 0) > (a?.spent_points ?? 0) ? b : a), null);
      return best?.specialization_name ?? best?.specialization?.name ?? null;
    };
    return { active: main(active), other: main(groups.find((g) => g !== active)) };
  }

  /** Lo que lleva puesto: [{ slot, id, name, stats, fx, effects?, enchant? }], o null si no hay perfil público. */
  async equipment(region, slug, options) {
    const body = await this.get(region, `/profile/wow/character/${encodeURIComponent(slug)}/equipment`, 'profile', options);
    if (!body?.equipped_items) return null;
    return body.equipped_items.flatMap((it) => {
      let slot = SLOT[it.slot?.type];
      if (slot === 'mainhand' && it.inventory_type?.type === 'TWOHWEAPON') slot = 'twohand';
      if (!slot || !it.name) return [];
      const id = it.item?.id ?? null, seen = apiStats(it), known = knownStats(id);
      // La API omite el poder de hechizo de algunos ítems; wowtbc.gg lo trae. Lo que falte en una lo pone la otra.
      const effects = known.stats ? [] : effectsOf(it), enchant = it.enchantments?.find((e) => e.enchantment_slot?.type === 'PERMANENT')?.display_string?.replace(/^Enchanted: /, '');
      return [{ slot, id, name: it.name, stats: { ...seen.stats, ...known.stats }, fx: known.fx ?? seen.fx, ...(effects.length && { effects }), ...(enchant && { enchant }) }];
    });
  }

  /** Lectura completa de un personaje, sin caché: así estaba la última vez que se desconectó. */
  async character(region, slug) {
    const fresh = { fresh: true };
    const [profile, talents, gear] = await Promise.all([
      this.get(region, `/profile/wow/character/${encodeURIComponent(slug)}`, 'profile', fresh), this.talents(region, slug, fresh), this.equipment(region, slug, fresh),
    ]);
    return { seen: profile?.last_login_timestamp ? new Date(profile.last_login_timestamp).toISOString() : null, ...talents, gear };
  }
}
