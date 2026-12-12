// Display texts in German and English (locales/*.json, same keys; a test checks that).
import de from '../locales/de.json';
import en from '../locales/en.json';
import { AU_KM, LY_KM } from './astro/math';

export type Lang = 'de' | 'en';
type Key = keyof typeof en;
const TEXTS: Record<Lang, Record<string, string>> = { de, en };

export let lang: Lang = pickLanguage();

/** English, unless the browser is set to German, a link asks for a language, or someone has chosen one with the button. */
function pickLanguage(): Lang {
  // ?lang=de: links from the describing pages (public/de, public/en).
  const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lang') : null;
  if (asked === 'de' || asked === 'en') return asked;
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('language') : null;
  if (stored === 'de' || stored === 'en') return stored;
  return typeof navigator !== 'undefined' && navigator.language?.startsWith('de') ? 'de' : 'en';
}

/** keep: chosen by the user, remembered for the next visit. */
export function setLang(l: Lang, keep = false) {
  lang = l;
  if (keep) localStorage.setItem('language', l);
  document.documentElement.lang = l;
}

export function t(key: Key | string, vars: Record<string, string | number> = {}): string {
  const s = TEXTS[lang][key] ?? TEXTS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

export function fmt(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return '–';
  const abs = Math.abs(v);
  const opts: Intl.NumberFormatOptions = abs >= 10 ** digits
    ? { maximumFractionDigits: 0 }
    : { maximumSignificantDigits: digits };
  return new Intl.NumberFormat(lang, opts).format(v);
}

export const fmtDeg = (v: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(Math.abs(v) < 0.005 ? 0 : v);

/** 1,988 · 10³⁰ */
export function fmtSci(v: number): string {
  const exp = Math.floor(Math.log10(Math.abs(v)));
  const sup = String(exp).replace(/./g, c => '⁰¹²³⁴⁵⁶⁷⁸⁹⁻'['0123456789-'.indexOf(c)]);
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 3, minimumFractionDigits: 3 }).format(v / 10 ** exp)} · 10${sup}`;
}

/** Big numbers in words: 1,2 Mio. / 1.2 million. */
export function fmtBig(v: number): string {
  return new Intl.NumberFormat(lang, { notation: Math.abs(v) >= 1e6 ? 'compact' : 'standard', compactDisplay: 'long',
    maximumSignificantDigits: 3 }).format(v);
}

/** A distance in km in the unit that reads best. */
export function fmtDistance(km: number): string {
  if (km < 1) return `${fmt(km * 1000)} m`;
  if (km < 1e7) return `${fmtBig(km)} km`;
  if (km < 0.1 * LY_KM) return `${fmt(km / AU_KM)} ${t('au')}`;
  return `${fmt(km / LY_KM)} ${t('ly')}`;
}

export function fmtDuration(days: number): string {
  const a = Math.abs(days);
  if (a < 2) return t('hours', { value: fmt(days * 24) });
  if (a < 800) return t('days', { value: fmt(days) });
  return t('years', { value: fmt(days / 365.25) });
}

export function fmtLightTime(km: number): string {
  const s = km / 299792.458;
  if (s < 120) return t('lightSeconds', { value: fmt(s) });
  if (s < 7200) return t('lightMinutes', { value: fmt(s / 60) });
  if (s < 86400 * 2) return t('lightHours', { value: fmt(s / 3600) });
  return fmtDuration(s / 86400);
}

export const allTexts = TEXTS;
