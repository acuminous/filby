import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import YAML from 'yaml';

import { validateMigration as validate } from '../lib/migrations/validate-migration.js';

const root = path.resolve(import.meta.dirname, '../..');
const tutorials = fs.readdirSync(path.join(root, 'tutorials')).filter((name) => name.endsWith('.md'));

for (const file of ['framework/README.md', 'framework/REFERENCE.md', ...tutorials.map((name) => `tutorials/${name}`)]) {
  const markdown = fs.readFileSync(path.join(root, file), 'utf8');

  describe(file, () => {
    for (const { index, 1: script } of markdown.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)) {
      if (script.includes('# filby:skip-validation')) continue;
      const line = markdown.slice(0, index).split('\n').length;
      it(`YAML example at line ${line} is a valid migration`, () => {
        validate(`${file}:${line}`, YAML.parse(script, { schema: 'core' }));
      });
    }
  });
}
