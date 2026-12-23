# Relistify: details

How it works and why. To install and start it, see the [README](../README.md).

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

`GET /api/lint` lists every rule with its source and a confidence level. The full list is in [`src/lib/lint/rules.ts`](../src/lib/lint/rules.ts).

| Confidence | Meaning | Rules |
| --- | --- | --- |
| documented | stated on Amazon's product title requirements page | title ≤ 200 characters; titles over 80 characters get a mobile note; no `! $ ? _ { } ^ ¬ ¦` in titles unless part of the brand |
| reported | from Amazon staff replies in Seller Forums, trade press on the January 2025 title policy, or category style guides | no word more than twice in a title, singular and plural counted together; search terms under 250 **bytes** (UTF-8, so `é` counts 2); 5 bullets, ≤ 255 characters each, < 1,000 in total; description ≤ 2,000 characters; no ALL-CAPS words; search terms shouldn't repeat title words; health, FDA, pesticidal ("antibacterial", "kills 99.9% of germs"), environmental, pricing, ranking ("#1", "best seller"), guarantee and contact-detail claims |
| practice | common practice, never an error | title starts with the brand; subjective hype words |

Limits vary by category and marketplace, and Amazon changes them. Treat this as a pre-upload check, not a guarantee that Amazon will accept the listing.

## Tests and eval

```bash
npm test        # 182 tests; Ollama is replaced by a stub, no model is needed
npm run eval    # linter golden set + generate/repair loop, offline
```

**Linter golden set.** [`evals/lint-cases.json`](../evals/lint-cases.json) has 52 cases, 48 hand-written and 4 taken from real listings. It includes false-positive traps such as "heat-treated", "prevents cold drinks from warming up", "resin cures in 60 seconds", "2 x 500 ml", "BPA Free" and a brand name containing `!`. Current result: 52/52 cases pass, 31/31 expected findings fire and 21/21 traps stay quiet. The cases were written alongside the rules, so this guards against regressions; it is not a measure of accuracy on real listings.

**Pipeline.** The offline fake provider runs on four briefs with risky seller claims and takes them from 8 rule errors to 0. This measures the generate → lint → repair loop, not copy quality. **No live model has been run against this version**, so the prompts and the default model are untested on real output.

### Checked against real listings

[Amazon Berkeley Objects](https://amazon-berkeley-objects.s3.amazonaws.com/index.html) (ABO, © Amazon.com, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) holds 147,702 products that were on Amazon. To repeat the check, download `abo-listings.tar` (83 MB) from that page, unpack it, and run:

```bash
npm run reality -- path/to/unpacked test                # how often each rule fires
npm run reality -- path/to/unpacked dev title.repeat    # with examples of one rule
npm run norms -- path/to/unpacked                       # rebuild src/lib/norms.json
```

US listings with English titles and bullets are split in two by a hash of their bullets, so colour variants of one product stay in the same half. Rules were corrected on the `dev` half (9,103 listings) and measured once on the `test` half (8,616).

| Test half | Before | After |
| --- | --- | --- |
| Listings with at least one error | 44.1% | 1.4% |
| of which "more than 5 bullets" | 43.4% | now a warning |

What changed: more than five bullets is a warning; "not FDA-approved" is no longer an FDA claim; "#1 ingredient" and "#1 grade" are no longer ranking claims; QWERTY and AZERTY are not shouting. Almost all of the improvement comes from the bullet rule.

On the `dev` half, most of the health and germ errors that remain are on real medicines and disinfectants, which may make those claims. Other sellers may not, so those rules stay errors.

This only measures false alarms. ABO has no rejected listings, so it can't show how many bad listings the rules miss.

`src/lib/norms.json` holds the 10th, 50th and 90th percentile of title and bullet lengths for 40 product types and for all of them together. On the test half, 80 to 92% of listings fall inside their type's range, where at least 80% is expected.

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
