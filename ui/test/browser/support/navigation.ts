import type { Page } from '@playwright/test';

import type { FieldValue, Versioned } from './dictionary.js';
import type { Server } from './holidayPark.js';

export const addresses = {
  projections: (server: Server) => `/${server.id}/projections`,
  projection: (server: Server, projection: Versioned) => `/${server.id}/projections/${versioned(projection)}`,
  documents: (server: Server, projection: Versioned, changeSet: number, filter: FieldValue) => `${addresses.projection(server, projection)}/change-sets/${changeSet}?${query(filter)}`,
  entity: (server: Server, entity: Versioned) => `/${server.id}/entities/${versioned(entity)}`,
  timeline: (server: Server, entity: Versioned, key: FieldValue) => `${addresses.entity(server, entity)}?${query(key)}`,
  aggregate: (server: Server, entity: Versioned, changeSet: number, key: FieldValue) => `${addresses.entity(server, entity)}/change-sets/${changeSet}?${query(key)}`,
  delta: (server: Server, entity: Versioned, changeSet: number, key: FieldValue) => `${addresses.aggregate(server, entity, changeSet, key)}&fby_part=delta`,
  hook: (server: Server, hook: string) => `/${server.id}/hooks/${encodeURIComponent(hook)}`,
  releases: (server: Server) => `/${server.id}/releases`,
};

export async function chooseFromMenu(page: Page, server: Server, item: string) {
  await page.getByRole('navigation', { name: 'Servers' }).getByRole('list', { name: server.environment }).getByRole('link', { name: new RegExp(`^${item}\\b`) }).click();
}

function versioned({ name, version }: Versioned) {
  return `${encodeURIComponent(name)}/v${version}`;
}

function query({ field, value }: FieldValue) {
  return new URLSearchParams({ [field]: value });
}
