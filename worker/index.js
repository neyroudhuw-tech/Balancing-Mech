// The BM Winners proxy as a Cloudflare Worker (settings in wrangler.toml at the top of the repo). The same Worker
// serves the page from app/, and on that address the page finds the proxy by itself. The GitHub Pages copy can use
// it too: paste the Worker's address into "Proxy address" on the Europe page. See README.
import proxy from '../proxy.js';

export default {
  fetch: (req, env) => proxy.handle(req, {origins: env.ALLOWED_ORIGINS})
};
