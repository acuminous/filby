export type User = {
  id: string;
  name: string;
  link?: string;
};

export type Migration = {
  namespace: string;
  level: number;
  name: string;
  link?: string;
};

export const DraftState = {
  DRAFT: 'DRAFT',
  PROPOSED: 'PROPOSED',
  APPROVED: 'APPROVED',
} as const;

export type DraftState = (typeof DraftState)[keyof typeof DraftState];

export const ChangeType = {
  MIGRATIONS: 'MIGRATIONS',
  CODE: 'CODE',
  OTHER: 'OTHER',
} as const;

export type ChangeType = (typeof ChangeType)[keyof typeof ChangeType];

export const DraftCurrency = {
  CURRENT: 'CURRENT',
  BEHIND: 'BEHIND',
  OVERTAKEN: 'OVERTAKEN',
} as const;

export type DraftCurrency = (typeof DraftCurrency)[keyof typeof DraftCurrency];

export type Draft = {
  id: string;
  title: string;
  comment: string;
  migrations: Migration[];
  changeTypes: ChangeType[];
  link?: string;
  state: DraftState;
  currency?: DraftCurrency;
  author: User;
  preparedAt: string;
  proposer?: User;
  proposedAt?: string;
  approver?: User;
  approvedAt?: string;
  hints?: Hints;
};

export type Approval = {
  approver: User;
  approvedAt: string;
};

export type ChangeRelease = {
  proposer: User;
  proposedAt: string;
  approvals: Approval[];
  merger: User;
};

export type Change = {
  id: string;
  title: string;
  comment: string;
  migrations: Migration[];
  changeTypes: ChangeType[];
  link?: string;
  author: User;
  approver?: User;
  approvedAt?: string;
  since: string;
  release?: ChangeRelease;
};

export const ReleaseState = {
  PROPOSED: 'PROPOSED',
  APPROVED: 'APPROVED',
  MERGED: 'MERGED',
  WITHDRAWN: 'WITHDRAWN',
} as const;

export type ReleaseState = (typeof ReleaseState)[keyof typeof ReleaseState];

export type Release = {
  id: string;
  server: string;
  state: ReleaseState;
  changes: Change[];
  name?: string;
  link?: string;
  unlinked?: boolean;
  proposer: User;
  proposedAt: string;
  approvals: Approval[];
  merger?: User;
  mergedAt?: string;
  hints?: Hints;
};

export type Origin = {
  migration: Migration;
  author: User;
  authoredAt: string;
  approver?: User;
  approvedAt?: string;
  release?: ChangeRelease;
  link?: string;
};

export const TouchOperation = {
  ADD_CHANGE_SET: 'ADD_CHANGE_SET',
  ALTER_ENTITY: 'ALTER_ENTITY',
  DROP_ENTITY: 'DROP_ENTITY',
} as const;

export type TouchOperation = (typeof TouchOperation)[keyof typeof TouchOperation];

export type TouchedEntity = {
  name: string;
  version: number;
};

export type Touch = { operation: typeof TouchOperation.ADD_CHANGE_SET; description: string; effective: string; entities: TouchedEntity[] } | { operation: typeof TouchOperation.ALTER_ENTITY | typeof TouchOperation.DROP_ENTITY; entities: TouchedEntity[] };

export type Touched = { known: true; operations: Touch[] } | { known: false };

export type UndeployedMigration = Migration & {
  touched: Touched;
};

export type Deployed = {
  namespace: string;
  level: number;
};

export type DraftFile = {
  name: string;
  content: string;
};

export type DraftMigration = {
  migration: DraftFile;
  files: DraftFile[];
};

export type Branch = {
  name: string;
};

export type PackageVersion = {
  version: string;
};

export type Waiting = {
  toPropose: boolean;
  toApprove: boolean;
  toMerge: boolean;
};

export type PageRequest = {
  number: number;
  size: number;
};

export type Page<Item> = {
  items: Item[];
  more: boolean;
};

export const SignInMethod = {
  PASSWORD: 'PASSWORD',
  DEVICE: 'DEVICE',
  REDIRECT: 'REDIRECT',
} as const;

export type SignInMethod = (typeof SignInMethod)[keyof typeof SignInMethod];

export type Capabilities = {
  name: string;
  signIn: SignInMethod;
  mergesOnApproval: boolean;
  createsDrafts?: boolean;
};

export const Access = {
  READ_CHANGES: 'READ_CHANGES',
  READ_DRAFTS: 'READ_DRAFTS',
  CREATE_DRAFT: 'CREATE_DRAFT',
  UPDATE_DRAFT: 'UPDATE_DRAFT',
  PROPOSE_DRAFT: 'PROPOSE_DRAFT',
  APPROVE_DRAFT: 'APPROVE_DRAFT',
  MERGE_DRAFT: 'MERGE_DRAFT',
  WITHDRAW_DRAFT: 'WITHDRAW_DRAFT',
  PROPOSE_RELEASE: 'PROPOSE_RELEASE',
  APPROVE_RELEASE: 'APPROVE_RELEASE',
  MERGE_RELEASE: 'MERGE_RELEASE',
  WITHDRAW_RELEASE: 'WITHDRAW_RELEASE',
} as const;

export type Access = (typeof Access)[keyof typeof Access];

export type Hints = {
  mayApprove?: boolean;
  mayMerge?: boolean;
};

export const RefusalReason = {
  NOT_SIGNED_IN: 'NOT_SIGNED_IN',
  CREDENTIALS_REJECTED: 'CREDENTIALS_REJECTED',
  NOT_PERMITTED: 'NOT_PERMITTED',
  PROPOSAL_OPEN: 'PROPOSAL_OPEN',
  NOT_FOUND: 'NOT_FOUND',
  WRONG_STATE: 'WRONG_STATE',
  OTHER: 'OTHER',
} as const;

export type RefusalReason = (typeof RefusalReason)[keyof typeof RefusalReason];

export type Refusal = {
  reason: RefusalReason;
  message: string;
  link?: string;
};

export type Result<Value> = { ok: true; value: Value } | { ok: false; refusal: Refusal };

export type SignInRequest = { method: typeof SignInMethod.PASSWORD; userName: string; password: string } | { method: typeof SignInMethod.DEVICE } | { method: typeof SignInMethod.REDIRECT; returnTo: string };

export const SignInStatus = {
  SIGNED_IN: 'SIGNED_IN',
  AWAITING_CODE: 'AWAITING_CODE',
  AWAITING_RETURN: 'AWAITING_RETURN',
} as const;

export type SignInStatus = (typeof SignInStatus)[keyof typeof SignInStatus];

export type SignInStep =
  | { status: typeof SignInStatus.SIGNED_IN; session: string; user: User }
  | { status: typeof SignInStatus.AWAITING_CODE; attempt: string; code: string; link: string; expiresAt: string; retryAfterSeconds: number }
  | { status: typeof SignInStatus.AWAITING_RETURN; attempt: string; link: string };

export type ContinueSignInRequest = {
  attempt: string;
  returned?: Record<string, string>;
};

export const ChangeListing = {
  AVAILABLE: 'AVAILABLE',
  PRESENT: 'PRESENT',
} as const;

export type ChangeListing = (typeof ChangeListing)[keyof typeof ChangeListing];

export type Driver = {
  interfaceVersion: string;
  capabilities(): Promise<Capabilities>;

  signIn(request: SignInRequest): Promise<Result<SignInStep>>;
  continueSignIn(request: ContinueSignInRequest): Promise<Result<SignInStep>>;
  signOut(request: { session: string }): Promise<void>;
  whoAmI(request: { session?: string }): Promise<Result<User>>;

  branch(request: { server: string }): Promise<Result<Branch>>;
  access(request: { session?: string; server: string }): Promise<Access[]>;
  waiting(request: { session?: string; server: string }): Promise<Result<Waiting>>;

  listDrafts(request: { session?: string; server: string; page: PageRequest }): Promise<Result<Page<Draft>>>;
  getDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Draft>>;
  proposeDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Draft>>;
  approveDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Draft | Change>>;
  mergeDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Change>>;
  withdrawDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Draft>>;
  createDraft?(request: { session?: string; server: string; title: string; comment: string; folder: string; migrations: DraftMigration[]; proposed: boolean }): Promise<Result<Draft>>;
  updateDraft?(request: { session?: string; server: string; draft: string }): Promise<Result<Draft>>;

  listChanges(request: { session?: string; server: string; listing: ChangeListing; page: PageRequest }): Promise<Result<Page<Change>>>;
  getPackageVersion(request: { session?: string; server: string; change: string }): Promise<Result<PackageVersion>>;
  listUndeployed?(request: { session?: string; server: string; deployed: Deployed[] }): Promise<Result<UndeployedMigration[]>>;

  listReleases(request: { session?: string; server: string; state?: ReleaseState; page: PageRequest }): Promise<Result<Page<Release>>>;
  proposeRelease(request: { session?: string; server: string; upTo: string }): Promise<Result<Release>>;
  approveRelease(request: { session?: string; server: string; release: string }): Promise<Result<Release>>;
  mergeRelease(request: { session?: string; server: string; release: string }): Promise<Result<Release>>;
  withdrawRelease(request: { session?: string; server: string; release: string }): Promise<Result<Release>>;

  getOrigin(request: { session?: string; server: string; namespace: string; level: number }): Promise<Result<Origin>>;
};

export type DriverServer = {
  id: string;
  name: string;
  source: Record<string, unknown>;
  upstream?: string;
};

export type SessionRecord = {
  value: string;
  expiresAt?: string;
  usedAt?: string;
};

export type SessionCutOffs = {
  expiredBefore?: string;
  unusedBefore?: string;
};

export type DeletedSessionRecord = {
  key: string;
  record: SessionRecord;
};

export type HeldSessionRecord = {
  record: SessionRecord;
  set(record: SessionRecord): Promise<void>;
  delete(): Promise<void>;
};

export type Exclusive<Value> = { held: true; value: Value } | { held: false; record?: SessionRecord };

export type SessionStore = {
  get(key: string): Promise<SessionRecord | undefined>;
  set(key: string, record: SessionRecord): Promise<void>;
  delete(key: string): Promise<void>;
  exclusively<Value>(key: string, work: (held: HeldSessionRecord) => Promise<Value>): Promise<Exclusive<Value>>;
  deleteLapsed(cutOffs: SessionCutOffs): Promise<DeletedSessionRecord[]>;
  prepare?(): Promise<void>;
};

export type SessionStoreSetup<Options = unknown> = {
  options: Options;
};

export type SessionStoreFactory<Options = unknown> = (setup: SessionStoreSetup<Options>) => SessionStore;

export type DriverSetup<Options = unknown> = {
  options: Options;
  servers: DriverServer[];
  sessionStore?: SessionStore;
};

export type DriverFactory<Options = unknown> = (setup: DriverSetup<Options>) => Driver;

export type FixtureUser = 'one' | 'two';

export type Arrival = {
  author: FixtureUser;
  title: string;
  comment: string;
  migrations: { namespace: string; level: number; name: string; content?: string }[];
  changeTypes: ChangeType[];
  packageVersion: string;
};

export type Fixture = {
  driver: Driver;
  servers: { first: string; second: string };
  folder?: string;
  reset(): Promise<void>;
  signIn(user: FixtureUser): Promise<string>;
  password?(user: FixtureUser): { userName: string; password: string };
  draftArrives(arrival: Arrival): Promise<string>;
  changeArrives(arrival: Arrival): Promise<string>;
  releaseMergesUnlinked?(release: string): Promise<void>;
  otherInstance?(): Driver;
  accessExpires?(): Promise<void>;
  renewals?(): Promise<number>;
};

export type FixtureExtra = 'releaseMergesUnlinked' | 'otherInstance' | 'accessExpires' | 'renewals';

export type Need = {
  server: 'first' | 'second';
  access: Access;
};

export type Case = {
  name: string;
  applies(capabilities: Capabilities): boolean;
  needs: Need[];
  extras?: FixtureExtra[];
  run(fixture: Fixture): Promise<void>;
};

export type StoreFixture = {
  create(): Promise<SessionStore>;
};

export type StoreCase = {
  name: string;
  run(fixture: StoreFixture): Promise<void>;
};
