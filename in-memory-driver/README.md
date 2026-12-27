# Filby in-memory driver

Try the Releases page of Filby UI, or test against it, without an account on a source control service. Filby UI reads a team's changes through a driver, and proposes, approves, merges and withdraws them through it. This driver holds the users, drafts, changes and releases in memory, so a page can show them and a user can act on them with nothing else running.

You describe the users in the driver's options, with the drafts and changes that exist at the start in a seed. The servers are the ones Filby UI is configured with. Two people can then sign in. One can propose a release, the other can approve it, and either can then merge it. The driver is written for the holiday park example and for tests. It forgets everything when the process stops, so it is not a place to keep a team's changes.

## Contents

- [Prerequisites](#prerequisites)
- [Using the driver with Filby UI](#using-the-driver-with-filby-ui)
- [Options](#options)
  - [Users](#users)
  - [Servers](#servers)
  - [Access](#access)
- [The seed](#the-seed)
  - [Changes](#changes)
  - [Drafts](#drafts)
  - [Releases](#releases)
- [What happens when users act](#what-happens-when-users-act)
- [Resetting](#resetting)
- [What the driver does not do](#what-the-driver-does-not-do)
- [Using the driver in tests](#using-the-driver-in-tests)
- [Controlling the driver](#controlling-the-driver)
- [License](#license)

## Prerequisites

- Node.js 22.15 or later
- A checkout of the [Filby repository](https://github.com/acuminous/filby). The package is a workspace of that repository and is not published to npm

## Using the driver with Filby UI

Build the package once from the root of the repository.

```bash
npm install
npm run build --workspace in-memory-driver
```

Filby UI loads a driver that a server's `source` names in its configuration file, and reads the driver's options from the file's `drivers` key. This `filby-ui.json` has a pipeline of two servers. Changes enter at Staging and are released from there to Production. Rose and Donna can do everything, Sarah can read and cannot act, and a visitor who has not signed in can read the changes and not the drafts.

```json
{
  "servers": [
    { "name": "Park DB", "environment": "Staging", "url": "http://localhost:3000", "source": { "driver": "@filby/in-memory-driver" } },
    { "name": "Park DB", "environment": "Production", "url": "http://localhost:3001", "source": { "driver": "@filby/in-memory-driver" }, "upstream": "Staging" }
  ],
  "drivers": {
    "@filby/in-memory-driver": {
      "name": "In-Memory Stub",
      "users": [
        { "userName": "rose", "name": "Rose Tyler", "password": "rose" },
        { "userName": "donna", "name": "Donna Noble", "password": "donna" },
        { "userName": "sarah", "name": "Sarah Jane Smith", "password": "sarah" }
      ],
      "access": {
        "nobody": {
          "park-db-staging": ["READ_CHANGES"],
          "park-db-production": ["READ_CHANGES"]
        },
        "users": {
          "rose": {
            "park-db-staging": ["READ_DRAFTS", "PROPOSE_DRAFT", "APPROVE_DRAFT", "MERGE_DRAFT", "WITHDRAW_DRAFT"],
            "park-db-production": ["PROPOSE_RELEASE", "APPROVE_RELEASE", "MERGE_RELEASE", "WITHDRAW_RELEASE"]
          },
          "donna": {
            "park-db-staging": ["READ_DRAFTS", "PROPOSE_DRAFT", "APPROVE_DRAFT", "MERGE_DRAFT", "WITHDRAW_DRAFT"],
            "park-db-production": ["PROPOSE_RELEASE", "APPROVE_RELEASE", "MERGE_RELEASE", "WITHDRAW_RELEASE"]
          },
          "sarah": {
            "park-db-staging": ["READ_DRAFTS"]
          }
        }
      }
    }
  }
}
```

Start Filby UI with the file from the root of the repository, where the package is installed as a workspace. The [Filby UI README](https://github.com/acuminous/filby/tree/main/ui#drivers) describes `source`, `release` and `drivers`.

```bash
npm run build --workspace ui
node ui/bin/filby-ui.js --config filby-ui.json
```

The package exports the factory that Filby UI calls as `createFilbyDriver`. An application that mounts Filby UI itself passes the factory and the options to `createUi`.

```js
import { createFilbyDriver } from '@filby/in-memory-driver';
import { createUi } from '@filby/ui';

const ui = createUi({ servers, drivers: { '@filby/in-memory-driver': { factory: createFilbyDriver, options } } });
```

The driver checks its options and the seed as Filby UI starts, and stops it with an error that names the first thing it finds wrong, such as a change whose author is not a user. Each time a driver is created it logs one warning to say that it keeps everything in memory.

## Options

| Key | Required | Meaning |
|-----|----------|---------|
| `name` | No | What Filby UI calls the system that users sign in to, in text such as "Sign in to In-Memory Stub". The default is `In-Memory Stub` |
| `users` | Yes | The users who can sign in |
| `access` | No | What each user, and a visitor who has not signed in, may do on each server. Without it nobody can read or do anything |
| `seed` | No | The drafts, changes and releases that exist when the driver is created, as [the seed](#the-seed) describes. Without it the driver starts with none |

### Users

A user signs in with a user name and a password. The driver compares the password with the one in its options, which is held as plain text, so choose passwords that are used nowhere else.

| Key | Meaning |
|-----|---------|
| `userName` | What the user types to sign in. The driver also reports it as the user's identifier, and the seed and the access rules refer to the user by it |
| `name` | The name that Filby UI shows, for example as the author of a change |
| `password` | The password the user types to sign in |

### Servers

The driver's servers are the servers in Filby UI's configuration whose `source` names the driver. A server with no `upstream` is the first server of a pipeline, where drafts are proposed, approved and merged. A server with an `upstream` receives releases from the server of its own name in that environment. The servers can form more than one pipeline.

The options and the seed refer to a server by its identifier, which is the one in the server's addresses in Filby UI. Filby UI makes it from the server's name and environment in lower case, with a hyphen for each run of characters other than letters and digits. Park DB with the environment Staging is `park-db-staging`, and a server named Pricing (EU) with no environment is `pricing-eu`.

Filby UI shows the name of each server's branch on its Releases page. Give a server's `source` a `branch` to name it, as in `{ "driver": "@filby/in-memory-driver", "branch": "main" }`. Without one, the branch has the server's identifier as its name.

### Access

`access.users` gives the access of each user on each server, by user name and then by the server's identifier. `access.nobody` gives the access of a visitor who has not signed in, by the server's identifier. A user or a server that is left out has no access.

| Member | Allows | Can be given on |
|--------|--------|-----------------|
| `READ_CHANGES` | Reading a server's changes, its releases and where a migration came from | Any server |
| `READ_DRAFTS` | Reading the drafts for a server | A server with no upstream |
| `PROPOSE_DRAFT` | Proposing a draft | A server with no upstream |
| `APPROVE_DRAFT` | Approving a draft that someone else authored | A server with no upstream |
| `MERGE_DRAFT` | Merging an approved draft | A server with no upstream |
| `WITHDRAW_DRAFT` | Withdrawing a proposed or an approved draft | A server with no upstream |
| `PROPOSE_RELEASE` | Proposing a release | A server with an upstream |
| `APPROVE_RELEASE` | Approving a release that someone else proposed | A server with an upstream |
| `MERGE_RELEASE` | Merging an approved release | A server with an upstream |
| `WITHDRAW_RELEASE` | Withdrawing a proposed or an approved release | A server with an upstream |

A visitor can be given the two reading members only. A signed-in user has whatever a visitor has on the server as well as their own, which is why Sarah can read the changes on both servers in the example above.

The driver reports this access to Filby UI and holds every request to it. A request from a visitor for something a visitor cannot read is refused with `NOT_SIGNED_IN`, as is any attempt to propose, approve, merge or withdraw without signing in. A request from a signed-in user who lacks the member it needs is refused with `NOT_PERMITTED`.

## The seed

The seed is the `seed` key of the options. It holds what exists when the driver is created: the changes on each server, the drafts for a first server, and any release that is waiting to be approved or merged. This seed suits the options above. One change has reached both servers, a second is on Staging and available to Production, and one draft is waiting to be proposed.

```json
{
  "changes": [
    {
      "id": "vat-rates",
      "title": "Initial VAT rates",
      "comment": "The standard and reduced rates since 2011",
      "author": "rose",
      "approver": "donna",
      "migrations": [{ "namespace": "default", "level": 1, "name": "0001.initial-vat-rates.yaml" }],
      "changeTypes": ["MIGRATIONS"],
      "packageVersion": "1.4.0",
      "since": {
        "park-db-staging": "2026-11-02T10:15:00Z",
        "park-db-production": "2026-11-04T09:00:00Z"
      },
      "releasedBy": {
        "park-db-production": { "proposer": "donna", "approver": "rose" }
      }
    },
    {
      "id": "parks",
      "title": "Parks",
      "comment": "The parks that open in 2027",
      "author": "donna",
      "approver": "rose",
      "migrations": [{ "namespace": "default", "level": 2, "name": "0002.parks.yaml" }],
      "changeTypes": ["MIGRATIONS", "CODE"],
      "packageVersion": "1.5.0",
      "since": {
        "park-db-staging": "2026-12-01T14:30:00Z"
      }
    }
  ],
  "drafts": [
    {
      "id": "park-opening-dates",
      "server": "park-db-staging",
      "title": "Park opening dates",
      "comment": "Opening and closing dates for the 2027 season",
      "author": "rose",
      "migrations": [{ "namespace": "default", "level": 3, "name": "0003.park-opening-dates.yaml" }],
      "changeTypes": ["MIGRATIONS"],
      "packageVersion": "1.5.1",
      "preparedAt": "2026-12-10T11:00:00Z"
    }
  ]
}
```

The identifier of each change, draft and release is yours to choose. A change and a draft cannot share one, because a merged draft becomes a change with the same identifier. Users are named by user name and servers by identifier. Dates and times are ISO 8601 strings.

A change and a draft describe themselves with the same keys.

| Key | Required | Meaning |
|-----|----------|---------|
| `id` | Yes | The identifier of the change or draft |
| `title` | Yes | The title of its row on the Releases page |
| `comment` | Yes | The text beneath the title. It can be empty |
| `author` | Yes | The user who authored it |
| `migrations` | Yes | The migrations it adds, which can be an empty list |
| `changeTypes` | Yes | What it alters, as a list. `MIGRATIONS` is there when `migrations` is not empty, and only then. `CODE` is there when it alters any other file, such as application code. The list can be empty |
| `packageVersion` | Yes | The version in the application's `package.json` as the change left it, such as `1.5.0`. For a draft, it is the version its change has once the draft is merged |
| `link` | No | An absolute URL that the title links to |

Filby UI shows a change's package version beside it, and compares it with the version a server is running to say whether the change's code is deployed. Every change and draft needs a `packageVersion`, and a seed that leaves one out is refused.

A migration has a `namespace`, a `level` and a `name`, and can have a `link`. Filby UI matches a migration to the ones a server has applied by its namespace and level together, so give the values that the server reports. The level is the number at the start of the file name, and the namespace is `default` unless the migrations directory names another. No two changes can add the same migration.

### Changes

List changes oldest first. A change has these keys as well as the ones above.

| Key | Required | Meaning |
|-----|----------|---------|
| `approver` | No | The user who approved it before it reached the first server. It cannot be the author |
| `since` | Yes | The servers that have the change, by identifier, each with the date and time the change reached it |
| `releasedBy` | For a change on a server with an upstream | The users who proposed and approved the release that carried the change to each such server, by the server's identifier. The approver cannot be the proposer. Each entry can also have `proposedAt`, `approvedAt` and `merger` |

A change that is on a server must also be on that server's upstream. A change that is on the upstream and not on the server is available to the server, and can be proposed in a release. In the seed above, Parks is available to Production.

A change reaches a server with an upstream only in a release, so `releasedBy` must have an entry for every such server in `since`, and for no other. The date in `since` is the time the release was merged. The release was approved at that time too, and proposed when it was approved, unless the entry gives `approvedAt` and `proposedAt`. The approver merged it, unless the entry names another user as `merger`. In the seed above, Donna proposed the release that carried Initial VAT rates to Production and Rose approved it.

The driver reports these users wherever the interface asks who released a change. A change that a server has names the release to that server, as does the answer to where one of its migrations came from. A change that is available to a server names the release that carried it to the upstream. In a pipeline of three servers, a change that is on the second and available to the third therefore names who released it to the second. Parks names no release as an available change, because Staging is a first server and receives changes from drafts.

### Drafts

List drafts oldest first. A draft has these keys as well as the ones it shares with a change.

| Key | Required | Meaning |
|-----|----------|---------|
| `server` | Yes | The identifier of the server the draft is for, which must have no upstream |
| `preparedAt` | Yes | When the draft was prepared |
| `proposer` | No | The user who proposed it. Give it with `proposedAt` to seed a draft that is waiting for approval |
| `proposedAt` | No | When it was proposed |
| `approver` | No | The user who approved it, who cannot be its author. Give it with `approvedAt`, on a draft that has a proposer, to seed a draft that is approved and waiting to be merged |
| `approvedAt` | No | When it was approved, which cannot be before it was proposed |

### Releases

A release in the seed is one that has been proposed and is waiting to be approved or merged, or one that was squashed. A server can have one that is waiting. It carries the change named by `upTo` and every available change before it.

| Key | Required | Meaning |
|-----|----------|---------|
| `id` | Yes | The identifier of the release |
| `server` | Yes | The identifier of the server that would receive the release, which must have an upstream |
| `upTo` | Yes | The identifier of a change that is available to the server |
| `proposer` | Yes | The user who proposed it, who cannot approve it |
| `proposedAt` | Yes | When it was proposed |
| `approvals` | No | The approvals it has been given, oldest first, each with its `approver` and `approvedAt`. A release with at least one is approved and waiting to be merged. Each user can approve once |
| `squashed` | No | Who merged the release without a merge commit, and when, as a `merger` and a `mergedAt`. The release is then merged and [unlinked](#what-happens-when-users-act), and the changes up to `upTo` are still available to the server |
| `name` | No | What Filby UI calls the release, such as `#12` |
| `link` | No | An absolute URL for the release |

Adding this to the seed above proposes Parks to Production, for Donna to approve. With `"approvals": [{ "approver": "donna", "approvedAt": "2026-12-02T10:00:00Z" }]` the release would be waiting to be merged. With `"squashed": { "merger": "rose", "mergedAt": "2026-12-02T11:00:00Z" }` as well, it would be merged and unlinked.

```json
{
  "releases": [
    { "id": "parks-to-production", "server": "park-db-production", "upTo": "parks", "proposer": "rose", "proposedAt": "2026-12-02T09:00:00Z" }
  ]
}
```

## What happens when users act

Each action changes what the driver holds, and the next request sees the result.

| Action | Result |
|--------|--------|
| Proposing a draft | The draft is proposed, and records who proposed it and when |
| Approving a proposed draft | The draft is approved, and records who approved it and when. It is not yet a change |
| Merging an approved draft | The draft becomes a change on its server, with the same identifier, its approver and the time of the merge as the date it reached the server. It is then available to any server that has this one as its upstream |
| Withdrawing a proposed or an approved draft | The draft returns to a draft and stays open. It loses its proposer and its approver |
| Proposing a release | A release is opened that carries the chosen change and every available change before it. It is given an identifier such as `release-1` and the name `#1` |
| Approving a release | The release records the approval and is approved. Its changes are not yet on the server. Another user can add an approval to a release that is already approved |
| Merging an approved release | The changes the release carries are on the server, dated when the release was merged. Each names who proposed the release, each approval and who merged it, and keeps its author and the approver of its draft. A server that has this one as its upstream is offered the changes with the same names |
| Withdrawing a proposed or an approved release | The release is closed, and its changes stay available |

On GitHub, someone can merge a release on the pull request's own page with a squash or a rebase, which Filby UI never does. The server's branch then holds copies of the changes with no link back to them, so they still look as though they have not arrived. The driver models this for a release that a [controller](#controlling-the-driver) squashes, or that the seed gives as `squashed`. The release is merged and names its merger, and it is `unlinked`. It lists no changes, none of its changes is on the server, and all of them stay available. A later release carries them with any newer ones. When that release is merged, the changes are on the server and name the later release, and the squashed release is no longer unlinked. It stays unlinked while the server lacks the newest change it carried.

The driver follows the rules of GitHub. The author of a draft cannot approve it, whoever proposed it, and the user who proposes a release cannot approve it. Either may merge it once someone else has approved it, given the access. A user can approve a release once. The driver reports all of this through the `mayApprove` and `mayMerge` hints, so Filby UI offers each user only what they may do, and it refuses an author or a proposer who tries to approve with `NOT_PERMITTED`. It reports an approved draft or release as waiting for each user who has the access to merge it, so Filby UI marks the server in that user's menu. A server has one open release at a time, so a second proposal is refused until the first is merged or withdrawn.

## Resetting

The driver loads its seed when it is created and never writes anything back. Restarting Filby UI, or creating a driver again, returns to the seed. Every session ends at the same time, so users sign in again. A [controller](#controlling-the-driver) can do the same without a restart.

## What the driver does not do

The driver does not deploy anything. Merging a release records that its changes are on the server's branch, which is where the work of any driver ends. No migration is applied to a database as a result, and the driver does not know which migrations a server has applied.

Filby UI learns which migrations a server has applied, and which version it is running, by asking the server itself. A change that a user merges through this driver is therefore never reported as applied, however long the page is left open. To show a change that a server has applied, seed one whose migrations the server already has, with the same namespaces and levels.

A user cannot prepare a new draft through the driver. The drafts are the ones in the seed, and any that a [controller](#controlling-the-driver) makes arrive.

## Using the driver in tests

A test that needs a driver without Filby UI calls `createDriver`, which takes a configuration, a seed and a third argument for the two things a test usually wants to control. The seed is optional.

The configuration holds the same `name`, `users` and `access` as the options, and lists the servers itself, because Filby UI is not there to supply them. Each server has a `name`, which is the identifier that requests, access and the seed give for it, and an optional `upstream`, which names the server it receives releases from. An upstream must be listed before the servers that name it. A server can also have a `branch`, which names its branch.

| Option | Default | Meaning |
|--------|---------|---------|
| `warn` | `console.warn` | A function that is given the warning when the driver is created. Pass one that does nothing to keep test output quiet |
| `now` | The current time | A function that returns a `Date`. The driver calls it to date a proposal, an approval or a merge |

```js
import { createDriver } from '@filby/in-memory-driver';

const configuration = { users, access, servers: [{ name: 'staging' }, { name: 'production', upstream: 'staging' }] };

const driver = createDriver(configuration, seed, {
  warn: () => {},
  now: () => new Date('2027-01-01T00:00:00Z'),
});
```

The package also supplies the fixture that the compliance cases of the driver interface need. `createFixture` takes a configuration, the user names that play the two users of the cases, and the first server and a server that receives releases from it. It takes the same options as `createDriver`.

```js
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from '@filby/in-memory-driver/fixture';

const fixture = createFixture(configuration, {
  users: { one: 'rose', two: 'donna' },
  servers: { first: 'staging', second: 'production' },
});

registerCases(fixture);
```

A fixture starts with no seed. Its `draftArrives` and `changeArrives` add a draft or a change for the first server while the driver is in use, and its `reset` empties the driver. Its `releaseMergesUnlinked` squashes an open release as the user who proposed it, so the cases for an unlinked release run.

## Controlling the driver

A test or a demonstration sometimes needs the driver to change while Filby UI is using it, as a repository does when someone merges a pull request. `createControlledDriver` takes the same arguments as `createDriver`, and returns the driver with a controller. Give the driver to Filby UI and keep the controller. Filby UI reads whatever the controller has changed on its next request. The controller is for tests and demonstrations, and the [sandbox](https://github.com/acuminous/filby/tree/main/sandbox) is built on it.

Filby UI asks a driver about a server by the server's identifier, so the configuration names each server by its identifier, as the options do. This example makes a change arrive on Staging, then releases it to Production. Rose proposes the release, Donna approves it and Rose merges it.

```js
import { createControlledDriver } from '@filby/in-memory-driver';
import { createUi } from '@filby/ui';

const configuration = { users, access, servers: [{ name: 'staging' }, { name: 'production', upstream: 'staging' }] };
const { driver, controller } = createControlledDriver(configuration, seed);
const ui = createUi({ servers, drivers: { '@filby/in-memory-driver': driver } });

const id = controller.changeArrives('staging', {
  author: 'rose',
  title: 'Pitch prices',
  comment: 'Prices for touring pitches in 2027',
  migrations: [{ namespace: 'default', level: 4, name: '0004.pitch-prices.yaml' }],
  changeTypes: ['MIGRATIONS'],
  packageVersion: '1.5.1',
});

const proposed = await controller.as('rose').proposeRelease('production', id);
if (proposed.ok) {
  await controller.as('donna').approveRelease('production', proposed.value.id);
  await controller.as('rose').mergeRelease('production', proposed.value.id);
}
```

| Member | What it does |
|--------|--------------|
| `changeArrives(server, arrival)` | Adds a change to the branch of a server with no upstream, as its newest change, and returns the identifier it was given, such as `change-1`. The change is then available to any server that has this one as its upstream |
| `draftArrives(server, arrival)` | Adds a draft for a server with no upstream and returns its identifier, such as `draft-1` |
| `as(userName)` | Returns `proposeDraft`, `approveDraft`, `mergeDraft`, `withdrawDraft`, `proposeRelease`, `approveRelease`, `mergeRelease`, `withdrawRelease` and `squashRelease`, which act as that user |
| `fail(operation, message)` | Makes one operation of the driver throw an error each time it is called. The message is optional |
| `slow(operation, milliseconds)` | Makes one operation wait that long before it answers |
| `restore(operation)` | Removes the fault from one operation, or from every operation when none is named. A request that is waiting on a slow operation is answered at once |
| `reset()` | Returns the driver to its seed, ends every session and removes every fault |
| `state()` | Returns a copy of what the driver holds. Each change and draft has its `packageVersion`, where it has one |
| `operations` | The names of the operations that can be made to fail or to answer slowly, which are all the operations of the driver interface |

An arrival has the `author`, `title`, `comment`, `migrations`, `changeTypes` and optional `link` that a change in [the seed](#the-seed) has. It must have a `packageVersion`. It is dated by the driver's clock. An arrival that is not valid throws an error, as does one for a server that has an upstream, because a change reaches such a server only in a release.

Each action from `as` takes the server, then the identifier of the draft, of the change to release up to, or of the release. It returns what the driver's operation returns, which can be a refusal. The user is held to the access that the configuration gives, and to the rule that an author cannot approve. Nobody has to be signed in, and the sessions of signed-in users are left alone.

`squashRelease` is the one action that is not an operation of the driver. It merges an open release without a merge commit, as that user, whether or not the release is approved and whatever access the user has. It returns the release, or a refusal when the release does not exist or is not open.

A fault stays until it is restored, and replaces any earlier fault on the same operation. It affects the driver that Filby UI holds, and not the controller, so `as` still works while an operation is failing. Filby UI answers a request with HTTP 502 when the driver throws.

`state()` returns `servers` and `faults`. Each server has its `name`, its `branch`, its `upstream` where it has one, and its `changes`, `available` changes, `drafts` and `releases`, each newest first and in the shape the driver interface gives them. `faults` holds the fault on each operation that has one, by the operation's name.

## License

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/in-memory-driver/LICENSE.txt).
