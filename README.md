# Fieldwork | Internship Agile

A local-first internship project workspace for mentor planning, intern task delivery, proof of work, progress tracking, and final evaluations.

## Run locally

Requires Node.js 22.13 or newer for built-in `node:sqlite`.

```sh
npm install
npm run dev
```

Open http://localhost:5173. SQLite data is stored in `data/agile.sqlite`; screenshots are stored in `server/uploads/`.

| Role | Email | Password |
| --- | --- | --- |
| Mentor | mentor@fieldwork.local | mentor123 |
| Intern | intern@fieldwork.local | intern123 |
| Intern | asha@fieldwork.local | asha123 |

## AI breakdown provider

Project generation uses Gemini first. The recommended free-tier primary is `gemini-3.8-flash` for the best quality on lightweight Agile planning; fallbacks are `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.6-flash`, then `gemini-3-flash-preview`. Set `GEMINI_API_KEY` for one key, or use `GEMINI_API_KEYS=key1,key2,key3` plus optional `GEMINI_API_KEY_1` through `_4` for rotation. Each key should belong to a separate Gemini API project when possible, because Gemini applies some quotas per project rather than per key. On 429/403/503, the server rotates keys and tries fallback models; it then tries the optional OpenAI-compatible endpoint and finally the deterministic local fallback.

Configure `AGILE_AI_ENDPOINT`, `AGILE_AI_API_KEY`, and optionally `AGILE_AI_MODEL` for an OpenAI-compatible fallback. The provider integration is isolated in `server/ai.js`.

Set a unique `AGILE_SESSION_SECRET` and configure HTTPS before deployment. Production startup fails closed when this secret is missing. Demo accounts are seeded only in development and must not be used in production.

## Project planning controls

The mentor builder asks for option-based and free-text project constraints before generation: project type, primary user, desired outcome, success measure, duration, intern skill level, allowed stack, must-have scope, out-of-scope items, and GitHub README context. Open questions produced by the AI must be answered or removed before publishing.

Published projects support a cohort of interns. Tasks can be owned by one cohort member or assigned to the project cohort. WIP limits apply per intern, and the ₹800 eligibility rule can require configured completion and on-time thresholds.

## GitHub README import

Mentors can paste a repository URL in the project builder to load its README into the editable brief. Public repositories work without additional configuration. Set an optional server-side `GITHUB_TOKEN` to import private repositories or avoid GitHub's unauthenticated API rate limit. Only `https://github.com/{owner}/{repository}` links are accepted; the server does not fetch arbitrary URLs.

## Build and production

```sh
npm run build
npm start
```

Production mode serves the Vite build from the API. The default API port is 3001; override it with `PORT`.

## Merge-Ready AI Service

`modules/breakdown/` and `app/api/breakdowns/` contain a separate, stateless TypeScript service designed to move into Thoorigai. It does not use the Fieldwork SQLite database or UI. Its Next.js route handlers provide structured OpenAI generation, rule-based and AI INVEST review, single-story regeneration, and JSON/Markdown exports.

The service uses OpenAI Structured Outputs through the Responses API and Zod 4. Configure `OPENAI_API_KEY`, `OPENAI_MODEL`, and `SERVICE_API_KEY` in the host environment. AI generation and regeneration return a clear 503 when no OpenAI key is configured; deterministic review remains available and marks its AI review as unavailable. Never expose these keys to browser code.

Before merging, run:

```sh
npm run typecheck
npm run test:unit
```

After deploying the routes into a Next.js host configured with the server environment, `npm run smoke:breakdown` exercises generate, regenerate, review, and both exports. Exact spreadsheet alignment is deferred until Manoj provides the template; JSON and Markdown are available now. See [docs/MERGE.md](docs/MERGE.md) for the copy and integration checklist.