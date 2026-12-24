# Filby in-memory driver

Try the Releases page of Filby UI, or test against it, without an account on a source control service. Filby UI reads a team's changes through a driver, and proposes, approves and withdraws them through it. This driver holds the users, drafts, changes and releases in memory, so a page can show them and a user can act on them with nothing else running.

You describe the users and servers in a configuration, and the drafts and changes that exist at the start in a seed. Two people can then sign in, one can propose a release and the other can approve it. The driver is written for the holiday park example and for tests. It forgets everything when the process stops, so it is not a place to keep a team's changes.

## Contents

- [Prerequisites](#prerequisites)
- [Creating a driver](#creating-a-driver)
- [Configuration](#configuration)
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
- [License](#license)

## Prerequisites

- Node.js 22.15 or later
- A checkout of the [Filby repository](https://github.com/acuminous/filby). The package is a workspace of that repository and is not published to npm

## Creating a driver

Build the package once from the root of the repository, then add `@filby/in-memory-driver` to the dependencies of the workspace that uses it.

```bash
npm install
npm run build --workspace in-memory-driver
```

`createDriver` takes a configuration and a seed, and returns a driver that implements the [Filby driver interface](https://github.com/acuminous/filby/tree/main/driver-interface#readme). Both arguments are plain objects, so they can be kept in a JSON file. The seed is optional, and a driver created without one starts with no drafts, changes or releases.

```js
import { createDriver } from '@filby/in-memory-driver';

const driver = createDriver(configuration, seed);
```

The driver checks the configuration and the seed as it is created, and throws an error that names the first thing it finds wrong, such as a change whose author is not a user. Each time a driver is created it logs one warning to say that it keeps everything in memory.

## Configuration

The configuration lists the users who can sign in, the servers, and what each user may do on each server. This example has a pipeline of two servers. Changes enter at Staging and are released from there to Production. Ada and Ben can do everything, Cy can read and cannot act, and a visitor who has not signed in can read the changes and not the drafts.

```json
{
  "name": "In-Memory Repository",
  "users": [
    { "userName": "ada", "name": "Ada Okafor", "password": "ada" },
    { "userName": "ben", "name": "Ben Hughes", "password": "ben" },
    { "userName": "cy", "name": "Cy Thomas", "password": "cy" }
  ],
  "servers": [
    { "name": "Staging" },
    { "name": "Production", "upstream": "Staging" }
  ],
  "access": {
    "nobody": {
      "Staging": ["READ_CHANGES"],
      "Production": ["READ_CHANGES"]
    },
    "users": {
      "ada": {
        "Staging": ["READ_DRAFTS", "PROPOSE_DRAFT", "APPROVE_DRAFT", "WITHDRAW_DRAFT"],
        "Production": ["PROPOSE_RELEASE", "APPROVE_RELEASE", "WITHDRAW_RELEASE"]
      },
      "ben": {
        "Staging": ["READ_DRAFTS", "PROPOSE_DRAFT", "APPROVE_DRAFT", "WITHDRAW_DRAFT"],
        "Production": ["PROPOSE_RELEASE", "APPROVE_RELEASE", "WITHDRAW_RELEASE"]
      },
      "cy": {
        "Staging": ["READ_DRAFTS"]
      }
    }
  }
}
```

| Key | Required | Meaning |
|-----|----------|---------|
| `name` | No | What Filby UI calls the system that users sign in to, in text such as "Sign in to In-Memory Repository". The default is `In-Memory Repository` |
| `users` | Yes | The users who can sign in |
| `servers` | Yes | The servers that requests can name |
| `access` | No | What each user, and a visitor who has not signed in, may do on each server. Without it nobody can read or do anything |

### Users

A user signs in with a user name and a password. The driver compares the password with the one in the configuration, which is held as plain text, so choose passwords that are used nowhere else.

| Key | Meaning |
|-----|---------|
| `userName` | What the user types to sign in. The driver also reports it as the user's identifier, and the seed and the access rules refer to the user by it |
| `name` | The name that Filby UI shows, for example as the author of a change |
| `password` | The password the user types to sign in |

### Servers

List the servers in the order of the pipeline. A server with no `upstream` is the first server of a pipeline, where drafts are proposed and approved. A server with an `upstream` receives releases from that server. A configuration can hold more than one pipeline.

| Key | Meaning |
|-----|---------|
| `name` | The identifier that a request gives for the server |
| `upstream` | The name of the server that this one receives releases from. It must be listed earlier |

### Access

`access.users` gives the access of each user on each server, by user name and then by server name. `access.nobody` gives the access of a visitor who has not signed in, by server name. A user or a server that is left out has no access.

| Member | Allows | Can be given on |
|--------|--------|-----------------|
| `READ_CHANGES` | Reading a server's changes, its releases and where a migration came from | Any server |
| `READ_DRAFTS` | Reading the drafts for a server | A server with no upstream |
| `PROPOSE_DRAFT` | Proposing a draft | A server with no upstream |
| `APPROVE_DRAFT` | Approving a draft that someone else authored | A server with no upstream |
| `WITHDRAW_DRAFT` | Withdrawing a proposed draft | A server with no upstream |
| `PROPOSE_RELEASE` | Proposing a release | A server with an upstream |
| `APPROVE_RELEASE` | Approving a release that someone else proposed | A server with an upstream |
| `WITHDRAW_RELEASE` | Withdrawing a proposed release | A server with an upstream |

A visitor can be given the two reading members only. A signed-in user has whatever a visitor has on the server as well as their own, which is why Cy can read the changes on both servers in the example above.

The driver reports this access to Filby UI and holds every request to it. A request from a visitor for something a visitor cannot read is refused with `NOT_SIGNED_IN`, as is any attempt to propose, approve or withdraw without signing in. A request from a signed-in user who lacks the member it needs is refused with `NOT_PERMITTED`.

## The seed

The seed holds what exists when the driver is created: the changes on each server, the drafts for a first server, and any release that is waiting for approval. This seed suits the configuration above. One change has reached both servers, a second is on Staging and available to Production, and one draft is waiting to be proposed.

```json
{
  "changes": [
    {
      "id": "vat-rates",
      "title": "Initial VAT rates",
      "comment": "The standard and reduced rates since 2011",
      "author": "ada",
      "approver": "ben",
      "migrations": [{ "namespace": "default", "level": 1, "name": "0001.initial-vat-rates.yaml" }],
      "changesOtherThanMigrations": false,
      "since": {
        "Staging": "2026-11-02T10:15:00Z",
        "Production": "2026-11-04T09:00:00Z"
      },
      "releasedBy": {
        "Production": { "proposer": "ben", "approver": "ada" }
      }
    },
    {
      "id": "parks",
      "title": "Parks",
      "comment": "The parks that open in 2027",
      "author": "ben",
      "approver": "ada",
      "migrations": [{ "namespace": "default", "level": 2, "name": "0002.parks.yaml" }],
      "changesOtherThanMigrations": true,
      "since": {
        "Staging": "2026-12-01T14:30:00Z"
      }
    }
  ],
  "drafts": [
    {
      "id": "park-opening-dates",
      "server": "Staging",
      "title": "Park opening dates",
      "comment": "Opening and closing dates for the 2027 season",
      "author": "ada",
      "migrations": [{ "namespace": "default", "level": 3, "name": "0003.park-opening-dates.yaml" }],
      "changesOtherThanMigrations": false,
      "preparedAt": "2026-12-10T11:00:00Z"
    }
  ]
}
```

Every identifier in a seed is yours to choose. A change and a draft cannot share one, because an approved draft becomes a change with the same identifier. Users are named by user name, and dates and times are ISO 8601 strings.

A change and a draft describe themselves with the same keys.

| Key | Required | Meaning |
|-----|----------|---------|
| `id` | Yes | The identifier of the change or draft |
| `title` | Yes | The title of its row on the Releases page |
| `comment` | Yes | The text beneath the title. It can be empty |
| `author` | Yes | The user who authored it |
| `migrations` | Yes | The migrations it adds, which can be an empty list |
| `changesOtherThanMigrations` | Yes | Whether it alters anything other than migrations, such as application code |
| `link` | No | An absolute URL that the title links to |

A migration has a `namespace`, a `level` and a `name`, and can have a `link`. Filby UI matches a migration to the ones a server has applied by its namespace and level together, so give the values that the server reports. The level is the number at the start of the file name, and the namespace is `default` unless the migrations directory names another. No two changes can add the same migration.

### Changes

List changes oldest first. A change has these keys as well as the ones above.

| Key | Required | Meaning |
|-----|----------|---------|
| `approver` | No | The user who approved it before it reached the first server. It cannot be the author |
| `since` | Yes | The servers that have the change, by name, each with the date and time the change reached it |
| `releasedBy` | For a change on a server with an upstream | The users who proposed and approved the release that carried the change to each such server, by server name. The approver cannot be the proposer |

A change that is on a server must also be on that server's upstream. A change that is on the upstream and not on the server is available to the server, and can be proposed in a release. In the seed above, Parks is available to Production.

A change reaches a server with an upstream only in a release, so `releasedBy` must have an entry for every such server in `since`, and for no other. The date in `since` is the time the release was approved. In the seed above, Ben proposed the release that carried Initial VAT rates to Production and Ada approved it.

The driver reports the two users wherever the interface asks who released a change. A change that a server has names the release to that server, as does the answer to where one of its migrations came from. A change that is available to a server names the release that carried it to the upstream. In a pipeline of three servers, a change that is on the second and available to the third therefore names who released it to the second. Parks names no release as an available change, because Staging is a first server and receives changes from drafts.

### Drafts

List drafts oldest first. A draft has these keys as well as the ones it shares with a change.

| Key | Required | Meaning |
|-----|----------|---------|
| `server` | Yes | The server the draft is for, which must have no upstream |
| `preparedAt` | Yes | When the draft was prepared |
| `proposer` | No | The user who proposed it. Give it with `proposedAt` to seed a draft that is waiting for approval |
| `proposedAt` | No | When it was proposed |

### Releases

A release in the seed is one that has been proposed and is waiting for approval. A server can have one. It carries the change named by `upTo` and every available change before it.

| Key | Required | Meaning |
|-----|----------|---------|
| `id` | Yes | The identifier of the release |
| `server` | Yes | The server that would receive the release, which must have an upstream |
| `upTo` | Yes | The identifier of a change that is available to the server |
| `proposer` | Yes | The user who proposed it, who cannot approve it |
| `proposedAt` | Yes | When it was proposed |
| `link` | No | An absolute URL for the release |

Adding this to the seed above proposes Parks to Production, for Ben to approve.

```json
{
  "releases": [
    { "id": "parks-to-production", "server": "Production", "upTo": "parks", "proposer": "ada", "proposedAt": "2026-12-02T09:00:00Z" }
  ]
}
```

## What happens when users act

Each action changes what the driver holds, and the next request sees the result.

| Action | Result |
|--------|--------|
| Proposing a draft | The draft is proposed, and records who proposed it and when |
| Withdrawing a proposed draft | The draft returns to a draft and stays open |
| Approving a proposed draft | The draft becomes a change on its server, with the same identifier, the user as its approver and the time of approval as the date it reached the server. It is then available to any server that has this one as its upstream |
| Proposing a release | A release is opened that carries the chosen change and every available change before it. It is given an identifier such as `release-1` |
| Withdrawing a proposed release | The release is closed, and its changes stay available |
| Approving a proposed release | The changes the release carries are on the server, dated when the release was approved. Each names who proposed the release and who approved it, and keeps its author and the approver of its draft. A server that has this one as its upstream is offered the changes with the same two names |

The author of a draft cannot approve it, whoever proposed it. The user who proposes a release is its author and cannot approve it. A server has one proposed release at a time, so a second proposal is refused until the first is approved or withdrawn.

## Resetting

The driver loads its seed when it is created and never writes anything back. Creating a driver again, or restarting the process that created it, returns to the seed. Every session ends at the same time, so users sign in again.

## What the driver does not do

The driver does not deploy anything. Approving a release records that its changes are on the server's branch, which is where the work of any driver ends. No migration is applied to a database as a result, and the driver does not know which migrations a server has applied.

Filby UI learns which migrations a server has applied by asking the server itself. A change that a user approves through this driver is therefore never reported as applied, however long the page is left open. To show a change that a server has applied, seed one whose migrations the server already has, with the same namespaces and levels.

The driver also has no way to prepare a new draft. The drafts are the ones in the seed.

## Using the driver in tests

`createDriver` takes a third argument for the two things a test usually wants to control.

| Option | Default | Meaning |
|--------|---------|---------|
| `warn` | `console.warn` | A function that is given the warning when the driver is created. Pass one that does nothing to keep test output quiet |
| `now` | The current time | A function that returns a `Date`. The driver calls it to date a proposal or an approval |

```js
const driver = createDriver(configuration, seed, {
  warn: () => {},
  now: () => new Date('2027-01-01T00:00:00Z'),
});
```

The package also supplies the fixture that the compliance cases of the driver interface need. `createFixture` takes a configuration, the user names that play the two users of the cases, and the names of the first server and of a server that receives releases from it. It takes the same options as `createDriver`.

```js
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from '@filby/in-memory-driver/fixture';

const fixture = createFixture(configuration, {
  users: { one: 'ada', two: 'ben' },
  servers: { first: 'Staging', second: 'Production' },
});

registerCases(fixture);
```

A fixture starts with no seed. Its `draftArrives` and `changeArrives` add a draft or a change for the first server while the driver is in use, and its `reset` empties the driver.

## License

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/in-memory-driver/LICENSE.txt).
