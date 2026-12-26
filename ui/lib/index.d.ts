import type { Driver, DriverFactory } from '@filby/driver-interface';

export interface FilbyHandlers {
  fetchProjections(request: Request, options?: { basePath?: string }): Promise<Response>;
  fetchAdmin(request: Request, options?: { basePath?: string }): Promise<Response>;
}

export interface TourStep {
  path: string;
  target?: string;
  title: string;
  text: string;
}

export interface Tour {
  steps: TourStep[];
}

export interface Source {
  driver: string;
  [key: string]: unknown;
}

export interface Release {
  from: string;
}

export interface UrlServer {
  name: string;
  url: string;
  apiPath?: string;
  adminPath?: string;
  headers?: Record<string, string>;
  tour?: Tour;
  source?: Source;
  release?: Release;
  filby?: never;
}

export interface FilbyServer {
  name: string;
  filby: FilbyHandlers;
  tour?: Tour;
  source?: Source;
  release?: Release;
  url?: never;
}

export type SuppliedDriver = Driver | DriverFactory<never> | { factory: DriverFactory<never>; options?: unknown };

export interface ReleasesOptions {
  retryInterval?: string;
  retryTimeout?: string;
  refreshInterval?: string;
  pageSize?: number;
}

export interface UiOptions {
  servers: Array<UrlServer | FilbyServer>;
  drivers?: Record<string, SuppliedDriver>;
  releases?: ReleasesOptions;
  timeFormat?: 'relative' | 'precise';
  basePath?: string;
  dist?: string;
}

export interface Ui {
  fetch(request: Request): Promise<Response>;
}

export function createUi(options: UiOptions): Ui;
