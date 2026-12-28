import { cpSync } from 'node:fs';

for (const file of ['lib/schema.json', 'lib/export/bundle-schema.json']) {
  cpSync(new URL(`../../framework/${file}`, import.meta.url), new URL(`../dist/${file}`, import.meta.url));
}
