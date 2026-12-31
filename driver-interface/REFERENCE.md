# Filby Driver Interface reference

The [TypeScript definitions](https://github.com/acuminous/filby/blob/main/driver-interface/src/interface.ts) describe the data exchanged between Filby UI and a driver. The [compliance tests](#compliance-tests) check how the driver behaves. For a walkthrough of a release from Staging to Production, see the [driver guide](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#gitops-and-deployment-pipelines).

## Contents

- [Driver factory](#driver-factory)
- [Constants](#constants)
- [Operations](#operations)
  - [Driver and session operations](#driver-and-session-operations)
    - [Authentication](#authentication)
  - [Server operations](#server-operations)
  - [Draft operations](#draft-operations)
  - [Changes and migration history](#changes-and-migration-history)
    - [Change types](#change-types)
  - [Release operations](#release-operations)
    - [Unlinked releases](#unlinked-releases)
- [Session store](#session-store)
  - [Records and expiry](#records-and-expiry)
  - [ƒ get](#ƒ-get)
  - [ƒ set](#ƒ-set)
  - [ƒ delete](#ƒ-delete)
  - [ƒ exclusively](#ƒ-exclusively)
  - [ƒ deleteLapsed](#ƒ-deletelapsed)
  - [ƒ prepare](#ƒ-prepare)
  - [Store factory](#store-factory)
- [Pagination](#pagination)
- [Results and refusals](#results-and-refusals)
- [Compliance tests](#compliance-tests)
  - [Fixture](#fixture)
  - [Selecting cases](#selecting-cases)
  - [Using Node.js](#using-nodejs)
  - [Using Vitest](#using-vitest)
  - [Testing a session store](#testing-a-session-store)
- [Version compatibility](#version-compatibility)

## Driver factory

Export a named function, `createFilbyDriver`, of type `DriverFactory` from your package. Filby UI calls it once at startup with a `DriverSetup` containing `options`, `servers` and `sessionStore`. If the configuration is invalid, throw an error identifying the problem. Otherwise, return the driver synchronously. The same instance handles requests for all its servers and users.

Filby UI takes `options` from the entry under your package name in `drivers`, defaulting to `{}`. It passes only the servers whose `source.driver` names your package, in configuration order. In the [Park DB configuration](https://github.com/acuminous/filby/blob/main/ui/README.md#environments), the GitHub Driver receives `repository` and `clientId` in `options`. The Production entry in `servers` looks like this.

```json
{
  "id": "park-db-production",
  "name": "Park DB (Production)",
  "source": {
    "branch": "production"
  },
  "upstream": "park-db-staging"
}
```

Filby UI removes the driver name from `source` and resolves the upstream environment name to a server ID. Use `upstream` to follow the pipeline, since the servers can appear in any order. The first server has no upstream. When Filby UI requests changes for Production, it passes `park-db-production` as the `server`.

Filby UI always supplies a [session store](#session-store), using an in-memory store by default. The `sessionStore` property is optional in `DriverSetup` so a caller can construct a driver outside Filby UI. If the caller omits it, use `createMemorySessionStore()` from `@filby/driver-interface` to create a store for the lifetime of the driver.

## Constants

The `@filby/driver-interface` package exports the following constants. Use them in your driver to avoid hardcoding string values. Each constant also has a TypeScript type of the same name.

| Constant | Values |
| --- | --- |
| SignInMethod | PASSWORD, DEVICE, REDIRECT |
| SignInStatus | SIGNED_IN, AWAITING_CODE, AWAITING_RETURN |
| Access | READ_CHANGES, READ_DRAFTS, CREATE_DRAFT, UPDATE_DRAFT, PROPOSE_DRAFT, APPROVE_DRAFT, MERGE_DRAFT, WITHDRAW_DRAFT, PROPOSE_RELEASE, APPROVE_RELEASE, MERGE_RELEASE, WITHDRAW_RELEASE |
| DraftState | DRAFT, PROPOSED, APPROVED |
| DraftCurrency | CURRENT, BEHIND, OVERTAKEN |
| ChangeType | MIGRATIONS, CODE, OTHER |
| TouchOperation | ADD_CHANGE_SET, ALTER_ENTITY, DROP_ENTITY |
| ChangeListing | PRESENT, AVAILABLE |
| ReleaseState | PROPOSED, APPROVED, MERGED, WITHDRAWN |
| RefusalReason | NOT_SIGNED_IN, CREDENTIALS_REJECTED, NOT_PERMITTED, PROPOSAL_OPEN, NOT_FOUND, WRONG_STATE, OTHER |

For example, the following driver supports device code authentication and requires a separate merge step.

```ts
import { SignInMethod } from '@filby/driver-interface';

async function capabilities() {
  return {
    name: 'GitHub',
    signIn: SignInMethod.DEVICE,
    mergesOnApproval: false,
  };
}
```

## Operations

A driver reports what is in source control. For example, once a release is merged into the Production branch, [listChanges](#ƒ-listchanges) must include its changes on Production, even if the deployment has yet to start. Filby UI checks the running service separately to determine what has been deployed.

Filby UI only displays links to the source control system (SCM) if the URL starts with `https://` or `http://`. This includes links for signing in, opening files and viewing changes. See [Results and refusals](#results-and-refusals) for how to report a declined request or an unexpected failure.

Give dates and times in ISO 8601 format, including seconds and a time zone. Use `YYYY-MM-DDThh:mm:ss`, optionally followed by a fraction of a second, then `Z` for UTC or an offset such as `+01:00` or `-05:00`. For example, `2026-12-01T09:30:00Z` and `2026-12-01T10:30:00.000+01:00` represent the same instant.

### Driver and session operations

#### ƒ capabilities

```ts
capabilities(): Promise<Capabilities>;
```

Return the same capabilities for every server and user throughout the life of the driver instance. Filby UI uses `name` and `signIn` to offer the configured sign-in method. The [compliance tests](#selecting-cases) use `signIn` and `mergesOnApproval` to select the relevant cases.

| Field | Meaning |
| --- | --- |
| name | Display name of the SCM, for example GitHub. |
| signIn | The [authentication method](#ƒ-signin) this driver instance supports. |
| mergesOnApproval | Whether approval also merges a draft or release. If so, omit the separate merge permissions from access and always report toMerge as false. |

#### Authentication

Filby UI stores the session ID issued by the driver in an HTTP-only cookie. It supplies the ID on subsequent requests so the driver can look up the user’s SCM credentials. Keep pending sign-ins and active sessions in the [session store](#session-store) supplied to the factory. Read the current record on each request. If the SCM replaces refresh tokens when you use them, call [exclusively](#ƒ-exclusively) to prevent concurrent requests from using the same token twice.

#### ƒ signIn

```ts
signIn(request: SignInRequest): Promise<Result<SignInStep>>;
```

Filby UI passes the authentication method advertised by `capabilities`. For password authentication, refuse with `RefusalReason.CREDENTIALS_REJECTED` if the SCM rejects the credentials. For a device code or a redirect, issue a unique `attempt` ID so the driver can identify the sign-in when Filby UI calls [continueSignIn](#ƒ-continuesignin).

| SignInMethod | Additional request fields | SignInStatus | Response fields |
| --- | --- | --- | --- |
| PASSWORD | userName, password | SIGNED_IN | user, session |
| DEVICE | None | AWAITING_CODE | attempt, code, link, expiresAt, retryAfterSeconds |
| REDIRECT | returnTo, the URL in Filby UI to return to | AWAITING_RETURN | attempt, link to the SCM’s sign-in page |

#### ƒ continueSignIn

```ts
continueSignIn(request: ContinueSignInRequest): Promise<Result<SignInStep>>;
```

For device code authentication, the user follows the link and enters the code. Filby UI polls the driver at the interval specified by `retryAfterSeconds`. While the user is signing in, keep `status` set to `SignInStatus.AWAITING_CODE` and use the same attempt ID.

For redirect authentication, Filby UI sends the browser to the sign-in page. When the browser returns, Filby UI supplies the query parameters in `returned` alongside the attempt ID.

On success, set `status` to `SignInStatus.SIGNED_IN` and include the user and a new session ID. If the user declines authorisation, refuse with `RefusalReason.CREDENTIALS_REJECTED`. If the driver has no record of the attempt, refuse with `RefusalReason.NOT_FOUND`.

#### ƒ whoAmI

```ts
whoAmI(request: { session?: string }): Promise<Result<User>>;
```

Return the user’s SCM account ID and display name, with an optional link to their profile. If the session is missing, unknown or expired, refuse with `RefusalReason.NOT_SIGNED_IN`.

#### ƒ signOut

```ts
signOut(request: { session: string }): Promise<void>;
```

Invalidate only the specified session. Filby UI can discover that a session has ended both when it handles a request and when it removes idle sessions. A second call to `signOut` with the same ID must therefore succeed. If Filby UI subsequently calls `whoAmI` with that ID, refuse with `RefusalReason.NOT_SIGNED_IN`.

### Server operations

#### ƒ branch

```ts
branch(request: { server: string }): Promise<Result<Branch>>;
```

The branch name must be available even before the user signs in. For the [Production server](#driver-factory) above, the value is `{ name: 'production' }`. Refuse with `RefusalReason.NOT_FOUND` for an unknown server.

#### ƒ access

```ts
access(request: { session?: string; server: string }): Promise<Access[]>;
```

Return the permissions the user has on this server, with each permission listed once. If the session is missing or has expired, return the permissions available to an anonymous user. These can include `Access.READ_CHANGES`, `Access.READ_DRAFTS`, both or neither. Return an empty list for an unknown server.

| Access | Operations |
| --- | --- |
| READ_CHANGES | listChanges, listReleases, getPackageVersion, getOrigin |
| READ_DRAFTS | listDrafts, getDraft |
| PROPOSE_DRAFT | proposeDraft |
| APPROVE_DRAFT | approveDraft |
| MERGE_DRAFT | mergeDraft |
| WITHDRAW_DRAFT | withdrawDraft |
| PROPOSE_RELEASE | proposeRelease |
| APPROVE_RELEASE | approveRelease |
| MERGE_RELEASE | mergeRelease |
| WITHDRAW_RELEASE | withdrawRelease |

A user’s permissions on a server can be subject to further restrictions on a particular draft or release. For example, Rose and Donna both have `Access.APPROVE_RELEASE` on Production. If the SCM prevents Rose from approving her own release, set `hints.mayApprove` to `false` for Rose and `true` for Donna, assuming Donna meets the review requirements.

Use `mayApprove` and `mayMerge` to tell Filby UI whether to offer each action on a draft or release. A value of `false` hides the action. Omit a hint if the driver cannot tell whether the SCM will allow the action. A hint cannot grant a missing permission or override the item’s state. Check the SCM’s rules when the user acts, as permissions can change while the page is open.

#### ƒ waiting

```ts
waiting(request: { session?: string; server: string }): Promise<Result<Waiting>>;
```

Filby UI uses `waiting` to indicate whether the signed-in user has anything to do on a server. Take account of the user’s permissions, the state of each item and any hints you supplied for that user. Refuse with `RefusalReason.NOT_SIGNED_IN` if there is no valid session.

| Field | When to return true |
| --- | --- |
| toPropose | The user can submit a draft for review or propose a release of available changes. An open release blocks another proposal, even if the release is already approved and newer changes are available. |
| toApprove | A draft or release awaits approval and this user can approve it. |
| toMerge | The user can merge at least one approved draft or release. |

### Draft operations

The first server in a pipeline receives drafts. Classify each draft using the same [change types](#change-types) as a merged change. Filby UI uses the draft ID when asking the driver to submit, approve, merge or withdraw it. If the draft is in the wrong state for the requested action, refuse with `RefusalReason.WRONG_STATE`.

#### ƒ listDrafts

```ts
listDrafts(request: {
  session?: string;
  server: string;
  page: PageRequest;
}): Promise<Result<Page<Draft>>>;
```

Return a [page](#pagination) of open drafts, including those created outside Filby UI and those authored by other users. Keep proposed and approved drafts in the list until they are merged or closed. Include each draft’s author, the time it was prepared and any [hints](#ƒ-access) for the requesting user.

#### ƒ getDraft

```ts
getDraft(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Draft>>;
```

Look up the draft on the requested server. Its details and hints should agree with `listDrafts` for the same user. Refuse with `RefusalReason.NOT_FOUND` if the draft does not exist or has already been merged.

#### ƒ proposeDraft

```ts
proposeDraft(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Draft>>;
```

Submit a draft in the `DraftState.DRAFT` state for review. Set its state to `DraftState.PROPOSED` and record who proposed it and when. The proposer may be someone other than the author.

#### ƒ approveDraft

```ts
approveDraft(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Draft | Change>>;
```

Record the user’s approval of a proposed draft. Once the SCM’s review requirements are met, set the state to `DraftState.APPROVED` and record the approver and approval time. If `mergesOnApproval` is true, merge the draft and return the resulting `Change`.

If the draft is already approved, refuse with `RefusalReason.WRONG_STATE` and preserve the original approver and approval time. Check the draft’s state before checking whether the user is its author, so the author gets the same refusal as anyone else.

#### ƒ mergeDraft

```ts
mergeDraft(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Change>>;
```

Merge an approved draft into the first server’s branch. Preserve the author, approver and approval time on the resulting change. The draft disappears from `listDrafts` and its ID no longer resolves in `getDraft`. The change is now present on the first server’s branch and available to the next server.

#### ƒ withdrawDraft

```ts
withdrawDraft(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Draft>>;
```

Withdraw a proposed or approved draft from review. Clear the proposal and approval details and set its state back to `DraftState.DRAFT`. The draft remains in `listDrafts` and can be proposed again.

#### ƒ createDraft

```ts
createDraft?(request: {
  session?: string;
  server: string;
  title: string;
  comment: string;
  folder: string;
  migrations: DraftFile[];
  files: DraftFile[];
  proposed: boolean;
}): Promise<Result<Draft>>;
```

#### ƒ updateDraft

```ts
updateDraft?(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Draft>>;
```

### Changes and migration history

#### ƒ listChanges

```ts
listChanges(request: {
  session?: string;
  server: string;
  listing: ChangeListing;
  page: PageRequest;
}): Promise<Result<Page<Change>>>;
```

Return a [page](#pagination) of changes for the requested server. `ChangeListing.PRESENT` selects changes on its branch. `ChangeListing.AVAILABLE` selects changes on the upstream branch that the server has yet to receive. The first server has no upstream, so its list of available changes is always empty. Include the [change types](#change-types) in both listings.

A change’s `since` field records when it reached a branch. The `release` field identifies who proposed, approved and merged the release that brought it there. Omit `release` when the change reached the branch directly. For available changes and changes within a release, both fields describe the upstream branch.

Suppose the team merges a change into Staging on Monday and releases it to Production on Thursday. The driver reports the change as follows.

| Where the change appears | since | release |
| --- | --- | --- |
| On the Staging branch | Monday’s merge into Staging | Omitted |
| Available to Production before Thursday’s merge | Monday’s merge into Staging | Omitted |
| In the release’s list of changes, even after the merge | Monday’s merge into Staging | Omitted |
| On the Production branch | Thursday’s merge into Production | Who proposed, approved and merged the release to Production |

#### Change types

Give every draft and change at least one entry in `changeTypes`. Filby UI uses these types to decide how to check whether a change has been deployed.

- List new migrations in `migrations`. Include `ChangeType.MIGRATIONS` when the list has entries and omit it when the list is empty.
- Include `ChangeType.CODE` for changes to files outside the migrations folders, including scripts and documentation. Filby UI checks the version of the running application.
- Include `ChangeType.OTHER` for changes such as editing, renaming or removing an existing migration. An empty commit also has this type. Filby UI has no deployment check for it.

Suppose a change edits an existing migration and adds a new one. Report both `ChangeType.OTHER` and `ChangeType.MIGRATIONS`. Filby UI checks whether the server has applied the new migration. A change with only `ChangeType.OTHER` stays *Merged* and does not count towards pending deployments.

A namespace identifies a sequence of numbered migrations. The level is the number at the start of the file name. Filby UI matches a migration in source control to an [applied migration](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#applied-migrations) using both values. For example, the holiday park service could number park and price migrations independently.

| File name | Namespace | Level |
| --- | --- | --- |
| 001-parks.yaml | default | 1 |
| 001-prices.yaml | prices | 1 |

If the server reports level 1 in `default`, Filby UI can mark `001-parks.yaml` as applied. It needs a separate record for level 1 in `prices` before it can mark `001-prices.yaml` as applied. Use the same namespaces as the service, with `default` for migrations that have no explicit namespace. Exclude Filby’s own migrations in the `filby` namespace.

Set `name` to the file name without its directory. If you supply a `link`, point it to the file at the revision that introduced it. For a draft, use the draft revision.

#### ƒ getPackageVersion

```ts
getPackageVersion(request: {
  session?: string;
  server: string;
  change: string;
}): Promise<Result<PackageVersion>>;
```

Look up the application’s version at the specified change. For a Node.js service, read `version` from the application’s `package.json` at that revision. Filby UI can request a version for any present or available change, even one that only adds migrations. Refuse with `RefusalReason.NOT_FOUND` if the change belongs to neither list.

#### ƒ listUndeployed

```ts
listUndeployed?(request: {
  session?: string;
  server: string;
  deployed: Deployed[];
}): Promise<Result<UndeployedMigration[]>>;
```

#### ƒ getOrigin

```ts
getOrigin(request: {
  session?: string;
  server: string;
  namespace: string;
  level: number;
}): Promise<Result<Origin>>;
```

Find the change that introduced the migration on the requested server’s branch. Refuse with `RefusalReason.NOT_FOUND` if the migration is absent from that branch. In the [Staging and Production example](#ƒ-listchanges), the driver can report the migration’s origin on Staging from Monday, but only on Production after Thursday’s merge.

Use `author` and `authoredAt` for the original change, `approver` and `approvedAt` for the draft approval, if any, and `release` for the promotion to this branch. In the [holiday park example](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#gitops-and-deployment-pipelines), Sarah wrote the migration and Donna approved the draft. Both servers report Sarah as `author` and Donna as `approver`. Production also reports the release that Rose proposed, Donna approved and Rose merged. If supplied, `Origin.link` points to the original change and `Origin.migration.link` to the file.

### Release operations

A server with an upstream receives changes through releases. A release is open while its state is `ReleaseState.PROPOSED` or `ReleaseState.APPROVED`. A server can have only one open release at a time. As with drafts, refuse with `RefusalReason.WRONG_STATE` if the requested action is invalid in the current state.

#### ƒ listReleases

```ts
listReleases(request: {
  session?: string;
  server: string;
  state?: ReleaseState;
  page: PageRequest;
}): Promise<Result<Page<Release>>>;
```

Return a [page](#pagination) of releases targeting this server, including merged and withdrawn releases. Use the target server ID in `server`. If the SCM gives the release a name or number, you can supply it as `name` alongside a link to the release. If the caller specifies a state, filter the releases before paginating. Filby UI uses the open release to show pending actions and the latest merged release to check for an [unlinked release](#unlinked-releases).

#### ƒ proposeRelease

```ts
proposeRelease(request: {
  session?: string;
  server: string;
  upTo: string;
}): Promise<Result<Release>>;
```

The `upTo` field holds the ID of the last change to include. Take that change and every earlier change still available to the target. If Staging received A, B and C in that order and Production has only A, a release up to C contains C and B, newest first.

Set the state to `ReleaseState.PROPOSED` and record the proposer, proposal time and an empty list of approvals. The changes remain available until the release is merged. Refuse with `RefusalReason.PROPOSAL_OPEN` if the target already has an open release or `RefusalReason.NOT_FOUND` if `upTo` is unavailable.

#### ƒ approveRelease

```ts
approveRelease(request: {
  session?: string;
  server: string;
  release: string;
}): Promise<Result<Release>>;
```

Append the user’s approval to `approvals`, keeping earlier approvals in order. Once the SCM’s review requirements are met, set the release state to `ReleaseState.APPROVED`. Other users can still approve the release until it is merged or withdrawn. If the same user tries to approve it twice, refuse with `RefusalReason.WRONG_STATE` and leave the approvals unchanged. If `mergesOnApproval` is true, return the merged release with the approver recorded as the merger.

#### ƒ mergeRelease

```ts
mergeRelease(request: {
  session?: string;
  server: string;
  release: string;
}): Promise<Result<Release>>;
```

Merge the approved release into the target branch. Record who merged it and when, and set its state to `ReleaseState.MERGED`. Its changes move from `ChangeListing.AVAILABLE` to `ChangeListing.PRESENT` on the target. Preserve the link between each change and the release that promoted it so that [listChanges](#ƒ-listchanges) and [getOrigin](#ƒ-getorigin) can report its history.

#### ƒ withdrawRelease

```ts
withdrawRelease(request: {
  session?: string;
  server: string;
  release: string;
}): Promise<Result<Release>>;
```

Set the release state to `ReleaseState.WITHDRAWN` and retain it in the release history. Its changes remain available. To propose them again, create a new release.

#### Unlinked releases

If someone merges a release directly in the SCM, a squash merge can replace the original commits with a single new commit. The target branch can then contain the changes without the history that links them to the release. If the driver detects this, set `unlinked: true` on the merged release and keep the original changes available for a subsequent release.

When a later release preserves the history of those changes, clear the earlier release’s `unlinked` flag. A merge performed by the driver must always preserve the history.

## Session store

Use the session store to keep track of pending sign-ins and look up a signed-in user’s credentials. For example, the GitHub Driver saves the device code under the sign-in attempt ID. Once the user authorises the app, the driver saves their identity and tokens under a new session ID.

Filby UI gives each driver its own set of keys and tracks user activity separately. When you [configure a store](https://github.com/acuminous/filby/blob/main/ui/README.md#sessions), Filby UI looks up each record using a prefix and a hash of its key. It encrypts the original key together with the value so it can identify the session when the store returns a deleted record. Your driver reads and writes plain text in the same way as it does with the default in-memory store.

### Records and expiry

```ts
export type SessionRecord = {
  value: string;
  expiresAt?: string;
  usedAt?: string;
};
```

Choose a format for `value`, such as JSON, and a distinct key for each record. For example, prefix a sign-in attempt ID with `attempt:` and a session ID with `session:`.

Both timestamps are optional ISO 8601 date and time strings. Use `expiresAt` for a fixed deadline, such as the expiry of a refresh token. Update it when you renew the token. Filby UI keeps the session ID and `usedAt` in a separate activity record, so drivers can omit `usedAt`.

The store preserves the timestamps it receives. Filby UI treats a record as missing as soon as it reaches its expiry time or idle timeout. Once a minute each instance calls [deleteLapsed](#ƒ-deletelapsed) to remove records past those limits. The instance that removes an activity record asks the driver to [sign out](#ƒ-signout) the session. If sign-out fails, Filby UI logs the error and does not retry it on the next pass.

### ƒ get

```ts
get(key: string): Promise<SessionRecord | undefined>;
```

Return the record stored under `key`, or `undefined` if there is none. If another caller holds the record, a read can still return the last committed value.

### ƒ set

```ts
set(key: string, record: SessionRecord): Promise<void>;
```

Create a record or replace the entire record stored under `key`. Omitting a timestamp removes its previous value. If another caller holds the record, wait for it to finish before writing.

### ƒ delete

```ts
delete(key: string): Promise<void>;
```

Remove the record stored under `key`. Wait for any caller holding the record to release it. Deleting a missing record succeeds, so a driver can safely repeat a sign-out.

### ƒ exclusively

```ts
exclusively<Value>(
  key: string,
  work: (held: HeldSessionRecord) => Promise<Value>
): Promise<Exclusive<Value>>;
```

Use `exclusively` when only one request should act on a record at a time. Suppose two instances of Filby UI receive requests for Rose Tyler’s session as her token expires. Both call `exclusively` with the same session key. The first checks `held.record` for a newer token before asking the SCM to renew it. It saves the new tokens with `held.set(record)`. The second waits and then uses the new tokens without contacting the SCM again.

```ts
export type HeldSessionRecord = {
  record: SessionRecord;
  set(record: SessionRecord): Promise<void>;
  delete(): Promise<void>;
};

export type Exclusive<Value> =
  | { held: true; value: Value }
  | { held: false; record?: SessionRecord };
```

If the record is available, run `work(held)` with exclusive access to that record. Other keys remain available. While the callback runs, [deleteLapsed](#ƒ-deletelapsed) must skip this record. Inside the callback, use `held.set(record)` or `held.delete()` to update the record. Calling the store’s own `set` or `delete` method on the same key would wait for the callback to finish.

If the callback succeeds, commit its changes and return `{ held: true, value }`, where `value` is the callback’s result. If the callback fails, discard its changes and pass the error back to the caller. Release the record in either case.

If another caller holds the record, wait for it to finish and return `{ held: false, record }` without running the second callback. If the record was missing or the first caller deleted it, return `{ held: false }` without running the callback. A driver renewing credentials must check the returned record. A missing record means the session has ended, while an unchanged token can mean that the first renewal failed.

### ƒ deleteLapsed

```ts
deleteLapsed(cutOffs: SessionCutOffs): Promise<DeletedSessionRecord[]>;
```

Remove a record if its `expiresAt` is earlier than `expiredBefore` or its `usedAt` is earlier than `unusedBefore`. Ignore a comparison if either time is missing. A timestamp equal to its cut-off does not qualify. Skip records held by another caller.

```ts
export type SessionCutOffs = {
  expiredBefore?: string;
  unusedBefore?: string;
};

export type DeletedSessionRecord = {
  key: string;
  record: SessionRecord;
};
```

Return each deleted record with its stored key, value and timestamps, in any order. If several callers run `deleteLapsed` concurrently, only one of them may receive each deleted record. Return an empty array if nothing was removed, including when the caller supplied no cut-offs.

Filby UI uses the returned activity records to sign users out. If the store returns anything other than an array, Filby UI logs an error and cannot sign those sessions out. A driver that calls `deleteLapsed` itself triggers cleanup across the store but receives only its own deleted records, with their original keys and values.

### ƒ prepare

```ts
prepare?(): Promise<void>;
```

Implement `prepare` if your store needs to do asynchronous work at startup, such as creating a table. The supplied server awaits `ui.ready()` before accepting requests. This method calls `prepare()` if the store provides it. If preparation fails, reject the promise so the server can report the error and stop. Applications that [embed Filby UI](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#supplying-a-session-store) can call `await ui.ready()` themselves.

### Store factory

A store package must export a named function, `createFilbySessionStore`, of type `SessionStoreFactory`. Filby UI calls it with the settings from `sessions.store.options`, defaulting to an empty object. Return the store synchronously.

```ts
export type SessionStoreSetup<Options = unknown> = {
  options: Options;
};

export type SessionStoreFactory<Options = unknown> =
  (setup: SessionStoreSetup<Options>) => SessionStore;
```

The package can provide a `close()` method on the returned store to release resources such as database connections. Filby UI calls it when the application calls `ui.close()`. See the [PostgreSQL implementation](https://github.com/acuminous/filby/blob/main/pg-session-store/src/index.ts) and the [store compliance tests](#testing-a-session-store).

## Pagination

`listDrafts`, `listChanges` and `listReleases` return the newest items first. Apply any filters before selecting the requested page. Page numbers start at 1 and `size` limits the number of items per page.

For example, with three matching releases and a page size of two, the first page contains two releases and has `more: true`. The second contains one release and has `more: false`. For any page beyond the last, return `{ items: [], more: false }`.

## Results and refusals

For operations that return a `Result`, use `{ ok: true, value }` on success. To refuse a request, return `{ ok: false, refusal }`. Set `refusal.reason` to the appropriate `RefusalReason` and explain why the request was refused in `refusal.message`. Use `refusal.link` to direct the user to the relevant page in the SCM when that would help them resolve the problem.

For example, if the SCM prevents Rose from approving her own release, [approveRelease](#ƒ-approverelease) refuses with `RefusalReason.NOT_PERMITTED`. The driver returns the following result.

```ts
import { RefusalReason, type Release, type Result } from '@filby/driver-interface';

const result: Result<Release> = {
  ok: false,
  refusal: {
    reason: RefusalReason.NOT_PERMITTED,
    message: 'The user who proposed a release cannot approve it',
  },
};
```

| RefusalReason | When to use it |
| --- | --- |
| NOT_SIGNED_IN | The request needs a valid session and has none. |
| CREDENTIALS_REJECTED | Authentication was declined. |
| NOT_PERMITTED | The user lacks permission for this action on the server or item. |
| PROPOSAL_OPEN | Another release is already open for this target. |
| NOT_FOUND | The requested server, sign-in attempt, draft, change, release or migration cannot be found in the requested context. |
| WRONG_STATE | The current state prevents the action, for example a merge before approval. |
| OTHER | The SCM refused the operation for another reason. Explain it in the message. |

All actions that modify drafts or releases require a valid session. For reads, apply the server’s [anonymous permissions](#ƒ-access) if the session is missing or expired. If the read requires sign-in, refuse with `RefusalReason.NOT_SIGNED_IN`.

For draft and release actions, Filby UI responds with HTTP 200 whether the operation succeeds or the driver refuses it. The browser checks `ok` to distinguish the two outcomes. The [driver guide](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#handling-refusals-and-errors) shows the response for Rose’s approval request. If an operation fails unexpectedly, for example because the SCM is unavailable, throw an error. Filby UI then responds to the action request with HTTP 502.

When an operation needs several requests to the SCM, order them so that a refusal leaves the repository unchanged wherever possible. For example, withdrawing an approved draft may require permission both to dismiss reviews and to return the pull request to draft. Check both permissions first if the SCM allows it. If you change the pull request first and the SCM refuses to dismiss the review, the withdrawn draft retains an approval that may no longer apply.

Report the outcome of the action the user requested. Once the SCM has merged a release, return the merged release even if deleting the temporary branch fails. Log the branch name and the reason for the failure so someone can remove it later.

## Compliance tests

### Fixture

The tests use a `Fixture` to set up the repository and sign in as two different users. Use an isolated test repository or a test double of the SCM. Map `first` and `second` to two servers in the same pipeline and `one` and `two` to distinct user accounts. Both accounts need `Access.READ_CHANGES` on both servers.

| Member | What to supply |
| --- | --- |
| driver | The driver under test. |
| servers | The server IDs as { first, second }. The first server has no upstream and the second receives releases from the first. |
| reset() | Clear drafts, changes, releases and sessions. Keep the users and server configuration. |
| signIn(user) | Complete sign-in for the specified fixture user and return their session string. |
| password(user) | For password authentication, return { userName, password } synchronously. The password cases fail if this method is missing. |
| draftArrives(arrival) | Create a draft for the first server outside Filby UI and return its ID. |
| changeArrives(arrival) | Add a change directly to the first server without creating a draft and return the change ID. |
| releaseMergesUnlinked(release) | If the driver detects unlinked releases, merge the specified release into the second server’s branch outside the driver, for example by squashing it. Obtain any required approvals first. |
| otherInstance() | Return a second driver using the same SCM and session store. Return the same instance until the next reset. |
| accessExpires() | Make every signed-in user’s access due for renewal, for example by advancing the driver’s clock. |
| renewals() | Return the number of requests the SCM has received to renew access. |

The three methods for testing shared sessions are optional. Providing `otherInstance()` enables tests for shared sessions and sign-out, plus a test for continuing a device sign-in on another instance. The concurrent renewal test also needs `accessExpires()` and `renewals()`. It checks that both instances can continue after a single renewal.

Run tests that share a fixture one at a time because each reset clears the state used by other tests. When a fixture operation finishes, its effects must be visible to the very next driver request. For example, if the SCM takes time to index a new draft, wait for it to appear before completing `draftArrives`.

#### Arrival

The tests pass an `Arrival` to `draftArrives` or `changeArrives` to describe what the driver should find in the SCM. Preserve the order of migrations within a change. When the tests introduce several changes in succession, list the most recent first.

| Field | Meaning |
| --- | --- |
| author | The fixture user ‘one’ or ‘two’. |
| title, comment | The text the driver must return. |
| migrations | An ordered array of { namespace, level, name } objects. The array can be empty. |
| changeTypes | One or more [change types](#change-types) to reproduce in the repository. |
| packageVersion | The version that getPackageVersion must return for the change. |

When an arrival includes `ChangeType.OTHER`, edit a migration introduced by an earlier arrival. The tests supply that earlier change first. If the arrival also adds migrations, list only those new files in `migrations`.

### Selecting cases

The [Node.js runner](#using-nodejs) selects the tests for you. If you use another runner, start with the [cases](https://github.com/acuminous/filby/blob/main/driver-interface/src/cases.ts) exported by `@filby/driver-interface`. For each case, check whether it applies to your driver, whether the fixture can set it up and whether both users have the necessary permissions.

| Check | What it tells you |
| --- | --- |
| testCase.applies(capabilities) | Whether the case applies to the driver’s sign-in method and merge behaviour. Use casesFor(capabilities) to select all applicable cases. |
| missingExtras(testCase, fixture) | Which optional methods this case needs that the fixture lacks. Checks releaseMergesUnlinked, otherInstance, accessExpires and renewals. |
| await unmetNeeds(testCase, fixture) | Which permissions either user lacks, and on which server. Drivers that merge on approval do not need separate merge permissions. |

For cases that require permissions, `unmetNeeds` resets the fixture, signs in both users and checks their access on both servers. Check the reasons for any skips. For example, if only one user can approve releases, the suite skips cases that require `Access.APPROVE_RELEASE` even though your driver supports approval. Test your SCM’s own permission rules separately.

Some cases read an entire listing, usually two items at a time. To catch drivers that return the same page indefinitely, the test fails if it reaches page 50. If this happens, check that the fixture clears earlier data between cases and the driver reports `more: false` on the last page.

### Using Node.js

Import `registerCases` from `@filby/driver-interface/node-test`. Call `registerCases(fixture)` to register every case and report the reason for each skip. The optional second argument names the suite and defaults to `Filby driver contract`. See the [guide](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#running-the-compliance-tests) for an example.

### Using Vitest

This example uses your own `createFixture` function. It omits cases that do not apply to the driver’s capabilities and reports missing fixture methods and permissions as skips.

```js
import { casesFor, missingExtras, unmetNeeds } from '@filby/driver-interface';
import { test } from 'vitest';
import { createFixture } from './fixture.js';

const fixture = createFixture();
const capabilities = await fixture.driver.capabilities();

for (const testCase of casesFor(capabilities)) {
  test(testCase.name, { concurrent: false }, async (context) => {
    const [missing] = missingExtras(testCase, fixture);
    if (missing) return context.skip(`Needs ${missing} in the fixture`);

    const [unmet] = await unmetNeeds(testCase, fixture);
    if (unmet) return context.skip(`Needs ${unmet.access} on the ${unmet.server} server`);

    await testCase.run(fixture);
  });
}
```

### Testing a session store

The store tests cover reading and replacing records, expiry, deletion and concurrent access. They check that [deleteLapsed](#ƒ-deletelapsed) skips held records and returns each deleted record to only one caller. Give the suite a `StoreFixture` whose `create(): Promise<SessionStore>` returns an empty store for each test. The following example runs the suite against the in-memory implementation. Replace `createMemorySessionStore()` with your own store to test it.

```js
import { createMemorySessionStore } from '@filby/driver-interface';
import { registerStoreCases } from '@filby/driver-interface/node-test';

registerStoreCases({
  async create() {
    return createMemorySessionStore();
  },
});
```

Save the example as `test/store.test.js` and run `node --test test/store.test.js`. The optional second argument to `registerStoreCases` names the suite and defaults to `Filby session store contract`. For another test runner, import `storeCases` from `@filby/driver-interface`. Register each case under `testCase.name` and call `await testCase.run(fixture)` in the test.

## Version compatibility

Filby UI compares the driver’s `interfaceVersion` with the version of `@filby/driver-interface` that Filby UI uses. Set `interfaceVersion` to the value [exported by the interface package](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#versions). Filby UI ignores the driver package’s own version number and refuses to load a driver if the interface versions are incompatible.

Use `isCompatible(driverVersion, uiVersion)` to run the same check. Both arguments must be valid semantic versions. The check accepts the pair if either version falls within the other’s caret range, including prereleases. For stable versions the rules are as follows.

| Interface versions | Required match | Compatible example | Incompatible example |
| --- | --- | --- | --- |
| 1.0.0 onwards | Major | 1.2.3 and 1.4.0 | 1.2.3 and 2.0.0 |
| 0.1.0 up to 1.0.0 exclusive | Major and minor | 0.1.0 and 0.1.7 | 0.1.0 and 0.2.0 |
| 0.0.x | Major, minor and patch | 0.0.1 and 0.0.1 | 0.0.1 and 0.0.2 |
