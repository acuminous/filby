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
    - [Migrations and code changes](#migrations-and-code-changes)
  - [Release operations](#release-operations)
    - [Unlinked releases](#unlinked-releases)
- [Pagination](#pagination)
- [Results and refusals](#results-and-refusals)
- [Compliance tests](#compliance-tests)
  - [Fixture](#fixture)
  - [Selecting cases](#selecting-cases)
  - [Using Node.js](#using-nodejs)
  - [Using Vitest](#using-vitest)
- [Version compatibility](#version-compatibility)

## Driver factory

Export a named function, `createFilbyDriver`, of type `DriverFactory` from your package. Filby UI calls it once at startup with the options and servers for that driver. If the configuration is invalid, throw an error identifying the problem. Otherwise, return the driver synchronously. The same instance handles requests for all its servers and users.

Filby UI takes `options` from the entry under your package name in `drivers`, defaulting to `{}`. It passes only the servers whose `source.driver` names your package, in configuration order. For example, with the [Park DB configuration](https://github.com/acuminous/filby/tree/main/ui#drivers), the Production entry in `servers` looks like this.

```json
{
  "id": "park-db-production",
  "name": "Park DB (Production)",
  "source": {
    "repository": "example/reference-data",
    "branch": "production"
  },
  "upstream": "park-db-staging"
}
```

Filby UI removes the driver name from `source` and resolves the upstream environment name to a server ID. Use `upstream` to follow the pipeline, since the servers can appear in any order. The first server has no upstream. When Filby UI requests changes for Production, it passes `park-db-production` as the `server`.

## Constants

The `@filby/driver-interface` package exports the following constants. Use them in your driver to avoid hardcoding string values. Each constant also has a TypeScript type of the same name.

| Constant | Values |
| --- | --- |
| SignInMethod | PASSWORD, DEVICE, REDIRECT |
| SignInStatus | SIGNED_IN, AWAITING_CODE, AWAITING_RETURN |
| Access | READ_CHANGES, READ_DRAFTS, PROPOSE_DRAFT, APPROVE_DRAFT, MERGE_DRAFT, WITHDRAW_DRAFT, PROPOSE_RELEASE, APPROVE_RELEASE, MERGE_RELEASE, WITHDRAW_RELEASE |
| DraftState | DRAFT, PROPOSED, APPROVED |
| ChangeType | MIGRATIONS, CODE |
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

Use ISO 8601 dates and times, such as `2026-12-01T09:30:00Z`, and absolute URLs for links to the source control system (SCM). See [Results and refusals](#results-and-refusals) for how to report a declined request or an unexpected failure.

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

Filby UI stores the session ID issued by the driver in an HTTP-only cookie. It supplies the ID on subsequent requests so the driver can look up the user's SCM credentials. If you support multiple instances of Filby UI without [session affinity](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#authentication), any instance must be able to continue a sign-in started on another. All instances need access to the current credentials and must recognise when the session ends. If the SCM rotates refresh tokens, coordinate renewal so that only one instance uses each refresh token.

#### ƒ signIn

```ts
signIn(request: SignInRequest): Promise<Result<SignInStep>>;
```

Filby UI passes the authentication method advertised by `capabilities`. For password authentication, refuse with `RefusalReason.CREDENTIALS_REJECTED` if the SCM rejects the credentials. For a device code or a redirect, issue a unique `attempt` ID so the driver can identify the sign-in when Filby UI calls [continueSignIn](#ƒ-continuesignin).

| SignInMethod | Additional request fields | SignInStatus | Response fields |
| --- | --- | --- | --- |
| PASSWORD | userName, password | SIGNED_IN | user, session |
| DEVICE | None | AWAITING_CODE | attempt, code, link, expiresAt, retryAfterSeconds |
| REDIRECT | returnTo, the URL in Filby UI to return to | AWAITING_RETURN | attempt, link to the SCM's sign-in page |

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

Return the user's SCM account ID and display name, with an optional link to their profile. If the session is missing, unknown or expired, refuse with `RefusalReason.NOT_SIGNED_IN`.

#### ƒ signOut

```ts
signOut(request: { session: string }): Promise<void>;
```

Invalidate only the specified session. A second call with the same ID must succeed. If Filby UI subsequently calls `whoAmI` with that ID, refuse with `RefusalReason.NOT_SIGNED_IN`.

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

A user's permissions on a server can be subject to further restrictions on a particular draft or release. For example, Rose and Donna both have `Access.APPROVE_RELEASE` on Production. If the SCM prevents Rose from approving her own release, set `hints.mayApprove` to `false` for Rose and `true` for Donna, assuming Donna meets the review requirements.

Use `mayApprove` and `mayMerge` to tell Filby UI whether to offer each action on a draft or release. A value of `false` hides the action. Omit a hint if the driver cannot tell whether the SCM will allow the action. A hint cannot grant a missing permission or override the item's state. Check the SCM's rules when the user acts, as permissions can change while the page is open.

#### ƒ waiting

```ts
waiting(request: { session?: string; server: string }): Promise<Result<Waiting>>;
```

Filby UI uses `waiting` to indicate whether the signed-in user has anything to do on a server. Take account of the user's permissions, the state of each item and any hints you supplied for that user. Refuse with `RefusalReason.NOT_SIGNED_IN` if there is no valid session.

| Field | When to return true |
| --- | --- |
| toPropose | The user can submit a draft for review or propose a release of available changes. An open release blocks another proposal, even if the release is already approved and newer changes are available. |
| toApprove | A draft or release awaits approval and this user can approve it. |
| toMerge | The user can merge at least one approved draft or release. |

### Draft operations

The first server in a pipeline receives drafts. A draft can contain [migrations, code changes or both](#migrations-and-code-changes). Filby UI uses the draft ID when asking the driver to submit, approve, merge or withdraw it. If the draft is in the wrong state for the requested action, refuse with `RefusalReason.WRONG_STATE`.

#### ƒ listDrafts

```ts
listDrafts(request: {
  session?: string;
  server: string;
  page: PageRequest;
}): Promise<Result<Page<Draft>>>;
```

Return a [page](#pagination) of open drafts, including those created outside Filby UI and those authored by other users. Keep proposed and approved drafts in the list until they are merged or closed. Include each draft's author, the time it was prepared and any [hints](#ƒ-access) for the requesting user.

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

Record the user's approval of a proposed draft. Once the SCM's review requirements are met, set the state to `DraftState.APPROVED` and record the approver and approval time. If `mergesOnApproval` is true, merge the draft and return the resulting `Change`.

#### ƒ mergeDraft

```ts
mergeDraft(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Change>>;
```

Merge an approved draft into the first server's branch. Preserve the author, approver and approval time on the resulting change. The draft disappears from `listDrafts` and its ID no longer resolves in `getDraft`. The change is now present on the first server's branch and available to the next server.

#### ƒ withdrawDraft

```ts
withdrawDraft(request: {
  session?: string;
  server: string;
  draft: string;
}): Promise<Result<Draft>>;
```

Withdraw a proposed or approved draft from review. Clear the proposal and approval details and set its state back to `DraftState.DRAFT`. The draft remains in `listDrafts` and can be proposed again.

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

Return a [page](#pagination) of changes for the requested server. `ChangeListing.PRESENT` selects changes on its branch. `ChangeListing.AVAILABLE` selects changes on the upstream branch that the server has yet to receive. The first server has no upstream, so its list of available changes is always empty.

A change's `since` field records when it reached a branch. The `release` field identifies who proposed, approved and merged the release that brought it there. Omit `release` when the change reached the branch directly. For available changes and changes within a release, both fields describe the upstream branch.

Suppose the team merges a change into Staging on Monday and releases it to Production on Thursday. The driver reports the change as follows.

| Where the change appears | since | release |
| --- | --- | --- |
| On the Staging branch | Monday's merge into Staging | Omitted |
| Available to Production before Thursday's merge | Monday's merge into Staging | Omitted |
| In the release's list of changes, even after the merge | Monday's merge into Staging | Omitted |
| On the Production branch | Thursday's merge into Production | Who proposed, approved and merged the release to Production |

#### Migrations and code changes

Filby UI uses `changeTypes` to decide whether to check the applied migrations, the running application version or both. Include `ChangeType.MIGRATIONS` when the change introduces migration files and list them in `migrations`. Include `ChangeType.CODE` for changes to other files, including scripts and documentation. A change can have both types. Apply the same rules to drafts.

A namespace identifies a sequence of numbered migrations. The level is the number at the start of the file name. Filby UI matches a migration in source control to an [applied migration](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#applied-migrations) using both values. For example, the holiday park service could number park and price migrations independently.

| File name | Namespace | Level |
| --- | --- | --- |
| 001-parks.yaml | default | 1 |
| 001-prices.yaml | prices | 1 |

If the server reports level 1 in `default`, Filby UI can mark `001-parks.yaml` as applied. It needs a separate record for level 1 in `prices` before it can mark `001-prices.yaml` as applied. Use the same namespaces as the service, with `default` for migrations that have no explicit namespace. Exclude Filby's own migrations in the `filby` namespace.

Set `name` to the file name without its directory. If you supply a `link`, point it to the file at the revision that introduced it. For a draft, use the draft revision.

#### ƒ getPackageVersion

```ts
getPackageVersion(request: {
  session?: string;
  server: string;
  change: string;
}): Promise<Result<PackageVersion>>;
```

Look up the application's version at the specified change. For a Node.js service, read `version` from the application's `package.json` at that revision. Filby UI can request a version for any present or available change, even one that only adds migrations. Refuse with `RefusalReason.NOT_FOUND` if the change belongs to neither list.

#### ƒ getOrigin

```ts
getOrigin(request: {
  session?: string;
  server: string;
  namespace: string;
  level: number;
}): Promise<Result<Origin>>;
```

Find the change that introduced the migration on the requested server's branch. Refuse with `RefusalReason.NOT_FOUND` if the migration is absent from that branch. In the [Staging and Production example](#ƒ-listchanges), the driver can report the migration's origin on Staging from Monday, but only on Production after Thursday's merge.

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

Append the user's approval to `approvals`, keeping earlier approvals in order. Once the SCM's review requirements are met, set the release state to `ReleaseState.APPROVED`. It can still receive further approvals. If `mergesOnApproval` is true, return the merged release with the approver recorded as the merger.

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

When a later release preserves the history of those changes, clear the earlier release's `unlinked` flag. A merge performed by the driver must always preserve the history.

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

All actions that modify drafts or releases require a valid session. For reads, apply the server's [anonymous permissions](#ƒ-access) if the session is missing or expired. If the read requires sign-in, refuse with `RefusalReason.NOT_SIGNED_IN`.

For draft and release actions, Filby UI responds with HTTP 200 whether the operation succeeds or the driver refuses it. The browser checks `ok` to distinguish the two outcomes. The [driver guide](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#handling-refusals-and-errors) shows the response for Rose's approval request. If an operation fails unexpectedly, for example because the SCM is unavailable, throw an error. Filby UI then responds to the action request with HTTP 502.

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
| releaseMergesUnlinked(release) | If the driver detects unlinked releases, merge the specified release into the second server's branch outside the driver, for example by squashing it. Obtain any required approvals first. |

Run tests that share a fixture one at a time because each reset clears the state used by other tests. When a fixture operation finishes, its effects must be visible to the very next driver request. For example, if the SCM takes time to index a new draft, wait for it to appear before completing `draftArrives`.

#### Arrival

The tests pass an `Arrival` to `draftArrives` or `changeArrives` to describe what the driver should find in the SCM. Preserve the order of migrations within a change. When the tests introduce several changes in succession, list the most recent first.

| Field | Meaning |
| --- | --- |
| author | The fixture user 'one' or 'two'. |
| title, comment | The text the driver must return. |
| migrations | An ordered array of { namespace, level, name } objects. The array can be empty. |
| changeTypes | The [types of change](#migrations-and-code-changes) to reproduce in the repository. |
| packageVersion | The version that getPackageVersion must return for the change. |

### Selecting cases

The [Node.js runner](#using-nodejs) selects the tests for you. If you use another runner, start with the [cases](https://github.com/acuminous/filby/blob/main/driver-interface/src/cases.ts) exported by `@filby/driver-interface`. For each case, check whether it applies to your driver, whether the fixture can set it up and whether both users have the necessary permissions.

| Check | What it tells you |
| --- | --- |
| testCase.applies(capabilities) | Whether the case applies to the driver's sign-in method and merge behaviour. Use casesFor(capabilities) to select all applicable cases. |
| missingExtras(testCase, fixture) | Which optional fixture methods are missing. Only the tests for unlinked releases need releaseMergesUnlinked. |
| await unmetNeeds(testCase, fixture) | Which permissions either user lacks, and on which server. Drivers that merge on approval do not need separate merge permissions. |

For cases that require permissions, `unmetNeeds` resets the fixture, signs in both users and checks their access on both servers. Check the reasons for any skips. For example, if only one user can approve releases, the suite skips cases that require `Access.APPROVE_RELEASE` even though your driver supports approval. Test your SCM's own permission rules separately.

### Using Node.js

Import `registerCases` from `@filby/driver-interface/node-test`. Call `registerCases(fixture)` to register every case and report the reason for each skip. The optional second argument names the suite and defaults to `Filby driver contract`. See the [guide](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#running-the-compliance-tests) for an example.

### Using Vitest

This example uses your own `createFixture` function. It omits cases that do not apply to the driver's capabilities and reports missing fixture methods and permissions as skips.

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

## Version compatibility

Filby UI compares the driver's `interfaceVersion` with the version of `@filby/driver-interface` that Filby UI uses. Set `interfaceVersion` to the value [exported by the interface package](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#versions). Filby UI ignores the driver package's own version number and refuses to load a driver if the interface versions are incompatible.

Use `isCompatible(driverVersion, uiVersion)` to run the same check. Both arguments must be valid semantic versions. The check accepts the pair if either version falls within the other's caret range, including prereleases. For stable versions the rules are as follows.

| Interface versions | Required match | Compatible example | Incompatible example |
| --- | --- | --- | --- |
| 1.0.0 onwards | Major | 1.2.3 and 1.4.0 | 1.2.3 and 2.0.0 |
| 0.1.0 up to 1.0.0 exclusive | Major and minor | 0.1.0 and 0.1.7 | 0.1.0 and 0.2.0 |
| 0.0.x | Major, minor and patch | 0.0.1 and 0.0.1 | 0.0.1 and 0.0.2 |
