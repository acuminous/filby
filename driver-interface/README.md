# Filby driver interface

Write a driver to connect Filby UI to the system where your team keeps its changes. Filby UI gives each server a Releases page, where a team moves changes from one server to the next. The page does not talk to that system itself. It talks to a driver, which reads the changes and proposes, approves, merges and withdraws them on behalf of the signed-in user.

This package holds what a driver author needs: the TypeScript definitions of the interface, and a set of compliance cases that check a driver behaves as Filby UI expects.

## Contents

- [Prerequisites](#prerequisites)
- [Installing](#installing)
- [What a driver does](#what-a-driver-does)
- [Concepts](#concepts)
- [Requests and answers](#requests-and-answers)
- [Capabilities, access, hints and refusals](#capabilities-access-hints-and-refusals)
- [Operations](#operations)
  - [Describing the driver](#describing-the-driver)
  - [Signing in](#signing-in)
  - [Reading](#reading)
  - [Drafts](#drafts)
  - [Releases](#releases)
- [Packaging a driver](#packaging-a-driver)
- [Running the compliance cases](#running-the-compliance-cases)
  - [The fixture](#the-fixture)
  - [With node:test](#with-nodetest)
  - [With another test runner](#with-another-test-runner)
- [Versions](#versions)
- [License](#license)

## Prerequisites

- Node.js 22.15 or later
- TypeScript, if you want the definitions checked against your driver

## Installing

Install the package as a dependency of your driver.

```bash
npm install @filby/driver-interface
```

A driver depends on this package and not on Filby UI. Filby UI depends on it too, so the two meet at the interface.

## What a driver does

A team's changes are held in a system outside Filby, such as a source control service or a database. A driver sits between Filby UI and that system.

```
Filby UI  <->  driver  <->  the system that holds the changes
```

The driver acts as the signed-in user, with that user's own credentials. The system behind the driver decides what each user may do, including every approval. Filby UI stores nothing about drafts, changes or releases. It asks the driver each time it draws a page.

The interface names nothing that only one kind of system has. Every identifier is a string that only the driver interprets, and every link is a URL that the driver supplies. A branch is a name that Filby UI shows and never interprets. A driver that keeps its state in database tables can implement all of it.

## Concepts

Servers are arranged in a pipeline. A change enters at the first server and is carried to each later server in turn. Each later server receives changes from the server before it, which is called its upstream. A request names a server by its identifier, which is a string.

| Noun | Meaning |
|------|---------|
| Draft | A change that someone has prepared for the first server and that has not yet been merged. Its state is `DRAFT` until a user proposes it, `PROPOSED` while it waits for approval, and `APPROVED` once it is approved and until it is merged |
| Change | Something a server has, or something its upstream has that it lacks. A draft becomes a change on the first server when it is merged |
| Release | The changes carried to a server together. Its state is `PROPOSED`, `APPROVED`, `MERGED` or `WITHDRAWN`. It can have a `name`, which is what the system behind the driver calls it, such as `#12`, and a `link` |
| Migration | A migration that a draft or change adds. It has a `namespace`, a `level`, a `name`, and a link where the driver has one |
| Branch | Where the system behind the driver keeps the changes a server has. It has a `name`, which is all that Filby UI knows about it. A driver for a system without branches gives whatever name its users know that place by |
| Origin | Who authored a migration, who approved it, and who proposed, approved and merged the release that carried it to a server |
| User | The person the driver acts as. `id` identifies the person in the system behind the driver, and `name` is what Filby UI shows |

A draft and a change both have a title, a comment, the migrations they add, and `changeTypes`, which lists what they alter. It holds `MIGRATIONS` when the list of migrations is not empty, and only then. It holds `CODE` when they alter any other file. A driver may not be able to tell application code from a document or a script, so `CODE` means no more than that. Filby UI uses the list to decide which changes show a package version, and which it compares with the version a server is running.

A change names everyone who moved it forward. Its `author` prepared it, and its `approver` approved it as a draft at `approvedAt`, when it was one. All three are the same on every server that has the change. Its `release` describes the most recent release that carried it. It names the `proposer` with the time of the proposal as `proposedAt`, and the `merger`. Its `approvals` list every approval the release was given, in the order they were given. Each names its `approver` and has the time as `approvedAt`. The release was merged at the change's `since`.

Which release that is depends on the list the change is read from. A change that a server has names the release that carried it to that server. An available change names the release that carried it to the upstream, because it has not yet reached the server, and so do the `changes` of a release. A change has no `release` where no release has carried it: on the first server, and when the first server is the upstream that offers it.

A migration is identified by its `namespace` and its `level` together. The level is the number at the start of the migration's file name, so `0012.add-park.yaml` has the level 12. The namespace is the one Filby records for the directory that holds the file. It is `default`, unless the directory has a `.marvrc` file that names another. Two migrations in different namespaces can have the same level. The `name` is the file name.

A driver reports the namespace and the level of every migration that a draft or change adds. Filby records each migration a server has applied by the same pair, so Filby UI uses the pair to work out whether a server has applied a migration, and shows the name. Filby's own migrations have the namespace `filby`. They are part of Filby and not of a team's changes, so a driver never reports them.

A release is chosen by a point, not by a selection. The user picks one available change, and the release carries that change and every available change before it. A release is open while its state is `PROPOSED` or `APPROVED`, and a server has at most one open release at a time.

Approving and merging are separate steps. An approved draft is not yet a change, and the changes of an approved release are not yet on the server. They get there when a user merges the draft or the release. A release keeps every approval it is given, and may be given another after it is approved. A draft keeps one, as its `approver` and `approvedAt`.

A release can be merged in the system behind the driver, outside Filby UI, in a way that leaves the driver unable to tell which changes the server received. A source control service does this when a pull request is squashed or rebased: the server's branch holds copies of the changes, with no merge commit to link them to the upstream's branch. Such a release is `MERGED`, and the driver marks it `unlinked: true`. Its changes are not listed as present on the server and are still listed as available. When a later release that carries them is merged with its link intact, they are present, and the earlier release is no longer unlinked. A release that the driver merges is never unlinked. Leave `unlinked` out when the system cannot produce such a release, or when the driver cannot tell.

A driver for a system that has no separate step merges as it approves, and says so in its [capabilities](#capabilities-access-hints-and-refusals). Its `approveDraft` answers with the change the draft became, and its `approveRelease` with the release in the state `MERGED`. Its drafts and releases are never seen as `APPROVED`, and the user who approves is the `merger`.

The interface has no rule about who may approve or merge. The system behind the driver decides, and the driver reports it through [hints](#capabilities-access-hints-and-refusals). Where that system does not let the author of a draft or the proposer of a release approve it, the driver gives that user `mayApprove: false` and refuses the attempt with `NOT_PERMITTED`.

## Requests and answers

Every operation takes one request object and returns a promise. The request names the `server` it concerns, and carries the `session` of the signed-in user when there is one.

Every operation that can be refused answers with a result, which is either `{ ok: true, value }` or `{ ok: false, refusal }`. Return a refusal when the system behind the driver declines a request. Throw only when something has failed, such as the system being unreachable. Filby UI shows a refusal's message to the user as an ordinary outcome, and reports a thrown error as a fault.

Wherever the interface has a fixed set of values, the package exports a constant that holds them, and a TypeScript type of the same name. Each value is the same upper-case string as its key, so `RefusalReason.NOT_FOUND` is `'NOT_FOUND'`. Use the constants in place of the strings, so that a mistyped value fails when the driver loads.

| Constant | Values |
|----------|--------|
| `Access` | `READ_CHANGES`, `READ_DRAFTS`, `PROPOSE_DRAFT`, `APPROVE_DRAFT`, `MERGE_DRAFT`, `WITHDRAW_DRAFT`, `PROPOSE_RELEASE`, `APPROVE_RELEASE`, `MERGE_RELEASE`, `WITHDRAW_RELEASE` |
| `ChangeListing` | `AVAILABLE`, `PRESENT` |
| `DraftState` | `DRAFT`, `PROPOSED`, `APPROVED` |
| `RefusalReason` | `NOT_SIGNED_IN`, `CREDENTIALS_REJECTED`, `NOT_PERMITTED`, `PROPOSAL_OPEN`, `NOT_FOUND`, `WRONG_STATE`, `OTHER` |
| `ReleaseState` | `PROPOSED`, `APPROVED`, `MERGED`, `WITHDRAWN` |
| `SignInMethod` | `PASSWORD`, `DEVICE`, `REDIRECT` |
| `SignInStatus` | `SIGNED_IN`, `AWAITING_CODE`, `AWAITING_RETURN` |

This example refuses a request to approve a draft that has not been proposed.

```js
import { DraftState, RefusalReason } from '@filby/driver-interface';

function approveDraft(draft) {
  if (draft.state !== DraftState.PROPOSED) {
    return { ok: false, refusal: { reason: RefusalReason.WRONG_STATE, message: 'The draft has not been proposed' } };
  }
  return { ok: true, value: approve(draft) };
}
```

Dates and times are ISO 8601 strings.

A list is read a page at a time, and every list is ordered newest first. The request gives `page.number`, which starts at 1, and `page.size`. The answer holds the `items` of that page and `more`, which is true when the list has items after them. A page beyond the end of the list has no items and `more` is false. A driver is never asked how many items a list holds, so it need read no further than the page it is asked for.

## Capabilities, access, hints and refusals

These four answer different questions, and a driver keeps them apart.

| | Answers | Scope | How far Filby UI trusts it |
|---|---------|-------|----------------------------|
| Capabilities | What the driver can ever do | The driver. They do not change while it runs | Completely. It builds its screens from them |
| Access | What a user may do on a server | One user, or nobody, on one server | As the driver's best knowledge. A refusal can still follow |
| Hints | What a user may do to one draft or release | One user and one item | As a guide. A hint may be absent, and may be wrong |
| Refusals | Why a request was declined | One request | Completely. The system behind the driver has decided |

Capabilities hold three things.

| Field | Meaning |
|-------|---------|
| `name` | The name of the system the driver signs in to, such as the name of a source control service. Filby UI puts it in messages and buttons, as in "Sign in to Example" |
| `signIn` | How users sign in, as a `SignInMethod`: `PASSWORD`, `DEVICE` or `REDIRECT` |
| `mergesOnApproval` | `true` when the driver merges a draft or a release as it approves it, and `false` when merging is a step of its own. The compliance cases use it to know which behaviour to expect |

Access is a list of what the user of a session may do on a server. A request with no session asks what the driver allows when nobody is signed in.

| Member | The user may |
|--------|--------------|
| `READ_CHANGES` | Read the server's changes, its releases and the origin of a migration, with `listChanges`, `listReleases` and `getOrigin` |
| `READ_DRAFTS` | Read the drafts for the server, with `listDrafts` and `getDraft` |
| `PROPOSE_DRAFT` | Propose a draft, with `proposeDraft` |
| `APPROVE_DRAFT` | Approve a proposed draft, with `approveDraft` |
| `MERGE_DRAFT` | Merge an approved draft, with `mergeDraft` |
| `WITHDRAW_DRAFT` | Withdraw a proposed or an approved draft, with `withdrawDraft` |
| `PROPOSE_RELEASE` | Propose a release, with `proposeRelease` |
| `APPROVE_RELEASE` | Approve an open release, with `approveRelease` |
| `MERGE_RELEASE` | Merge an approved release, with `mergeRelease` |
| `WITHDRAW_RELEASE` | Withdraw an open release, with `withdrawRelease` |

Filby UI shows the parts of a server's Releases page that the list allows. An empty list for a request with no session means the driver shows nothing until someone signs in, and Filby UI shows a prompt to sign in in place of the page. Access without a session includes only `READ_CHANGES` and `READ_DRAFTS`, or neither.

Drafts belong to the first server of a pipeline and releases to the servers after it, so a driver gives the draft members for a first server and the release members for a server that has an upstream. A driver that merges on approval gives neither `MERGE_DRAFT` nor `MERGE_RELEASE`, because it leaves nothing to merge.

A hint is carried by a draft or a release, and says what access cannot: something that depends on the item. There are two. `mayApprove` says whether the user may approve the item, which can depend on who authored or proposed it and on who has approved it already. `mayMerge` says whether the user may merge it, which can depend on its approvals. Leave a hint out when the driver cannot tell. Filby UI hides Approve where `mayApprove` is `false`, and Merge where `mayMerge` is `false`. Because access and hints can be wrong, the driver must still refuse an action when the system declines it.

A refusal has a `reason`, a `message` written for the user, and an optional `link` to somewhere the user can find out more. Filby UI shows the message and the link. The reason is one of the codes below.

| Reason | When to give it |
|--------|-----------------|
| `NOT_SIGNED_IN` | The request needs a signed-in user and has no session, or its session has ended |
| `CREDENTIALS_REJECTED` | A sign-in was declined |
| `NOT_PERMITTED` | The system does not allow this user to do this, such as approving a draft that they authored where the system forbids it |
| `PROPOSAL_OPEN` | The server already has an open release |
| `NOT_FOUND` | The draft, change, release, migration or sign-in attempt named in the request does not exist, or is not available to the server |
| `WRONG_STATE` | The draft or release is not in a state that allows the action, such as approving a draft that has not been proposed, or merging a release that has not been approved |
| `OTHER` | Anything else. The message carries the explanation |

## Operations

The definitions are in [src/interface.ts](https://github.com/acuminous/filby/blob/main/driver-interface/src/interface.ts), which is written to be read from top to bottom.

### Describing the driver

| Operation | What it does | What Filby UI does with the answer |
|-----------|--------------|------------------------------------|
| `interfaceVersion` | States the version of this package that the driver was built against. See [Versions](#versions) | Refuses to load a driver whose version is not compatible with its own |
| `capabilities()` | Returns the driver's [capabilities](#capabilities-access-hints-and-refusals) | Names the system in its messages and chooses the sign-in form |

### Signing in

A session is a string that the driver issues when a user signs in. Filby UI keeps it for that user and sends it with every later request. One driver serves many users at once, so it must work out the user from the session on each request and keep no notion of a current user.

| Operation | What it does | What Filby UI does with the answer |
|-----------|--------------|------------------------------------|
| `signIn` | Starts a sign-in by the method the driver's capabilities name | Follows the step it is given, as described below |
| `continueSignIn` | Carries on a sign-in that did not finish in one step | Follows the step it is given |
| `signOut` | Ends a session. Ending a session that has already ended is not an error | Forgets the session |
| `whoAmI` | Returns the user for a session, or refuses with `NOT_SIGNED_IN` | Shows who is signed in, or prompts the user to sign in |

`signIn` and `continueSignIn` answer with a step, whose `status` is one of these.

| Step | Meaning | What Filby UI does |
|------|---------|--------------------|
| `SIGNED_IN` | The user is signed in. The step holds the session and the user | Keeps the session |
| `AWAITING_CODE` | The user must enter `code` at `link` on any device before `expiresAt` | Shows the code and the link, and calls `continueSignIn` with the `attempt` every `retryAfterSeconds` until the step changes |
| `AWAITING_RETURN` | The user must visit `link`, which sends them back to the address given as `returnTo` | Sends the browser to the link. When the user returns, it calls `continueSignIn` with the `attempt` and the query parameters of the address they returned to, as `returned` |

Each method starts differently.

| Method | Request to `signIn` | First step |
|--------|---------------------|------------|
| `PASSWORD` | `{ method: SignInMethod.PASSWORD, userName, password }` | `SIGNED_IN`, or a refusal with `CREDENTIALS_REJECTED` |
| `DEVICE` | `{ method: SignInMethod.DEVICE }` | `AWAITING_CODE` |
| `REDIRECT` | `{ method: SignInMethod.REDIRECT, returnTo }` | `AWAITING_RETURN` |

### Reading

`branch` takes no session, and names a server's branch for anyone. `access` is never refused. A request with no session, or with a session that has ended, is answered as for nobody. Each of the other reading operations answers a request with no session when the driver's access for nobody includes it, and otherwise refuses with `NOT_SIGNED_IN`. `waiting` concerns one user, so it always refuses a request with no session.

| Operation | What it does | What Filby UI does with the answer |
|-----------|--------------|------------------------------------|
| `branch` | Returns the name of a server's branch | Shows it under the title of the server's Releases page, after the name of the upstream's branch when the server has an upstream |
| `access` | Returns the [access](#capabilities-access-hints-and-refusals) of the session's user to a server | Decides which parts of the server's Releases page to show, and whether to ask the user to sign in |
| `listDrafts` | Lists every open draft for the first server, whoever authored it and however it was prepared | Shows a row for each on the first server's Releases page, with its state, author, proposer and approver |
| `getDraft` | Returns one draft, or refuses with `NOT_FOUND` | Uses it where it needs one draft and not the whole list |
| `listChanges` | With the listing `PRESENT`, lists the changes the server has. With the listing `AVAILABLE`, lists the changes its upstream has that it lacks. Nothing is available to the first server | Shows a row for each. A change's `since` is when it reached the server for a present change, and when it reached the upstream for an available one |
| `getPackageVersion` | Returns the package version of one change that the server has or that is available to it, as `{ version }`, or refuses with `NOT_FOUND` | Shows the version beside the change, and compares it with the version a server is running |
| `listReleases` | Lists a server's releases, optionally only those in one `state` | Finds the open release, so that it can mark the rows the release carries and say who proposed it and who approved it. Reads the newest `MERGED` release, and warns when it is `unlinked` |
| `getOrigin` | Returns who authored and approved a migration, by the migration's `namespace` and `level`. On a server with an upstream it also returns, as `release`, who proposed, approved and merged the release that carried the migration's change to that server | Shows where a migration came from |
| `waiting` | Says whether the server has anything `toPropose`, anything `toApprove` and anything `toMerge` for this user | Puts a blue marker on the server's icon in its menu, and on the server's Releases entry |

Filby UI calls `waiting` for every server each time it refreshes its menu, so the driver should answer it without reading whole lists. At the same time it asks `listChanges` for the newest page of each server's changes, to learn whether a release there is partially deployed or awaiting deployment. For each server with an upstream it also asks `listReleases` for one release in the state `MERGED`, which is the newest. When that release is `unlinked`, the server's Releases page says that the release was merged without a merge commit, with its `name` and its `link` where it has them, and the server has an amber marker in the menu. Filby UI looks at no older release, so the warning goes when a later release is merged and is not unlinked. `toPropose` is true when the first server has a draft that has not been proposed, or when a later server has an available change and no open release. `toApprove` is true when a draft or release is proposed, has not been approved, and this user may approve it. `toMerge` is true when a draft or release is approved and this user may merge it, so it agrees with the `mayMerge` hint on that item. A driver that merges on approval always answers `toMerge: false`.

A change's package version is the `version` in the application's `package.json` as the change left it, which is the version a server reports once it runs that code. Filby UI uses it to say whether the code in a change has been deployed, which applied migrations cannot show. The operation is separate from `listChanges` so that a listing never waits for it. A change's version does not alter, so a Releases page asks once for each change it shows and keeps the answer while it stays open, and a refresh asks only for changes it has not read. A page that opens asks for up to one block of the server's changes and one block of its available changes, which is 10 each unless Filby UI is configured otherwise. The menu asks in the same way for the newest block of each other server. A page of Filby UI has up to 4 of these calls waiting at a time, and shows a change without its version until the answer arrives. An answer that takes longer than `releases.retryInterval`, which is 10 seconds unless configured, is shown as an error under the change and asked for again at the next refresh.

A driver answers for every change it lists with `listChanges`. When it refuses or fails for one change, Filby UI shows an error under that change and carries on with the others. It does not ask for the version of a draft.

Each draft, change and migration can carry a `link`. Filby UI makes the title of a row a link to the draft or change, and each migration's name a link to the migration. For a migration that a draft adds, the link goes to the migration as the draft has it.

### Drafts

A draft is prepared outside Filby UI, in the system behind the driver. These operations move it towards the first server.

| Operation | What it does | What Filby UI does with the answer |
|-----------|--------------|------------------------------------|
| `proposeDraft` | Moves a draft from `DRAFT` to `PROPOSED`, and records the user as its proposer | Shows the draft as awaiting approval |
| `approveDraft` | Moves a proposed draft to `APPROVED`, and records the user as its approver. Returns the draft. A driver that merges on approval adds the draft to the first server's changes and returns the change it became | Shows the draft as awaiting merge, or removes the draft's row and shows the change |
| `mergeDraft` | Adds an approved draft to the first server's changes. Returns the change it became | Removes the draft's row and shows the change |
| `withdrawDraft` | Returns a proposed or an approved draft to `DRAFT`, and clears its proposer and its approver. The draft stays open | Shows the draft as a draft again |

Approving a draft that is not proposed is refused with `WRONG_STATE`, as is proposing one that already is, merging one that is not approved, and withdrawing one that is neither proposed nor approved.

### Releases

A release carries changes from a server's upstream to the server.

| Operation | What it does | What Filby UI does with the answer |
|-----------|--------------|------------------------------------|
| `proposeRelease` | Proposes a release that carries the change named by `upTo` and every available change before it | Shows those changes as awaiting approval, and the newer available changes as blocked |
| `approveRelease` | Adds the user's approval to an open release, whose state is then `APPROVED`. Returns the release. A driver that merges on approval merges the release as well and returns it in the state `MERGED` | Shows the changes as awaiting merge, with a line for each approval, or shows them among those the server has |
| `mergeRelease` | Merges an approved release, so its state becomes `MERGED`, and records the user as its merger. Its changes are then present on the server and no longer available to it, and each names the proposer, the approvals and the merger of the release as its `release` | Shows the changes among those the server has, with who proposed, approved and merged the release |
| `withdrawRelease` | Closes an open release, so its state becomes `WITHDRAWN`. Its changes stay available | Shows the changes as available again |

`proposeRelease` is refused with `PROPOSAL_OPEN` while the server has an open release, and with `NOT_FOUND` when `upTo` does not name a change that is available to the server. Merging a release that has not been approved is refused with `WRONG_STATE`. So is approving, merging or withdrawing a release that has been merged or withdrawn.

## Packaging a driver

Filby UI loads a driver from a package that its configuration names. Each server in the configuration has a `source`, which names the driver's package and holds whatever differs between servers, such as a repository and a branch. Options for the driver as a whole are kept apart from the servers, under the package's name.

The package exports a factory named `createFilbyDriver`. Filby UI calls it once as it starts, with the driver's options and the servers that name the driver, and uses the driver it returns for as long as it runs. The factory returns the driver itself and not a promise, so a driver that must connect to something does so when it is first asked for it.

```js
import { interfaceVersion } from '@filby/driver-interface';

export function createFilbyDriver({ options, servers }) {
  return { interfaceVersion, ...operations(options, servers) };
}
```

| Argument | Meaning |
|----------|---------|
| `options` | The options the configuration gives for the driver, exactly as written. It is an empty object when the configuration gives none |
| `servers` | The servers whose `source` names the driver, in the order the configuration lists them |

Each server has these members.

| Member | Meaning |
|--------|---------|
| `id` | The identifier of the server. Every request that concerns the server gives it as `server` |
| `name` | The name Filby UI shows for the server |
| `source` | The server's `source` from the configuration, without the name of the driver |
| `upstream` | The identifier of the server that this one receives releases from. A server with none is the first server of a pipeline. An upstream is always one of the servers the driver is given |

The driver learns its servers from the factory and needs no list of its own. A request that names a server the driver was not given is refused with `NOT_FOUND`, except `access`, which is never refused and answers with an empty list.

The TypeScript type of the factory is `DriverFactory`. Give it the type of the driver's options to have them checked.

```ts
import type { DriverFactory } from '@filby/driver-interface';

type Options = { token: string };

export const createFilbyDriver: DriverFactory<Options> = ({ options, servers }) => createDriver(options.token, servers);
```

Check the options and each server's `source` in the factory, and throw an error that says what is wrong. Filby UI stops with that error as it starts.

## Running the compliance cases

The compliance cases check the behaviour that Filby UI relies on: the states a draft and a release move through, that the hints agree with what the driver lets a user do, what each list holds after each action, and what a driver does when nobody is signed in. They do not check how a driver stores anything.

Each case is a plain object. The package's main entry point imports no test runner, so you can register the cases with whichever runner your driver uses.

| Member | Meaning |
|--------|---------|
| `name` | The rule the case checks |
| `applies(capabilities)` | Whether the case concerns a driver with these capabilities. Some cases concern one sign-in method, and some concern only a driver that merges on approval or only one that does not |
| `needs` | The access the case relies on, as a list of `{ server, access }`, where `server` is `'first'` or `'second'` |
| `extras` | The optional members of the fixture that the case calls, by name. Most cases have none |
| `run(fixture)` | Runs the case. It rejects with an assertion error when the driver breaks the rule |

Not every driver supports every operation. A driver may have no drafts, or serve a team that moves nothing between servers. The only access every driver must report for the fixture's users is `READ_CHANGES`, on both servers. Every other case runs only when both of the fixture's users have each member in its `needs` on the server named. A case whose needs are not met is skipped, and the skip names the member it needed, as in "Needs PROPOSE_DRAFT on the first server". A driver that merges on approval is not asked for `MERGE_DRAFT` or `MERGE_RELEASE`. The cases never check what happens when a user lacks a member, which is for a driver's own tests.

A case that names `extras` runs only when the fixture supplies each of them. `missingExtras` returns the ones a fixture lacks, and the skip names the first, as in "Needs releaseMergesUnlinked in the fixture".

### The fixture

The cases need to do a few things that the interface deliberately leaves out. You supply them in a fixture, written against your driver's own storage or against a test double of the system behind it.

| Member | What it must do |
|--------|-----------------|
| `driver` | The driver under test |
| `servers` | The identifiers of two servers in one pipeline. `first` is the first server, and `second` receives releases from it |
| `reset()` | Leaves the driver with no drafts, changes, releases or sessions. Every case calls it before doing anything else |
| `signIn(user)` | Signs in one of two different users, `'one'` or `'two'`, and returns the session. It completes the sign-in however the driver's method requires |
| `password(user)` | Returns the user name and password of a user. Supply it only when the driver signs in with a password |
| `draftArrives(arrival)` | Makes a draft appear for the first server as though it had been prepared outside Filby UI. Returns the draft's identifier. Only cases that need `READ_DRAFTS` call it |
| `changeArrives(arrival)` | Makes a change appear on the first server as though it had been added outside Filby UI, without being a draft first. Returns the change's identifier |
| `releaseMergesUnlinked(release)` | Merges a proposed release to the second server outside the driver, so that the driver then reports it as `unlinked`. It does whatever the system requires first, such as approving the release. Supply it only when the driver reports unlinked releases |

An arrival names its `author`, which is `'one'` or `'two'`, and gives the `title`, `comment`, `migrations` and `changeTypes` that the driver must then report. `migrations` is a list of namespaces, levels and names, and can be empty. An arrival also gives a `packageVersion`, which `getPackageVersion` must then return for the change. Arrivals must be listed in the order they were made, so a later arrival is newer than an earlier one.

### With node:test

The `@filby/driver-interface/node-test` entry point registers every case with `node:test`. It skips the cases that do not apply to the driver's capabilities, the cases whose needs are not met, and the cases that call a member the fixture lacks. Each appears in the output as skipped, with the reason.

```js
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from './fixture.js';

registerCases(createFixture());
```

Run the file with `node --test`. Pass a second argument to `registerCases` to name the suite, which helps when one file runs the cases against a driver in several configurations.

### With another test runner

Import the cases from the main entry point and register each one yourself. `casesFor` returns the cases that apply to a set of capabilities. `missingExtras` returns the optional members of the fixture that a case calls and the fixture lacks. `unmetNeeds` resets the fixture, asks the driver for the access of both users, and returns the needs of a case that are not met.

```js
import { casesFor, missingExtras, unmetNeeds } from '@filby/driver-interface';
import { test } from 'vitest';
import { createFixture } from './fixture.js';

const fixture = createFixture();
const capabilities = await fixture.driver.capabilities();

for (const each of casesFor(capabilities)) {
  test(each.name, async (context) => {
    const [missing] = missingExtras(each, fixture);
    if (missing) return context.skip(`Needs ${missing} in the fixture`);
    const [unmet] = await unmetNeeds(each, fixture);
    if (unmet) return context.skip(`Needs ${unmet.access} on the ${unmet.server} server`);
    await each.run(fixture);
  });
}
```

The cases share the fixture and reset it as they start, so run them one at a time.

## Versions

The package exports its own version as `interfaceVersion`. A driver states the version it was built against by giving that value as its own `interfaceVersion`.

```js
import { interfaceVersion } from '@filby/driver-interface';

export function createFilbyDriver({ options, servers }) {
  return { interfaceVersion, ...operations(options, servers) };
}
```

Filby UI compares the driver's `interfaceVersion` with the version of the package it was built against, and refuses to load a driver that is not compatible. The package exports the comparison as `isCompatible`, so a driver's own tests can use the same rule.

```js
import { isCompatible } from '@filby/driver-interface';

isCompatible('1.4.0', '1.2.3'); // true
isCompatible('1.4.0', '2.0.0'); // false
isCompatible('0.1.3', '0.2.0'); // false
```

Two versions are compatible when one satisfies the caret range of the other, as semantic versioning defines it.

| Versions | Compatible when |
|----------|-----------------|
| 1.0.0 and later | They have the same major version |
| 0.1.0 to 0.x | They have the same minor version |
| Earlier than 0.1.0 | They are the same version |

From 1.0.0, a new behaviour that every driver must have is a new major version, and a driver must be updated to support it. An addition that a driver chooses to support through a capability is a minor version, so a driver that passes the cases of one minor version stays complete under the next.

## License

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/driver-interface/LICENSE.txt).
