import type { Page } from '@playwright/test';

import type { FilbyUi } from '../ui.js';
import type { Environment, Person } from './holidayPark.js';

export type World = { person?: Person; environment?: Environment; change?: string; clipboard?: string; tabWidths?: Record<string, number | undefined> };

export type Context = { page: Page; world: World; filbyUi: FilbyUi };

export function environmentOf({ environment }: World) {
  if (!environment) throw new Error('No step has said which environment she is using');
  return environment;
}

export function personOf({ person }: World) {
  if (!person) throw new Error('No step has said who she is');
  return person;
}

export function clipboardOf({ clipboard }: World) {
  if (clipboard === undefined) throw new Error('No step has said what she copied');
  return clipboard;
}

export function changeOf({ change }: World) {
  if (!change) throw new Error('No step has said which change it is');
  return change;
}

export function tabWidthsOf({ tabWidths }: World) {
  if (!tabWidths) throw new Error('No step has checked a sheet');
  return tabWidths;
}
