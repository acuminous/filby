import { ORIGIN, PAGES } from '../site.js';

const urls = PAGES.map(({ path }) => `  <url><loc>${ORIGIN}${path}</loc></url>`).join('\n');

export const GET = () => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
