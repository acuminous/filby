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

export interface UrlEnvironment {
  name: string;
  url: string;
  apiPath?: string;
  adminPath?: string;
  headers?: Record<string, string>;
  branch?: string;
  tour?: Tour;
  filby?: never;
}

export interface FilbyEnvironment {
  name: string;
  filby: FilbyHandlers;
  branch?: string;
  tour?: Tour;
  url?: never;
}

export interface Drafts {
  migrations: string;
}

export interface Space {
  name: string;
  source?: Source;
  drafts?: Drafts;
  environments: Array<UrlEnvironment | FilbyEnvironment>;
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

export interface WorkbookOptions {
  timezone?: string;
  lockTimezone?: boolean;
  rowLimit?: number;
  textTypes?: string[];
}

export interface UiOptions {
  spaces: Space[];
  drivers?: Record<string, SuppliedDriver>;
  sessions?: SessionsOptions;
  hooks?: HooksOptions;
  releases?: ReleasesOptions;
  workbook?: WorkbookOptions;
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
