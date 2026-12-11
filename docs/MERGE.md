# Merge Into Thoorigai

This module is a stateless API slice prepared for the Thoorigai Next.js App Router. The Thoorigai repository was not present in the current workspace, so these routes use a local `withApi` stand-in and shared-key authorization.

## Copy

Copy these paths into the Thoorigai repository, preserving their directory structure:

- `modules/breakdown/`
- `app/api/breakdowns/`
- `lib/http/errors.ts`
- `lib/http/handler.ts`
- `lib/auth/permissions.ts`

Install `openai` and `zod` if Thoorigai does not already depend on compatible versions. Keep the existing Thoorigai TypeScript configuration and resolve the `@/` alias to the repository root.

## Replace the Stand-In

Replace the local `lib/http/handler.ts` and `lib/auth/permissions.ts` with Thoorigai's real request wrapper and role policy. The route files declare `roles: activeRoles`; preserve that role boundary when adapting the wrapper signature. Remove `x-api-key` authorization once Supabase-backed authentication is wired, and ensure the routes remain mentor/admin-only.

## Environment

Set these variables only on the server:

```text
OPENAI_API_KEY=...
OPENAI_MODEL=gpt-4o-mini
SERVICE_API_KEY=...
```

`OPENAI_MODEL` is configurable. The OpenAI client uses Structured Outputs through `responses.parse()` and `zodTextFormat()`. Calls are time-bounded; the generation route allows up to 60 seconds for its two-pass generation and optional review.

## Routes

| Route | Request | Result |
| --- | --- | --- |
| `POST /api/breakdowns` | `brief`, `durationWeeks`, `techStack`, `skillLevel`, optional `milestones` and `includeAiReview` | `{ data: { breakdown, quality } }` |
| `POST /api/breakdowns/review` | `{ breakdown }` | `{ data: quality }` |
| `POST /api/breakdowns/regenerate-story` | `brief`, `breakdown`, `storyId`, optional `instructions` | `{ data: { breakdown, storyId, quality } }` |
| `POST /api/breakdowns/export?format=markdown\|json` | `{ breakdown, quality }` | Download response |

JSON and Markdown exports are intentionally generic until Manoj supplies the actual spreadsheet template. Add a template-specific exporter after its columns and formatting rules are known; no guessed spreadsheet layout is included.

## Validation

`npm run typecheck` validates the mergeable TypeScript slice. `npm run test:unit` uses a fake LLM and makes no paid API requests. For a live check, deploy or mount the routes in a Next.js host, set the three environment variables, then run `npm run smoke:breakdown` with `AGILE_SERVICE_URL` set to the API base (for example `http://localhost:3000/api`).