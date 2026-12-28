import { ORIGIN } from '../site.js';

export const GET = () => new Response(`User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
