import { readFileSync } from 'node:fs';
import path from 'node:path';

import { fullName, toId } from '../../../lib/servers.js';

export const DRIVER = '@filby/in-memory-driver';

export const CONFIG = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', '..', '..', '..', 'examples', 'holiday-park', 'filby-ui.json'), 'utf8'));

export type Person = { userName: string; password: string; name: string; firstName: string };

export type Server = { id: string; name: string; environment: string };

export const PEOPLE: Person[] = CONFIG.drivers[DRIVER].users.map((user: { userName: string; password: string; name: string }) => ({ ...user, firstName: user.name.split(' ')[0] }));

export const SERVERS: Server[] = CONFIG.servers.map((server: { name: string; environment: string }) => ({ id: toId(fullName(server)), name: `${server.name} ${server.environment}`, environment: server.environment }));
