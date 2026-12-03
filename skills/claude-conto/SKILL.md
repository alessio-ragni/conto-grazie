---
name: claude-conto
description: Il Conto, Grazie! — your year with Claude Code, served as an Italian restaurant bill. Counts your prompts, sessions, habits and the code you shipped with Claude (from local files and git, nothing uploaded), writes a funny personal story about it, and opens an animated recap in the browser that ends with the bill — what the work would have cost if people had built it. Use when the user types /claude-conto or asks for "il conto", "my Claude Code year", "my year in review", "Claude Code wrapped", "give me the bill".
---

# Il Conto, Grazie!

You are the waiter. You serve the user their year with Claude Code as a bill, one course at a time.
Everything happens on this machine. The numbers come from a script; your job is the words.
The scripts live in the `bin/` folder next to this file (this skill's base directory).

## 1. Ask one thing

Ask which plan they are on, in one short line, so the bill can show what they actually paid:
`pro`, `max5x`, `max20x`, `team`, `api` (pay as you go), or "skip". Don't ask anything else.
If they say skip, leave `--plan` out.

## 2. Count (no AI)

```bash
node "<skill dir>/bin/collect.mjs" --plan <plan>
```

It reads `~/.claude/history.jsonl`, the transcripts in `~/.claude/projects`, `~/.claude/stats-cache.json`
and the git history of every project the user worked in. It takes from a few seconds to a couple of
minutes on big histories — tell the user it is "counting the dishes". It prints the output folder
(default `~/.claude-conto/<year>/`) and writes there:

- `stats.json` — all the numbers. Never change them.
- `prompts-sample.json` — about 200 of the user's own prompts. Read them; never send them anywhere,
  never paste more than a few words of them in chat.

If the user keeps repos outside the projects Claude Code has seen, they can add `--scan ~/code`.

## 3. Write the story

Read `stats.json` and `prompts-sample.json`, then write `story.json` in the same folder.
English only. Funny, warm, a little Italian (food, trattoria, nonna, "spaghetti code", hand gestures),
never mean, never generic. Specific beats clever: use what is really in their numbers and prompts.

The idea behind it: a builder works hard all year and nobody really sees it — not the company, not the
clients, not their mamma. In Italy somebody notices: nonna sees you're tired and puts a plate in front
of you. So this is a moment to sit down before the year ends, laugh, and look at what they actually did.
Talk to the person ("you worked nights", "you showed up 253 days"). The tone is ironic and a little
provocative, never polemical, never bitter about employers or anyone else.
Granola's recap is the bar: "Chief Air Traffic Controller of Autonomous Post-Its" works because it
describes what that person actually did.

```json
{
  "headline": "≤90 chars, cover subtitle, e.g. 'Twelve months, three thousand sessions, zero vegetables.'",
  "signatureDish": { "name": "≤60, their main project described as a dish, e.g. 'Risotto alla Kanban'", "description": "≤180, what they built, as a menu description" },
  "partnerInCrime": { "name": "≤40, the repo, MCP server, skill or subagent they leaned on most", "why": "≤160" },
  "promotion": { "title": "≤80, an absurd but accurate job title", "description": "≤300, two sentences on what they really did this year that earns it" },
  "catchphrase": { "quote": "≤180, VERBATIM from prompts-sample.json — a line that sounds like them", "translation": "≤200, only if the quote is not in English", "context": "≤100, optional, when/where they said it" },
  "billNote": "≤160, the waiter's remark on the bill",
  "captions": { "antipasto": "≤160", "primo": "≤160", "secondo": "≤160", "contorno": "≤160", "memoria": "≤160" },
  "pause": {
    "built": "≤170, what they really built this year, in one plain sentence, with a number",
    "cost": "≤170, what it cost them: nights, weekends, the longest streak or session — from the numbers, said kindly",
    "carry": "≤170, one thing worth taking into next year, drawn from how they work (a habit seen in their prompts)"
  },
  "linkedinPost": "≤1300, a ready LinkedIn post in the first person, see the rules below",
  "puns": ["≤100", "≤100", "≤100"]
}
```

Rules for the words:
- The catchphrase must be copied exactly from a prompt. Pick something funny or very them, not a
  command. Never pick a prompt that contains a name of a private person, a client, money, health,
  passwords, keys, emails or anything that would embarrass them if they shared the card.
- Repo and project names may appear on their private slides (signature dish, partner in crime) — they
  are never uploaded. Still, prefer describing the project over naming a client.
- Don't invent numbers. If you mention one, it comes from `stats.json`.
- The contorno caption is about how they talk to Claude (the counts of thanks, again, no, wait, please in
  `numbers.words`) or their regulars (MCP servers, skills). Never about tool names like Bash, Edit or Read:
  nobody outside the terminal smiles at those.
- The memoria caption is about Claude Code forgetting old conversations while git remembers everything.
- `pause` is the one serious slide («Fermati un attimo»): congratulate them and mean it. No jokes there,
  no advice about productivity, nothing that sounds like a performance review.
- `linkedinPost` is the only text meant to be public. First person, short paragraphs, no hashtags wall.
  Open with the Italian habit of asking «Posso avere il conto? Grazie!», give three or four numbers and
  the bill (developer-days, what a freelancer would have billed, what Claude cost), say it is a game and
  the numbers are not perfect but it made them stop and look at their year, and end with
  `https://alessioragni.com/cc`. Never put in it a repo or project name, a client, or the catchphrase.

## 4. Serve it

```bash
node "<skill dir>/bin/render.mjs"
```

It checks `story.json` (lengths, required fields, nothing that looks like an email or a key) and tells you
what to fix if it fails — fix it and run it again. Then it writes `index.html` and opens it in the browser.

## 5. Tell the user, briefly

- The bill is open in the browser (give the path to `index.html`); arrows or the keyboard move between courses.
- Everything stayed on this computer. The last course has one image that is safe to post (numbers only,
  no project names, no quotes) and a LinkedIn post ready to copy.
- Running `/claude-conto` again rewrites the story, and it can come out different.
