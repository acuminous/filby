import type { SessionStore, User } from '@filby/driver-interface';
import type { Addresses } from './addresses.js';

export type MigrationsFolder = {
  folder: string;
  namespace?: string;
};

export type FactoryOptions = {
  repository: string;
  clientId: string;
  host?: string;
  migrations?: string | MigrationsFolder[];
  packageFile?: string;
  requestTimeout?: string;
};

export type Environment = {
  now?: () => number;
  clientSecret?: string;
  sessionStore?: SessionStore;
};

export type Folder = {
  path: string;
  namespace: string;
};

export type Server = {
  id: string;
  branch: string;
  upstream?: string;
};

export type Configuration = {
  repository: string;
  clientId: string;
  addresses: Addresses;
  folders: Folder[];
  packageFile: string;
  servers: Server[];
  now: () => number;
  clientSecret?: string;
  sessionStore: SessionStore;
  requestTimeout: number;
};

export type Tokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  refreshExpiresAt?: number;
};

export type Account = {
  login: string;
  id: number;
  html_url: string;
};

export type Commit = {
  sha: string;
  parents: string[];
  message: string;
  authoredAt: string;
  committedAt: string;
  gitAuthor: { name: string; email: string };
  account?: Account;
  link: string;
};

export type Reply<Body> = {
  status: number;
  body: Body;
  next?: string;
};

export type Session = {
  id: string;
  user: User;
  tokens: Tokens;
  ended: boolean;
  seenAt: number;
  refreshing?: Promise<boolean>;
  cache: Map<string, { etag: string; reply: Reply<unknown> }>;
  inflight: Map<string, Promise<Reply<unknown>>>;
  memo: Map<string, Promise<unknown>>;
  commits: Map<string, Commit>;
  known: Set<string>;
  permissions?: { at: number; value: Promise<{ pull: boolean; push: boolean }> };
};
