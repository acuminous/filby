import { readdirSync } from 'node:fs';
import path from 'node:path';

import Yadda from 'yadda';

import type { Library } from './support/library.js';
import type { World } from './support/world.js';
import { test } from './ui.js';

type Annotated = { annotations: Record<string, unknown> };

const STEPS = path.join(import.meta.dirname, 'steps');
const FEATURES = path.join(import.meta.dirname, 'features');

const libraries: Library[] = [];
for (const file of readdirSync(STEPS).filter((name) => name.endsWith('.ts'))) libraries.push((await import(path.join(STEPS, file))).default);

const parser = new Yadda.parsers.FeatureFileParser();

for (const file of new Yadda.FeatureFileSearch(FEATURES).list()) {
  const feature = parser.parse(file);
  group(feature, () => {
    scenarios(feature.scenarios);
    for (const rule of feature.rules) group(rule, () => scenarios(rule.scenarios));
  });
}

function group(subject: Annotated & { title: string }, body: () => void) {
  const marked = markOf(subject);
  (marked ? test.describe[marked] : test.describe)(subject.title, body);
}

function scenarios(list: Yadda.ParsedScenario[]) {
  for (const scenario of list) {
    const marked = markOf(scenario);
    (marked ? test[marked] : test)(scenario.title, async ({ page, filbyUi }) => {
      const yadda = Yadda.createInstance(libraries);
      const world: World = {};
      for (const step of scenario.steps) await test.step(step.split('\n', 1)[0] as string, () => run(yadda, step, { page, world, filbyUi }));
    });
  }
}

function markOf({ annotations }: Annotated) {
  if (annotations.pending) return 'skip';
  if (annotations.only) return 'only';
}

function run(yadda: Yadda.Yadda, step: string, context: Yadda.Properties) {
  return new Promise<void>((resolve, reject) => yadda.run(step, context, (err: unknown) => (err ? reject(err) : resolve())));
}
