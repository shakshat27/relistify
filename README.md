# Relistify

Write one master Amazon listing for a product family, check it against Amazon's listing rules, and adapt it to every SKU in your catalog. Then export a flat-file CSV you review and upload yourself.

```
brief ──► master listing ──► rule check ──► SKU catalog (CSV) ──► per-SKU listings ──► export CSV
          (local model        autofix +       Color, Size, …         each one linted       with lint
           via Ollama)        1 repair pass                                                 counts
```

## What it does

- **Master listing from a brief.** A model running on your own machine through [Ollama](https://ollama.com) writes the title, five bullets, a description, backend search terms and an image shot list. The request asks for a JSON schema and the reply is validated anyway; an unusable reply is retried once with the reason. If the model stops early or still sends the wrong shape, the request fails and says why. Relistify never fills the gap with placeholder copy.
- **Rule check (linter).** Each listing is checked against 24 rules; the next section covers them. The check runs in the browser as you edit, on the server, and on every SKU before export. It's deterministic and free.
- **Autofix and repair.**
  - **Autofix** applies mechanical fixes: it strips characters titles may not contain, removes search terms that repeat each other, the title or the brand, and cuts them to the byte limit.
  - **Repair** runs once if errors remain. The model is asked only for the fields with findings, with one instruction per finding. Each rewritten field is kept only if it leaves fewer errors, or as many errors and fewer warnings. If the repair call fails, you keep the first draft.
- **Catalog.**
  - **Import.** You import a CSV with a `sku` column; every other column becomes a variant attribute. Commas, semicolons and tabs (cells pasted from a spreadsheet) all work, in UTF-8 or Excel's Windows-1252. A row with more values than columns is an error, so an unquoted `1,5 L` can't turn into `1`.
  - **Composition.** Each SKU's listing is the master plus its variant values, checked again on its own. A value the master title already contains word for word is not repeated, a bare number gets its column name (`Size 24`), and search terms the new title covers are dropped. A title that goes over the limit is reported, never silently cut.
- **History.** Every generated or hand-edited master is kept as a version in SQLite. "Earlier versions" in the editor loads any of the last 20.

## The rules and where they come from

`GET /api/lint` lists every rule with its source and a confidence level. The full list is in [`src/lib/lint/rules.ts`](src/lib/lint/rules.ts).

| Confidence | Meaning | Rules |
| --- | --- | --- |
| documented | stated on Amazon's product title requirements page | title ≤ 200 characters; titles over 80 characters get a mobile note; no `! $ ? _ { } ^ ¬ ¦` in titles unless part of the brand |
| reported | from Amazon staff replies in Seller Forums, trade press on the January 2025 title policy, or category style guides | no word more than twice in a title, singular and plural counted together; search terms under 250 **bytes** (UTF-8, so `é` counts 2); 5 bullets, ≤ 255 characters each, < 1,000 in total; description ≤ 2,000 characters; no ALL-CAPS words; search terms shouldn't repeat title words; health, FDA, pesticidal ("antibacterial", "kills 99.9% of germs"), environmental, pricing, ranking ("#1", "best seller"), guarantee and contact-detail claims |
| practice | common practice, never an error | title starts with the brand; subjective hype words |

Limits vary by category and marketplace, and Amazon changes them. Treat this as a pre-upload check, not a guarantee that Amazon will accept the listing.

## Run it

Requires Node 22.13 or later; it uses the built-in `node:sqlite`, so there are no native modules.

```bash
npm install
ollama pull qwen3.5:4b   # 3.3 GB; see "The model" below
npm run dev              # http://127.0.0.1:3000/projects
```

`npm run build && npm start` runs the production build. The build downloads its fonts from Google, so it needs a connection.

To look around without Ollama, load the sample project, which uses a built-in offline provider:

```bash
npm run demo
```

The demo brief deliberately includes seller claims ("antibacterial lid coating", "lifetime guarantee"), which the linter catches and the repair pass removes. One SKU in the demo catalog has a long variant name, which pushes its title over 200 characters; you'll see it flagged in the per-SKU table.

### The model

Relistify talks to Ollama at `127.0.0.1:11434` and uses `qwen3.5:4b` unless you choose another model. Use Ollama 0.31.2 or later: some earlier versions ignore the requested output format. The badge at the top of the page shows the model and whether it can run now; if not, it says what to do (start Ollama, or the exact `ollama pull` command).

A local model can take minutes. The page shows the current step and the elapsed time, and Cancel stops the model.

Settings go in `.env.local` or the environment. Requests can't pick a provider or model.

| Variable | Default | |
| --- | --- | --- |
| `OLLAMA_HOST` | `127.0.0.1:11434` | same forms Ollama accepts: `host`, `host:port` or a URL; `0.0.0.0` is read as `127.0.0.1` |
| `RELISTIFY_MODEL` | `qwen3.5:4b` | any installed Ollama model; `qwen3:8b` (5.2 GB) is an alternative for an 8 GB GPU |
| `RELISTIFY_NUM_CTX` | `8192` | context size in tokens, at least 4096; 3,072 are kept for the reply. A brief that may not fit is refused, never cut |
| `RELISTIFY_TIMEOUT_MS` | `900000` | limit for one model call; a generation makes up to four (first draft and repair, one retry each) |
| `RELISTIFY_ALLOW_CLOUD` | | set to `1` to allow Ollama's cloud models, which send your brief to ollama.com. Refused otherwise |
| `RELISTIFY_PROVIDER` | `ollama` | `fake` uses the offline demo provider: no model, plain copy built from the brief |
| `RELISTIFY_DATA_DIR` | `./data` | where `relistify.sqlite` lives |

## Tests and eval

```bash
npm test        # 173 tests; Ollama is replaced by a stub, no model is needed
npm run eval    # linter golden set + generate/repair loop, offline
```

**Linter golden set.** [`evals/lint-cases.json`](evals/lint-cases.json) has 48 hand-written cases. It includes false-positive traps such as "heat-treated", "prevents cold drinks from warming up", "resin cures in 60 seconds", "2 x 500 ml", "BPA Free" and a brand name containing `!`. Current result: 48/48 cases pass, 30/30 expected findings fire and 18/18 traps stay quiet. The cases were written alongside the rules, so this guards against regressions; it is not a measure of accuracy on real listings.

**Pipeline.** The offline fake provider runs on four briefs with risky seller claims and takes them from 8 rule errors to 0. This measures the generate → lint → repair loop, not copy quality. **No live model has been run against this version**, so the prompts and the default model are untested on real output.

## API

| Method | Path | |
| --- | --- | --- |
| GET, POST | `/api/projects` | list, create `{name, brand, category}` |
| GET, PATCH, DELETE | `/api/projects/:id` | project with its master, SKUs and per-SKU listings and findings |
| POST | `/api/projects/:id/generate` | `{brief}` → new master version; with `Accept: application/x-ndjson`, progress events and then the result |
| GET, PUT | `/api/projects/:id/master` | version history; save hand edits `{draft}` |
| PUT | `/api/projects/:id/skus` | catalog CSV body (replaces the list) |
| GET | `/api/projects/:id/export` | flat-file CSV |
| POST, GET | `/api/lint` | lint any `{draft, brand}`; list rules |
| GET | `/api/status` | active provider and model, and whether it is ready |

Relistify is a local tool with no user accounts. The dev and start scripts bind to `127.0.0.1`. POST, PUT, PATCH and DELETE requests with a foreign `Origin` header are rejected, so another website can't drive your local server or tie up your GPU. Bodies are capped at 1 MB and 2,000 SKUs. Exported CSV cells starting with `= + - @` get a leading `'` to block formula injection; remove it if a SKU or value really starts that way. The export is UTF-8 with a byte order mark so Excel shows accents correctly.

## Layout

```
src/lib/lint/       rules (data, with sources) and the linter / autofix
src/lib/ollama.ts     Ollama client: settings, transport, checks, validated JSON
src/lib/providers.ts  prompts, the Ollama provider and the offline fake
src/lib/pipeline.ts   generate → autofix → lint → repair
src/lib/catalog.ts    CSV import, per-SKU composition, export
src/lib/db.ts         SQLite store (node:sqlite)
src/app/            Next.js 16 pages and route handlers
scripts/            demo seeding, eval
```

## History

Relistify started in May 2026 as a single-listing prompt with a JSON file store. In that version a failed parse silently fell back to mock copy, mock mode was controlled from the browser, PATCH wrote the raw request body, drafts were never saved, and there were no tests. This version replaces it; the original is in the git history.

## License

MIT
