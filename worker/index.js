// The ConstraintIQ proxy as a Cloudflare Worker (settings in wrangler.toml at the top of the repo). The same Worker
// serves the page from app/, and on that address the page finds the proxy by itself. See README.
// Page loads are counted for `npm run visits` (worker/visits.mjs).
import proxy from '../proxy.js';
import {route} from './visits.mjs';

export default {
  fetch: (req, env, ctx) => route(req, env, ctx, proxy.handle)
};
