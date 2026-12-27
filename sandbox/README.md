[![Sandbox CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/sandbox-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/sandbox-ci.yml)
[![Node.js 22.15 or later](https://img.shields.io/badge/node-%3E%3D22.15-43853d?style=flat-square)](package.json)
[![ISC licence](https://img.shields.io/badge/licence-ISC-blue?style=flat-square)](LICENSE.txt)

# Filby Sandbox

The Sandbox is a local test environment for [Filby UI](../ui/README.md). It lets you reproduce situations that would otherwise be difficult to arrange, such as a partially deployed release, an unresponsive server or multiple instances of a service running different versions. You can test how Filby UI responds to these situations without setting up a database, a source control account or a deployment pipeline.

The Sandbox runs Filby UI with the [In-Memory Driver](../in-memory-driver/README.md) and simulated Filby servers. You can independently control which changes have been merged into each branch, which migrations each server has applied and which versions of the application are running. A collection of predefined [scenarios](#scenarios) provides starting points for your tests. Use the [control page](#the-control-page) for manual testing or the [JSON API](#the-json-api) to automate your tests.

<p align="center">
  <a href="docs/control-page.png"><img src="docs/control-page.png" alt="The Sandbox control page showing the simulated repository and the Development, Staging and Production servers."></a><br>
  <em>The Sandbox control page showing a partially deployed release. Staging has applied the first of two migrations in the Catalogue 2027 change.</em>
</p>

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
- [Licence](#licence)

## Prerequisites

The Sandbox is part of the [Filby repository](../README.md) and is not published to npm. You’ll need Node.js 22.15 or later and a local checkout of the repository. Install the dependencies from the repository root.

```bash
npm ci
```

## Starting the sandbox

From the repository root, start the Sandbox with the `partially-deployed` scenario shown above. The command builds the In-Memory Driver and Filby UI before starting the Sandbox.

```bash
npm run sandbox partially-deployed
```

1. Open the [control page](http://localhost:4101) and follow the *Releases page of Staging* link to Filby UI.
2. Notice that *Catalogue 2027* is partially deployed. This blocks two subsequent changes, *Pitch prices* and *Summer offers*.
3. Return to the control page. In the Staging panel, select migration 8 under *Applied up to* and choose *Apply*.
4. Return to Filby UI and choose *Refresh*. *Catalogue 2027* is now deployed and both subsequent changes are available for release.

Stop the Sandbox with Ctrl+C. It discards any changes you made, so you can repeat the test from the same starting point. To start with the default `up-to-date` scenario, omit the scenario name.

```bash
npm run sandbox
```

The Sandbox listens only on the local machine and prints the addresses when it starts.

| Default address | Purpose |
| --- | --- |
| [http://localhost:4100](http://localhost:4100) | Filby UI |
| [http://localhost:4101](http://localhost:4101) | Control page and JSON API |
| http://127.0.0.1:4102 onwards | One simulated Filby server per port, in the order listed in the scenario |

If a port is already in use, the Sandbox stops with an error. Use `npm run sandbox -- --help` to list the options and scenarios. To change the ports, pass the options after `--`. The simulated servers use consecutive ports starting at `--stub-port`.

```bash
npm run sandbox -- --ui-port 4200 --control-port 4201 --stub-port 4210
```

## The control page

Use the [control page](http://localhost:4101) to change the simulated repository and servers while Filby UI is running. The *Releases* page refreshes once a minute. Choose *Refresh* to see the effect of a change immediately. Filby UI reads the state of hooks when it loads a page, so reload the page in your browser to see changes to hooks.

Choose a scenario and select *Load* to switch scenarios, or *Reset* to restore the current scenario to its starting point. Both actions replace the driver and end all sessions. Reload Filby UI in your browser and sign in again if needed. Choosing *Refresh* alone would leave changes from the previous scenario on the *Releases* page.

The bar at the top lists the usernames and passwords for signing in to Filby UI. Use *Act as* to choose who performs actions on the control page. For example, you can approve a release as Donna Noble while signed in to Filby UI as Rose Tyler. The line below the bar shows the outcome of each action, including any refusal from the driver.

Use the *Driver stub* panel to add changes and drafts to the repository or simulate a problem with the driver.

| Control | What it does |
| --- | --- |
| Make something arrive | Adds a change or draft to the first branch in the pipeline. New migrations are numbered after the highest migration on any branch. Set Migrations to 0 for a code-only change. |
| Faults | Makes a driver operation fail or respond slowly until you restore it. For example, listChanges reads changes on a branch and getPackageVersion reads the package version of a change. |

If you leave *Package version* blank, the Sandbox uses the highest version among the server’s changes and drafts. It increments the patch version if the change includes code. For example, if the highest version is 1.5.0, a change containing only migrations keeps version 1.5.0 and a change that includes code gets version 1.5.1.

Each server has a panel showing the latest migration on its branch, the last migration the server has applied and the number of pending changes. You can also see whether the server is responding and which version each instance is running. The tables below the controls list drafts and changes with their migration levels and package versions.

| Control | What it does |
| --- | --- |
| Mode | Makes the server respond normally, refuse connections, return an HTTP error or send invalid JSON. Use For to limit an error or invalid response to a group of routes. |
| Applied up to | Applies migrations up to the selected level and removes any above it. Select the first of two migrations in a change to simulate a partial deployment. |
| Versions | Sets the version each instance reports. Separate versions with commas, enter none for an instance that reports no version or leave the field blank for a server with no instances. |
| Hook state | Simulates successful delivery, repeated failures or a hook giving up on a notification. |
| Propose, Approve, Merge, Withdraw | Performs the selected action on a draft or release as the user chosen under Act as. |
| Squash release | Simulates merging a release without a merge commit. The server can apply its migrations, but Filby UI still lists the changes as available and warns about the release. |

To promote a new change from Development to Staging, add it to Development and propose a release up to that change in the Staging panel. The proposer cannot approve their own release. Choose another user under *Act as*, approve the release and then merge it.

If the latest release was squashed, the *Squashed* entry identifies it. Its changes count towards the branch level and any pending deployments even though they are missing from the branch’s table of changes. To clear the warning in Filby UI, propose another release containing the same changes, approve it and choose *Merge release*.

## Scenarios

Each scenario defines the starting point for a test and takes its name from a JSON file in the [scenarios directory](scenarios). The supplied scenarios all use the same Park DB service, with a pipeline from Development through Staging to Production. Filby UI uses the service and environment names in its URLs, such as `/park-db-staging/releases`. The control page and JSON API identify each server by its ID, such as `staging`. The three users are Rose Tyler, Donna Noble and Sarah Jane Smith, whose passwords match their usernames (`rose`, `donna` and `sarah`).

| Scenario | State |
| --- | --- |
| up-to-date | Every server has deployed every change. |
| awaiting-deployment | Staging has yet to deploy a release merged two hours ago. Development has one more change to deploy. |
| partially-deployed | Staging has applied one of the two migrations in Catalogue 2027. This blocks two newer changes from Development. |
| not-responding | Staging refuses connections while a release awaits deployment. |
| awaiting-approval | Development has two drafts, one proposed by Donna. Rose has proposed a release to Staging, blocking a newer change. |
| awaiting-merge | Sarah has approved Donna’s draft on Development and Donna has approved Rose’s release to Staging. Both await a merge. The release blocks a newer change. |
| squashed-release | Staging has applied both changes in a release merged without a merge commit. Filby UI still lists them as available. |
| migration-warning | Two changes available to Staging contain migrations that Development has yet to apply. |
| code-awaiting-deployment | A code-only change has reached the Staging branch. Staging still runs the previous version. Set its version to 1.5.0 to deploy the change. |
| code-warning | Three changes are available to Staging before deployment to Development. One contains migrations, one contains code and one contains both. Each carries a different warning. |
| package-version-error | A fault in getPackageVersion prevents the driver from reading package versions. Restore the operation on the control page to clear the fault. |
| upstream-version-error | The request for instances on Development fails, so Filby UI cannot tell whether Development is running the code available to Staging. |
| two-versions | Staging runs two versions across three instances, as it might during a rolling deployment. |
| version-error | Staging reports its applied migrations but fails to return its instances, so Filby UI cannot determine its version. |
| failing-hook | A hook on Production has given up on a notification and one on Staging is failing. |
| many-pending | Development has fourteen pending changes, more than Filby UI reads in one request. |
| sign-in-required | Users must sign in to see changes. Sarah has read-only access. |

### Writing a scenario

Add a JSON file to the [scenarios directory](scenarios) and reload the control page to see it in the list. Use lower-case letters, digits and hyphens in the filename. For example, save the following as `scenarios/pitch-prices.json` to extend `up-to-date` with a change on Development and Staging. Staging is running the new version of the application but has yet to apply migration 7.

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
| --- | --- |
| description | A sentence describing the scenario, shown on the control page and by the --help option. |
| extends | The name of the scenario to build on. |
| servers | Servers in pipeline order. Each has a name and an optional branch. Use from to name the server it receives releases from. |
| users | Users with a userName, name and password. |
| access | Permissions for each user and for visitors. By default, signed-in users can perform all actions and visitors can read changes. |
| changes, drafts, releases | The initial contents of the repository. |
| state | The initial state of each simulated server, keyed by server ID. |
| faults | Driver operations that should fail or respond slowly when the scenario loads. |
| ui | Options passed to Filby UI, such as the number of changes to display per page. |

The In-Memory Driver reference describes [users and access](../in-memory-driver/REFERENCE.md#users-and-access) and how to [seed the repository](../in-memory-driver/REFERENCE.md#seeding-the-repository) with changes, drafts and releases. In a Sandbox scenario, put these fields at the top level and refer to each server by its ID, such as `staging`. The driver validates them when the scenario loads.

Every change and draft needs a `packageVersion`. Versions must never decrease along a branch. Filby UI uses the version to determine whether a server is running a change that includes code, so give each such change a higher version than its predecessor. A change containing only migrations can keep the previous version. A fully deployed server reports the version of its most recent change.

When you extend a scenario, the Sandbox appends your `changes`, `drafts` and `releases` to the existing lists. For each server, it overrides only the fields you specify in `state`. This is why the example above changes the migration level and version on Staging while retaining its hooks. Other top-level fields replace the inherited values in full.

Use relative times to keep a scenario current whenever you load it. For example, `-2h` makes a change appear two hours old. You can also specify seconds (`-90s`), minutes (`-45m`) or days (`-3d`). Use an ISO 8601 timestamp for a fixed date and time.

To simulate a driver fault, specify `FAIL` with an optional `message` or `SLOW` with a delay in `milliseconds`. For example, these settings make the driver fail to read package versions and limit the *Releases* page to five changes per request.

```json
{
  "extends": "up-to-date",
  "faults": { "getPackageVersion": { "kind": "FAIL" } },
  "ui": { "releases": { "pageSize": 5 } }
}
```

To use a real Filby server, give its entry in `servers` a `url`, for example `{ "name": "Development", "branch": "main", "url": "http://localhost:3000" }`. Filby UI can then display its projections, entities, enums and hooks. The Sandbox ignores any `state` for that server and omits its simulation controls from the control page.

### The state of a server

| Key | Default | Meaning |
| --- | --- | --- |
| level | "ALL" | The highest migration level applied, either for the server or for each namespace. Use "ALL" for every migration or "NONE" for none. |
| versions | [] | One version per instance. Use null for an instance that reports no version. |
| hooks | [] | Each hook needs a name and a projection with a name and version. Optional fields are description, event and state. Valid states are OK, FAILING and GAVE_UP. |
| mode | "ANSWERING" | How the server responds to requests. Choose ANSWERING, SILENT, MALFORMED or a STATUS object with an HTTP status code. |
| routes | {} | Overrides the server’s response mode for individual groups of routes. |

For example, the following scenario applies migrations up to level 7 in the `default` namespace and all migrations in `prices`. Staging returns HTTP 500 when Filby UI requests its instances and responds normally to other requests. The Sandbox dates each applied migration ten minutes after the change reached the server.

```json
{
  "extends": "partially-deployed",
  "state": {
    "staging": {
      "level": { "default": 7, "prices": "ALL" },
      "routes": { "instances": { "kind": "STATUS", "status": 500 } }
    }
  }
}
```

## What the stubs do

### The driver

The Sandbox creates an [In-Memory Driver](../in-memory-driver/README.md) and its [controller](../in-memory-driver/REFERENCE.md#controlling-the-driver). Filby UI uses the same driver instance, so it sees changes made through the controller on its next request. Users sign in with a username and password and have the permissions defined by the scenario.

### The Filby servers

Each simulated server, or stub, implements the parts of Filby’s admin API that Filby UI uses to display releases and hooks. The *Projections*, *Entities* and *Enums* pages are empty.

| Route | Response |
| --- | --- |
| /admin/migrations | Applied migrations in pages, most recent first. Includes three of Filby’s own migrations in the filby namespace. |
| /admin/instances | One instance for each configured version. |
| /admin/status and /admin/hooks/{name}/status | Delivery status for all hooks or a named hook. |
| /admin/hooks and /admin/hooks/{name} | All hook definitions or a named hook. |
| /admin/projections, /admin/entities, /admin/enums | An empty list. |
| Anything else | HTTP 404. |

Change the server’s mode to test how Filby UI handles a failure.

| Mode | What Filby UI sees |
| --- | --- |
| ANSWERING | The responses listed above. |
| SILENT | The server refuses connections. Filby UI shows “Not responding” for a minute and then displays an error. |
| STATUS | The server returns an HTTP status from 400 to 599. Filby UI treats 502, 503 and 504 as an unresponsive server and reports other errors immediately. |
| MALFORMED | The server returns HTTP 200 with a body that is not valid JSON. |

You can limit `STATUS` and `MALFORMED` to one group of routes. The groups are `migrations`, `instances`, `status` and `declarations`. The last group covers projections, entities, enums and hooks. For example, an HTTP 500 error on `instances` alone prevents Filby UI from reading the server’s version. An HTTP 404 on the same route simulates an older version of Filby that predates the route, so Filby UI displays neither a version nor an error.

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
