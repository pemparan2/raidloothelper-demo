import { ERRORS, UI } from './en.js';

// El sitio está escrito en español y ese texto es la clave de su traducción: t`Nivel ${n}` busca "Nivel {0}" en en.js.
// Si a algo le falta traducción se ve en español; test/i18n.test.js revisa que no falte ninguna.

const KEY = 'rlh-lang';
export const LANGS = { es: 'Español', en: 'English' };

let lang = 'es';
try { if (localStorage.getItem(KEY) in LANGS) lang = localStorage.getItem(KEY); } catch { /* sin almacenamiento: español */ }
const mark = () => { if (globalThis.document) document.documentElement.lang = lang; };
mark();

export const language = () => lang;
/** Cambia el idioma, lo recuerda en este navegador y avisa con el evento rlh:lang para que se vuelva a dibujar. */
export function setLanguage(next) {
  if (!(next in LANGS) || next === lang) return;
  lang = next; mark();
  try { localStorage.setItem(KEY, lang); } catch { /* vale hasta cerrar la página */ }
  window.dispatchEvent(new CustomEvent('rlh:lang'));
}

const fill = (text, values) => text.replace(/\{(\d)\}/g, (_, i) => values[i]);
/** t`Nivel ${n}` para un texto con datos, t(texto) para uno que ya viene en una variable. */
export function t(text, ...values) {
  if (typeof text === 'string') return (lang === 'en' && UI[text]) || text;
  const key = text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  return fill((lang === 'en' && UI[key]) || key, values);
}
export const plural = (n, one, many) => `${n} ${t(n === 1 ? one : many)}`;

// Los errores llegan ya armados desde la API ("Ana ya está en el grupo."), así que se reconocen por su forma. Primero los más específicos.
let patterns = null;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function explain(message) {
  if (lang !== 'en') return message;
  patterns ??= Object.entries(ERRORS).sort(([a], [b]) => b.length - a.length)
    .map(([es, en]) => ({ en, re: new RegExp(`^${es.split(/\{\d\}/).map(escape).join('(.+?)')}$`, 's') }));
  for (const { re, en } of patterns) { const hit = re.exec(message); if (hit) return fill(en, hit.slice(1).map((v) => t(v))); }
  return message;
}

const formats = {};
export const number = (n, digits = 1) => (formats[`${lang}${digits}`] ??= new Intl.NumberFormat(lang, { maximumFractionDigits: digits })).format(n);
const DATE = {
  day: { day: 'numeric', month: 'short' },
  long: { day: 'numeric', month: 'long', year: 'numeric' },
  clock: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
};
export const date = (value, style = 'day') => (formats[`${lang}-${style}`] ??= new Intl.DateTimeFormat(lang, DATE[style])).format(new Date(value));
