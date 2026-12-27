[![Node.js CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/in-memory-driver-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/in-memory-driver-ci.yml)
[![Node.js 22.15 or later](https://img.shields.io/badge/node-%3E%3D22.15-brightgreen?style=flat-square)](https://nodejs.org/)
[![Licence](https://img.shields.io/badge/licence-ISC-blue?style=flat-square)](https://github.com/acuminous/filby/blob/main/in-memory-driver/LICENSE.txt)

# Filby in-memory driver

Try the Releases page in Filby UI or test a release workflow without connecting to a repository. The driver stores users, drafts, changes and releases in memory. Restarting Filby UI restores the initial data and signs everyone out.

For a ready-made example, run the [holiday park service](https://github.com/acuminous/filby/tree/main/ui#tutorial). To simulate a failed deployment or a server outage, use the [sandbox](https://github.com/acuminous/filby/tree/main/sandbox).

## Contents

- [Prerequisites](#prerequisites)
- [Using the driver with Filby UI](#using-the-driver-with-filby-ui)
- [The seed](#the-seed)
- [What happens when users act](#what-happens-when-users-act)
- [Resetting](#resetting)
- [Using the driver in tests](#using-the-driver-in-tests)
- [Controlling the driver](#controlling-the-driver)
- [Reference](#reference)
- [Licence](#licence)

## Prerequisites

- Node.js 22.15 or later
- A checkout of the [Filby repository](https://github.com/acuminous/filby). The package is a workspace of that repository and is not published to npm

## Using the driver with Filby UI

Build the package once from the root of the repository.

```bash
npm install
npm run build --workspace in-memory-driver
```

Save this configuration as `filby-ui.json`. It connects to two running services. Ada and Ben can manage releases, Cy can only read, and visitors can read changes but not drafts. Add the [seed](#the-seed) under the driver’s options to start with sample data.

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
        { "userName": "ada", "name": "Ada Okafor", "password": "ada" },
        { "userName": "ben", "name": "Ben Hughes", "password": "ben" },
        { "userName": "cy", "name": "Cy Thomas", "password": "cy" }
      ],
      "access": {
        "nobody": {
          "park-db-staging": ["READ_CHANGES"],
          "park-db-production": ["READ_CHANGES"]
        },
        "users": {
          "ada": {
            "park-db-staging": ["READ_DRAFTS", "PROPOSE_DRAFT", "APPROVE_DRAFT", "MERGE_DRAFT", "WITHDRAW_DRAFT"],
            "park-db-production": ["PROPOSE_RELEASE", "APPROVE_RELEASE", "MERGE_RELEASE", "WITHDRAW_RELEASE"]
          },
          "ben": {
            "park-db-staging": ["READ_DRAFTS", "PROPOSE_DRAFT", "APPROVE_DRAFT", "MERGE_DRAFT", "WITHDRAW_DRAFT"],
            "park-db-production": ["PROPOSE_RELEASE", "APPROVE_RELEASE", "MERGE_RELEASE", "WITHDRAW_RELEASE"]
          },
          "cy": {
            "park-db-staging": ["READ_DRAFTS"]
          }
        }
      }
    }
  }
}
```

Start Filby UI with the file from the repository root. The [Filby UI README](https://github.com/acuminous/filby/tree/main/ui#drivers) describes `source`, `upstream` and `drivers`.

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

## The seed

Set `drivers["@filby/in-memory-driver"].seed` to the following object. Both environments have the initial VAT rates. The parks change is on Staging and available to Production. A draft adds opening dates.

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
      "changeTypes": ["MIGRATIONS"],
      "packageVersion": "1.4.0",
      "since": {
        "park-db-staging": "2026-11-02T10:15:00Z",
        "park-db-production": "2026-11-04T09:00:00Z"
      },
      "releasedBy": {
        "park-db-production": { "proposer": "ben", "approver": "ada" }
      }
    },
    {
      "id": "parks",
      "title": "Parks",
      "comment": "The parks that open in 2027",
      "author": "ben",
      "approver": "ada",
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
      "author": "ada",
      "migrations": [{ "namespace": "default", "level": 3, "name": "0003.park-opening-dates.yaml" }],
      "changeTypes": ["MIGRATIONS"],
      "packageVersion": "1.5.1",
      "preparedAt": "2026-12-10T11:00:00Z"
    }
  ]
}
```

To start with a proposed release, add the following property to the same seed object.

```json
{
  "releases": [
    { "id": "parks-to-production", "server": "park-db-production", "upTo": "parks", "proposer": "ada", "proposedAt": "2026-12-02T09:00:00Z" }
  ]
}
```

## What happens when users act

Sign in as Ada and propose the parks change for Production, or start with the proposed release above. Sign in as Ben to approve it. Either can then merge it. A draft’s author cannot approve it, and a release’s proposer cannot approve it. Each server can have one open release at a time.

Withdrawing a draft clears its proposal and approval. Withdrawing a release makes its changes available again. Merging updates the driver’s branch history. To see a migration marked as applied, its namespace and level must match a migration on the running server.

A squashed release leaves the changes available because the merge has lost its link to the original commits. Merge a later release containing those changes to restore the link.

## Resetting

Restart Filby UI to restore the seed. In tests you can use the [controller](#controlling-the-driver) to reset the driver or introduce new drafts and changes while it runs.

## Using the driver in tests

A test that needs a driver without Filby UI calls `createDriver`, which takes a configuration, a seed and a third argument for the two things a test usually wants to control. The seed is optional.

The configuration holds the same `name`, `users` and `access` as the options, and lists the servers itself, because Filby UI is not there to supply them. Each server has a `name`, which is the identifier that requests, access and the seed give for it, and an optional `upstream`, which names the server it receives releases from. An upstream must be listed before the servers that name it. A server can also have a `branch`, which names its branch.

| Option | Default | Meaning |
|--------|---------|---------|
| warn | console.warn | A function that is given the warning when the driver is created. Pass one that does nothing to keep test output quiet |
| now | The current time | A function that returns a Date. The driver calls it to date a proposal, an approval or a merge |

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
  users: { one: 'ada', two: 'ben' },
  servers: { first: 'staging', second: 'production' },
});

registerCases(fixture);
```

A fixture starts with no seed. Its `draftArrives` and `changeArrives` add a draft or a change for the first server while the driver is in use, and its `reset` empties the driver. Its `releaseMergesUnlinked` squashes an open release as the user who proposed it, so the cases for an unlinked release run.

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

An arrival has the `author`, `title`, `comment`, `migrations`, `changeTypes` and optional `link` that a change in [the seed](#the-seed) has. It must have a `packageVersion`. It is dated by the driver's clock. An arrival that is not valid throws an error, as does one for a server that has an upstream, because a change reaches such a server only in a release.

Each action from `as` takes the server, then the identifier of the draft, of the change to release up to, or of the release. It returns what the driver's operation returns, which can be a refusal. The user is held to the access that the configuration gives, and to the rule that an author cannot approve. Nobody has to be signed in, and the sessions of signed-in users are left alone.

`squashRelease` is the one action that is not an operation of the driver. It merges an open release without a merge commit, as that user, whether or not the release is approved and whatever access the user has. It returns the release, or a refusal when the release does not exist or is not open.

A fault stays until it is restored, and replaces any earlier fault on the same operation. It affects the driver that Filby UI holds, and not the controller, so `as` still works while an operation is failing. Filby UI answers a request with HTTP 502 when the driver throws.

`state()` returns `servers` and `faults`. Each server has its `name`, its `branch`, its `upstream` where it has one, and its `changes`, `available` changes, `drafts` and `releases`, each newest first and in the shape the driver interface gives them. `faults` holds the fault on each operation that has one, by the operation's name.

## Reference

- [Options](https://github.com/acuminous/filby/blob/main/in-memory-driver/REFERENCE.md#options)
- [Changes](https://github.com/acuminous/filby/blob/main/in-memory-driver/REFERENCE.md#changes)
- [Drafts](https://github.com/acuminous/filby/blob/main/in-memory-driver/REFERENCE.md#drafts)
- [Releases](https://github.com/acuminous/filby/blob/main/in-memory-driver/REFERENCE.md#releases)
- [Controlling the driver](https://github.com/acuminous/filby/blob/main/in-memory-driver/REFERENCE.md#controlling-the-driver)

## Licence

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/in-memory-driver/LICENSE.txt).
