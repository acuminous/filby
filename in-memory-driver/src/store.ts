import type { Approval, ChangeRelease, DraftFile, Migration, ReleaseState, User } from '@filby/driver-interface';
import { ChangeType, ReleaseState as States } from '@filby/driver-interface';
import type { Configuration, Seed, SeedMigration } from './types.js';

export type StoredChange = {
  id: string;
  title: string;
  comment: string;
  migrations: Migration[];
  changeTypes: ChangeType[];
  packageVersion: string;
  link?: string;
  author: User;
  approver?: User;
  authoredAt: string;
  approvedAt?: string;
  contents?: Record<string, string>;
  files?: Record<string, string>;
};

export type Made = {
  folder: string;
  namespace: string;
  migrations: DraftFile[];
  files: DraftFile[];
  base: number;
};

export type Rendered = {
  migrations: Migration[];
  contents: Record<string, string>;
  files: Record<string, string>;
};

export type Present = {
  change: StoredChange;
  since: string;
  release?: ChangeRelease;
};

export type StoredDraft = {
  id: string;
  server: string;
  title: string;
  comment: string;
  migrations: Migration[];
  changeTypes: ChangeType[];
  packageVersion: string;
  link?: string;
  author: User;
  preparedAt: string;
  proposer?: User;
  proposedAt?: string;
  approver?: User;
  approvedAt?: string;
  contents?: Record<string, string>;
  made?: Made;
};

export type StoredRelease = {
  id: string;
  server: string;
  state: ReleaseState;
  carried: Present[];
  name?: string;
  link?: string;
  squashed?: boolean;
  proposer: User;
  proposedAt: string;
  approvals: Approval[];
  merger?: User;
  mergedAt?: string;
};

export type Arriving = {
  author: string;
  title: string;
  comment: string;
  migrations: SeedMigration[];
  changeTypes: ChangeType[];
  packageVersion: string;
  link?: string;
};

export type Store = {
  sessions: Map<string, User>;
  drafts: StoredDraft[];
  releases: StoredRelease[];
  reset(): void;
  now(): string;
  nextId(prefix: string): string;
  user(userName: string): User;
  password(userName: string): string | undefined;
  upstream(server: string): string | undefined;
  branch(server: string): string;
  hasServer(server: string): boolean;
  namespace(folder: string): string | undefined;
  nextLevel(server: string, namespace: string): number;
  present(server: string): Present[];
  available(server: string): Present[];
  open(server: string): StoredRelease | undefined;
  isUnlinked(release: StoredRelease): boolean;
  draftArrives(server: string, arriving: Arriving): string;
  changeArrives(server: string, arriving: Arriving): string;
};

export function compact<Value extends object>(value: Value): Value {
  return Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined)) as Value;
}

function naming(files: DraftFile[]) {
  const names = files.map((file) => file.name).sort((a, b) => b.length - a.length);
  return names.length === 0 ? undefined : new RegExp(names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
}

export function namedBy(migration: DraftFile, files: DraftFile[]): string[] {
  const named = naming(files);
  return named ? [...new Set(migration.content.match(named))] : [];
}

export function render({ folder, namespace, migrations, files }: Made, level: number): Rendered {
  const numbered = (at: number, name: string) => `${String(at).padStart(4, '0')}.${name}`;
  const named = naming(files);
  const written = migrations.map((migration, index) => {
    const at = level + index;
    return { at, names: namedBy(migration, files), migration: { namespace, level: at, name: numbered(at, migration.name) }, content: named ? migration.content.replace(named, (name) => numbered(at, name)) : migration.content };
  });
  const levelOf = (file: DraftFile) => written.find(({ names }) => names.includes(file.name))?.at ?? level;
  return {
    migrations: written.map(({ migration }) => migration),
    contents: Object.fromEntries(written.map(({ migration, content }) => [migration.name, content])),
    files: Object.fromEntries([...written.map(({ migration, content }) => [`${folder}/${migration.name}`, content]), ...files.map((file) => [`${folder}/${numbered(levelOf(file), file.name)}`, file.content])]),
  };
}

function own<Value>(record: Record<string, Value>, key: string): Value | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export function createStore(configuration: Configuration, seed: Seed, clock: () => Date): Store {
  const people = new Map(configuration.users.map(({ userName, name, password }) => [userName, { user: { id: userName, name }, password }]));
  const servers = new Map(configuration.servers.map((server) => [server.name, server]));
  const folders = new Map((configuration.migrations ?? [{ folder: 'migrations' }]).map(({ folder, namespace = 'default' }) => [folder, namespace]));
  let branches = new Map<string, Present[]>();
  let taken = new Set<string>();
  let sequence = 0;

  function user(userName: string): User {
    const found = people.get(userName);
    if (!found) throw new Error(`${userName} is not a user of the in-memory driver`);
    return { ...found.user };
  }

  function present(server: string): Present[] {
    return branches.get(server) ?? [];
  }

  function available(server: string): Present[] {
    const upstream = servers.get(server)?.upstream;
    if (upstream === undefined) return [];
    const held = new Set(present(server).map((each) => each.change.id));
    return present(upstream).filter((each) => !held.has(each.change.id));
  }

  function described({ title, comment, migrations, changeTypes, packageVersion, link, author }: Arriving) {
    const read = migrations.flatMap(({ name, content }) => (content === undefined ? [] : [[name, content]]));
    return { title, comment, migrations: migrations.map(({ namespace, level, name, link }) => compact({ namespace, level, name, link })), contents: read.length > 0 ? Object.fromEntries(read) : undefined, changeTypes: Object.values(ChangeType).filter((type) => changeTypes.includes(type)), packageVersion, link, author: user(author) };
  }

  const store: Store = {
    sessions: new Map(),
    drafts: [],
    releases: [],

    reset() {
      store.sessions = new Map();
      branches = new Map(configuration.servers.map((server) => [server.name, []]));
      sequence = 0;

      for (const each of seed.changes ?? []) {
        const authoredAt = configuration.servers.map((server) => own(each.since, server.name)).find((since) => since !== undefined) as string;
        const approver = each.approver === undefined ? undefined : user(each.approver);
        const change: StoredChange = compact({ id: each.id, ...described(each), approver, authoredAt, approvedAt: approver && authoredAt });
        for (const server of configuration.servers) {
          const since = own(each.since, server.name);
          if (since === undefined) continue;
          const by = own(each.releasedBy ?? {}, server.name);
          present(server.name).push(compact({ change, since, release: by && { proposer: user(by.proposer), proposedAt: by.proposedAt ?? by.approvedAt ?? since, approvals: [{ approver: user(by.approver), approvedAt: by.approvedAt ?? since }], merger: user(by.merger ?? by.approver) } }));
        }
      }

      store.drafts = (seed.drafts ?? []).map((each) => compact({ id: each.id, server: each.server, ...described(each), preparedAt: each.preparedAt, proposer: each.proposer === undefined ? undefined : user(each.proposer), proposedAt: each.proposedAt, approver: each.approver === undefined ? undefined : user(each.approver), approvedAt: each.approvedAt }));

      store.releases = (seed.releases ?? []).map((each) => {
        const waiting = available(each.server);
        const carried = waiting.slice(0, waiting.findIndex((candidate) => candidate.change.id === each.upTo) + 1);
        const approvals = (each.approvals ?? []).map(({ approver, approvedAt }) => ({ approver: user(approver), approvedAt }));
        const state = each.squashed ? States.MERGED : approvals.length > 0 ? States.APPROVED : States.PROPOSED;
        return compact({ id: each.id, server: each.server, state, carried, name: each.name, link: each.link, squashed: each.squashed && true, proposer: user(each.proposer), proposedAt: each.proposedAt, approvals, merger: each.squashed && user(each.squashed.merger), mergedAt: each.squashed?.mergedAt });
      });

      taken = new Set([...(seed.changes ?? []), ...(seed.drafts ?? []), ...(seed.releases ?? [])].map((each) => each.id));
    },

    now() {
      return clock().toISOString();
    },

    nextId(prefix) {
      let id: string;
      do {
        sequence += 1;
        id = `${prefix}-${sequence}`;
      } while (taken.has(id));
      taken.add(id);
      return id;
    },

    user,

    password(userName) {
      return people.get(userName)?.password;
    },

    upstream(server) {
      return servers.get(server)?.upstream;
    },

    branch(server) {
      return servers.get(server)?.branch ?? server;
    },

    hasServer(server) {
      return servers.has(server);
    },

    namespace(folder) {
      return folders.get(folder);
    },

    nextLevel(server, namespace) {
      return 1 + Math.max(0, ...present(server).flatMap(({ change }) => change.migrations.filter((migration) => migration.namespace === namespace).map((migration) => migration.level)));
    },

    present,
    available,

    open(server) {
      return store.releases.find((release) => release.server === server && (release.state === States.PROPOSED || release.state === States.APPROVED));
    },

    isUnlinked(release) {
      const newest = release.carried.at(-1);
      return release.squashed === true && !present(release.server).some((each) => each.change.id === newest?.change.id);
    },

    draftArrives(server, arriving) {
      const id = store.nextId('draft');
      store.drafts.push(compact({ id, server, ...described(arriving), preparedAt: store.now() }));
      return id;
    },

    changeArrives(server, arriving) {
      const id = store.nextId('change');
      const since = store.now();
      present(server).push({ change: compact({ id, ...described(arriving), authoredAt: since }), since });
      return id;
    },
  };

  store.reset();
  return store;
}
