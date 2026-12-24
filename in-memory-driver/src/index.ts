import type { Driver } from '@filby/driver-interface';
import { createMemory } from './memory.js';
import type { Configuration, Options, Seed } from './types.js';

export type { AccessConfiguration, Configuration, Options, Seed, SeedChange, SeedDraft, SeedMigration, SeedRelease, SeedReleasedBy, ServerAccess, ServerConfiguration, UserConfiguration } from './types.js';

export function createDriver(configuration: Configuration, seed?: Seed, options?: Options): Driver {
  return createMemory(configuration, seed, options).driver;
}
