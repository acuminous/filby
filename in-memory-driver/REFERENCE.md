# Filby In-Memory Driver reference

Use the [holiday park example](README.md#trying-the-gitops-workflow) to try a release with the supplied users and changes. When testing Filby, you can choose the initial contents of the simulated repository, change them while the test runs and control how the driver responds. The [Driver Interface reference](../driver-interface/REFERENCE.md) describes the operations Filby UI calls and the results it expects.

| To test | Start with |
| --- | --- |
| A particular set of users, branches and changes in Filby UI | [Configuration](#configuration), [users and access](#users-and-access) and [servers and pipelines](#servers-and-pipelines) |
| A draft, a pending release or a particular branch history | [Seeding the repository](#seeding-the-repository) |
| A deployment in progress or an unresponsive server | [Sandbox scenarios](#sandbox-scenarios) |
| Driver behaviour without running Filby UI | [Using the driver in tests](#using-the-driver-in-tests) |
| New changes, concurrent users, slow responses or failures | [Controlling the driver](#controlling-the-driver) |
| Conformance to the Driver Interface | [Compliance tests](#compliance-tests) |

## Configuration

For manual testing, the [holiday park configuration](../examples/holiday-park/filby-ui.json) is ready to use with the example service. The smaller configuration below is for testing with two separate Filby servers. Save it as `filby-ui.json` in the repository root and substitute your server URLs. Filby UI loads the driver named in each server’s `source.driver` and passes it the matching entry under `drivers`.

The example starts with *Initial VAT rates* on both branches, *Parks* on Staging and available to Production, and *Park opening dates* as a draft on Staging. Rose and Donna can manage drafts and releases. Sarah has read-only access in this configuration.

```json
{
  "servers": [
    {
      "name": "Park DB",
      "environment": "Staging",
      "url": "http://localhost:3000",
      "source": { "driver": "@filby/in-memory-driver" }
    },
    {
      "name": "Park DB",
      "environment": "Production",
      "url": "http://localhost:3001",
      "source": { "driver": "@filby/in-memory-driver" },
      "upstream": "Staging"
    }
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
      },
      "seed": {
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
    }
  }
}
```

With the [workspace dependencies installed](../README.md#development), run these commands from the repository root.

```bash
npm run build --workspace in-memory-driver
npm run build --workspace ui
node ui/bin/filby-ui.js --config filby-ui.json
```

Open [Filby UI](http://localhost:4000) and sign in as Rose. Check that *Park opening dates* appears on Staging and *Parks* appears on Production. The driver supplies the branch history. Filby UI asks the servers which migrations they have applied and which versions they are running, so the deployment status depends on those responses.

| Driver option | Default | Purpose |
| --- | --- | --- |
| name | In-Memory Stub | Name shown on the sign-in button. |
| users | Required | Test accounts that can sign in. |
| access | No permissions | Permissions by user and server, including access for visitors. |
| seed | Empty repository | Initial changes, drafts and releases. |

The driver checks the configuration and seed at startup. It rejects unknown fields at any level, including fields within a user, migration or approval. The error identifies the field and lists the names you can use there.

When the driver starts, it logs a warning that it holds the data in memory. Restarting Filby UI signs everyone out and reloads the initial data from the file. The driver never writes changes back to the file.

## Users and access

Give each user a unique `userName`, a display `name` and a `password`. Use the username in permissions, the seed and controller calls. Passwords appear in plain text in the configuration, so use fictional accounts and test passwords.

Put permissions for visitors under `access.nobody`, keyed by server ID. Visitors can only have read permissions. Signed-in users inherit those permissions and gain any others listed under `access.users` for their username and server. For example, Sarah inherits permission to read changes on both servers and has an additional permission to read drafts on Staging.

| Server | Permissions |
| --- | --- |
| Any server | READ_CHANGES covers changes, releases and migration history. |
| First server in a pipeline | READ_DRAFTS, PROPOSE_DRAFT, APPROVE_DRAFT, MERGE_DRAFT, WITHDRAW_DRAFT |
| Server receiving releases | PROPOSE_RELEASE, APPROVE_RELEASE, MERGE_RELEASE, WITHDRAW_RELEASE |

Use the values above in JSON and the [exported constants](../driver-interface/REFERENCE.md#constants), such as `Access.APPROVE_RELEASE`, in JavaScript. Permissions alone do not guarantee that a user can approve. A draft’s author cannot approve it, even if someone else proposed it. A release’s proposer cannot approve it, and each other user can approve it once. Approval and merging are separate actions.

## Servers and pipelines

The first server in a pipeline receives drafts and changes. Each subsequent server receives releases from its `upstream`. The driver can simulate several pipelines. The name displayed for a branch defaults to the server ID. Override it with `source.branch` in Filby UI or `branch` on a server passed directly to the driver.

For a Park DB service with Staging and Production environments, the same pipeline is expressed differently depending on where you configure it.

| Where | How Production refers to Staging | Staging ID in permissions and seed | Where to put the seed |
| --- | --- | --- | --- |
| Filby UI configuration | upstream is Staging | park-db-staging | Under the driver’s seed option |
| Sandbox scenario | from is Staging | staging | Top-level changes, drafts and releases |
| JavaScript test | upstream is the first server’s ID | The exact name supplied to the driver | Second argument to the factory function |

Filby UI derives the ID from the service name and environment, lowercasing them and replacing runs of punctuation or spaces with hyphens. It supplies the servers to [createFilbyDriver](#ƒ-createfilbydriver) separately, so the driver rejects a `servers` field in its options. The factory puts the servers in pipeline order and rejects a server that is its own upstream, directly or through another server. When calling [createDriver](#ƒ-createdriver) or [createControlledDriver](#ƒ-createcontrolleddriver) directly, list each upstream server before the servers that receive its releases.

### Sandbox scenarios

Start with an [existing scenario](../sandbox/scenarios) if you need to control both the repository and the deployment. For example, [partially-deployed](../sandbox/scenarios/partially-deployed.json) puts changes on a branch and uses `state` to limit which migrations the simulated server reports as applied.

```bash
npm run sandbox partially-deployed
```

The sandbox translates relative dates such as `-2h` into timestamps. If you omit `access` from a standalone scenario, every configured user can perform all actions appropriate to each server and visitors can read changes. In the driver itself, omitting `access` grants no permissions. See [Writing a scenario](../sandbox/README.md#writing-a-scenario) for inheritance and server settings.

## Seeding the repository

A seed describes the repository when the driver starts or resets. It can include any combination of `changes`, `drafts` and `releases`. List each collection oldest first. Use distinct IDs across changes and drafts because a merged draft retains its ID when it becomes a change. Release IDs must be unique among releases.

Give each timestamp as an ISO 8601 date and time, including seconds and a time zone. For example, `2026-12-01T09:30:00Z` and `2026-12-01T10:30:00.000+01:00` represent the same instant. Fractions of a second are optional. The driver rejects impossible dates and times such as 30 February or 24:00.

### Changes and drafts

Each change or draft needs the following fields in addition to its ID. An optional `link` gives the title an absolute URL. Use HTTP or HTTPS for links you want Filby UI to display.

| Field | What to supply |
| --- | --- |
| title | The title shown on the Releases page. |
| comment | Text below the title. Use an empty string for no comment. |
| author | Username of the person who prepared the change. |
| migrations | The migrations it adds. Use an empty array if it adds none. |
| changeTypes | List one or more of MIGRATIONS, CODE and OTHER, without repeats. Include MIGRATIONS if and only if the migrations list has entries. |
| packageVersion | Application version after the change, even for a draft or a change that contains no code. |

Each migration has a `namespace`, a non-negative integer `level` and a file `name`. It may also have an absolute `link`. Within a namespace, each level can be added only once across all servers, changes and drafts. This applies to the seed and to [changes and drafts added by the controller](#controlling-the-driver), including duplicates within a single list. Withdrawing a proposal leaves the draft in place, so its levels remain in use.

Use `CODE` to simulate a code change. Give it a higher version than the server reports to see it awaiting deployment. To simulate editing an existing migration, use `OTHER` and leave the edited migration out of `migrations`. A change with only `OTHER` stays *Merged*. If it also adds migrations or includes code, Filby UI checks those to determine deployment status. See [Change types](../driver-interface/REFERENCE.md#change-types) for details.

### Branch history

For each change, `since` maps server IDs to the times the change reached their branches. Include at least one server and every upstream server in its path. Times on each branch must follow the order of the changes in the seed. An optional `approver` identifies the person who approved the original draft and must differ from the author.

To make *Parks* available for release to Production, the example includes only Staging in its `since`. To put it on Production as well, add a timestamp for Production and a corresponding entry in `releasedBy`, as for *Initial VAT rates*. Each server in `since` that receives releases needs exactly one such entry. Omit the first server, where the change entered the pipeline.

Each entry in `releasedBy` names a `proposer` and a different `approver`. The `merger` defaults to the approver. The merge time comes from `since`, `approvedAt` defaults to the merge time and `proposedAt` defaults to the approval time. Supply explicit times to test the release history, keeping proposal, approval and merge in chronological order.

### Drafts

Set `server` to the ID of a first server and `preparedAt` to the time the author created the draft. The additional fields determine its starting status.

| Status in Filby UI | Additional fields |
| --- | --- |
| Draft | None |
| Awaiting approval | proposer and proposedAt |
| Awaiting merge | proposer, proposedAt, approver and approvedAt |

The approval time must be at or after the proposal time. Withdrawing a proposal removes the proposal and approval details and leaves the draft open. Merging it replaces the draft with a change on the first branch.

### Releases

To start with Rose’s proposal awaiting Donna’s approval, add the following `releases` property alongside `changes` and `drafts` in the example seed.

```json
{
  "releases": [
    {
      "id": "parks-to-production",
      "server": "park-db-production",
      "upTo": "parks",
      "proposer": "rose",
      "proposedAt": "2026-12-02T09:00:00Z"
    }
  ]
}
```

The target `server` must have an upstream. Set `upTo` to the ID of an available change. The proposal includes that change and all earlier available changes. Only one release can be open per target server. Optional `name` and `link` fields supply a display name and an absolute URL.

| Scenario | How to represent it |
| --- | --- |
| Awaiting approval | Use the proposal above with no approvals. |
| Awaiting merge | Add an approvals array. Each entry gives an approver and approvedAt, in chronological order from the proposal onwards. |
| Merged normally | Record the target in since and releasedBy on each change, as in [Branch history](#branch-history). |
| Merged without a merge commit | Add a squashed object with merger and mergedAt. The merge must be no earlier than the latest approval or the proposal. |

A squashed release appears as merged but [unlinked](../driver-interface/REFERENCE.md#unlinked-releases). Its changes remain available until another release carries them to the target branch. Use the [squashed release scenario](../sandbox/scenarios/squashed-release.json) to see how Filby UI reports this.

## Using the driver in tests

The factories below share the same [configuration and seed types](src/types.ts). Use the factory that matches how your test supplies the servers and whether the repository needs to change during the test.

### ƒ createFilbyDriver

Filby UI calls `createFilbyDriver({ options, servers })` when you name the driver in `filby-ui.json`. For an [embedded UI](../ui/README.md#embedding), pass the factory and options explicitly. This example reads the complete configuration above from the current directory.

```js
import file from './filby-ui.json' with { type: 'json' };
import { createFilbyDriver } from '@filby/in-memory-driver';
import { createUi } from '@filby/ui';

const name = '@filby/in-memory-driver';
const ui = createUi({
  servers: file.servers,
  drivers: { [name]: { factory: createFilbyDriver, options: file.drivers[name] } },
});
```

### ƒ createDriver

Use `createDriver(configuration, seed, options)` to test the driver directly. This example reuses the users, permissions and seed from `filby-ui.json`. The test supplies the server IDs itself, so the names here match those in the seed. Both `seed` and `options` are optional.

```js
import file from './filby-ui.json' with { type: 'json' };
import { createDriver } from '@filby/in-memory-driver';

const { seed, ...settings } = file.drivers['@filby/in-memory-driver'];
const configuration = {
  ...settings,
  servers: [
    { name: 'park-db-staging' },
    { name: 'park-db-production', upstream: 'park-db-staging' },
  ],
};
const options = {
  warn: () => {},
  now: () => new Date('2027-01-01T09:00:00Z'),
};
const driver = createDriver(configuration, seed, options);
```

The optional `warn` function receives the startup warning and defaults to `console.warn`. Use `now` to supply a clock that returns a `Date` for new drafts, changes and actions. It defaults to the current time. Timestamps already in the seed stay unchanged.

### ƒ createControlledDriver

Use `createControlledDriver(configuration, seed, options)` to get a driver and a controller for the same repository. Reuse the setup from [createDriver](#ƒ-createdriver), replacing the final line with the code below. Pass the returned driver to Filby UI so that it sees the controller’s changes on its next request.

```js
import { createControlledDriver } from '@filby/in-memory-driver';
import { createUi } from '@filby/ui';

const { driver, controller } = createControlledDriver(configuration, seed, options);
const ui = createUi({
  servers: file.servers,
  drivers: { '@filby/in-memory-driver': driver },
});
```

## Controlling the driver

Use the [controller](src/controlled.ts) to arrange the starting conditions for a test or simulate another user’s activity. For manual testing, the [sandbox control page](../sandbox/README.md#the-control-page) exposes these controls without requiring a script.

### ƒ changeArrives

`controller.changeArrives(server, arrival)` adds a change to the first branch and returns its generated ID. Supply the [fields shared by changes and drafts](#changes-and-drafts). The controller ignores extra fields on incoming changes and drafts and supplies the timestamp and ID. A change can only arrive directly on a server without an upstream.

```js
import { ChangeType } from '@filby/driver-interface';

const arrival = {
  title: 'Shorten the webhook timeout',
  comment: '',
  author: 'sarah',
  migrations: [],
  changeTypes: [ChangeType.CODE],
  packageVersion: '1.5.1',
};
const changeId = controller.changeArrives('park-db-staging', arrival);
```

### ƒ draftArrives

`controller.draftArrives(server, arrival)` accepts the same fields and returns a new draft ID. It adds a draft to the first server. The draft only becomes a change when someone merges it.

```js
const draftId = controller.draftArrives('park-db-staging', {
  ...arrival,
  title: 'Log failed webhooks',
  packageVersion: '1.5.2',
});
```

### ƒ as

`controller.as(userName)` acts as a configured user without changing any existing sign-in session. Normal access and approval rules apply. In this example, Rose proposes both *Parks* and the new timeout change, Donna approves the release and Rose merges it. Check each [result](../driver-interface/REFERENCE.md#results-and-refusals) before using its value.

```js
import assert from 'node:assert/strict';

const rose = controller.as('rose');
const donna = controller.as('donna');
const production = 'park-db-production';

const proposal = await rose.proposeRelease(production, changeId);
assert.ok(proposal.ok);
const releaseId = proposal.value.id;
assert.ok((await donna.approveRelease(production, releaseId)).ok);
assert.ok((await rose.mergeRelease(production, releaseId)).ok);
```

| Actions | First argument | Second argument |
| --- | --- | --- |
| proposeDraft, approveDraft, mergeDraft, withdrawDraft | First server ID | Draft ID |
| proposeRelease | Target server ID | Last change ID to include |
| approveRelease, mergeRelease, withdrawRelease, squashRelease | Target server ID | Release ID |

### ƒ squashRelease

Use `await rose.squashRelease(production, releaseId)` in place of the approval and merge above to simulate an external merge without a merge commit. This controller action bypasses access and approval checks. It still requires an open release. The result is the same [unlinked release](#releases) you can create in the seed.

### ƒ fail

`controller.fail(operation, message)` makes every call to the named driver operation throw until you restore it or replace the fault. The message is optional. Filby UI returns HTTP 502 for a failed driver request. Use `controller.operations` to list the operation names. Faults affect calls through the driver, so you can still use `controller.as` to change the repository.

```js
controller.fail('listChanges', 'Repository unavailable');
```

### ƒ slow

`controller.slow(operation, milliseconds)` delays each call by a positive number of milliseconds. This replaces any earlier fault on the same operation. For example, delay package version lookups while the rest of the changes load.

```js
controller.slow('getPackageVersion', 2000);
```

### ƒ restore

`controller.restore(operation)` removes a fault and immediately releases any calls waiting on that operation. Omit the argument to restore all operations. Restoring operations preserves changes and sessions.

```js
controller.restore('listChanges');
controller.restore();
```

### ƒ state

`controller.state()` returns a copy of the simulated repository and its faults. Each server lists its name, branch, optional upstream, changes, available changes, drafts and releases. Lists are newest first. Changes and drafts include their package versions. After the merge above, the latest change on Production should be the timeout change.

```js
const { servers, faults } = controller.state();
const target = servers.find(server => server.name === production);
assert.equal(target.changes[0].id, changeId);
assert.equal(target.available.length, 0);
```

### ƒ reset

`controller.reset()` reloads the original seed, ends all sessions and removes all faults. Call it between tests that share a driver. If you have Filby UI open, reload the page and sign in again.

```js
controller.reset();
```

## Compliance tests

### ƒ createFixture

The [Driver Interface compliance tests](../driver-interface/README.md#running-the-compliance-tests) use a fixture to sign in, introduce drafts and changes and reset the repository. The fixture starts empty and takes the configuration and options from the [createDriver example](#ƒ-createdriver). Give it two distinct users and a pair of servers where the second receives releases directly from the first.

```js
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from '@filby/in-memory-driver/fixture';

const fixture = createFixture(configuration, {
  users: { one: 'rose', two: 'donna' },
  servers: { first: 'park-db-staging', second: 'park-db-production' },
}, options);
registerCases(fixture);
```

The [workspace tests](test/compliance.test.ts) exercise several permission combinations and check which cases apply to each. Run the complete driver suite from the repository root.

```bash
npm test --workspace in-memory-driver
```
