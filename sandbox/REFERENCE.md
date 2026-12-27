# Filby sandbox reference

[Back to the guide](https://github.com/acuminous/filby/blob/main/sandbox/README.md)

## Contents

- [Writing a scenario](#writing-a-scenario)
  - [The state of a server](#the-state-of-a-server)
- [What the stubs do](#what-the-stubs-do)
  - [The driver](#the-driver)
  - [The Filby servers](#the-filby-servers)
- [The JSON API](#the-json-api)
  - [Driving the sandbox from a browser test](#driving-the-sandbox-from-a-browser-test)

## Writing a scenario

Add a file to the `scenarios` directory and it appears on the control page. A scenario usually extends another and adds to it. This one extends `up-to-date` with a change that is on Development and Staging. Staging has not applied it, and reports a newer version than the other servers.

```json
{
  "description": "A change is on Staging and has not been applied",
  "extends": "up-to-date",
  "changes": [
    {
      "id": "pitch-prices",
      "title": "Pitch prices",
      "comment": "Prices for touring and camping pitches in 2027",
      "author": "rose",
      "approver": "donna",
      "migrations": [{ "namespace": "default", "level": 7, "name": "0007.pitch-prices.yaml" }],
      "changeTypes": ["MIGRATIONS"],
      "packageVersion": "1.5.0",
      "since": { "development": "-3d", "staging": "-2h" },
      "releasedBy": { "staging": { "proposer": "rose", "approver": "donna" } }
    }
  ],
  "state": {
    "staging": { "level": 6, "versions": ["1.5.0"] }
  }
}
```

| Key | Meaning |
|-----|---------|
| description | One sentence that the control page and --help show |
| extends | The name of a scenario to build on |
| servers | The servers in the order of the pipeline. Each has a name, an optional branch, and from with the name of the server it receives releases from |
| users | The users, each with a userName, a name and a password |
| access | What each user and a visitor may do. Without it every user may do everything and a visitor may read the changes |
| changes, drafts, releases | What the driver starts with |
| state | What each server's stub starts with, by the server's identifier |
| faults | The faults the driver starts with, by operation, as in `{ "getPackageVersion": { "kind": "FAIL" } }. A fault is FAIL with an optional message`, or SLOW with milliseconds |
| ui | Options passed to Filby UI, such as `{ "releases": { "pageSize": 5 } }` |

The `users`, `access`, `changes`, `drafts` and `releases` are the options and the seed of the in-memory driver, and its [README](https://github.com/acuminous/filby/tree/main/in-memory-driver#the-seed) describes them. They name a server by its identifier, which is its name in lower case, as in `staging`. The driver checks them when the scenario loads, and a scenario that is not valid is refused with the reason.

Give every change and draft a `packageVersion`, and keep the versions from going down along a branch. Give a change that includes code a higher version than the change before it, because Filby UI tells whether a server runs the code by the version alone. A change with migrations only can keep the version. A server that has deployed everything reports the package version of its newest change. The driver refuses a scenario that leaves one out.

A scenario that extends another starts with everything the other has. Its `changes`, `drafts` and `releases` are added after the other's, and its `state` for a server replaces only the keys it gives. Any other key replaces the other's.

A date and time can be written as a time before the scenario is loaded, so that the pages show "2 hours ago" whenever the sandbox is started. `-90s`, `-45m`, `-2h` and `-3d` are seconds, minutes, hours and days. An ISO 8601 date and time is used as it is.

A server can be a real Filby server. Give it a `url` in `servers`, as in `{ "name": "Development", "branch": "main", "url": "http://localhost:3000" }`. Filby UI then shows its projections, entities, enums and hooks. The sandbox starts no stub for it and ignores any `state` for it, and its panel on the control page has no server controls.

### The state of a server

| Key | Default | Meaning |
|-----|---------|---------|
| level | `"ALL"` | How far the server has applied the migrations on its branch. A number is the highest level it has applied. `"ALL" is every migration and "NONE"` is none. An object gives one of these for each namespace, as in `{ "default": 7, "prices": "ALL" }` |
| versions | `[]` | The version that each instance reports, with null for an instance that reports none |
| hooks | `[]` | The hooks. Each has a name, a projection with a name and a version, and optionally a description, an event and a state of OK, FAILING or GAVE_UP |
| mode | `"ANSWERING"` | `"SILENT"`, `"MALFORMED"`, or `{ "kind": "STATUS", "status": 503 }` |
| routes | `{}` | A mode for one group of routes, as in `{ "instances": { "kind": "STATUS", "status": 500 } }` |

A migration that the scenario counts as applied is dated ten minutes after its change reached the server.

## What the stubs do

### The driver

The driver is the [in-memory driver](https://github.com/acuminous/filby/tree/main/in-memory-driver), created with its [controller](https://github.com/acuminous/filby/blob/main/in-memory-driver/REFERENCE.md#controlling-the-driver). Filby UI is given the driver itself, in the same process, so it reads whatever the controller has changed. Users sign in with a user name and a password, and what they may do comes from the scenario.

### The Filby servers

Each stub answers the routes of a Filby server's admin API that the Releases page and the menu read. It answers in the shapes that Filby does.

| Route | Answer |
|-------|--------|
| /admin/migrations | The applied migrations, most recently applied first, in pages. Three of Filby's own migrations are always among them, in the filby namespace |
| /admin/instances | One instance for each version |
| /admin/status and `/admin/hooks/<name>/status` | The delivery status of the hooks |
| /admin/hooks and `/admin/hooks/<name>` | The hooks |
| /admin/projections, /admin/entities, /admin/enums | An empty list |
| Anything else | 404 |

A stubbed server therefore has a Hooks page and a Releases page, and its other pages are empty.

| Mode | What Filby UI sees |
|------|--------------------|
| ANSWERING | The answers above |
| SILENT | No connection is accepted, as while a server is being deployed. Filby UI shows "Not responding" for a minute and then an error |
| STATUS | Every request is answered with the chosen status, from 400 to 599. Filby UI treats 502, 503 and 504 as a server that is not responding, and reports any other at once |
| MALFORMED | Every request is answered with 200 and a body that is not valid JSON |

`STATUS` and `MALFORMED` can be limited to one group of routes, which leaves the rest answering. The groups are `migrations`, `instances`, `status` and `declarations`, where `declarations` is the projections, entities, enums and hooks. A failure on `instances` alone is a server whose version cannot be read. A status of 404 on `instances` is a server on a version of Filby from before that route, which Filby UI shows with no version and no error.

## The JSON API

The control page works through a JSON API on the same port, so a script can do everything the page does. `GET /api/state` returns `{ "state": ... }`. Every other request is a `POST` with a JSON body and the content type `application/json`. It answers 200 with the new state, or 400 with `{ "error": "..." }` and changes nothing.

| Request | Body | What it does |
|---------|------|--------------|
| POST /api/scenario | `{ "name": "partially-deployed" }` | Loads a scenario |
| POST /api/reset | `{}` | Loads the current scenario again |
| POST /api/driver/changes | `{ "server": "development", "author": "rose", "title": "Pitch prices" }` | Makes a change arrive, and answers with its id |
| POST /api/driver/drafts | The same | Makes a draft arrive, and answers with its id |
| POST /api/driver/actions | `{ "user": "donna", "action": "approveRelease", "server": "staging", "release": "release-1" }` | Acts as a user, and answers with the driver's result |
| POST /api/driver/faults | `{ "operation": "listChanges", "kind": "FAIL" }` | Sets or removes a fault |
| `POST /api/servers/<id>/applied` | `{ "level": 7 }` | Applies migrations up to a level |
| `POST /api/servers/<id>/versions` | `{ "versions": ["1.4.0", "1.5.0"] }` | Sets the version of each instance |
| `POST /api/servers/<id>/hooks` | `{ "name": "booking-system/add-change-set/parks-v1", "state": "GAVE_UP" }` | Sets the state of a hook |
| `POST /api/servers/<id>/mode` | `{ "kind": "SILENT" }` | Sets the mode |

An arrival also takes a `comment`, a `link`, `code`, a `packageVersion` and `migrations`. `code` is true when the arrival alters anything other than migrations. Without a `packageVersion` it takes the highest of the drafts and changes on the server, raised by one patch version when the arrival has code. `migrations` is the number of migrations to add, from 0 to 20, or a list of migrations with a `namespace`, a `level` and a `name` each. Without it the arrival adds one.

An action is `proposeDraft`, `approveDraft`, `mergeDraft` or `withdrawDraft` with a `draft`, `proposeRelease` with `upTo`, which is the identifier of an available change, or `approveRelease`, `mergeRelease`, `withdrawRelease` or `squashRelease` with a `release`. The answer is 200 when the driver refuses, with the refusal in `result`, because a refusal is a state the page can show.

A fault has a `kind` of `FAIL`, `SLOW` or `NONE`. `SLOW` takes `milliseconds`, and `FAIL` can take a `message`. `NONE` removes the fault from the operation, or from every operation when none is named.

A `level` is a number, `"ALL"` or `"NONE"`. A number applies to the `default` namespace unless the body gives a `namespace`. `"ALL"` and `"NONE"` apply to every namespace unless it gives one. Migrations in other namespaces are left as they are.

A mode has a `kind` of `ANSWERING`, `SILENT`, `STATUS` or `MALFORMED`, and `STATUS` takes a `status`. Give a `route` to set the mode for one group of routes. `ANSWERING` with a `route` removes that group's mode.

The state names everything a request needs. This is part of it, for one server.

```json
{
  "scenario": { "name": "partially-deployed", "description": "..." },
  "ui": "http://localhost:4100",
  "users": [{ "userName": "rose", "name": "Rose Tyler", "password": "rose" }],
  "faults": {},
  "servers": [
    {
      "id": "staging",
      "name": "Staging",
      "branch": "staging",
      "upstream": "development",
      "releasesPage": "http://localhost:4100/park-db-staging/releases",
      "levels": { "branch": { "default": 8 }, "server": { "default": 7 } },
      "changes": [{ "id": "catalogue-2027", "packageVersion": "1.5.0", "status": "PARTIAL", "migrations": [{ "namespace": "default", "level": 7, "name": "0007.catalogue-grades-2027.yaml", "applied": true }] }],
      "available": [],
      "drafts": [],
      "releases": [],
      "stub": { "url": "http://127.0.0.1:4103", "port": 4103, "mode": { "kind": "ANSWERING" }, "routes": {}, "versions": ["1.5.0"], "hooks": [], "applied": [] }
    }
  ]
}
```

It also lists the `scenarios` and the `operations` of the driver. The changes, drafts and releases are in the shape the driver interface gives them. Each change and draft has its `packageVersion`, where it has one. Each change on a branch also has a `status` of `DEPLOYED`, `PARTIAL`, `AWAITING` or `MERGED`, worked out from what the stub has applied and the versions it reports.

### Driving the sandbox from a browser test

A test loads a scenario, opens Filby UI, changes the state through the API and reads the result. Load the scenario before opening the page, for the reason given under [The control page](https://github.com/acuminous/filby/blob/main/sandbox/README.md#the-control-page). This Playwright script makes Staging stop answering and checks the Releases page.

```js
import { webkit } from 'playwright';

const post = (path, body) => fetch(`http://localhost:4101${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

await post('/api/scenario', { name: 'awaiting-deployment' });

const browser = await webkit.launch();
const page = await browser.newPage();
await page.goto('http://localhost:4100/park-db-staging/releases');
await page.getByText('2 changes pending').waitFor();

await post('/api/servers/staging/mode', { kind: 'SILENT' });
await page.getByRole('button', { name: 'Refresh' }).click();
await page.getByText('Not responding').waitFor();
await browser.close();
```

A test that needs its own sandbox imports `createSandbox` from `sandbox/lib/index.js`. It takes the `scenario`, the `ports` as `{ ui, control, stubs }`, where 0 asks for any free port, and a `directory` of scenarios. `start()` listens, `urls` gives the addresses and `stop()` closes everything.
