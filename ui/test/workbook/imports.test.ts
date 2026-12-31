import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

it('imports nothing from the screen', () => {
  const directory = join(import.meta.dirname, '../../src/workbook');
  const files = readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isFile() ? [entry.name] : []));
  const imports = files.flatMap((file) => [...readFileSync(join(directory, file), 'utf8').matchAll(/from '([^']+)'/g)].map(([, source]) => source));
  expect(files.length).toBeGreaterThan(0);
  expect(imports.filter((source) => source !== '../types' && source !== '../../lib/field-types.js' && !source?.startsWith('./'))).toEqual([]);
});
