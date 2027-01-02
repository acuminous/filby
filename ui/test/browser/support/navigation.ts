import type { Page } from '@playwright/test';

import type { FieldValue, Versioned } from './dictionary.js';
import type { Environment } from './holidayPark.js';

export const addresses = {
  projections: (environment: Environment) => `/${environment.id}/projections`,
  projection: (environment: Environment, projection: Versioned) => `/${environment.id}/projections/${versioned(projection)}`,
  design: (environment: Environment, projection: Versioned) => `${addresses.projection(environment, projection)}/design`,
  documents: (environment: Environment, projection: Versioned, changeSet: number, filter: FieldValue) => `${addresses.projection(environment, projection)}/change-sets/${changeSet}?${query(filter)}`,
  entity: (environment: Environment, entity: Versioned) => `/${environment.id}/entities/${versioned(entity)}`,
  entityDesign: (environment: Environment, entity: Versioned) => `${addresses.entity(environment, entity)}/design`,
  timeline: (environment: Environment, entity: Versioned, key: FieldValue) => `${addresses.entity(environment, entity)}?${query(key)}`,
  aggregate: (environment: Environment, entity: Versioned, changeSet: number, key: FieldValue) => `${addresses.entity(environment, entity)}/change-sets/${changeSet}?${query(key)}`,
  delta: (environment: Environment, entity: Versioned, changeSet: number, key: FieldValue) => `${addresses.aggregate(environment, entity, changeSet, key)}&fby_part=delta`,
  records: (environment: Environment, entity: Versioned, changeSet: number, pageSize: number, key?: FieldValue) => `${addresses.entity(environment, entity)}/change-sets/${changeSet}?${new URLSearchParams({ ...(key && { [key.field]: key.value }), fby_page_size: String(pageSize) })}`,
  written: (environment: Environment, entity: Versioned, changeSet: number, pageSize: number) => `${addresses.records(environment, entity, changeSet, pageSize)}&fby_part=delta`,
  hook: (environment: Environment, hook: string) => `/${environment.id}/hooks/${encodeURIComponent(hook)}`,
  releases: (environment: Environment) => `/${environment.id}/releases`,
};

export async function chooseFromMenu(page: Page, environment: Environment, item: string) {
  await page.getByRole('navigation', { name: 'Spaces' }).getByRole('region', { name: environment.space }).getByRole('list', { name: environment.name }).getByRole('link', { name: new RegExp(`^${item}\\b`) }).click();
}

export async function chooseWorkbook(page: Page, environment: Environment) {
  await editOf(page, environment.space).getByRole('link', { name: 'Workbook', exact: true }).click();
}

export function spaceOf(page: Page, space: string) {
  return page.getByRole('navigation', { name: 'Spaces' }).getByRole('region', { name: space });
}

export function editOf(page: Page, space: string) {
  return spaceOf(page, space).getByRole('list', { name: 'Edit', exact: true });
}

function versioned({ name, version }: Versioned) {
  return `${encodeURIComponent(name)}/v${version}`;
}

function query({ field, value }: FieldValue) {
  return new URLSearchParams({ [field]: value });
}
