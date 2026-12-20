# Relistify

Write one master Amazon listing for a product family, check it against Amazon's listing rules, and adapt it to every SKU in your catalog. Then export a flat-file CSV you review and upload yourself.

```
brief ──► master listing ──► rule check ──► SKU catalog (CSV) ──► per-SKU listings ──► export CSV
          (Gemini or          autofix +       Color, Size, …         each one linted       with lint
           offline fake)      1 repair pass                                                 counts
```

## What it does

- **Master listing from a brief.** Gemini writes the title, five bullets, a description, backend search terms and an image shot list. The request uses structured output against a JSON schema. If the model stops early (`MAX_TOKENS`, `SAFETY`), returns invalid JSON or sends the wrong shape, the request fails with that reason. Relistify never fills the gap with placeholder copy.
- **Rule check (linter).** Each listing is checked against 24 rules; the next section covers them. The check runs in the browser as you edit, on the server, and on every SKU before export. It's deterministic and free.
- **Autofix and repair.**
  - **Autofix** applies mechanical fixes that can't change meaning: it strips characters titles may not contain, de-duplicates search terms and cuts them to the byte limit.
  - **Repair** runs if errors remain. The model gets one repair pass with the exact findings. The repair is kept only when it reduces the error count.
- **Catalog.**
  - **Import.** You import a CSV with a `sku` column; every other column becomes a variant attribute.
  - **Composition.** Each SKU's listing is the master plus its variant values (titles skip values the master already names), checked again on its own. A title that goes over the limit is reported, never silently cut.
- **History.** Every generated or hand-edited master is kept as a version in SQLite.

## The rules and where they come from

`GET /api/lint` lists every rule with its source and a confidence level. The full list is in [`src/lib/lint/rules.ts`](src/lib/lint/rules.ts).

| Confidence | Meaning | Rules |
| --- | --- | --- |
| documented | stated on Amazon's product title requirements page | title ≤ 200 characters; titles over 80 characters get a mobile note; no `! $ ? _ { } ^ ¬ ¦` in titles unless part of the brand |
| reported | from Amazon staff replies in Seller Forums, trade press on the January 2025 title policy, or category style guides | no word more than twice in a title; search terms under 250 **bytes** (UTF-8, so `é` counts 2); 5 bullets, ≤ 255 characters each, < 1,000 in total; description ≤ 2,000 characters; no ALL-CAPS words; search terms shouldn't repeat title words; health, FDA, pesticidal ("antibacterial", "kills 99.9% of germs"), environmental, pricing, ranking ("#1", "best seller"), guarantee and contact-detail claims |
| practice | common practice, never an error | title starts with the brand; subjective hype words |

Limits vary by category and marketplace, and Amazon changes them. Treat this as a pre-upload check, not a guarantee that Amazon will accept the listing.

## Run it

Requires Node 22.13 or later; it uses the built-in `node:sqlite`, so there are no native modules.

```bash
npm install
npm run demo          # seeds a sample project using the offline provider
npm run dev           # http://127.0.0.1:3000/projects
```

The demo brief deliberately includes seller claims ("antibacterial lid coating", "lifetime guarantee"), which the linter catches and the repair pass removes. One SKU in the demo catalog has a long variant name, which pushes its title over 200 characters; you'll see it flagged in the per-SKU table.

### Using Gemini

Relistify is **offline by default**. An API key alone never turns on paid calls; you have to opt in:

```bash
# .env.local
RELISTIFY_PROVIDER=gemini
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-3.5-flash-lite   # optional; this is the default
```

The provider comes from server config only. Requests can't pick a provider or model. The page header always shows which provider is active.

| Variable | Default | |
| --- | --- | --- |
| `RELISTIFY_PROVIDER` | `fake` | `gemini` or `fake` |
| `GEMINI_API_KEY` | | required for `gemini` |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini 3/4 models get `thinkingLevel: low`; 2.5 models get a thinking budget |
| `RELISTIFY_DATA_DIR` | `./data` | where `relistify.sqlite` lives |

## Tests and eval

```bash
npm test        # 86 tests; Gemini is called through a stubbed fetch, never the network
npm run eval    # linter golden set + generate/repair loop, offline
```

**Linter golden set.** [`evals/lint-cases.json`](evals/lint-cases.json) has 26 hand-written cases. It includes false-positive traps such as "heat-treated", "prevents leaks", "2 x 500 ml", "BPA Free" and a brand name containing `!`. Current result: 26/26 cases pass, 17/17 expected findings fire and 9/9 traps stay quiet. The golden set grew out of real misses: the first run flagged "a treat to hold" as a medical claim and missed "relieves back pain".

**Pipeline.** The offline fake provider runs on four briefs with risky seller claims and takes them from 8 rule errors to 0. This measures the generate → lint → repair loop, not copy quality. No live Gemini eval has been run.

## API

| Method | Path | |
| --- | --- | --- |
| GET, POST | `/api/projects` | list, create `{name, brand, category}` |
| GET, PATCH, DELETE | `/api/projects/:id` | project with its master, SKUs and per-SKU listings and findings |
| POST | `/api/projects/:id/generate` | `{brief}` → new master version |
| GET, PUT | `/api/projects/:id/master` | version history; save hand edits `{draft}` |
| PUT | `/api/projects/:id/skus` | catalog CSV body (replaces the list) |
| GET | `/api/projects/:id/export` | flat-file CSV |
| POST, GET | `/api/lint` | lint any `{draft, brand}`; list rules |
| GET | `/api/status` | active provider and model |

Relistify is a local tool with no user accounts. The dev and start scripts bind to `127.0.0.1`. POST, PUT, PATCH and DELETE requests with a foreign `Origin` header are rejected, so another website can't drive your local server or spend your Gemini quota. Bodies are capped at 1 MB and 2,000 SKUs. Exported CSV cells starting with `= + - @` get a leading `'` to block formula injection.

## Layout

```
src/lib/lint/       rules (data, with sources) and the linter / autofix
src/lib/providers.ts  Gemini (REST generateContent) and the offline fake
src/lib/pipeline.ts   generate → autofix → lint → repair
src/lib/catalog.ts    CSV import, per-SKU composition, export
src/lib/db.ts         SQLite store (node:sqlite)
src/app/            Next.js 16 pages and route handlers
scripts/            demo seeding, eval
```

## History

Relistify started in May 2026 as a single-listing Gemini prompt with a JSON file store. In that version a failed parse silently fell back to mock copy, mock mode was controlled from the browser, PATCH wrote the raw request body, drafts were never saved, and there were no tests. This version replaces it; the original is in the git history.

## License

MIT
