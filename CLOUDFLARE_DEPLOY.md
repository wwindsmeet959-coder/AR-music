# Cloudflare deployment

The production site and music API deploy together as one Cloudflare Worker. The
Vite build is uploaded as static assets, while `/api/*` is handled by the
existing server through Cloudflare's Node HTTP adapter.

## GitHub Actions setup

The workflow in `.github/workflows/deploy-cloudflare.yml` deploys on pushes to
`main`. Add these repository secrets under **Settings → Secrets and variables
→ Actions**:

- `CLOUDFLARE_API_TOKEN`: an account token with the **Edit Cloudflare Workers**
  permission, scoped to the account that owns the `ar-music` Worker.
- `CLOUDFLARE_ACCOUNT_ID`: the same account's ID.

After that, each successful push builds the frontend and deploys the Worker and
assets together. The first deployment creates the `ar-music` Worker; later
deployments update it. Keep the existing `ar-music.nik09875321.workers.dev`
Worker in the same Cloudflare account if you want to keep that URL.

## Local commands

```sh
npm ci
npm run build
npm run cf:dev
```

`npm run cf:deploy` publishes the Worker directly when Wrangler is authenticated
to the target Cloudflare account.

## Health check

After deployment, `/api/health` should return JSON with
`"service":"ar-music-backend"`. `/api/search?q=...` should return JSON with a
`tracks` array. If either route returns the app's HTML, the request is not being
routed through the Worker API handler.
