import { readFileSync } from 'node:fs';

const root = new URL('../dist/', import.meta.url);

export const read = (file) => readFileSync(new URL(file.replace(/^\//, ''), root));
export const page = (path) => read(`${path}index.html`).toString();
export const text = (html) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
export const headings = (html, level) => [...html.matchAll(new RegExp(`<h${level}[^>]*>([\\s\\S]*?)</h${level}>`, 'g'))].map((match) => text(match[1]));
