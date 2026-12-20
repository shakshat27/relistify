Relistify is a premium AI-native studio for generating Amazon listing designs at scale. It includes a landing experience, a dashboard, and a working backend that connects to the Gemini API for structured listing drafts.

## Getting Started

### 1) Install dependencies

```bash
npm install
```

### 2) Configure environment

Create a `.env.local` file with your Gemini API key:

```bash
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-2.5-flash
```

If you do not set a key, the dashboard generator can run in mock mode.

### 3) Run the development server

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

The landing page lives in `src/app/page.tsx` and the dashboard in `src/app/dashboard/page.tsx`.

## API Endpoints

- `POST /api/generate` generates a listing draft from the dashboard form.
- `GET /api/projects` lists seed projects stored in `data/db.json`.
- `POST /api/projects` creates a new project entry.
- `GET /api/projects/:id` and `PATCH /api/projects/:id` read or update a project.

## Notes

- Gemini API requests use the REST `generateContent` endpoint with `x-goog-api-key` authentication.
- Listing drafts are stored locally in `data/db.json` for demo purposes.
