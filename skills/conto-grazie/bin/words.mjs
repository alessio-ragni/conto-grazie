// How someone talks to Claude, in ten languages: which of please / thanks / no / wait / why / again
// a prompt contains. Word lists live in config/words.json; this file only knows how to match them.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CFG = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../config/words.json'), 'utf8'));

// Lowercase, typographic apostrophes made plain, accents dropped: «Perché» → «perche», «Dziękuję» → «dziekuje».
export const fold = (s) => String(s).toLowerCase().replace(/[’`´]/g, "'").normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');

const ASIAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const START_ONLY = new Set(CFG.startOnly || []);
const QUESTION_ONLY = new Set((CFG.questionOnly || []).map(fold));

// One regex per category. Latin words need letters on neither side (JS \b treats «é» as a
// non-word character, which is why «perché» never counted before); Japanese and Korean have no
// spaces between words, so their terms match anywhere.
export const WORD_RES = Object.fromEntries(Object.entries(CFG.categories).map(([cat, byLang]) => {
  const all = [...new Set(Object.values(byLang).flat().map(fold))].sort((a, b) => b.length - a.length);
  const terms = all.filter((t) => !QUESTION_ONLY.has(t));
  const latin = terms.filter((t) => !ASIAN.test(t)), asian = terms.filter((t) => ASIAN.test(t));
  const parts = [];
  if (latin.length) parts.push(`(?<![\\p{L}\\p{N}])(?:${latin.join('|')})(?![\\p{L}\\p{N}])`);
  if (asian.length) parts.push(`(?:${asian.join('|')})`);
  const body = parts.join('|');
  const q = all.filter((t) => QUESTION_ONLY.has(t));
  return [cat, {
    re: new RegExp(START_ONLY.has(cat) ? `^\\s*(?:${body})` : body, 'u'),
    q: q.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${q.join('|')})(?![\\p{L}\\p{N}])`, 'u') : null,
  }];
}));

export const LANGUAGES = CFG.languages;

// Categories found in one prompt.
export function wordsIn(text) {
  const t = fold(text);
  const asks = /[?？]/.test(t);
  return Object.keys(WORD_RES).filter((k) => WORD_RES[k].re.test(t) || (asks && WORD_RES[k].q?.test(t)));
}

// ALL CAPS in any alphabet that has capitals.
export const isShouting = (text) => text.length > 12 && text === text.toUpperCase() && /\p{Lu}/u.test(text);
