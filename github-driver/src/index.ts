import type { Driver, DriverFactory, DriverServer } from '@filby/driver-interface';
import { configure } from './configure.js';
import { createOperations } from './driver.js';
import type { Environment, FactoryOptions } from './types.js';

export type { Environment, FactoryOptions, MigrationsFolder } from './types.js';

export function createDriver(options: FactoryOptions, servers: DriverServer[], environment?: Environment): Driver {
  return createOperations(configure(options, servers, environment));
}

export const createFilbyDriver: DriverFactory<FactoryOptions> = ({ options, servers, sessionStore }) => createDriver(options, servers, { clientSecret: process.env.FILBY_GITHUB_CLIENT_SECRET, sessionStore });
