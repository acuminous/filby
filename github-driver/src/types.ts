import type { User } from '@filby/driver-interface';

export type MigrationsFolder = {
  folder: string;
  namespace?: string;
};

export type FactoryOptions = {
  repository: string;
  clientId: string;
  migrations?: string | MigrationsFolder[];
  packageFile?: string;
};

export type Environment = {
  now?: () => number;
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
  folders: Folder[];
  packageFile: string;
  servers: Server[];
  now: () => number;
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

export type Line = {
  shas: string[];
  index: Map<string, number>;
};

export type Segment = {
  top: number;
  merge?: Commit;
};

export type Session = {
  id: string;
  user: User;
  tokens: Tokens;
  ended: boolean;
  refreshing?: Promise<boolean>;
  cache: Map<string, { etag: string; reply: Reply<unknown> }>;
  inflight: Map<string, Promise<Reply<unknown>>>;
  memo: Map<string, Promise<unknown>>;
  commits: Map<string, Commit>;
  lines: Map<string, Line>;
  readable?: { at: number; value: Promise<boolean> };
};
