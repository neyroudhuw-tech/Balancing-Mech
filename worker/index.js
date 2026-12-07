// The BM Winners proxy as a Cloudflare Worker, for the copy of the page on GitHub Pages.
// Deploy from this folder with `npx wrangler deploy` (free Cloudflare account), then paste the Worker's address
// (https://bm-winners-proxy.<you>.workers.dev) into "Proxy address" on the Europe page. See README.
import proxy from '../proxy.js';

export default {
  fetch: (req, env) => proxy.handle(req, {origins: env.ALLOWED_ORIGINS})
};
