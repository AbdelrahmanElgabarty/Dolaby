# Dolaby M5 — Free-Tier ($0/mo) Deployment & Security Guide

This guide deploys the full **Dolaby Wardrobe App** (Node/Express API + PostgreSQL + Object Storage + Gemini AI + React PWA) on a **$0/month free-tier stack**.

| Layer | Recommended Provider | Free Tier | Repo Config |
| --- | --- | --- | --- |
| Database | [Neon](https://neon.tech) or [Supabase](https://supabase.com) PostgreSQL | 0.5 GB storage, SSL included | Auto-runs `001_init` on boot when `DATABASE_URL` is set |
| Object Storage | [Cloudflare R2](https://developers.cloudflare.com/r2/) | 10 GB/mo, $0 egress | `R2ImageStorage.ts` (falls back to `InMemoryImageStorage` if unset) |
| AI Cutout & Tagging | [Google AI Studio (Gemini)](https://aistudio.google.com/) | Free tier rate-limited API key | `GeminiPhotoReworker.ts` (falls back to studio cutout baseline) |
| Backend API | [Render](https://render.com) or [Railway](https://railway.com) | Free Web Service | [`render.yaml`](../render.yaml) / [`backend/railway.json`](../backend/railway.json) |
| Frontend PWA | [Vercel](https://vercel.com) or Cloudflare Pages | Hobby free tier, global CDN | [`web/vercel.json`](../web/vercel.json) + [`web/.env.example`](../web/.env.example) |

---

## 1. PostgreSQL Database (Neon or Supabase — Free Tier)

1. Create a free project on **Neon** (recommended, fastest cold start) or **Supabase**.
2. Copy the **pooled/direct Postgres connection string** (`postgresql://...`).
3. Set these backend environment variables:

| Variable | Value | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://user:pass@host/db?sslmode=require` | When set, Postgres is used instead of SQLite. |
| `PG_SSL` | `true` | Enabled automatically unless explicitly set to `false`. |

**Automatic Migrations:** `backend/src/server.ts` runs `runPgMigrations(pg)` (`001_init`) automatically on startup before listening. No manual SQL execution is needed.

---

## 2. Cloudflare R2 Object Storage (10 GB/mo, $0 Egress)

1. In Cloudflare Dashboard → **R2 Object Storage**, create a bucket named `dolaby-media`.
2. Enable **Public Access** (either an `r2.dev` subdomain for quick testing or a custom domain).
3. Create an **R2 API Token** with **Object Read & Write** scoped to `dolaby-media`.
4. Set these backend environment variables (exact names read by `R2ImageStorage.ts`):

| Variable | Value | Notes |
| --- | --- | --- |
| `R2_ACCOUNT_ID` | `<your-cloudflare-account-id>` | Required to activate R2 storage. |
| `R2_ACCESS_KEY_ID` | `<token-access-key-id>` | Required. |
| `R2_SECRET_ACCESS_KEY` | `<token-secret-access-key>` | Required. Never commit. |
| `R2_BUCKET` | `dolaby-media` | Required. |
| `R2_PUBLIC_BASE_URL` | `https://pub-xxxx.r2.dev` | Required (no trailing slash). Note: env var name is `R2_PUBLIC_BASE_URL`. |
| `R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` | Optional override; defaults from `R2_ACCOUNT_ID`. |

> If any of the 5 required R2 variables are omitted, the server falls back to `InMemoryImageStorage` (images are lost on restart — fine only for temporary smoke tests).

---

## 3. Gemini Free-Tier API (Optional AI Flat-Lay & Auto-Tagging)

1. Generate a free API key in **Google AI Studio**.
2. Set these backend environment variables:

| Variable | Default / Value | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | `<your-key>` | Optional. If omitted, photos use the studio cutout baseline (`source: "studio-fallback"`). |
| `GEMINI_VISION_MODEL` | `gemini-2.0-flash` | Auto-tagging (category, color, fabric, season). |
| `GEMINI_IMAGE_MODEL` | `gemini-2.0-flash-exp-image-generation` | AI flat-lay rework. |
| `GEMINI_ENABLE_FLAT_LAY` | `true` | Set `false` to keep tagging only and skip image generation. |

**Graceful Fallback:** On HTTP `429` (quota exceeded), `GeminiPhotoReworker` enters a **5-minute cooldown** and serves the clean studio cutout baseline automatically so uploads never fail.

---

## 4. Backend Secrets & Persistent Multi-Device Auth

Set these on **Render** (or **Railway**):

| Variable | Value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables `trust proxy`, `Secure` cookies, and serves `web/dist` if present. |
| `JWT_SECRET` | 48-byte random hex | Required. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ENABLE_DEMO_ROUTES` | `false` | Disables `POST /recurring-tasks/run-check` in production. |
| `CORS_ORIGIN` | `https://your-app.vercel.app` | Comma-separated allowed origins (no trailing slash, never `*`). |
| `COOKIE_SAMESITE` | `none` *(cross-origin)* or `lax` *(proxied)* | `none` forces `Secure=true` for HTTPS cross-origin PWA ↔ API. |
| `RECURRING_CHECK_INTERVAL_MINUTES` | `60` | Optional background scheduler interval. |

Do **not** set `PORT` manually — Render and Railway inject it automatically.

### How Persistent Auth Works
- Access tokens stay **in memory only** (never written to `localStorage` or `sessionStorage`).
- Refresh tokens are stored in a **365-day rolling `HttpOnly` cookie** (`dolaby_refresh`, `Path=/auth`), hashed in Postgres for multi-device sessions and revocation on logout.
- On reload or 401 expiry, `web/src/lib/api.ts` deduplicates concurrent refreshes into a single `POST /auth/refresh` with `credentials: 'include'`.

### Choosing Cross-Origin vs Same-Origin Proxy Mode
- **Option A — Cross-Origin (`VITE_API_URL` set):**
  - Vercel env var: `VITE_API_URL=https://dolaby-api.onrender.com`
  - Backend env vars: `CORS_ORIGIN=https://your-app.vercel.app` and `COOKIE_SAMESITE=none`
- **Option B — Same-Origin Proxy (recommended for iOS Safari / strict privacy browsers):**
  - Leave `VITE_API_URL` empty on Vercel.
  - Add proxy rewrites in `web/vercel.json` **above** the SPA catch-all for `/auth/:path*`, `/items/:path*`, `/outfits/:path*`, `/wearlog/:path*`, `/analytics/:path*`, `/health`, and `/media/:path*` pointing to `https://dolaby-api.onrender.com/...`.
  - Backend env var: `COOKIE_SAMESITE=lax`.

---

## 5. Deploy Steps

### Backend (Render — Free Tier)
1. Push your approved branch to `origin`.
2. On [render.com](https://render.com) → **New → Blueprint** → select your repo (reads [`render.yaml`](../render.yaml)).
3. Fill in the `sync: false` secrets (`DATABASE_URL`, `CORS_ORIGIN`, R2 vars, optional `GEMINI_API_KEY`).
4. Verify `GET https://<your-api>.onrender.com/health` returns `{"status":"ok"}`.
5. *(Alternative: Railway)* Connect the repo with Root Directory `backend` — [`backend/railway.json`](../backend/railway.json) handles build, start, and `/health`.

### Frontend PWA (Vercel — Free Tier)
1. On [vercel.com](https://vercel.com) → **Add New → Project** → import your repo.
2. Set **Root Directory** to `web`.
3. Vercel detects [`web/vercel.json`](../web/vercel.json) (Vite build → `dist`, SPA rewrites, SW `no-cache` headers, manifest MIME header, immutable `/assets/*`).
4. Set `VITE_API_URL` only if using **Option A** (cross-origin mode). Leave unset for **Option B** (proxy mode).
5. Deploy and copy the production `https://<your-app>.vercel.app` URL into the backend's `CORS_ORIGIN` env var.

> Note: Render free-tier web services sleep after ~15 min of inactivity; the first request after sleep takes ~30–50 seconds.

---

## 6. Security Checklist

- [ ] `JWT_SECRET` is a freshly generated random secret (never committed, never reused from dev)
- [ ] `.env` files are gitignored and never pushed
- [ ] `ENABLE_DEMO_ROUTES=false` in production
- [ ] `CORS_ORIGIN` contains only exact HTTPS frontend origin(s), never `*`
- [ ] `PG_SSL=true` enabled for Neon/Supabase
- [ ] `COOKIE_SAMESITE=none` (with `Secure=true` via `NODE_ENV=production`) for cross-origin, or `lax` for same-origin proxy
- [ ] Backend `trust proxy` active in `NODE_ENV=production` (`backend/src/app.ts`)
- [ ] R2 API token scoped only to `dolaby-media` bucket

---

## 7. Live Phone & Desktop Smoke Test Checklist

- [ ] **Health & Cold Boot:** `/health` returns `200 {"status":"ok"}` and logs show `postgres`
- [ ] **EN / AR RTL Toggle:** Switch between English (`ltr`) and Arabic (`rtl`) on both desktop and phone; layout, icons, and text mirror cleanly
- [ ] **Light / Dark Theme:** Toggle theme; persists across reload with no flash
- [ ] **Camera Batch Snap → Flat-Lay:** Upload/capture item photo(s); verify R2 URL loads and studio flat-lay (or fallback cutout) renders cleanly
- [ ] **Gap Insights:** Open Insights tab; verify gap analysis report renders without errors
- [ ] **Persistent Auth (Reload):** Refresh the page — stay signed in via silent `/auth/refresh`
- [ ] **Persistent Auth (Second Device):** Sign in on a second device (phone + desktop) — both sessions stay active simultaneously
- [ ] **Logout:** Sign out — `dolaby_refresh` cookie is cleared and refresh returns `401`
- [ ] **PWA Installability:** Install to Home Screen (iOS Safari / Android Chrome) and confirm manifest + Service Worker update cleanly
