# Relistify

Write one Amazon listing for a product family, check it against Amazon's listing rules, and adapt it to every SKU in your catalog. You then export a CSV to review and upload yourself.

The AI runs on your own machine through [Ollama](https://ollama.com), so there is no API key.

## Start it

*Already installed? Go to [Start it again later](#start-it-again-later).*

You need [Node.js](https://nodejs.org) 22.13 or later. Commands are for Windows PowerShell; the `npm` and `ollama` commands are the same on macOS and Linux.

**1. Install (once)**

```powershell
git clone https://github.com/shakshat27/relistify.git
cd relistify
npm install
```

**2. Try the demo.** It loads a sample project and needs no AI model.

```powershell
npm run demo
$env:RELISTIFY_PROVIDER = "fake"
npm run dev
```

Open <http://127.0.0.1:3000/projects> and choose the AuraSip project. Press Ctrl+C in the terminal to stop.

The sample brief contains claims Amazon doesn't allow ("antibacterial", "lifetime guarantee"), so you can see them caught and removed. One SKU also has a title that is too long.

## Use it for real listings

**1. Install [Ollama](https://ollama.com/download)** (0.31.2 or later), start it, and download the model (3.3 GB):

```powershell
ollama pull qwen3.5:4b
```

**2. Leave demo mode**, if you ran the demo in this terminal:

```powershell
Remove-Item Env:RELISTIFY_PROVIDER
```

**3. Start the app:**

```powershell
npm run dev
```

The badge at the top of the page shows whether the model is ready, and what to do if it isn't.

**4. Make a listing:**

1. Create a project with a name, brand and category.
2. Fill in the brief and generate. A local model can take minutes; you can cancel.
3. Fix anything the rule check still flags. It updates as you type.
4. Import your catalog: a CSV with a `sku` column, where every other column (Color, Size, …) is a variant value.
5. Look over the listing for each SKU, then export the CSV.

## Start it again later

Open a terminal in the `relistify` folder. Nothing needs installing again.

**Real listings** (start Ollama first):

```powershell
npm run dev
```

**The demo:**

```powershell
$env:RELISTIFY_PROVIDER = "fake"
npm run dev
```

Open <http://127.0.0.1:3000/projects>. **To stop**, press Ctrl+C in the terminal.

## If it won't start, or something goes wrong

| Problem | Fix |
| --- | --- |
| `npm` "cannot be loaded because running scripts is disabled" | type `npm.cmd` instead of `npm` |
| `npm` is not recognized | install [Node.js](https://nodejs.org), then open a new terminal |
| The badge says Ollama isn't ready | start Ollama, or run the `ollama pull` command it shows |
| Port 3000 is in use | `npm run dev -- --port 3100` |
| Text is generic and copied from the brief | you are in demo mode; see step 2 above |
| Generation times out | raise `RELISTIFY_TIMEOUT_MS` |
| The brief is refused as too long | shorten it, or raise `RELISTIFY_NUM_CTX` |
| The CSV has a row with too many values | put quotes around values that contain a comma, such as `"1,5 L"` |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | start the app |
| `npm run build`, then `npm start` | build and run the production version (the build downloads fonts, so it needs internet) |
| `npm run demo` | add the sample project (`npm run demo -- --fresh` replaces old ones) |
| `npm test` | 182 tests, no model needed |
| `npm run eval` | check the rule checker and the repair loop, offline |
| `npm run reality -- <folder>` | check the rules against real Amazon listings ([how to get them](docs/details.md#checked-against-real-listings)) |

## Settings

Set these as environment variables, or in `.env.local` (gitignored).

| Variable | Default | |
| --- | --- | --- |
| `OLLAMA_HOST` | `127.0.0.1:11434` | where Ollama runs |
| `RELISTIFY_MODEL` | `qwen3.5:4b` | any installed Ollama model; `qwen3:8b` (5.2 GB) is an alternative for an 8 GB GPU |
| `RELISTIFY_NUM_CTX` | `8192` | context size in tokens, at least 4096 |
| `RELISTIFY_TIMEOUT_MS` | `900000` | limit for one model call; a generation makes up to four |
| `RELISTIFY_ALLOW_CLOUD` | | `1` allows Ollama's cloud models, which send your brief to ollama.com |
| `RELISTIFY_PROVIDER` | `ollama` | `fake` is the offline demo mode |
| `RELISTIFY_DATA_DIR` | `./data` | where the database lives |

## Good to know

- **The rules were checked against real listings.** On 8,616 US listings kept aside for this test, the share wrongly marked with an error fell from 44.1% to 1.4%. They are mostly Amazon's own brands and older than its 2025 title policy.
- **Compared with real listings**, next to the rule check, shows how your draft's lengths compare with real ones of the same product type. See [CHANGELOG.md](CHANGELOG.md).
- **Not yet run with a real model**, so the quality of the writing is untested.
- **Passing the check doesn't guarantee Amazon accepts the listing.** Limits vary by category and marketplace, and Amazon changes them.
- **Nothing is uploaded to Amazon.** You review the CSV and upload it.
- **It is a local tool with no login.** It only listens on this computer.

The rules and their sources, the API and the code layout: [docs/details.md](docs/details.md).

MIT licence.
