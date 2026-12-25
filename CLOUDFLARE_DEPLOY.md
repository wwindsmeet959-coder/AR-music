# Cloudflare deployment

The production site and API deploy as one Cloudflare Worker. The Vite build is
uploaded as static assets, catalogue and lyrics routes use the existing server
through Cloudflare's Node HTTP adapter, and stream resolution/audio proxy routes
forward to the Render Node service in `render.yaml`.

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

## Create the stream service once

In Render, choose **New → Blueprint**, connect this repository, and deploy the
detected `render.yaml`. It creates the `ar-music-stream` Node service on the
Free plan. Its expected URL is `https://ar-music-stream.onrender.com`, already
configured as `STREAM_BACKEND_URL` in `wrangler.jsonc`.

Render Free services spin down after 15 minutes without traffic and can take
about a minute to wake up. Choose a paid always-on plan in Render if that delay
is unsuitable. The stream service's health check is `/api/health`.

## Local commands

```sh
npm ci
npm run build
npm run cf:dev
```

`npm run cf:deploy` builds and publishes the Worker and static assets together
when Wrangler is authenticated to the target Cloudflare account.

## Health check

After deployment, `/api/health` should return JSON with
`"service":"ar-music-backend"`. `/api/search?q=...` should return JSON with a
`tracks` array. The stream service also reports healthy at its `/api/health`
route. If an API route returns the app's HTML, it is not being routed through
the Worker API handler.
