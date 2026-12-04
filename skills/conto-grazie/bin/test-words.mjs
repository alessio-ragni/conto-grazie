#!/usr/bin/env node
// node bin/test-words.mjs — checks that the word counter understands every language it claims.
import { wordsIn, isShouting, LANGUAGES } from './words.mjs';

const cases = [
  // [language, prompt, expected categories (sorted)]
  ['en', 'please fix the build, thanks', ['please', 'thanks']],
  ['en', 'nooo, wait — why did you delete it?', ['no', 'wait', 'why']],
  ['en', 'try again', ['again']],
  ['en', 'the notebook is gone', []],              // «no» only at the start, «note» is not «no»
  ['it', 'Perché non funziona? Riprova per favore', ['again', 'please', 'why']],
  ['it', 'grazie mille!', ['thanks']],
  ['it', 'fallo così perché è più veloce', []],    // «perché» = because: only a question counts
  ['it', 'non così, aspetta', ['no', 'wait']],
  ['es', '¿Por qué falla? Inténtalo otra vez, por favor. Gracias', ['again', 'please', 'thanks', 'why']],
  ['fr', "Pourquoi ? Encore une fois, s’il te plaît. Merci", ['again', 'please', 'thanks', 'why']],
  ['fr', 'non, attends', ['no', 'wait']],
  ['de', 'Warum schon wieder? Bitte nochmal. Danke!', ['again', 'please', 'thanks', 'why']],
  ['de', 'Nein, warte', ['no', 'wait']],
  ['pt', 'Por que não funciona? De novo, por favor. Obrigado', ['again', 'please', 'thanks', 'why']],
  ['pt', 'Não, espera', ['no', 'wait']],
  ['nl', 'Waarom? Opnieuw alsjeblieft, bedankt', ['again', 'please', 'thanks', 'why']],
  ['pl', 'Dlaczego? Proszę, jeszcze raz. Dziękuję', ['again', 'please', 'thanks', 'why']],
  ['pl', 'Nie, czekaj', ['no', 'wait']],
  ['ja', 'なぜ動かないの？もう一度お願いします。ありがとう', ['again', 'please', 'thanks', 'why']],
  ['ja', '待って', ['wait']],
  ['ko', '왜 안 돼? 다시 해 주세요. 감사합니다', ['again', 'please', 'thanks', 'why']],
  ['ko', '아니, 잠깐만', ['no', 'wait']],
];

let fail = 0;
for (const [lang, text, want] of cases) {
  const got = wordsIn(text).sort();
  const ok = JSON.stringify(got) === JSON.stringify([...want].sort());
  if (!ok) { fail++; console.log(`✗ [${lang}] ${text}\n   want ${want.join(', ') || '—'}  got ${got.join(', ') || '—'}`); }
}
const missing = LANGUAGES.filter((l) => !cases.some(([c]) => c === l));
if (missing.length) { fail++; console.log(`✗ no test for: ${missing.join(', ')}`); }
if (!isShouting('WHY IS IT BROKEN AGAIN')) { fail++; console.log('✗ shouting (latin)'); }
if (!isShouting('PERCHÉ È ROTTO DI NUOVO')) { fail++; console.log('✗ shouting (accents)'); }
if (isShouting('なぜ動かないのですか、本当に')) { fail++; console.log('✗ shouting (no capitals in Japanese)'); }
console.log(fail ? `${fail} failed` : `all ${cases.length + 3} checks pass, ${LANGUAGES.length} languages`);
process.exit(fail ? 1 : 0);
