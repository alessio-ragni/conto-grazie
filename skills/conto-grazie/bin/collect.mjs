#!/usr/bin/env node
// Il Conto — step 1: count everything, no AI, nothing leaves the machine.
//
//   node collect.mjs [--year 2026] [--plan max20x] [--scan ~/code] [--out ~/.conto-grazie/2026]
//
// Sources, all local:
//   ~/.claude/history.jsonl         every prompt you typed, all year (project, session, time)
//   ~/.claude/projects/**/*.jsonl   full transcripts — Claude Code prunes them after ~30 days,
//                                   so tokens, tools and files come from what is still there
//   ~/.claude/stats-cache.json      older aggregates (tokens per model) for the months pruned away
//   git, in every project above     commits co-authored by Claude: the whole year, never pruned
//
// Writes <out>/stats.json (numbers only) and <out>/prompts-sample.json (a sample of your own
// prompts, read only by your own Claude in the next step; never uploaded).
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (f, d) => { const i = process.argv.indexOf(f); return i === -1 ? d : process.argv[i + 1]; };
const YEAR = Number(arg('--year', new Date().getFullYear()));
const PLAN = arg('--plan', null);
const SCAN = arg('--scan', null);
const CLAUDE = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const OUT = arg('--out', join(homedir(), '.conto-grazie', String(YEAR)));
const RATES = JSON.parse(readFileSync(join(HERE, '../config/rates.json'), 'utf8'));
const PRICES = JSON.parse(readFileSync(join(HERE, '../config/api-prices.json'), 'utf8'));
const log = (...a) => process.stderr.write(a.join(' ') + '\n');

const inYear = (ms) => ms && new Date(ms).getFullYear() === YEAR;
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const top = (o, n = 5) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

async function* lines(file) {
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const l of rl) if (l) yield l;
}

// ---------- 1. history.jsonl: the whole year of prompts ----------
const H = {
  prompts: 0, sessions: new Set(), projects: {}, days: {}, hours: Array(24).fill(0), weekdays: Array(7).fill(0),
  slash: {}, words: { please: 0, thanks: 0, no: 0, wait: 0, why: 0, again: 0, shouting: 0, questions: 0 },
  chars: 0, longest: 0, firstMs: null, lastMs: null, texts: [],
};
const WORD = {
  please: /\b(please|pls|per favore|perfavore)\b/i, thanks: /\b(thanks|thank you|thx|grazie)\b/i,
  no: /^(no+|nope|non|nein)\b/i, wait: /\b(wait|aspetta|hold on|stop)\b/i, why: /\b(why|perch[eé])\b/i,
  again: /\b(again|still|ancora|di nuovo|riprova|retry|try again)\b/i,
};
const historyFile = join(CLAUDE, 'history.jsonl');
if (existsSync(historyFile)) {
  for await (const l of lines(historyFile)) {
    let d; try { d = JSON.parse(l); } catch { continue; }
    const ms = typeof d.timestamp === 'number' ? d.timestamp : Date.parse(d.timestamp);
    if (!inYear(ms)) continue;
    const text = String(d.display || '').trim();
    if (!text) continue;
    H.prompts++;
    if (d.sessionId) H.sessions.add(d.sessionId);
    if (d.project) inc(H.projects, d.project);
    const t = new Date(ms);
    inc(H.days, dayKey(ms)); H.hours[t.getHours()]++; H.weekdays[t.getDay()]++;
    H.firstMs = Math.min(H.firstMs ?? ms, ms); H.lastMs = Math.max(H.lastMs ?? ms, ms);
    if (text.startsWith('/')) { inc(H.slash, text.split(/\s/)[0]); continue; }
    H.chars += text.length; H.longest = Math.max(H.longest, text.length);
    for (const [k, re] of Object.entries(WORD)) if (re.test(text)) H.words[k]++;
    if (text.length > 12 && text === text.toUpperCase() && /[A-Z]/.test(text)) H.words.shouting++;
    if (text.endsWith('?')) H.words.questions++;
    H.texts.push({ ms, text, project: d.project ? basename(d.project) : null });
  }
} else log('no history.jsonl found — prompts will come from transcripts only');

// ---------- 2. transcripts: tokens, tools, files (the window Claude Code still keeps) ----------
const T = {
  files: 0, sessions: new Set(), firstMs: null, lastMs: null, msgIds: new Set(),
  tokensByModel: {}, tools: {}, mcp: {}, skills: {}, subagents: {}, filesTouched: new Set(), bash: 0,
  interrupts: 0, sessionSpans: {}, cwds: {}, webSearches: 0, promptsFallback: [],
};
function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}
const projectsDir = join(CLAUDE, 'projects');
const files = existsSync(projectsDir) ? walk(projectsDir) : [];
const yearStart = new Date(YEAR, 0, 1).getTime();
let done = 0;
for (const f of files) {
  done++;
  if (done % 100 === 0) log(`  transcripts ${done}/${files.length}`);
  if (statSync(f).mtimeMs < yearStart) continue;
  T.files++;
  for await (const l of lines(f)) {
    // Cheap prefilter: only user and assistant records matter, and some lines are megabytes of base64.
    // Metadata records start with their type; user/assistant records start with parentUuid.
    if (l.startsWith('{"type":"') && !l.startsWith('{"type":"user"') && !l.startsWith('{"type":"assistant"')) continue;
    if (!l.includes('"type":"user"') && !l.includes('"type":"assistant"')) continue;
    let d; try { d = JSON.parse(l); } catch { continue; }
    if (d.type !== 'assistant' && d.type !== 'user') continue;
    const ms = Date.parse(d.timestamp);
    if (!inYear(ms)) continue;
    T.firstMs = Math.min(T.firstMs ?? ms, ms); T.lastMs = Math.max(T.lastMs ?? ms, ms);
    const sid = d.sessionId;
    if (sid && !d.isSidechain) {
      T.sessions.add(sid);
      (T.sessionSpans[sid] ||= []).push(ms);
      if (d.cwd) inc(T.cwds, d.cwd);
    }
    const m = d.message || {};
    if (d.type === 'user') {
      const c = m.content;
      const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
      if (text.includes('[Request interrupted by user')) T.interrupts++;
      if (!d.isSidechain && typeof c === 'string' && !text.startsWith('<') && (!d.origin || d.origin.kind === 'human')) {
        T.promptsFallback.push({ ms, text: text.trim().slice(0, 600), project: d.cwd ? basename(d.cwd) : null });
      }
      continue;
    }
    // assistant
    if (m.id && !T.msgIds.has(m.id)) {
      T.msgIds.add(m.id);
      const u = m.usage || {};
      const model = m.model || 'unknown';
      if (model !== '<synthetic>') {
        const t = (T.tokensByModel[model] ||= { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
        t.input += u.input_tokens || 0; t.output += u.output_tokens || 0;
        t.cacheWrite += u.cache_creation_input_tokens || 0; t.cacheRead += u.cache_read_input_tokens || 0;
        T.webSearches += u.server_tool_use?.web_search_requests || 0;
      }
    }
    for (const b of Array.isArray(m.content) ? m.content : []) {
      if (b.type !== 'tool_use') continue;
      const name = b.name || '?';
      inc(T.tools, name);
      if (name.startsWith('mcp__')) inc(T.mcp, name.split('__')[1]);
      const inp = b.input || {};
      if (name === 'Skill' && inp.skill) inc(T.skills, String(inp.skill));
      if ((name === 'Agent' || name === 'Task') && !d.isSidechain) inc(T.subagents, String(inp.subagent_type || 'general-purpose'));
      if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(name) && (inp.file_path || inp.notebook_path)) T.filesTouched.add(inp.file_path || inp.notebook_path);
      if (name === 'Bash') T.bash++;
    }
  }
}

// Longest session by active time: gaps over 30 minutes don't count.
let longest = { minutes: 0, messages: 0 };
for (const spans of Object.values(T.sessionSpans)) {
  spans.sort((a, b) => a - b);
  let active = 0;
  for (let i = 1; i < spans.length; i++) { const g = spans[i] - spans[i - 1]; if (g < 30 * 60e3) active += g; }
  if (active > longest.minutes * 60e3) longest = { minutes: Math.round(active / 60e3), messages: spans.length };
}

// ---------- 3. stats-cache.json: tokens for the months the transcripts lost ----------
let cacheTokens = {}, cacheRange = null;
const statsCacheFile = join(CLAUDE, 'stats-cache.json');
if (existsSync(statsCacheFile)) {
  try {
    const sc = JSON.parse(readFileSync(statsCacheFile, 'utf8'));
    const last = sc.lastComputedDate ? Date.parse(sc.lastComputedDate + 'T23:59:59') : 0;
    const transcriptsStart = T.firstMs ?? Infinity;
    // Use it only for the stretch before the transcripts begin, prorated to this year.
    const daily = (sc.dailyModelTokens || []).filter(x => x.date.startsWith(String(YEAR)));
    const allDaily = sc.dailyModelTokens || [];
    const share = {};
    for (const x of allDaily) for (const [mdl, n] of Object.entries(x.tokensByModel || {})) {
      const s = (share[mdl] ||= { year: 0, all: 0 });
      s.all += n;
      if (x.date.startsWith(String(YEAR)) && Date.parse(x.date) < transcriptsStart) s.year += n;
    }
    if (daily.length && last) {
      for (const [mdl, u] of Object.entries(sc.modelUsage || {})) {
        const s = share[mdl]; const f = s && s.all ? s.year / s.all : 0;
        if (!f) continue;
        cacheTokens[mdl] = {
          input: Math.round((u.inputTokens || 0) * f), output: Math.round((u.outputTokens || 0) * f),
          cacheWrite: Math.round((u.cacheCreationInputTokens || 0) * f), cacheRead: Math.round((u.cacheReadInputTokens || 0) * f),
        };
      }
      cacheRange = { from: daily[0].date, to: sc.lastComputedDate };
    }
  } catch (e) { log('stats-cache unreadable:', e.message); }
}

// ---------- 4. git: commits co-authored by Claude, the whole year ----------
const git = (cwd, args) => { try { return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const candidates = new Set([...Object.keys(H.projects), ...Object.keys(T.cwds)]);
if (SCAN) {
  const root = SCAN.replace(/^~/, homedir());
  const find = (dir, depth) => {
    if (depth < 0) return;
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some(e => e.name === '.git')) { candidates.add(dir); return; }
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') find(join(dir, e.name), depth - 1);
  };
  find(root, 3);
}
const roots = new Map(); // root -> prompts
for (const c of candidates) {
  if (!existsSync(c)) continue;
  const r = git(c, ['rev-parse', '--show-toplevel'])?.trim();
  if (!r || r.includes('/.claude/') || r.includes('/worktrees/')) continue;
  roots.set(r, (roots.get(r) || 0) + (H.projects[c] || 0));
}
const excluded = RATES.excludedPathPatterns.map(p => new RegExp(p));
const CLAUDE_MARK = /co-authored-by:\s*claude|generated with \[claude code\]|🤖 generated with claude/i;
const me = (git(homedir(), ['config', '--global', 'user.email']) || '').trim().toLowerCase();
const CODE = new Set(RATES.codeExtensions);
const G = { repos: [], commitsClaude: 0, commitsAll: 0, added: 0, deleted: 0, otherAdded: 0, langs: {}, commitDays: {}, biggest: null, capped: 0 };
const seen = new Set(); // across repos: clones and worktrees of the same project share commits
for (const [root] of roots) {
  const out = git(root, ['log', '--all', '--no-merges', `--since=${YEAR}-01-01`, `--until=${YEAR + 1}-01-01`, '--format=%x1e%H%x1f%aI%x1f%ae%x1f%B%x1f', '--numstat']);
  if (!out) continue;
  const repo = { name: basename(root), commitsClaude: 0, commitsMine: 0, added: 0, deleted: 0, prompts: roots.get(root) || 0 };
  for (const rec of out.split('\x1e').slice(1)) {
    const [hash, date, email, body, stat = ''] = rec.split('\x1f');
    if (seen.has(hash)) continue; seen.add(hash);
    const mine = !me || email.toLowerCase() === me;
    const claude = CLAUDE_MARK.test(body);
    if (mine || claude) { repo.commitsMine++; G.commitsAll++; }
    if (!claude) continue;
    repo.commitsClaude++; G.commitsClaude++;
    let a = 0, del = 0;
    for (const line of stat.split('\n')) {
      const m = line.match(/^(\d+)\t(\d+)\t(.+)$/);
      if (!m) continue;
      const path = m[3];
      if (excluded.some(re => re.test(path))) continue;
      const add = Math.min(+m[1], RATES.maxLinesPerFilePerCommit), rm = Math.min(+m[2], RATES.maxLinesPerFilePerCommit);
      const ext = extname(path.replace(/[{}]/g, '').split(' => ').pop()).slice(1).toLowerCase() || 'other';
      if (!CODE.has(ext)) { G.otherAdded += add; continue; } // docs, data, config: not billed
      a += add; del += rm;
      inc(G.langs, ext, add);
    }
    // Releases, squashes and imports: one commit never counts for more than the cap.
    const CAP = RATES.maxCodeLinesPerCommit || Infinity;
    if (a > CAP) { del = Math.round(del * CAP / a); a = CAP; G.capped++; }
    repo.added += a; repo.deleted += del; G.added += a; G.deleted += del;
    inc(G.commitDays, date.slice(0, 10));
    if (!G.biggest || a > G.biggest.added) G.biggest = { added: a, date: date.slice(0, 10), repo: repo.name };
  }
  if (repo.commitsClaude || repo.prompts) G.repos.push(repo);
}
G.repos.sort((a, b) => (b.added - a.added) || (b.prompts - a.prompts));

// ---------- 5. derive ----------
const days = Object.keys(H.days).length ? H.days : Object.fromEntries(T.promptsFallback.map(p => [dayKey(p.ms), 0]));
if (!H.prompts) for (const p of T.promptsFallback) { inc(days, dayKey(p.ms)); const t = new Date(p.ms); H.hours[t.getHours()]++; H.weekdays[t.getDay()]++; }
const dayList = Object.keys(days).sort();
let streak = 0, cur = 0, prev = null, streakEnd = null;
for (const k of dayList) {
  const t = Date.parse(k + 'T12:00:00');
  cur = prev && Math.round((t - prev) / 864e5) === 1 ? cur + 1 : 1;
  if (cur > streak) { streak = cur; streakEnd = k; }
  prev = t;
}
const busiestDay = Object.entries(days).sort((a, b) => b[1] - a[1])[0] || null;
const peakHour = H.hours.indexOf(Math.max(...H.hours));
const totalHourly = H.hours.reduce((a, b) => a + b, 0) || 1;
const nightShare = (H.hours.slice(0, 5).reduce((a, b) => a + b, 0) + H.hours[23]) / totalHourly;
const earlyShare = H.hours.slice(5, 8).reduce((a, b) => a + b, 0) / totalHourly;
const weekendShare = (H.weekdays[0] + H.weekdays[6]) / totalHourly;
const monthly = Array(12).fill(0); for (const [k, n] of Object.entries(days)) monthly[+k.slice(5, 7) - 1] += n;

const tokenSum = (a, b) => { const r = { ...a }; for (const [m, t] of Object.entries(b)) { const x = (r[m] ||= { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 }); for (const k in t) x[k] += t[k]; } return r; };
const tokensByModel = tokenSum(cacheTokens, T.tokensByModel);
const priceFor = (model) => { const keys = Object.keys(PRICES.models).sort((a, b) => b.length - a.length); const k = keys.find(k => model.startsWith(k)); return PRICES.models[k] || PRICES.fallback; };
let apiUSD = 0, tokensTotal = 0;
const models = {};
for (const [m, t] of Object.entries(tokensByModel)) {
  const p = priceFor(m);
  const usd = (t.input * p.input + t.output * p.output + t.cacheWrite * p.cacheWrite + t.cacheRead * p.cacheRead) / 1e6;
  apiUSD += usd;
  const n = t.input + t.output + t.cacheWrite + t.cacheRead; tokensTotal += n;
  models[m] = { tokens: n, output: t.output, apiUSD: Math.round(usd) };
}
// Days with prompts but no token data at all (Claude Code keeps transcripts ~30 days; stats-cache stops when it
// stops) would otherwise cost zero. Estimate them at the user's own average API cost per prompt on covered days.
const inRange = (k, from, to) => from && to && k >= from && k <= to;
const tFrom = T.firstMs ? dayKey(T.firstMs) : null, tTo = T.lastMs ? dayKey(T.lastMs) : null;
let coveredPrompts = 0; const uncoveredDays = [];
for (const [k, n] of Object.entries(days)) {
  if (inRange(k, tFrom, tTo) || inRange(k, cacheRange?.from, cacheRange?.to)) coveredPrompts += n;
  else if (n > 0) uncoveredDays.push([k, n]);
}
uncoveredDays.sort();
const uncoveredPrompts = uncoveredDays.reduce((a, [, n]) => a + n, 0);
const perPromptUSD = coveredPrompts > 0 ? apiUSD / coveredPrompts : 0;
const estimatedUSD = perPromptUSD * uncoveredPrompts;
const topModel = Object.entries(models).sort((a, b) => b[1].tokens - a[1].tokens)[0]?.[0] || null;

const firstMs = Math.min(H.firstMs ?? Infinity, T.firstMs ?? Infinity);
const lastMs = Math.max(H.lastMs ?? 0, T.lastMs ?? 0);
const monthsActive = Number.isFinite(firstMs) ? Math.max(1, Math.round((lastMs - firstMs) / (30.44 * 864e5)) + 1) : 0;
const planUSD = PLAN && RATES.plansMonthlyUSD[PLAN] != null ? RATES.plansMonthlyUSD[PLAN] * monthsActive : null;

const netLines = Math.max(0, G.added - Math.round(G.deleted * 0.5));
const devDays = Math.round(netLines / RATES.linesPerDeveloperDay);
const eur = (usd) => Math.round(usd * RATES.usdToEur);

const stats = {
  version: 1,
  year: YEAR,
  generatedAt: new Date().toISOString(),
  coverage: {
    promptsFrom: H.firstMs ? dayKey(H.firstMs) : null,
    transcriptsFrom: T.firstMs ? dayKey(T.firstMs) : null,
    transcriptsTo: T.lastMs ? dayKey(T.lastMs) : null,
    transcriptFiles: T.files,
    statsCache: cacheRange,
    gitRepos: G.repos.length,
  },
  numbers: {
    prompts: H.prompts || T.promptsFallback.length,
    sessions: Math.max(H.sessions.size, T.sessions.size),
    projects: Object.keys(H.projects).length || Object.keys(T.cwds).length,
    activeDays: dayList.length,
    longestStreakDays: streak, longestStreakEnd: streakEnd,
    busiestDay: busiestDay ? { date: busiestDay[0], prompts: busiestDay[1] } : null,
    busiestWeekday: WEEKDAYS[H.weekdays.indexOf(Math.max(...H.weekdays))],
    peakHour, nightOwlShare: +nightShare.toFixed(3), earlyBirdShare: +earlyShare.toFixed(3), weekendShare: +weekendShare.toFixed(3),
    monthly, hours: H.hours, weekdays: H.weekdays,
    avgPromptChars: H.prompts ? Math.round(H.chars / Math.max(1, H.texts.length)) : 0,
    longestPromptChars: H.longest,
    words: H.words,
    topSlashCommands: top(H.slash, 5),
    monthsActive,
  },
  recent: {
    // Only for the window Claude Code still keeps (coverage.transcriptsFrom → transcriptsTo).
    toolCalls: Object.values(T.tools).reduce((a, b) => a + b, 0),
    topTools: top(T.tools, 8),
    topMcpServers: top(T.mcp, 5),
    topSkills: top(T.skills, 5),
    subagentRuns: Object.values(T.subagents).reduce((a, b) => a + b, 0),
    topSubagents: top(T.subagents, 3),
    filesTouched: T.filesTouched.size,
    bashCommands: T.bash,
    interrupts: T.interrupts,
    webSearches: T.webSearches,
    longestSession: longest,
  },
  tokens: { total: tokensTotal, topModel, models },
  git: {
    commitsWithClaude: G.commitsClaude, commitsTotal: G.commitsAll,
    claudeShare: G.commitsAll ? +(G.commitsClaude / G.commitsAll).toFixed(3) : 0,
    linesAdded: G.added, linesDeleted: G.deleted, netLines, otherLinesAdded: G.otherAdded,
    reposTouched: G.repos.filter(r => r.commitsClaude).length,
    topRepos: G.repos.slice(0, 6).map(r => ({ name: r.name, commitsWithClaude: r.commitsClaude, linesAdded: r.added, prompts: r.prompts })),
    topLanguages: top(G.langs, 6).map(x => ({ ext: x.name, lines: x.count })),
    biggestDay: G.biggest,
    busiestCommitDay: Object.entries(G.commitDays).sort((a, b) => b[1] - a[1])[0] || null,
  },
  bill: {
    method: {
      linesPerDeveloperDay: RATES.linesPerDeveloperDay, source: RATES.linesPerDeveloperDaySource,
      freelancerDayRateEUR: RATES.freelancerDayRateEUR, agencyDayRateEUR: RATES.agencyDayRateEUR, dayRateSource: RATES.dayRateSource,
      netLinesRule: 'code lines added in Claude co-authored commits minus half the code lines deleted; docs, data, lockfiles, builds and generated files are not billed; each commit counted once even across clones, and for at most ' + (RATES.maxCodeLinesPerCommit || 'unlimited') + ' lines (bigger ones are releases, squashes or imports)',
      maxCodeLinesPerCommit: RATES.maxCodeLinesPerCommit || null, commitsCapped: G.capped,
      sanityLinesPerDeveloperDay: RATES.sanityLinesPerDeveloperDay || 500,
      sanityDeveloperDays: Math.round(netLines / (RATES.sanityLinesPerDeveloperDay || 500)),
      apiPricesAsOf: PRICES.asOf,
    },
    developerDays: devDays,
    freelancerEUR: devDays * RATES.freelancerDayRateEUR,
    agencyEUR: devDays * RATES.agencyDayRateEUR,
    claudeApiEUR: eur(apiUSD + estimatedUSD),
    api: {
      measuredEUR: eur(apiUSD), estimatedEUR: eur(estimatedUSD), perPromptEUR: Math.round(perPromptUSD * RATES.usdToEur * 100) / 100,
      uncoveredPrompts, uncoveredFrom: uncoveredDays[0]?.[0] || null, uncoveredTo: uncoveredDays.at(-1)?.[0] || null,
    },
    plan: PLAN, planEUR: planUSD != null ? eur(planUSD) : null,
  },
};

// A sample of the user's own prompts for the story step: spread across the year, short ones, no slash commands.
const pool = (H.texts.length ? H.texts : T.promptsFallback)
  .filter(p => p.text.length >= 8 && p.text.length <= 400 && !/^\[|^<|^\//.test(p.text));
const want = 220, step = Math.max(1, Math.floor(pool.length / want));
const sample = pool.filter((_, i) => i % step === 0).slice(0, want).map(p => ({ date: dayKey(p.ms), project: p.project, text: p.text }));

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'stats.json'), JSON.stringify(stats, null, 2));
writeFileSync(join(OUT, 'prompts-sample.json'), JSON.stringify(sample, null, 2));
log(`wrote ${join(OUT, 'stats.json')} and prompts-sample.json (${sample.length} prompts, local only)`);
console.log(JSON.stringify({ out: OUT, prompts: stats.numbers.prompts, sessions: stats.numbers.sessions, commitsWithClaude: G.commitsClaude, netLines, developerDays: devDays, claudeApiEUR: stats.bill.claudeApiEUR }));
