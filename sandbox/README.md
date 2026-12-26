# Filby sandbox

See the Releases page of Filby UI in any state, and change that state while you watch. The page shows what a team has merged for each server and what the server has applied. Many of its states are hard to produce with real servers, such as a server that stops answering, a change that is only partly applied, or instances that report two versions.

The sandbox runs Filby UI against stand-ins that it controls. A stub driver holds the changes, drafts and releases, and a stub for each Filby server holds what that server has applied and reports. A control page changes both, and a JSON API does the same for a script or a browser test. Nothing needs a database or an account on a source control service. The sandbox is a tool for working on Filby UI. It is a private workspace of the Filby repository and is not published.

[![The control page, with the repository above a panel for each of the three servers](https://raw.githubusercontent.com/acuminous/filby/main/sandbox/docs/control-page.png)](https://github.com/acuminous/filby/blob/main/sandbox/docs/control-page.png)

*The control page with the `partially-deployed` scenario loaded. Staging has applied one of the two migrations in its newest change.*

## Contents

- [Prerequisites](#prerequisites)
- [Starting the sandbox](#starting-the-sandbox)
- [The control page](#the-control-page)
- [Scenarios](#scenarios)
  - [Writing a scenario](#writing-a-scenario)
  - [The state of a server](#the-state-of-a-server)
- [What the stubs do](#what-the-stubs-do)
  - [The driver](#the-driver)
  - [The Filby servers](#the-filby-servers)
- [The JSON API](#the-json-api)
  - [Driving the sandbox from a browser test](#driving-the-sandbox-from-a-browser-test)
- [Development](#development)
- [License](#license)

## Prerequisites

- Node.js 22.15 or later
- A checkout of the [Filby repository](https://github.com/acuminous/filby), with its dependencies installed by `npm install`

## Starting the sandbox

Run the sandbox from the root of the repository. The command builds the in-memory driver and Filby UI, then starts everything.

```bash
npm run sandbox
```

It prints the addresses it is listening on.

| Address | What is there |
|---------|---------------|
| http://localhost:4100 | Filby UI |
| http://localhost:4101 | The control page and the JSON API |
| http://127.0.0.1:4102 onwards | The stub for each Filby server, in the order the scenario lists them |

Name a [scenario](#scenarios) to start in a state other than `up-to-date`. Options follow `--`, and each changes one of the ports. The stubs take the port given and the ports after it.

```bash
npm run sandbox partially-deployed
npm run sandbox -- --ui-port 4200 --control-port 4201 --stub-port 4210
```

Everything listens on the local machine only. The sandbox stops with an error when a port is in use, and `npm run sandbox -- --help` lists the scenarios. Stop the sandbox with Ctrl+C. It keeps nothing, so the next start returns to the scenario.

## The control page

The control page shows what the driver and each stub hold, and changes them. The Releases page of Filby UI shows the result at its next refresh, which is once a minute, and at once when you press Refresh. Filby UI reads the state of the hooks when a page is loaded, so reload it to see a hook change.

The bar at the top loads a scenario by name, and resets the current one to the state it started in. Both replace the driver, which ends every session. Reload Filby UI afterwards and sign in again, because its Releases page keeps the changes it has already read and a refresh alone would leave the old ones listed. The users and their passwords are listed in the bar. "Act as" chooses the user who proposes, approves, merges and withdraws when you press one of those buttons on the page. The line under the bar reports the outcome of the last thing you did, including a refusal from the driver.

The Driver stub panel is the driver.

| Control | What it does |
|---------|--------------|
| Make something arrive | Adds a change to the branch of the first server, or a draft for it. The migrations are numbered after the highest on any branch. A change with no migrations is code only. Unless you give it a package version, an arrival with code takes the patch version after the highest on the server, and an arrival with migrations only takes the highest as it is |
| Faults | Makes one operation of the driver fail, or answer after a wait, until you restore it. `listChanges` is the operation that reads a branch for the Releases page, and `getPackageVersion` reads the package version of each change |

Each server has a panel. The lines at its top give the level its branch has reached, the level the server has applied, the number of changes it has still to apply or to run, the version of each instance and whether it is answering. A Squashed line names the newest merged release while it is one that was squashed and its changes have not arrived. Until they arrive, the branch level and the number of changes to apply count them, although the table of changes does not list them. The tables under them list the drafts and changes, each with its migration levels and its package version.

| Control | What it does |
|---------|--------------|
| Mode | Makes the server answer as usual, accept no connection, answer every request with an HTTP status, or answer with a body that is not valid JSON. "For" limits a status or a malformed body to one group of routes |
| Applied up to | Applies the migrations on the server's branch up to the one chosen, and removes any above it. Choosing the first migration of a change that adds two leaves the change partly applied |
| Versions | Sets the version that each instance reports, separated by commas. Write `none` for an instance that reports no version, and leave the box empty for a server with no instances |
| Hook state | Makes a hook deliver, fail, or give up. Reload Filby UI to see it |
| Propose, Approve, Merge, Withdraw | Acts on a draft, on the changes available from the upstream server, or on the release awaiting approval or merge, as the user chosen in "Act as" |
| Squash release | Merges the release awaiting approval or merge without a merge commit, as that user, in the way a squash on GitHub does. Its changes reach the server's branch, so the server can apply them, but they stay available. The Releases page of the server warns about the release until a later one is merged |

A change reaches a later server only in a release. To put a new change on Staging, make it arrive on Development and propose a release up to it on the Staging panel. Choose another user and approve the release, then merge it as any user. The user who proposed a release cannot approve it, as on GitHub.

## Scenarios

A scenario is a starting state. Each is a JSON file in [`scenarios`](https://github.com/acuminous/filby/tree/main/sandbox/scenarios), named by its file name. All of them have a pipeline of Development, Staging and Production, and the users Rose, Donna and Sarah, whose passwords are their user names. Filby UI shows the three servers as the environments of one service named Park DB, so its pages are at addresses such as `/park-db-staging/releases`. The control page and the JSON API call each server by its own id, such as `staging`.

| Scenario | State |
|----------|-------|
| `up-to-date` | Every change has been released to every server, and every server has applied it |
| `awaiting-deployment` | A release reached Staging two hours ago and Staging has not applied it. Development has one change of its own to apply |
| `partially-deployed` | Staging has applied one of the two migrations in its newest change. Two newer changes on Development wait behind it |
| `not-responding` | Staging accepts no connection, as while it is being deployed. A release is waiting for it |
| `awaiting-approval` | Development has a draft, and a draft that Donna has proposed. Rose has proposed a release to Staging, which blocks a newer change |
| `awaiting-merge` | Development has a draft that Donna proposed and Sarah approved. Rose proposed a release to Staging and Donna approved it. Neither is merged, and the release blocks a newer change |
| `squashed-release` | Rose proposed a release to Staging and Donna approved it. It was then squashed, so Staging has a release that was merged without a merge commit, and its two changes are still available although Staging has applied them. Propose them again, approve and merge to clear the warning |
| `migration-warning` | Two changes are available to Staging with migrations that Development has not applied |
| `code-awaiting-deployment` | A change of code alone has reached Staging, which is still running the version before it. Set the versions of Staging to `1.5.0` to deploy it |
| `code-warning` | Three changes are available to Staging, and Development has deployed none of them. One has migrations, one has code and one has both, so each carries a different warning |
| `package-version-error` | The driver cannot read the package version of any change, because `getPackageVersion` starts with a fault. Restore it on the control page to read them |
| `upstream-version-error` | Development fails when asked for its instances, so Staging cannot tell whether Development runs the code in its available changes |
| `two-versions` | The instances of Staging report two versions, as while a deployment replaces them one at a time |
| `version-error` | Staging answers for its migrations and fails when asked for its instances, so its version cannot be read |
| `failing-hook` | A hook on Production has given up on a notification, and one on Staging is failing |
| `many-pending` | Development has fourteen changes to apply, which is more than Filby UI reads from the driver in one request |
| `sign-in-required` | Nobody can read the changes without signing in, and Sarah can read and cannot act |

### Writing a scenario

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
| `description` | One sentence that the control page and `--help` show |
| `extends` | The name of a scenario to build on |
| `servers` | The servers in the order of the pipeline. Each has a `name`, an optional `branch`, and `from` with the name of the server it receives releases from |
| `users` | The users, each with a `userName`, a `name` and a `password` |
| `access` | What each user and a visitor may do. Without it every user may do everything and a visitor may read the changes |
| `changes`, `drafts`, `releases` | What the driver starts with |
| `state` | What each server's stub starts with, by the server's identifier |
| `faults` | The faults the driver starts with, by operation, as in `{ "getPackageVersion": { "kind": "FAIL" } }`. A fault is `FAIL` with an optional `message`, or `SLOW` with `milliseconds` |
| `ui` | Options passed to Filby UI, such as `{ "releases": { "pageSize": 5 } }` |

The `users`, `access`, `changes`, `drafts` and `releases` are the options and the seed of the in-memory driver, and its [README](https://github.com/acuminous/filby/tree/main/in-memory-driver#the-seed) describes them. They name a server by its identifier, which is its name in lower case, as in `staging`. The driver checks them when the scenario loads, and a scenario that is not valid is refused with the reason.

Give every change and draft a `packageVersion`, and keep the versions from going down along a branch. Give a change that includes code a higher version than the change before it, because Filby UI tells whether a server runs the code by the version alone. A change with migrations only can keep the version. A server that has deployed everything reports the package version of its newest change. The driver refuses a scenario that leaves one out.

A scenario that extends another starts with everything the other has. Its `changes`, `drafts` and `releases` are added after the other's, and its `state` for a server replaces only the keys it gives. Any other key replaces the other's.

A date and time can be written as a time before the scenario is loaded, so that the pages show "2 hours ago" whenever the sandbox is started. `-90s`, `-45m`, `-2h` and `-3d` are seconds, minutes, hours and days. An ISO 8601 date and time is used as it is.

A server can be a real Filby server. Give it a `url` in `servers`, as in `{ "name": "Development", "branch": "main", "url": "http://localhost:3000" }`. Filby UI then shows its projections, entities, enums and hooks. The sandbox starts no stub for it and ignores any `state` for it, and its panel on the control page has no server controls.

### The state of a server

| Key | Default | Meaning |
|-----|---------|---------|
| `level` | `"ALL"` | How far the server has applied the migrations on its branch. A number is the highest level it has applied. `"ALL"` is every migration and `"NONE"` is none. An object gives one of these for each namespace, as in `{ "default": 7, "prices": "ALL" }` |
| `versions` | `[]` | The version that each instance reports, with `null` for an instance that reports none |
| `hooks` | `[]` | The hooks. Each has a `name`, a `projection` with a `name` and a `version`, and optionally a `description`, an `event` and a `state` of `OK`, `FAILING` or `GAVE_UP` |
| `mode` | `"ANSWERING"` | `"SILENT"`, `"MALFORMED"`, or `{ "kind": "STATUS", "status": 503 }` |
| `routes` | `{}` | A mode for one group of routes, as in `{ "instances": { "kind": "STATUS", "status": 500 } }` |

A migration that the scenario counts as applied is dated ten minutes after its change reached the server.

## What the stubs do

### The driver

The driver is the [in-memory driver](https://github.com/acuminous/filby/tree/main/in-memory-driver), created with its [controller](https://github.com/acuminous/filby/tree/main/in-memory-driver#controlling-the-driver). Filby UI is given the driver itself, in the same process, so it reads whatever the controller has changed. Users sign in with a user name and a password, and what they may do comes from the scenario.

### The Filby servers

Each stub answers the routes of a Filby server's admin API that the Releases page and the menu read. It answers in the shapes that Filby does.

| Route | Answer |
|-------|--------|
| `/admin/migrations` | The applied migrations, most recently applied first, in pages. Three of Filby's own migrations are always among them, in the `filby` namespace |
| `/admin/instances` | One instance for each version |
| `/admin/status` and `/admin/hooks/<name>/status` | The delivery status of the hooks |
| `/admin/hooks` and `/admin/hooks/<name>` | The hooks |
| `/admin/projections`, `/admin/entities`, `/admin/enums` | An empty list |
| Anything else | 404 |

A stubbed server therefore has a Hooks page and a Releases page, and its other pages are empty.

| Mode | What Filby UI sees |
|------|--------------------|
| `ANSWERING` | The answers above |
| `SILENT` | No connection is accepted, as while a server is being deployed. Filby UI shows "Not responding" for a minute and then an error |
| `STATUS` | Every request is answered with the chosen status, from 400 to 599. Filby UI treats 502, 503 and 504 as a server that is not responding, and reports any other at once |
| `MALFORMED` | Every request is answered with 200 and a body that is not valid JSON |

`STATUS` and `MALFORMED` can be limited to one group of routes, which leaves the rest answering. The groups are `migrations`, `instances`, `status` and `declarations`, where `declarations` is the projections, entities, enums and hooks. A failure on `instances` alone is a server whose version cannot be read. A status of 404 on `instances` is a server on a version of Filby from before that route, which Filby UI shows with no version and no error.

## The JSON API

The control page works through a JSON API on the same port, so a script can do everything the page does. `GET /api/state` returns `{ "state": ... }`. Every other request is a `POST` with a JSON body and the content type `application/json`. It answers 200 with the new state, or 400 with `{ "error": "..." }` and changes nothing.

| Request | Body | What it does |
|---------|------|--------------|
| `POST /api/scenario` | `{ "name": "partially-deployed" }` | Loads a scenario |
| `POST /api/reset` | `{}` | Loads the current scenario again |
| `POST /api/driver/changes` | `{ "server": "development", "author": "rose", "title": "Pitch prices" }` | Makes a change arrive, and answers with its `id` |
| `POST /api/driver/drafts` | The same | Makes a draft arrive, and answers with its `id` |
| `POST /api/driver/actions` | `{ "user": "donna", "action": "approveRelease", "server": "staging", "release": "release-1" }` | Acts as a user, and answers with the driver's `result` |
| `POST /api/driver/faults` | `{ "operation": "listChanges", "kind": "FAIL" }` | Sets or removes a fault |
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

A test loads a scenario, opens Filby UI, changes the state through the API and reads the result. Load the scenario before opening the page, for the reason given under [The control page](#the-control-page). This Playwright script makes Staging stop answering and checks the Releases page.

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

## Development

```bash
npm test --workspace sandbox
npm run lint
```

The control page is [`public/index.html`](https://github.com/acuminous/filby/blob/main/sandbox/public/index.html) with one script and one stylesheet. It has no build step and shares no code with Filby UI. The sandbox reads the three files each time they are requested, so a change to them shows when the page is reloaded.

## License

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/sandbox/LICENSE.txt).
