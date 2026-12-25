import { httpServerHandler } from 'cloudflare:node';
import { server } from '../server/index.mjs';

// Run the existing API router inside Workers. Wrangler's static-assets binding
// serves the Vite build; only /api/* is routed through this Node HTTP adapter.
export default httpServerHandler(server);
