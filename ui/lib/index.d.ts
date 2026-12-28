import type { Driver, DriverFactory, SessionStore, SessionStoreFactory } from '@filby/driver-interface';

export interface FilbyHandlers {
  fetchProjections(request: Request, options?: { basePath?: string }): Promise<Response>;
  fetchAdmin(request: Request, options?: { basePath?: string }): Promise<Response>;
}

export interface TourStep {
  path: string;
  target?: string;
  title: string;
  text: string;
  environment?: string;
  signIn?: string;
}

export interface Tour {
  steps: TourStep[];
}

export interface Source {
  driver: string;
  [key: string]: unknown;
}

export interface UrlServer {
  name: string;
  environment?: string;
  url: string;
  apiPath?: string;
  adminPath?: string;
  headers?: Record<string, string>;
  tour?: Tour;
  source?: Source;
  upstream?: string;
  filby?: never;
}

export interface FilbyServer {
  name: string;
  environment?: string;
  filby: FilbyHandlers;
  tour?: Tour;
  source?: Source;
  upstream?: string;
  url?: never;
}

export type SuppliedDriver = Driver | DriverFactory<never> | { factory: DriverFactory<never>; options?: unknown };

export interface ReleasesOptions {
  retryInterval?: string;
  retryTimeout?: string;
  refreshInterval?: string;
  pageSize?: number;
}

export type SuppliedSessionStore = SessionStore | SessionStoreFactory<never> | { factory: SessionStoreFactory<never>; options?: unknown };

export interface SessionsOptions {
  idleTimeout?: string;
  store?: SuppliedSessionStore;
}

export interface HooksOptions {
  refreshInterval?: string;
}

export interface UiOptions {
  servers: Array<UrlServer | FilbyServer>;
  drivers?: Record<string, SuppliedDriver>;
  sessions?: SessionsOptions;
  hooks?: HooksOptions;
  releases?: ReleasesOptions;
  requestTimeout?: string;
  timeFormat?: 'relative' | 'precise';
  basePath?: string;
  dist?: string;
}

export interface Ui {
  fetch(request: Request): Promise<Response>;
  ready(): Promise<void>;
  close(): Promise<void>;
}

export interface UiEnvironment {
  env?: Record<string, string | undefined>;
  now?: () => number;
}

export function createUi(options: UiOptions, environment?: UiEnvironment): Ui;
