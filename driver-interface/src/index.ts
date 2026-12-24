export { cases, casesFor, unmetNeeds } from './cases.js';
export { isCompatible } from './compatibility.js';
export { interfaceVersion } from './version.js';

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

export type DraftState = 'draft' | 'proposed';

export type Draft = {
  id: string;
  title: string;
  comment: string;
  migrations: Migration[];
  changesOtherThanMigrations: boolean;
  link?: string;
  state: DraftState;
  author: User;
  preparedAt: string;
  proposer?: User;
  proposedAt?: string;
  hints?: Hints;
};

export type Change = {
  id: string;
  title: string;
  comment: string;
  migrations: Migration[];
  changesOtherThanMigrations: boolean;
  link?: string;
  author: User;
  approver?: User;
  since: string;
};

export type ReleaseState = 'proposed' | 'approved' | 'withdrawn';

export type Release = {
  id: string;
  server: string;
  state: ReleaseState;
  changes: Change[];
  link?: string;
  proposer: User;
  proposedAt: string;
  approver?: User;
  approvedAt?: string;
  hints?: Hints;
};

export type Origin = {
  migration: Migration;
  author: User;
  authoredAt: string;
  approver?: User;
  approvedAt?: string;
  link?: string;
};

export type Waiting = {
  toPropose: boolean;
  toApprove: boolean;
};

export type PageRequest = {
  number: number;
  size: number;
};

export type Page<Item> = {
  items: Item[];
  total: number;
};

export type SignInMethod = 'password' | 'device' | 'redirect';

export type Capabilities = {
  name: string;
  signIn: SignInMethod;
};

export type Access = 'READ_CHANGES' | 'READ_DRAFTS' | 'PROPOSE_DRAFT' | 'APPROVE_DRAFT' | 'WITHDRAW_DRAFT' | 'PROPOSE_RELEASE' | 'APPROVE_RELEASE' | 'WITHDRAW_RELEASE';

export type Hints = {
  mayApprove?: boolean;
};

export type RefusalReason = 'notSignedIn' | 'credentialsRejected' | 'notPermitted' | 'authorCannotApprove' | 'proposalOpen' | 'notFound' | 'wrongState' | 'other';

export type Refusal = {
  reason: RefusalReason;
  message: string;
  link?: string;
};

export type Result<Value> = { ok: true; value: Value } | { ok: false; refusal: Refusal };

export type SignInRequest = { method: 'password'; userName: string; password: string } | { method: 'device' } | { method: 'redirect'; returnTo: string };

export type SignInStep =
  | { status: 'signedIn'; session: string; user: User }
  | { status: 'awaitingCode'; attempt: string; code: string; link: string; expiresAt: string; retryAfterSeconds: number }
  | { status: 'awaitingReturn'; attempt: string; link: string };

export type ContinueSignInRequest = {
  attempt: string;
  returned?: Record<string, string>;
};

export type ChangeListing = 'available' | 'present';

export type Driver = {
  interfaceVersion: string;
  capabilities(): Promise<Capabilities>;

  signIn(request: SignInRequest): Promise<Result<SignInStep>>;
  continueSignIn(request: ContinueSignInRequest): Promise<Result<SignInStep>>;
  signOut(request: { session: string }): Promise<void>;
  whoAmI(request: { session?: string }): Promise<Result<User>>;

  access(request: { session?: string; server: string }): Promise<Access[]>;
  waiting(request: { session?: string; server: string }): Promise<Result<Waiting>>;

  listDrafts(request: { session?: string; server: string; page: PageRequest }): Promise<Result<Page<Draft>>>;
  getDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Draft>>;
  proposeDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Draft>>;
  approveDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Change>>;
  withdrawDraft(request: { session?: string; server: string; draft: string }): Promise<Result<Draft>>;

  listChanges(request: { session?: string; server: string; listing: ChangeListing; page: PageRequest }): Promise<Result<Page<Change>>>;

  listReleases(request: { session?: string; server: string; state?: ReleaseState; page: PageRequest }): Promise<Result<Page<Release>>>;
  proposeRelease(request: { session?: string; server: string; upTo: string }): Promise<Result<Release>>;
  approveRelease(request: { session?: string; server: string; release: string }): Promise<Result<Release>>;
  withdrawRelease(request: { session?: string; server: string; release: string }): Promise<Result<Release>>;

  getOrigin(request: { session?: string; server: string; namespace: string; level: number }): Promise<Result<Origin>>;
};

export type FixtureUser = 'one' | 'two';

export type Arrival = {
  author: FixtureUser;
  title: string;
  comment: string;
  migrations: { namespace: string; level: number; name: string }[];
  changesOtherThanMigrations: boolean;
};

export type Fixture = {
  driver: Driver;
  servers: { first: string; second: string };
  reset(): Promise<void>;
  signIn(user: FixtureUser): Promise<string>;
  password?(user: FixtureUser): { userName: string; password: string };
  draftArrives(arrival: Arrival): Promise<string>;
  changeArrives(arrival: Arrival): Promise<string>;
};

export type Need = {
  server: 'first' | 'second';
  access: Access;
};

export type Case = {
  name: string;
  applies(capabilities: Capabilities): boolean;
  needs: Need[];
  run(fixture: Fixture): Promise<void>;
};
