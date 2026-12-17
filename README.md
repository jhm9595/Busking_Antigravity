# minimic

Street performance revolution - a platform for buskers and audiences.

## Quick Start

```bash
docker compose up -d              # Postgres + Redis
cp .env.example .env.local        # then fill in the Clerk keys
npm install
(cd realtime-server && npm install)
npx prisma migrate deploy
npm run dev                       # Next.js + realtime server
```

| Command | What it does |
|---|---|
| `npm run dev` | Next.js and the realtime server together |
| `npm run verify` | Typecheck, lint and contract tests (what CI runs) |
| `npm test` | Contract tests only (no server or database needed) |
| `npm run test:e2e` | Playwright E2E against a running app |
| `npm run build` | Production build |

## Environment

All variables are documented in [`.env.example`](./.env.example). `.env.local` is never committed.

## Docs

All project documentation lives in [`docs/`](./docs/):

- **[docs/README.md](./docs/README.md)** - Documentation structure and policy
- **[docs/charter.md](./docs/charter.md)** - What this project is, scope, constraints
- **[docs/architecture.md](./docs/architecture.md)** - Tech stack, folder map, key patterns
- **[docs/tasks.md](./docs/tasks.md)** - Ordered task list (single source of truth)
- **[docs/deployment.md](./docs/deployment.md)** - Deploy, secrets, custom domain, migrations

## Stack

Next.js 16 (App Router) / TypeScript / Prisma + PostgreSQL / Socket.io + Redis / Clerk / Tailwind CSS 4 / Kakao Pay / AdSense

Production: https://minimic.minibig.pw

## Support

support@busking.minibig.pw
