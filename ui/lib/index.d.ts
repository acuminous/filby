export interface FilbyHandlers {
  fetchProjections(request: Request, options?: { basePath?: string }): Promise<Response>;
  fetchAdmin(request: Request, options?: { basePath?: string }): Promise<Response>;
}

export interface UrlServer {
  name: string;
  url: string;
  apiPath?: string;
  adminPath?: string;
  headers?: Record<string, string>;
  migrationsUrl?: string;
  filby?: never;
}

export interface FilbyServer {
  name: string;
  filby: FilbyHandlers;
  migrationsUrl?: string;
  url?: never;
}

export interface UiOptions {
  servers: Array<UrlServer | FilbyServer>;
  basePath?: string;
  dist?: string;
}

export interface Ui {
  fetch(request: Request): Promise<Response>;
}

export function createUi(options: UiOptions): Ui;
