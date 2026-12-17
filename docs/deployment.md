# Deployment

Production: **https://minimic.minibig.pw** (Google Cloud Run, project `busking-488803`, region `us-central1`).

| Service | Cloud Run name | Source | Workflow |
|---|---|---|---|
| Web app (Next.js) | `busking-app` | repo root | `.github/workflows/deploy.yml` |
| Realtime (Socket.io) | `busking-realtime-server` | `realtime-server/` | `.github/workflows/deploy-chat.yml` |

Both workflows run `ci.yml` first (typecheck, lint, contract tests, realtime integration test) and deploy only if it passes.

## Required GitHub configuration

**Secrets**

| Name | Used by | Notes |
|---|---|---|
| `GCP_CREDENTIALS` | both | Service account JSON |
| `DATABASE_URL`, `DIRECT_URL` | web | Pooled / direct Postgres URLs |
| `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | web | Use production (`sk_live_` / `pk_live_`) keys |
| `REALTIME_CONTROL_TOKEN_SECRET` | **both** | Same value on both services. Without it owner controls and donation announcements are disabled. `openssl rand -base64 48` |
| `NEXT_PUBLIC_REALTIME_SERVER_URL` | web (build) | Public URL of the realtime service |
| `REDIS_URL` | realtime | Hosted Redis (e.g. Upstash) |
| `KAKAO_PAY_SECRET_KEY`, `KAKAO_PAY_CID` | web | Without the key, payments return 503 in production |
| `ADMIN_EMAILS` | web | Comma-separated emails allowed into `/admin` |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | web | Venue pages |

**Variables** (Settings → Secrets and variables → Actions → Variables)

| Name | Default | Notes |
|---|---|---|
| `APP_URL` | `https://minimic.minibig.pw` | Public origin of the web app |
| `REALTIME_ALLOWED_ORIGINS` | `https://minimic.minibig.pw,https://busking.minibig.pw` | Origins allowed to open sockets |
| `RUN_MIGRATIONS` | unset | Set to `true` to run `prisma migrate deploy` on deploy (after baselining, below) |

## Custom domain: minimic.minibig.pw

1. **Billing must be enabled** on the GCP project — domain mappings (and serving) require it.
2. Map the domain to the web service (the domain `minibig.pw` is already verified for the owner account):
   ```bash
   gcloud beta run domain-mappings create --service busking-app \
     --domain minimic.minibig.pw --region us-central1 --project busking-488803
   ```
3. At the DNS host of `minibig.pw` (hosting.co.kr) add:
   `minimic  CNAME  ghs.googlehosted.com.`
4. Wait for the managed certificate (usually 15–60 min):
   ```bash
   gcloud beta run domain-mappings describe --domain minimic.minibig.pw \
     --region us-central1 --project busking-488803
   ```
5. In the **Clerk dashboard** add `https://minimic.minibig.pw` to the allowed origins / redirect URLs,
   and in the **Kakao Pay developer console** register it as an allowed site domain.
6. Deploy (push to `main`) so the build picks up the new `NEXT_PUBLIC_APP_URL` and the realtime server allows the new origin.

`busking.minibig.pw` can stay mapped during the transition; the realtime server accepts both origins.

## Database migrations

`prisma/migrations` is the source of truth and matches `schema.prisma`.

The production database was partly created with `prisma db push`, so before the first
`migrate deploy` it must be **baselined once** (marks the already-applied migrations as done
without running them):

```bash
# against production, using DIRECT_URL
npx prisma migrate resolve --applied 20260308000000_init_postgresql
npx prisma migrate resolve --applied 20260308035045_postgresql_baseline
npx prisma migrate resolve --applied 20260311041806_add_point_system
npx prisma migrate deploy    # applies 20261206000000_schema_sync_payment_orders_indexes
```

Skip the `resolve` lines if `SELECT * FROM _prisma_migrations` already lists them.
The last migration is idempotent (`IF NOT EXISTS`), so it is safe whether or not
`admins` / `venues` / `dashboard_config` already exist. Afterwards set `RUN_MIGRATIONS=true`.

## Local development

```bash
docker compose up -d            # Postgres + Redis
cp .env.example .env.local      # fill in Clerk keys
npx prisma migrate deploy
npm run dev                     # Next.js + realtime server
npm run verify                  # typecheck + lint + contract tests
```

After editing `src/lib/realtime-control-token.js` or `src/lib/realtime-authority.js`
run `npm run sync:realtime-lib` (the realtime server keeps a copy).
