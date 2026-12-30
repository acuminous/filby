import { randomUUID } from 'node:crypto';
import type { Change, Draft, Driver, Release, Result, User } from '@filby/driver-interface';
import { RefusalReason, ReleaseState } from '@filby/driver-interface';
import { currencyOf, describeDraft, describeRelease, toChange } from './driver.js';
import { createMemory } from './memory.js';
import type { Arriving, Present, Store } from './store.js';
import { compact, render } from './store.js';
import type { Configuration, Options, Seed } from './types.js';
import { validateArriving } from './validate.js';

export type Operation = Exclude<keyof Driver, 'interfaceVersion'>;

export const FaultKind = {
  FAIL: 'FAIL',
  SLOW: 'SLOW',
} as const;

export type FaultKind = (typeof FaultKind)[keyof typeof FaultKind];

export type Fault = { kind: typeof FaultKind.FAIL; message: string } | { kind: typeof FaultKind.SLOW; milliseconds: number };

export type Actor = {
  proposeDraft(server: string, draft: string): Promise<Result<Draft>>;
  approveDraft(server: string, draft: string): Promise<Result<Draft | Change>>;
  mergeDraft(server: string, draft: string): Promise<Result<Change>>;
  withdrawDraft(server: string, draft: string): Promise<Result<Draft>>;
  proposeRelease(server: string, upTo: string): Promise<Result<Release>>;
  approveRelease(server: string, release: string): Promise<Result<Release>>;
  mergeRelease(server: string, release: string): Promise<Result<Release>>;
  withdrawRelease(server: string, release: string): Promise<Result<Release>>;
  squashRelease(server: string, release: string): Promise<Result<Release>>;
};

export type Versioned<Item extends object> = Item & { packageVersion: string; files?: Record<string, string> };

export type ServerState = {
  name: string;
  branch: string;
  upstream?: string;
  changes: Versioned<Change>[];
  available: Versioned<Change>[];
  drafts: Versioned<Draft>[];
  releases: Release[];
};

export type State = {
  servers: ServerState[];
  faults: Partial<Record<Operation, Fault>>;
};

export type Controller = {
  operations: Operation[];
  changeArrives(server: string, arriving: Arriving): string;
  draftArrives(server: string, arriving: Arriving): string;
  as(userName: string): Actor;
  fail(operation: Operation, message?: string): void;
  slow(operation: Operation, milliseconds: number): void;
  restore(operation?: Operation): void;
  reset(): void;
  state(): State;
};

function versioned<Item extends object>(item: Item, packageVersion: string, files?: Record<string, string>): Versioned<Item> {
  return compact({ ...item, packageVersion, files });
}

function versionedChange(present: Present): Versioned<Change> {
  return versioned(toChange(present), present.change.packageVersion, present.change.files);
}

type Wait = { operation: Operation; finish(): void };

type Call = (...parameters: unknown[]) => Promise<unknown>;

export function createControlled(configuration: Configuration, seed?: Seed, options?: Options): { driver: Driver; controller: Controller; store: Store } {
  const { driver: inner, store } = createMemory(configuration, seed, options);
  const servers = structuredClone(configuration.servers);
  const operations = Object.keys(inner).filter((key) => typeof inner[key as keyof Driver] === 'function') as Operation[];
  const faults = new Map<Operation, Fault>();
  const waits = new Set<Wait>();

  function waiting(operation: Operation, milliseconds: number) {
    return new Promise<void>((resolve) => {
      const wait: Wait = {
        operation,
        finish() {
          clearTimeout(timer);
          waits.delete(wait);
          resolve();
        },
      };
      const timer = setTimeout(wait.finish, milliseconds);
      waits.add(wait);
    });
  }

  function faulted(operation: Operation): Call {
    const call = inner[operation] as Call;
    return async (...parameters) => {
      const fault = faults.get(operation);
      if (fault?.kind === FaultKind.FAIL) throw new Error(fault.message);
      if (fault?.kind === FaultKind.SLOW) await waiting(operation, fault.milliseconds);
      return call(...parameters);
    };
  }

  function known(operation: Operation) {
    if (!operations.includes(operation)) throw new Error(`${String(operation)} is not an operation of a driver. The operations are ${operations.join(', ')}`);
  }

  function placed(server: string) {
    if (!store.hasServer(server)) throw new Error(`There is no server named ${server}`);
    const upstream = store.upstream(server);
    if (upstream !== undefined) throw new Error(`Nothing arrives on ${server}, which receives its changes in releases from ${upstream}`);
  }

  function added() {
    const changes = servers.flatMap(({ name }) => store.present(name)).flatMap(({ change }) => change.migrations.map(({ namespace, level }): [string, string] => [`${namespace} ${level}`, `the change ${change.id}`]));
    const drafts = store.drafts.filter((draft) => !draft.made).flatMap((draft) => draft.migrations.map(({ namespace, level }): [string, string] => [`${namespace} ${level}`, `the draft ${draft.id}`]));
    return new Map([...changes, ...drafts]);
  }

  function squash(server: string, id: string, merger: User): Result<Release> {
    const release = store.releases.find((each) => each.server === server && each.id === id);
    if (!release) return { ok: false, refusal: { reason: RefusalReason.NOT_FOUND, message: `There is no release ${id} to ${server}` } };
    if (release.state !== ReleaseState.PROPOSED && release.state !== ReleaseState.APPROVED) return { ok: false, refusal: { reason: RefusalReason.WRONG_STATE, message: 'The release is not awaiting approval or merge' } };
    release.state = ReleaseState.MERGED;
    release.squashed = true;
    release.merger = merger;
    release.mergedAt = store.now();
    return { ok: true, value: structuredClone(describeRelease(release, store.isUnlinked(release))) };
  }

  function restore(operation?: Operation) {
    if (operation !== undefined) known(operation);
    for (const each of operation === undefined ? [...faults.keys()] : [operation]) faults.delete(each);
    for (const wait of [...waits]) if (operation === undefined || wait.operation === operation) wait.finish();
  }

  const controller: Controller = {
    operations: [...operations],

    changeArrives(server, arriving) {
      placed(server);
      validateArriving(configuration, arriving, added());
      return store.changeArrives(server, arriving);
    },

    draftArrives(server, arriving) {
      placed(server);
      validateArriving(configuration, arriving, added());
      return store.draftArrives(server, arriving);
    },

    as(userName) {
      const user = store.user(userName);

      async function acting<Value>(act: (session: string) => Promise<Value>): Promise<Value> {
        const session = randomUUID();
        store.sessions.set(session, user);
        try {
          return await act(session);
        } finally {
          store.sessions.delete(session);
        }
      }

      return {
        proposeDraft: (server, draft) => acting((session) => inner.proposeDraft({ session, server, draft })),
        approveDraft: (server, draft) => acting((session) => inner.approveDraft({ session, server, draft })),
        mergeDraft: (server, draft) => acting((session) => inner.mergeDraft({ session, server, draft })),
        withdrawDraft: (server, draft) => acting((session) => inner.withdrawDraft({ session, server, draft })),
        proposeRelease: (server, upTo) => acting((session) => inner.proposeRelease({ session, server, upTo })),
        approveRelease: (server, release) => acting((session) => inner.approveRelease({ session, server, release })),
        mergeRelease: (server, release) => acting((session) => inner.mergeRelease({ session, server, release })),
        withdrawRelease: (server, release) => acting((session) => inner.withdrawRelease({ session, server, release })),
        squashRelease: async (server, release) => squash(server, release, user),
      };
    },

    fail(operation, message = `The in-memory driver was told to fail ${operation}`) {
      known(operation);
      restore(operation);
      faults.set(operation, { kind: FaultKind.FAIL, message });
    },

    slow(operation, milliseconds) {
      known(operation);
      if (!Number.isFinite(milliseconds) || milliseconds <= 0) throw new Error('A slow operation waits for a number of milliseconds above zero');
      restore(operation);
      faults.set(operation, { kind: FaultKind.SLOW, milliseconds });
    },

    restore,

    reset() {
      restore();
      store.reset();
    },

    state() {
      return structuredClone({
        servers: servers.map(({ name, upstream }) => ({
          name,
          branch: store.branch(name),
          ...(upstream !== undefined && { upstream }),
          changes: [...store.present(name)].reverse().map(versionedChange),
          available: [...store.available(name)].reverse().map(versionedChange),
          drafts: store.drafts.filter((draft) => draft.server === name).reverse().map((draft) => versioned(describeDraft(draft, currencyOf(store, draft)), draft.packageVersion, draft.made && render(draft.made, draft.migrations[0]?.level ?? 0).files)),
          releases: store.releases.filter((release) => release.server === name).reverse().map((release) => describeRelease(release, store.isUnlinked(release))),
        })),
        faults: Object.fromEntries(faults),
      });
    },
  };

  const driver = { ...inner, ...Object.fromEntries(operations.map((operation) => [operation, faulted(operation)])) } as Driver;
  return { driver, controller, store };
}
