import type { Page } from '@playwright/test';

import type { Person, Server } from './holidayPark.js';

export type World = { person?: Person; server?: Server; change?: string };

export type Context = { page: Page; world: World };

export function serverOf({ server }: World) {
  if (!server) throw new Error('No step has said which server she is using');
  return server;
}

export function personOf({ person }: World) {
  if (!person) throw new Error('No step has said who she is');
  return person;
}

export function changeOf({ change }: World) {
  if (!change) throw new Error('No step has said which change it is');
  return change;
}
