#!/usr/bin/env node
// Il Conto, Grazie! — step 3: check the story Claude wrote, pour it into the template, open the bill.
//
//   node render.mjs [--dir ~/.conto-grazie/2026] [--no-open]
//
// Reads <dir>/stats.json and <dir>/story.json, writes <dir>/index.html. Nothing is sent anywhere:
// the page only loads its fonts and illustrations.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { homedir, platform } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (f, d) => { const i = process.argv.indexOf(f); return i === -1 ? d : process.argv[i + 1]; };
const DIR = arg('--dir', join(homedir(), '.conto-grazie', String(new Date().getFullYear())));
const SITE = process.env.IL_CONTO_SITE || 'https://alessioragni.com';
const ASSETS = process.env.IL_CONTO_ASSETS || `${SITE}/il-conto/img`;

const stats = JSON.parse(readFileSync(join(DIR, 'stats.json'), 'utf8'));
const storyPath = join(DIR, 'story.json');
if (!existsSync(storyPath)) { console.error(`missing ${storyPath} — write the story first`); process.exit(2); }
let story;
try { story = JSON.parse(readFileSync(storyPath, 'utf8')); } catch (e) { console.error(`story.json is not valid JSON: ${e.message}`); process.exit(2); }

// ---- validate the story: shape, lengths, nothing that looks like a secret ----
const problems = [];
const LIMITS = {
  'headline': 90, 'promotion.title': 80, 'promotion.description': 300, 'catchphrase.quote': 180, 'catchphrase.translation': 200,
  'catchphrase.context': 100, 'partnerInCrime.name': 40, 'partnerInCrime.why': 160, 'signatureDish.name': 60,
  'signatureDish.description': 180, 'billNote': 160,
  'pause.built': 170, 'pause.cost': 170, 'pause.carry': 170, 'linkedinPost': 1300,
  'captions.antipasto': 160, 'captions.primo': 160, 'captions.secondo': 160, 'captions.contorno': 160, 'captions.memoria': 160,
};
const REQUIRED = ['promotion.title', 'promotion.description', 'catchphrase.quote', 'partnerInCrime.name', 'partnerInCrime.why'];
const get = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
const SECRET = /(sk-[a-z0-9_-]{16,}|ghp_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[a-zA-Z0-9_-]{20,}\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b\d{13,19}\b)/i;
for (const p of REQUIRED) if (!get(story, p)) problems.push(`${p} is required`);
for (const [p, max] of Object.entries(LIMITS)) {
  const v = get(story, p);
  if (v == null) continue;
  if (typeof v !== 'string') { problems.push(`${p} must be a string`); continue; }
  if (v.length > max) problems.push(`${p} is ${v.length} characters, max ${max}`);
  if (SECRET.test(v)) problems.push(`${p} looks like it contains an email, key or number that should stay private`);
}
if (story.puns && (!Array.isArray(story.puns) || story.puns.some(x => typeof x !== 'string' || x.length > 100))) problems.push('puns must be up to 3 strings of max 100 characters');
// The post is public: no repo or project names in it, and not the quote.
if (typeof story.linkedinPost === 'string') {
  const post = story.linkedinPost.toLowerCase().replace(/(https?:\/\/)?alessioragni\.com\/(il-conto|cc)\b/g, '');
  const names = [...(stats.git?.topRepos || []).map(r => r.name), story.partnerInCrime?.name].filter(n => n && n.length > 3);
  for (const n of names) if (post.includes(String(n).toLowerCase())) problems.push(`linkedinPost names "${n}" — keep project names out of the public post`);
  const q = String(story.catchphrase?.quote || '').toLowerCase();
  if (q.length > 20 && post.includes(q.slice(0, 40))) problems.push('linkedinPost must not contain the catchphrase');
}
if (problems.length) { console.error('story.json needs fixing:\n- ' + problems.join('\n- ')); process.exit(3); }

let name = story.name;
if (!name) { try { name = execFileSync('git', ['config', '--global', 'user.name'], { encoding: 'utf8' }).trim().split(/\s+/)[0]; } catch { name = 'You'; } }

const data = { stats, story: { ...story, name }, name, assetBase: ASSETS };
const tpl = readFileSync(join(HERE, '../template/index.html'), 'utf8');
const json = JSON.stringify(data).replace(/</g, '\\u003c');
const html = tpl.replace('/*__CONTO__*/', `window.CONTO = ${json};`);
const out = join(DIR, 'index.html');
writeFileSync(out, html);
console.log(out);

if (!process.argv.includes('--no-open')) {
  const cmd = platform() === 'darwin' ? ['open', [out]] : platform() === 'win32' ? ['cmd', ['/c', 'start', '', out]] : ['xdg-open', [out]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); } catch { /* the path is printed above */ }
}
