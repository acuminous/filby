[![Node.js CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/sandbox-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/sandbox-ci.yml)
[![Node.js 22.15 or later](https://img.shields.io/badge/node-%3E%3D22.15-brightgreen?style=flat-square)](https://nodejs.org/)
[![Licence](https://img.shields.io/badge/licence-ISC-blue?style=flat-square)](https://github.com/acuminous/filby/blob/main/sandbox/LICENSE.txt)

# Filby sandbox

Reproduce a partial deployment, an unresponsive server or a failed hook in Filby UI. The sandbox runs the UI, an in-memory driver and simulated Filby servers locally. Change their state from a control page or the JSON API. You need neither a database nor a GitHub account.

[![The control page, with the repository above a panel for each of the three servers](https://raw.githubusercontent.com/acuminous/filby/main/sandbox/docs/control-page.png)](https://github.com/acuminous/filby/blob/main/sandbox/docs/control-page.png)

*Partially deployed release on Staging*

## Contents

- [Prerequisites](#prerequisites)
- [Starting the sandbox](#starting-the-sandbox)
- [The control page](#the-control-page)
- [Scenarios](#scenarios)
- [Automating a scenario](#automating-a-scenario)
- [Development](#development)
- [Reference](#reference)
- [Licence](#licence)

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

The default [scenario](#scenarios) is `up-to-date`. Supply a scenario name to change the starting state or pass port options after `--`.

```bash
npm run sandbox partially-deployed
npm run sandbox -- --ui-port 4200 --control-port 4201 --stub-port 4210
```

Everything listens on the local machine only. The sandbox stops with an error when a port is in use, and `npm run sandbox -- --help` lists the scenarios. Stop the sandbox with Ctrl+C. It keeps nothing, so the next start returns to the scenario.

## The control page

Open [the control page](http://localhost:4101) alongside [Filby UI](http://localhost:4100). Try completing a deployment.

1. Load `partially-deployed` on the control page. Reload Filby UI and open the Staging Releases page. One of the two migrations in the latest change is still pending.
2. In the Staging panel, choose the last migration on the branch under “Applied up to”.
3. Press Refresh in Filby UI. Check that the change is deployed and the newer changes are available.

Loading or resetting a scenario replaces the driver and ends all sessions. Reload the UI and sign in again. Choose Act as on the control page to perform actions as a particular user. A different user must approve a release.

Use Mode to simulate a server failure, Versions to model a rolling deployment and Faults to delay or fail a driver operation.

## Scenarios

The scenarios use Development, Staging and Production. Sign in as `rose`, `donna` or `sarah`, using the username as the password. The [scenario files](https://github.com/acuminous/filby/tree/main/sandbox/scenarios) define the initial state.

| Scenario | State |
|----------|-------|
| up-to-date | Every change has been released to every server, and every server has applied it |
| awaiting-deployment | A release reached Staging two hours ago and Staging has not applied it. Development has one change of its own to apply |
| partially-deployed | Staging has applied one of the two migrations in its newest change. Two newer changes on Development wait behind it |
| not-responding | Staging accepts no connection, as while it is being deployed. A release is waiting for it |
| awaiting-approval | Development has a draft, and a draft that Donna has proposed. Rose has proposed a release to Staging, which blocks a newer change |
| awaiting-merge | Development has a draft that Donna proposed and Sarah approved. Rose proposed a release to Staging and Donna approved it. Neither is merged, and the release blocks a newer change |
| squashed-release | Rose proposed a release to Staging and Donna approved it. It was then squashed, so Staging has a release that was merged without a merge commit, and its two changes are still available although Staging has applied them. Propose them again, approve and merge to clear the warning |
| migration-warning | Two changes are available to Staging with migrations that Development has not applied |
| code-awaiting-deployment | A change of code alone has reached Staging, which is still running the version before it. Set the versions of Staging to 1.5.0 to deploy it |
| code-warning | Three changes are available to Staging, and Development has deployed none of them. One has migrations, one has code and one has both, so each carries a different warning |
| package-version-error | The driver cannot read the package version of any change, because getPackageVersion starts with a fault. Restore it on the control page to read them |
| upstream-version-error | Development fails when asked for its instances, so Staging cannot tell whether Development runs the code in its available changes |
| two-versions | The instances of Staging report two versions, as while a deployment replaces them one at a time |
| version-error | Staging answers for its migrations and fails when asked for its instances, so its version cannot be read |
| failing-hook | A hook on Production has given up on a notification, and one on Staging is failing |
| many-pending | Development has fourteen changes to apply, which is more than Filby UI reads from the driver in one request |
| sign-in-required | Nobody can read the changes without signing in, and Sarah can read and cannot act |

## Automating a scenario

Load a scenario before opening the page in a browser test. The [JSON API](https://github.com/acuminous/filby/blob/main/sandbox/REFERENCE.md#the-json-api) returns the updated state.

```bash
curl -H 'Content-Type: application/json' -d '{"name":"partially-deployed"}' http://localhost:4101/api/scenario
```

## Development

```bash
npm test --workspace sandbox
npm run lint
```

The control page is [`public/index.html`](https://github.com/acuminous/filby/blob/main/sandbox/public/index.html) with one script and one stylesheet. It has no build step and shares no code with Filby UI. The sandbox reads the three files each time they are requested, so a change to them shows when the page is reloaded.

## Reference

- [Writing a scenario](https://github.com/acuminous/filby/blob/main/sandbox/REFERENCE.md#writing-a-scenario)
- [What the stubs do](https://github.com/acuminous/filby/blob/main/sandbox/REFERENCE.md#what-the-stubs-do)
- [The JSON API](https://github.com/acuminous/filby/blob/main/sandbox/REFERENCE.md#the-json-api)

## Licence

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/sandbox/LICENSE.txt).
