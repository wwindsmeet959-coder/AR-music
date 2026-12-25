import { httpServerHandler } from 'cloudflare:node';
import { server } from '../server/index.mjs';

const localApi = httpServerHandler(server);
const STREAM_PATH = /^\/api\/(?:stream|audio|download)\//;

function jsonError(status, code, message) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const incoming = new URL(request.url);
    if (STREAM_PATH.test(incoming.pathname)) {
      const origin = String(env.STREAM_BACKEND_URL || '').trim();
      if (!origin) return jsonError(503, 'stream_backend_not_configured', 'The audio stream service is not configured yet.');
      try {
        const upstream = new URL(`${incoming.pathname}${incoming.search}`, origin);
        return await fetch(new Request(upstream, request));
      } catch (error) {
        console.error('[stream-proxy] request failed', error);
        return jsonError(502, 'stream_backend_unavailable', 'The audio stream service could not be reached.');
      }
    }

    return localApi.fetch(request, env, ctx);
  },
};
