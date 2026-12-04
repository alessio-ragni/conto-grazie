# Il Conto, Grazie! 🍝

Your year with Claude Code, served as an Italian restaurant bill.

You worked hard all year. Your company saw the tickets close, your clients saw the invoice, your mamma
still thinks you fix printers. In Italy somebody notices: nonna sees you're tired and puts a plate in front
of you. So sit down before the year ends and ask what every Italian asks: *«Posso avere il conto? Grazie!»*

Antipasto (the numbers), primo (the code you shipped), secondo (your habits), contorno (the tools on the
side), dolce (your unofficial promotion), caffè (your catchphrase), a moment to stop and look at what you did — and at the end, **il conto**: what that
work would have cost if people had built it, against what Claude cost.

## Get the bill

In Claude Code:

```
/plugin marketplace add alessio-ragni/conto-grazie
/plugin install conto-grazie@conto-grazie
/conto-grazie
```

## What it reads, what it sends

Everything runs on your machine, on your own Claude subscription.

- It reads `~/.claude/history.jsonl` (your prompts), `~/.claude/projects` (transcripts, which Claude Code
  keeps for about a month), `~/.claude/stats-cache.json`, and the git log of the projects you worked in
  (commits co-authored by Claude).
- Your own Claude writes the funny parts from those numbers and a sample of your prompts. The sample never
  leaves your machine.
- Nothing is sent anywhere. There is no ranking and no account. The last course gives you one image that is
  safe to post (numbers only, no project names, no quotes) and a LinkedIn post to copy, if you want to.

## How the bill is computed

Code lines added in Claude co-authored commits (minus half the lines deleted; docs, data, lockfiles, builds
and generated files excluded; every commit counted once and for at most 1,500 lines, because bigger ones
are releases, squashes or imports) ÷ 100 lines a day = developer-days × a freelancer
and an agency day rate. Claude's side is your tokens at API list prices, and your plan if you tell it.
100 lines a day is generous to humans: averaged over a project, Brooks says about 10 and Capers Jones
16 to 37. It's a game, not an invoice. All assumptions are in [`skills/conto-grazie/config/`](skills/conto-grazie/config) — open a pull request if you
think they're wrong.

«How you talk to Claude» counts please, thanks, no, wait, why and again in ten languages: English, Italian,
Spanish, French, German, Portuguese, Dutch, Polish, Japanese and Korean. The words are in
[`config/words.json`](skills/conto-grazie/config/words.json); `node skills/conto-grazie/bin/test-words.mjs`
checks them. Missing your language? Add a line and open a pull request.

## Credits

Made by [Alessio Ragni](https://alessioragni.com/cc). Inspired by Spotify Wrapped (2016, born as
"Year in Music" in 2015) and Granola Crunched. Other Claude Code recaps exist and are good too:
cc-wrapped, Year in Code, claude-code-wrapped.
