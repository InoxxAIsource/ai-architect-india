# AI Architect India

AI Buildability & Computational Architecture Operating System for India. Describe land in natural language, receive AI-generated buildability intelligence — FAR calculations, compliance analysis, spatial planning, and procedural layout generation.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React + Vite, Tailwind CSS, Framer Motion, Wouter routing
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `lib/api-spec/openapi.yaml` — OpenAPI spec (source of truth for all API contracts)
- `lib/db/src/schema/` — Drizzle DB schema: `projects.ts`, `generations.ts`, `regulations.ts`
- `artifacts/api-server/src/routes/` — Express route handlers: projects, generations, regulations, seo, stats
- `artifacts/ai-architect-india/src/pages/` — Frontend pages: home, workspace, projects, project-detail, regulations, seo
- `artifacts/ai-architect-india/src/components/layout.tsx` — Blueprint grid layout, navbar

## Architecture decisions

- Contract-first API via OpenAPI + Orval codegen; never hand-write types the codegen produces
- Dark-mode-only UI with blueprint grid background, amber/gold accent, Space Mono for data values
- AI generation engine parses natural language prompts and generates spatial JSON + compliance reports procedurally (Phase 1 foundation; real computational geometry in Phase 2+)
- City regulations stored in DB with slugged lookup for SEO-friendly URLs (`/regulations/lucknow`)
- Stats summary endpoint aggregates live data from projects + generations tables for homepage KPIs

## Product

- **Homepage** — cinematic hero with AI prompt console, live stats, city coverage
- **Workspace** — 3-panel computational shell: AI assistant + history (left), drafting canvas (center), buildability intelligence (right)
- **Projects** — CRUD project registry with plot dimensions, compliance scores, FAR utilization
- **Project Detail** — spatial JSON viewer, compliance visualization, regulations deep-link
- **City Regulations** — building bylaws for 10 major Indian cities (Mumbai, Delhi, Bangalore, Lucknow, Noida, Hyderabad, Chennai, Pune, Jaipur, Kolkata)
- **SEO Hub** — programmatic SEO architecture for house plans, vastu, calculators, bylaws

## User preferences

- Phase 1 foundation: architecture + SEO infrastructure + premium UX framework
- NOT a dashboard SaaS or floorplan image generator — real computational architecture software
- Quality target: Autodesk-grade ambition, Apple-grade UX, AI-native interaction

## Gotchas

- Always run codegen after spec changes: `pnpm --filter @workspace/api-spec run codegen`
- Always run `pnpm run typecheck:libs` after adding new DB schema exports before typechecking leaf packages
- Express 5 async handlers require `Promise<void>` return type to avoid TS7030 "not all code paths return" errors
- Numeric columns in Drizzle use `numeric(...)` which returns strings — always `Number(...)` cast in route responses

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
