import { readdirSync } from 'node:fs';
import path from 'node:path';

import Yadda from 'yadda';

import type { Library } from './library.js';
import { test } from './ui.js';

const STEPS = path.join(import.meta.dirname, 'steps');
const FEATURES = path.join(import.meta.dirname, 'features');

const libraries: Library[] = [];
for (const file of readdirSync(STEPS).filter((name) => name.endsWith('.ts'))) libraries.push((await import(path.join(STEPS, file))).default);

const parser = new Yadda.parsers.FeatureFileParser();

function run(yadda: Yadda.Yadda, step: string) {
  return new Promise<void>((resolve, reject) => yadda.run(step, (err: unknown) => (err ? reject(err) : resolve())));
}

for (const file of new Yadda.FeatureFileSearch(FEATURES).list()) {
  const feature = parser.parse(file);
  test.describe(feature.title, () => {
    for (const scenario of feature.scenarios) {
      test(scenario.title, async ({ page }) => {
        const yadda = Yadda.createInstance(libraries, { page });
        for (const step of scenario.steps) await test.step(step, () => run(yadda, step));
      });
    }
  });
}
