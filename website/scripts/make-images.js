import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

import { PAGES } from '../src/site.js';

const { resolve } = createRequire(import.meta.url);
const publicFile = (name) => fileURLToPath(new URL(`../public/${name}`, import.meta.url));
const icon = readFileSync(publicFile('favicon.svg'), 'utf8');
const font = readFileSync(resolve('@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2')).toString('base64');
const [mark] = icon.match(/<g transform[\s\S]*<\/g>/);

const preview = `
  <style>
    @font-face { font-family: Head; src: url(data:font/woff2;base64,${font}); font-weight: 400 900; }
    body { margin: 0; width: 1200px; height: 630px; padding: 76px 84px; box-sizing: border-box; display: flex; flex-direction: column; justify-content: space-between; color: #fff; font-family: Head; background: linear-gradient(200deg, #12736f, #06474c 45%, #022529); }
    div { display: flex; align-items: center; gap: 18px; font-size: 62px; font-weight: 800; letter-spacing: -0.04em; }
    svg { width: 76px; }
    h1 { margin: 0; max-width: 960px; font-size: 92px; line-height: 1; font-weight: 700; letter-spacing: -0.035em; text-wrap: balance; }
  </style>
  <div><svg viewBox="4 4 24 24">${mark}</svg>Filby</div>
  <h1>${PAGES[0].heading}</h1>`;
const square = (size, corners) => `<style>body { margin: 0; } svg { display: block; width: ${size}px; }</style>${corners ? icon : icon.replace('rx="8"', '')}`;

const browser = await chromium.launch();
const render = async (name, width, height, html) => {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: publicFile(name), ...(name.endsWith('.jpg') ? { quality: 90 } : { omitBackground: true }) });
};
await render('link-preview.jpg', 1200, 630, preview);
await render('apple-touch-icon.png', 180, 180, square(180, false));
await render('favicon-32.png', 32, 32, square(32, true));
await browser.close();
