import type { Driver } from '@filby/driver-interface';
import { createOperations } from './driver.js';
import type { Store } from './store.js';
import { createStore } from './store.js';
import type { Configuration, Options, Seed } from './types.js';
import { validateConfiguration, validateSeed } from './validate.js';

const warning = 'The in-memory driver keeps every draft, change and release in memory and loses them when the process stops. It is for examples and tests.';

export function createMemory(configuration: Configuration, seed: Seed = {}, options: Options = {}, versioned?: boolean): { driver: Driver; store: Store; versioned: boolean } {
  const { warn = console.warn, now = () => new Date() } = options;
  validateConfiguration(configuration);
  const reading = validateSeed(configuration, seed, versioned);
  const store = createStore(structuredClone(configuration), structuredClone(seed), now);
  const driver = createOperations(structuredClone(configuration), store, reading);
  warn(warning);
  return { driver, store, versioned: reading };
}
