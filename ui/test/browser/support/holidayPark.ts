import { readFileSync } from 'node:fs';
import path from 'node:path';

import { fullName, toId } from '../../../lib/servers.js';

export const DRIVER = '@filby/in-memory-driver';

export const CONFIG = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', '..', '..', '..', 'examples', 'holiday-park', 'filby-ui.json'), 'utf8'));

export type Person = { userName: string; password: string; name: string; firstName: string };

export type Environment = { id: string; name: string; space: string; called: string };

export const PEOPLE: Person[] = CONFIG.drivers[DRIVER].users.map((user: { userName: string; password: string; name: string }) => ({ ...user, firstName: user.name.split(' ')[0] }));

export const SPACES: string[] = CONFIG.spaces.map(({ name }: { name: string }) => name);

export const ENVIRONMENTS: Environment[] = CONFIG.spaces.flatMap((space: { name: string; environments: { name: string }[] }) => space.environments.map(({ name }) => ({ id: toId(fullName(space.name, name)), name, space: space.name, called: `${name} environment of ${space.name}` })));
