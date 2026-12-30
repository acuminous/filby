import type { Access, ChangeType } from '@filby/driver-interface';

export type UserConfiguration = {
  userName: string;
  name: string;
  password: string;
};

export type ServerConfiguration = {
  name: string;
  upstream?: string;
  branch?: string;
};

export type ServerAccess = Record<string, Access[]>;

export type AccessConfiguration = {
  nobody?: ServerAccess;
  users?: Record<string, ServerAccess>;
};

export type MigrationsFolder = {
  folder: string;
  namespace?: string;
};

export type Configuration = {
  name?: string;
  users: UserConfiguration[];
  servers: ServerConfiguration[];
  migrations?: MigrationsFolder[];
  access?: AccessConfiguration;
};

export type SeedMigration = {
  namespace: string;
  level: number;
  name: string;
  link?: string;
  content?: string;
};

export type SeedReleasedBy = {
  proposer: string;
  proposedAt?: string;
  approver: string;
  approvedAt?: string;
  merger?: string;
};

export type SeedChange = {
  id: string;
  title: string;
  comment: string;
  author: string;
  approver?: string;
  migrations: SeedMigration[];
  changeTypes: ChangeType[];
  packageVersion: string;
  link?: string;
  since: Record<string, string>;
  releasedBy?: Record<string, SeedReleasedBy>;
};

export type SeedDraft = {
  id: string;
  server: string;
  title: string;
  comment: string;
  author: string;
  migrations: SeedMigration[];
  changeTypes: ChangeType[];
  packageVersion: string;
  link?: string;
  preparedAt: string;
  proposer?: string;
  proposedAt?: string;
  approver?: string;
  approvedAt?: string;
};

export type SeedApproval = {
  approver: string;
  approvedAt: string;
};

export type SeedSquash = {
  merger: string;
  mergedAt: string;
};

export type SeedRelease = {
  id: string;
  server: string;
  upTo: string;
  proposer: string;
  proposedAt: string;
  approvals?: SeedApproval[];
  squashed?: SeedSquash;
  name?: string;
  link?: string;
};

export type Seed = {
  changes?: SeedChange[];
  drafts?: SeedDraft[];
  releases?: SeedRelease[];
};

export type FactoryOptions = Omit<Configuration, 'servers'> & {
  seed?: Seed;
};

export type Options = {
  warn?: (message: string) => void;
  now?: () => Date;
};
