# Filby in-memory driver reference

[Back to the guide](https://github.com/acuminous/filby/blob/main/in-memory-driver/README.md)

## Contents

- [Options](#options)
  - [Users](#users)
  - [Servers](#servers)
  - [Access](#access)
- [Changes](#changes)
- [Drafts](#drafts)
- [Releases](#releases)
- [Controlling the driver](#controlling-the-driver)

## Options

| Key | Required | Meaning |
|-----|----------|---------|
| name | No | What Filby UI calls the system that users sign in to, in text such as "Sign in to In-Memory Stub". The default is In-Memory Stub |
| users | Yes | The users who can sign in |
| access | No | What each user, and a visitor who has not signed in, may do on each server. Without it nobody can read or do anything |
| seed | No | The drafts, changes and releases that exist when the driver is created, as [the seed](https://github.com/acuminous/filby/blob/main/in-memory-driver/README.md#the-seed) describes. Without it the driver starts with none |

### Users

A user signs in with a user name and a password. The driver compares the password with the one in its options, which is held as plain text, so choose passwords that are used nowhere else.

| Key | Meaning |
|-----|---------|
| userName | What the user types to sign in. The driver also reports it as the user's identifier, and the seed and the access rules refer to the user by it |
| name | The name that Filby UI shows, for example as the author of a change |
| password | The password the user types to sign in |

### Servers

The driver's servers are the servers in Filby UI's configuration whose `source` names the driver. A server with no `upstream` is the first server of a pipeline, where drafts are proposed, approved and merged. A server with an `upstream` receives releases from the server of its own name in that environment. The servers can form more than one pipeline.

The options and the seed refer to a server by its identifier, which is the one in the server's addresses in Filby UI. Filby UI makes it from the server's name and environment in lower case, with a hyphen for each run of characters other than letters and digits. Park DB with the environment Staging is `park-db-staging`, and a server named Pricing (EU) with no environment is `pricing-eu`.

Filby UI shows the name of each server's branch on its Releases page. Give a server's `source` a `branch` to name it, as in `{ "driver": "@filby/in-memory-driver", "branch": "main" }`. Without one, the branch has the server's identifier as its name.

### Access

`access.users` gives the access of each user on each server, by user name and then by the server's identifier. `access.nobody` gives the access of a visitor who has not signed in, by the server's identifier. A user or a server that is left out has no access.

| Member | Allows | Can be given on |
|--------|--------|-----------------|
| READ_CHANGES | Reading a server's changes, its releases and where a migration came from | Any server |
| READ_DRAFTS | Reading the drafts for a server | A server with no upstream |
| PROPOSE_DRAFT | Proposing a draft | A server with no upstream |
| APPROVE_DRAFT | Approving a draft that someone else authored | A server with no upstream |
| MERGE_DRAFT | Merging an approved draft | A server with no upstream |
| WITHDRAW_DRAFT | Withdrawing a proposed or an approved draft | A server with no upstream |
| PROPOSE_RELEASE | Proposing a release | A server with an upstream |
| APPROVE_RELEASE | Approving a release that someone else proposed | A server with an upstream |
| MERGE_RELEASE | Merging an approved release | A server with an upstream |
| WITHDRAW_RELEASE | Withdrawing a proposed or an approved release | A server with an upstream |

A visitor can be given the two reading members only. A signed-in user has whatever a visitor has on the server as well as their own, which is why Cy can read the changes on both servers in the example above.

The driver reports this access to Filby UI and holds every request to it. A request from a visitor for something a visitor cannot read is refused with `NOT_SIGNED_IN`, as is any attempt to propose, approve, merge or withdraw without signing in. A request from a signed-in user who lacks the member it needs is refused with `NOT_PERMITTED`.

## Changes

The identifier of each change, draft and release is yours to choose. A change and a draft cannot share one, because a merged draft becomes a change with the same identifier. Users are named by user name and servers by identifier. Dates and times are ISO 8601 strings.

A change and a draft describe themselves with the same keys.

| Key | Required | Meaning |
|-----|----------|---------|
| id | Yes | The identifier of the change or draft |
| title | Yes | The title of its row on the Releases page |
| comment | Yes | The text beneath the title. It can be empty |
| author | Yes | The user who authored it |
| migrations | Yes | The migrations it adds, which can be an empty list |
| changeTypes | Yes | What it alters, as a list. MIGRATIONS is there when migrations is not empty, and only then. CODE is there when it alters any other file, such as application code. The list can be empty |
| packageVersion | Yes | The version in the application's package.json as the change left it, such as 1.5.0. For a draft, it is the version its change has once the draft is merged |
| link | No | An absolute URL that the title links to |

Filby UI shows a change's package version beside it, and compares it with the version a server is running to say whether the change's code is deployed. Every change and draft needs a packageVersion, and a seed that leaves one out is refused.

A migration has a namespace, a level and a name, and can have a link. Filby UI matches a migration to the ones a server has applied by its namespace and level together, so give the values that the server reports. The level is the number at the start of the file name, and the namespace is default unless the migrations directory names another. No two changes can add the same migration.


List changes oldest first. A change has these keys as well as the ones above.

| Key | Required | Meaning |
|-----|----------|---------|
| approver | No | The user who approved it before it reached the first server. It cannot be the author |
| since | Yes | The servers that have the change, by identifier, each with the date and time the change reached it |
| releasedBy | For a change on a server with an upstream | The users who proposed and approved the release that carried the change to each such server, by the server's identifier. The approver cannot be the proposer. Each entry can also have proposedAt, approvedAt and merger |

A change that is on a server must also be on that server's upstream. A change that is on the upstream and not on the server is available to the server, and can be proposed in a release. In the seed above, Parks is available to Production.

A change reaches a server with an upstream only in a release, so `releasedBy` must have an entry for every such server in `since`, and for no other. The date in `since` is the time the release was merged. The release was approved at that time too, and proposed when it was approved, unless the entry gives `approvedAt` and `proposedAt`. The approver merged it, unless the entry names another user as `merger`. In the seed above, Ben proposed the release that carried Initial VAT rates to Production and Ada approved it.

The driver reports these users wherever the interface asks who released a change. A change that a server has names the release to that server, as does the answer to where one of its migrations came from. A change that is available to a server names the release that carried it to the upstream. In a pipeline of three servers, a change that is on the second and available to the third therefore names who released it to the second. Parks names no release as an available change, because Staging is a first server and receives changes from drafts.

## Drafts

List drafts oldest first. A draft has these keys as well as the ones it shares with a change.

| Key | Required | Meaning |
|-----|----------|---------|
| server | Yes | The identifier of the server the draft is for, which must have no upstream |
| preparedAt | Yes | When the draft was prepared |
| proposer | No | The user who proposed it. Give it with proposedAt to seed a draft that is waiting for approval |
| proposedAt | No | When it was proposed |
| approver | No | The user who approved it, who cannot be its author. Give it with approvedAt, on a draft that has a proposer, to seed a draft that is approved and waiting to be merged |
| approvedAt | No | When it was approved, which cannot be before it was proposed |

## Releases

A release in the seed is one that has been proposed and is waiting to be approved or merged, or one that was squashed. A server can have one that is waiting. It carries the change named by `upTo` and every available change before it.

| Key | Required | Meaning |
|-----|----------|---------|
| id | Yes | The identifier of the release |
| server | Yes | The identifier of the server that would receive the release, which must have an upstream |
| upTo | Yes | The identifier of a change that is available to the server |
| proposer | Yes | The user who proposed it, who cannot approve it |
| proposedAt | Yes | When it was proposed |
| approvals | No | The approvals it has been given, oldest first, each with its approver and approvedAt. A release with at least one is approved and waiting to be merged. Each user can approve once |
| squashed | No | Who merged the release without a merge commit, and when, as a merger and a mergedAt. The release is then merged and [unlinked](https://github.com/acuminous/filby/blob/main/in-memory-driver/README.md#what-happens-when-users-act), and the changes up to upTo are still available to the server |
| name | No | What Filby UI calls the release, such as #12 |
| link | No | An absolute URL for the release |

Adding this to the [example seed](https://github.com/acuminous/filby/blob/main/in-memory-driver/README.md#the-seed) proposes Parks to Production, for Ben to approve. With `"approvals": [{ "approver": "ben", "approvedAt": "2026-12-02T10:00:00Z" }]` the release would be waiting to be merged. With `"squashed": { "merger": "ada", "mergedAt": "2026-12-02T11:00:00Z" }` as well, it would be merged and unlinked.

```json
{
  "releases": [
    { "id": "parks-to-production", "server": "park-db-production", "upTo": "parks", "proposer": "ada", "proposedAt": "2026-12-02T09:00:00Z" }
  ]
}
```

## Controlling the driver

A test or a demonstration sometimes needs the driver to change while Filby UI is using it, as a repository does when someone merges a pull request. `createControlledDriver` takes the same arguments as `createDriver`, and returns the driver with a controller. Give the driver to Filby UI and keep the controller. Filby UI reads whatever the controller has changed on its next request. The controller is for tests and demonstrations, and the [sandbox](https://github.com/acuminous/filby/tree/main/sandbox) is built on it.

Filby UI asks a driver about a server by the server's identifier, so the configuration names each server by its identifier, as the options do. This example makes a change arrive on Staging, then releases it to Production. Ada proposes the release, Ben approves it and Ada merges it.

```js
import { createControlledDriver } from '@filby/in-memory-driver';
import { createUi } from '@filby/ui';

const configuration = { users, access, servers: [{ name: 'staging' }, { name: 'production', upstream: 'staging' }] };
const { driver, controller } = createControlledDriver(configuration, seed);
const ui = createUi({ servers, drivers: { '@filby/in-memory-driver': driver } });

const id = controller.changeArrives('staging', {
  author: 'ada',
  title: 'Pitch prices',
  comment: 'Prices for touring pitches in 2027',
  migrations: [{ namespace: 'default', level: 4, name: '0004.pitch-prices.yaml' }],
  changeTypes: ['MIGRATIONS'],
  packageVersion: '1.5.1',
});

const proposed = await controller.as('ada').proposeRelease('production', id);
if (proposed.ok) {
  await controller.as('ben').approveRelease('production', proposed.value.id);
  await controller.as('ada').mergeRelease('production', proposed.value.id);
}
```

| Member | What it does |
|--------|--------------|
| changeArrives(server, arrival) | Adds a change to the branch of a server with no upstream, as its newest change, and returns the identifier it was given, such as change-1. The change is then available to any server that has this one as its upstream |
| draftArrives(server, arrival) | Adds a draft for a server with no upstream and returns its identifier, such as draft-1 |
| as(userName) | Returns proposeDraft, approveDraft, mergeDraft, withdrawDraft, proposeRelease, approveRelease, mergeRelease, withdrawRelease and squashRelease, which act as that user |
| fail(operation, message) | Makes one operation of the driver throw an error each time it is called. The message is optional |
| slow(operation, milliseconds) | Makes one operation wait that long before it answers |
| restore(operation) | Removes the fault from one operation, or from every operation when none is named. A request that is waiting on a slow operation is answered at once |
| reset() | Returns the driver to its seed, ends every session and removes every fault |
| state() | Returns a copy of what the driver holds. Each change and draft has its packageVersion, where it has one |
| operations | The names of the operations that can be made to fail or to answer slowly, which are all the operations of the driver interface |

An arrival has the `author`, `title`, `comment`, `migrations`, `changeTypes` and optional `link` that a change in [the seed](https://github.com/acuminous/filby/blob/main/in-memory-driver/README.md#the-seed) has. It must have a `packageVersion`. It is dated by the driver's clock. An arrival that is not valid throws an error, as does one for a server that has an upstream, because a change reaches such a server only in a release.

Each action from `as` takes the server, then the identifier of the draft, of the change to release up to, or of the release. It returns what the driver's operation returns, which can be a refusal. The user is held to the access that the configuration gives, and to the rule that an author cannot approve. Nobody has to be signed in, and the sessions of signed-in users are left alone.

`squashRelease` is the one action that is not an operation of the driver. It merges an open release without a merge commit, as that user, whether or not the release is approved and whatever access the user has. It returns the release, or a refusal when the release does not exist or is not open.

A fault stays until it is restored, and replaces any earlier fault on the same operation. It affects the driver that Filby UI holds, and not the controller, so `as` still works while an operation is failing. Filby UI answers a request with HTTP 502 when the driver throws.

`state()` returns `servers` and `faults`. Each server has its `name`, its `branch`, its `upstream` where it has one, and its `changes`, `available` changes, `drafts` and `releases`, each newest first and in the shape the driver interface gives them. `faults` holds the fault on each operation that has one, by the operation's name.
