import type { Page } from '@playwright/test';

import type { Environment, Person } from './holidayPark.js';

export type World = { person?: Person; environment?: Environment; change?: string };

export type Context = { page: Page; world: World };

export function environmentOf({ environment }: World) {
  if (!environment) throw new Error('No step has said which environment she is using');
  return environment;
}

export function personOf({ person }: World) {
  if (!person) throw new Error('No step has said who she is');
  return person;
}

export function changeOf({ change }: World) {
  if (!change) throw new Error('No step has said which change it is');
  return change;
}
