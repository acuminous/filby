import type { Driver } from '@filby/driver-interface';
import type { Controller } from './controlled.js';
import { createControlled } from './controlled.js';
import { createMemory } from './memory.js';
import type { Configuration, Options, Seed } from './types.js';

export type { Actor, Controller, Fault, Operation, ServerState, State } from './controlled.js';
export { FaultKind } from './controlled.js';
export { createFilbyDriver } from './factory.js';
export type { Arriving } from './store.js';
export type { AccessConfiguration, Configuration, FactoryOptions, MigrationsFolder, Options, Seed, SeedApproval, SeedChange, SeedDraft, SeedMigration, SeedRelease, SeedReleasedBy, SeedSquash, ServerAccess, ServerConfiguration, UserConfiguration } from './types.js';

export function createDriver(configuration: Configuration, seed?: Seed, options?: Options): Driver {
  return createMemory(configuration, seed, options).driver;
}

export function createControlledDriver(configuration: Configuration, seed?: Seed, options?: Options): { driver: Driver; controller: Controller } {
  const { driver, controller } = createControlled(configuration, seed, options);
  return { driver, controller };
}
