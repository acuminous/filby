[![NPM version](https://img.shields.io/npm/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![Node.js CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/ui-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/ui-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=ui&style=flat-square)](https://codecov.io/gh/acuminous/filby)
[![Node version](https://img.shields.io/node/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![Licence](https://img.shields.io/npm/l/@filby/ui.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)

# Filby UI

Use Filby UI to see which prices, rates or catalogue entries apply on a given date. Compare snapshots, inspect how a projection combines records and copy the HTTP request that returns the data. Download results as JSON or, for projections without nested lists, CSV.

Connect a driver to review changes, approve releases and check what each server has deployed.

[![Filby UI showing the navigation sidebar, search bar, filters and a diagram of related data](https://raw.githubusercontent.com/acuminous/filby/main/docs/images/parks-detailed-design-preview.jpg)](https://github.com/acuminous/filby/blob/main/docs/images/parks-detailed-design.jpg)

*Parks (Detailed) projection design*

## Contents

- [Prerequisites](#prerequisites)
- [Launching](#launching)
- [Configuration](#configuration)
  - [Environments](#environments)
  - [Credentials for a server](#credentials-for-a-server)
- [Drivers](#drivers)
  - [Installing a driver](#installing-a-driver)
  - [Signing in](#signing-in)
  - [Releases](#releases)
- [Embedding](#embedding)
- [Tutorial](#tutorial)
- [Development](#development)
- [Licence](#licence)

## Prerequisites

- Node.js 22.15 or later
- Docker with Compose to run the holiday park example

## Launching

To explore your own service, mount the [projection API](https://github.com/acuminous/filby/tree/main/framework#serving-over-http) and [admin API](https://github.com/acuminous/filby/tree/main/framework#admin-api) with Filby Framework 1.0 or later. Save the service name and URL in `filby-ui.json`.

```json
{
  "servers": [{ "name": "Reference data", "url": "http://localhost:3000" }]
}
```

```bash
npx @filby/ui --config filby-ui.json
```

Open [localhost:4000](http://localhost:4000). To try Filby UI without building a service, run the [holiday park example](#tutorial).

## Configuration

The launcher resolves the configuration path from the working directory. Set `PORT` to change the UI’s listening port from 4000.

The file is JSON, and holds these options. [`createUi`](#embedding) takes the same options in code.

| Option | Default | Purpose |
| --- | --- | --- |
| servers | Required | Services in menu order. Opening the UI at its root shows the first service's projections. |
| basePath | Root | Mount path of the UI itself, for example /ui. Set this to match the path your application serves. |
| drivers | | Options for each driver that a server's source names, keyed by the driver's name. See [Drivers](#drivers). |
| hooks | | Set hooks.refreshInterval to control how often the tables and menu check hook status. The default is 1m. Use 0s for manual refresh. |
| releases | | How the Releases pages read and refresh. See [Releases](#releases). |
| timeFormat | relative | How the Releases pages and the hook tables show a time: relative, such as 3 hours ago, or precise, the date and time. |

Each server entry takes a `name` and a `url`. In code, an entry can take `filby` in place of `url`.

| Property | Default | Purpose |
| --- | --- | --- |
| name | Required | Display name and, with the environment, the source of the server id in UI links. It needs a character from a to z or 0 to 9. |
| environment | | The environment of this server, such as Production. See [Environments](#environments). |
| url | Required | Address of a remote Filby application, starting with http:// or https://. |
| filby | | Initialised Filby instance for in-process access. For createUi only, in place of url. |
| apiPath | /api | For a URL entry, where the application mounts fetchProjections. |
| adminPath | /admin | For a URL entry, where the application mounts fetchAdmin. |
| headers | | For a URL entry, headers sent with every upstream request. Give an Authorization header through the [environment](#credentials-for-a-server), not here. |
| tour | | First-visit tour. Each entry in steps needs a path starting with /, a title and text. An optional target selects an element by CSS selector. |
| source | | Where the server's changes are kept, and the driver that reads them. See [Drivers](#drivers). |
| upstream | | The environment that this server receives releases from, which is another server of the same name. See [Drivers](#drivers). |

The launcher checks the configuration against the package’s JSON schema and reports invalid options by path. Add `$schema` to enable validation and completion in your editor.

```json
{
  "$schema": "./node_modules/@filby/ui/schema.json",
  "servers": [{ "name": "Reference data", "url": "http://localhost:3000" }]
}
```

Keep [server credentials](#credentials-for-a-server) and any secrets your driver requires in environment variables. Use `--env` to load them from a file.

```bash
npx @filby/ui --config filby-ui.json --env .env
```

The file has one `NAME=value` on each line, and the launcher resolves its path from the working directory. The launcher loads it before it reads `PORT` and before it imports a driver. A variable that is already set in the environment keeps its value.

### Environments

When one service runs in several places, give each of its servers the same `name` and its own `environment`.

```json
{
  "servers": [
    { "name": "Park DB", "environment": "Staging", "url": "https://staging.example.com" },
    { "name": "Park DB", "environment": "Production", "url": "https://prod.example.com" },
    { "name": "Pricing", "url": "https://pricing.example.com" }
  ]
}
```

The menu shows the name once as a heading, with a row for each environment beneath it, and the breadcrumb on each page starts with the name and then the environment. A server with no environment is a row of its own. The Releases page calls a server by its environment alone, as in Propose a release to Production, because every server on it shares the name.

The id of a server with an environment comes from both, so the two servers of Park DB are `park-db-staging` and `park-db-production`. Messages that Filby UI prints as it starts call them Park DB (Staging) and Park DB (Production).

### Credentials for a server

A Filby application behind a login needs an `Authorization` header with each request. Filby UI takes it from an environment variable named after the server, so that each server can have its own. The name is `FILBY_UI_<ID>_AUTHORIZATION`, where the id is the one in the server's links, in upper case and with each hyphen as an underscore.

| Server name | Id | Variable |
| --- | --- | --- |
| Staging | staging | FILBY\_UI\_STAGING\_AUTHORIZATION |
| Park DB, with the environment Production | park-db-production | FILBY\_UI\_PARK\_DB\_PRODUCTION\_AUTHORIZATION |
| Pre-prod (EU) | pre-prod-eu | FILBY\_UI\_PRE\_PROD\_EU\_AUTHORIZATION |

The value is the whole header, such as `Bearer abc123`. Filby UI sends it as `Authorization` with every request to that server, in place of an `Authorization` in the server's `headers`. A server with no variable is sent what its `headers` give. This applies to a server with a `url`, whether the UI is started by the launcher or [embedded](#embedding).

```bash
FILBY_UI_STAGING_AUTHORIZATION="Bearer abc123"
```

Renaming a server or its environment changes its id, and so the name of its variable. As it starts, Filby UI prints a warning for each `FILBY_UI_..._AUTHORIZATION` variable that matches no server with a `url`.

## Drivers

You can browse data without a driver. To manage releases, connect Filby UI to the system that holds your changes. The [GitHub driver](https://github.com/acuminous/filby/tree/main/github-driver) uses branches and pull requests. The [in-memory driver](https://github.com/acuminous/filby/tree/main/in-memory-driver) simulates the same workflow for examples and tests.

Each server’s `source` names its driver and supplies server-specific settings. Put shared settings under `drivers`, keyed by package name. For a release from Staging to Production, give both servers the same name and driver, then set Production’s `upstream` to Staging. The first environment has no upstream.

```json
{
  "servers": [
    { "name": "Park DB", "environment": "Staging", "url": "https://staging.example.com", "source": { "driver": "@filby/github-driver", "branch": "staging" } },
    { "name": "Park DB", "environment": "Production", "url": "https://www.example.com", "source": { "driver": "@filby/github-driver", "branch": "production" }, "upstream": "Staging" }
  ],
  "drivers": {
    "@filby/github-driver": {
      "repository": "example/reference-data",
      "clientId": "Iv23xxxxxxxxxxxxxxxx"
    }
  }
}
```

### Installing a driver

The launcher looks for driver packages beside the configuration file, then beside Filby UI. For the example above, [register the GitHub App and build the driver](https://github.com/acuminous/filby/tree/main/github-driver#installing) in a Filby checkout. Replace the repository and client id, save the file in the repository root and run the local launcher.

```bash
node ui/bin/filby-ui.js --config filby-ui.json
```

When a package is not installed, the launcher shows how to install it. It also stops when a driver was built for a version of the [driver interface](https://github.com/acuminous/filby/tree/main/driver-interface#versions) that is not compatible with the UI's own.

### Signing in

Choose the sign-in button for your driver. Each driver determines how you authenticate.

| Method | What the user does |
| --- | --- |
| Password | Enters a user name and a password in the banner. |
| Device | Enters the code that the banner shows at the link beside it, on any device. The UI checks as often as the driver asks, and signs the user in once the code is accepted. |
| Redirect | Follows the system's own sign-in page, which returns to the page the user left. |

When a sign-in is refused, the banner shows the reason that the system gave. Once a user is signed in, the foot of the menu shows their name with Sign out beneath it.

The UI's server keeps each driver's session in a cookie that scripts in the page cannot read, limited to the UI's base path. The cookie lasts until the user signs out or closes the browser. Serve the UI over https anywhere other than a developer's own machine. Behind a proxy that ends the https connection, have the proxy send `X-Forwarded-Proto: https`, so that the cookie is marked as secure.

### Releases

Open Releases to compare a server’s branch with its [applied migrations](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#applied-migrations) and [running instances](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#instances). This requires a driver and Filby Framework 1.1 or later.

![Two available changes and one deployed change on the Production server](https://raw.githubusercontent.com/acuminous/filby/main/docs/images/releases.jpg)

*Production releases*

#### Releasing a change

1. On the first server, propose a draft for review. Once approved and merged, it becomes a change on that server’s branch.
2. On the next server, choose Propose beside the newest change you want to release. The proposal includes every earlier available change. Check the full list before confirming. A change can be available before the upstream server has deployed it.
3. Ask a reviewer to approve the release. Merge it once approved, unless the driver merges on approval. Your deployment pipeline then deploys the merged changes.
4. Check the server’s status before proposing another release. A pending proposal or an incomplete deployment can block the next release.

The driver controls which actions you can take. Withdraw or Reject returns a proposed draft to Draft or closes a release and makes its changes available again. If an action times out, check the refreshed page before trying again.

#### Checking deployment

Filby UI matches migrations by namespace and level. For code changes, increase the application’s package version with each build and have every instance report it. During a rolling deployment the lowest running version determines whether the code has reached every instance.

| Status | Meaning |
| --- | --- |
| Awaiting deployment | No migrations have been applied yet, or the running version is behind |
| Partially deployed | The server has applied some of the change’s migrations |
| Deployed | All migrations are applied and any comparable code version has been reached |
| Merged | The change has no migrations and Filby UI cannot establish which build is running |

Without comparable semantic versions, the page relies on migrations alone. A deployed migration then tells you nothing about the running code. Reusing a version can also make two builds indistinguishable. A count such as 10+ is a lower bound while the UI checks older changes.

If someone squashes or rebases a release on GitHub, the branch can contain the changes while the page still lists them as available. Review the warning, propose the latest affected change and merge the approved release with a merge commit to restore the shared history.

#### Refreshing and troubleshooting

A blue menu marker means you can act. Amber indicates a partial deployment, a release without a merge commit or a failed read that Filby UI is retrying. Red indicates a persistent read failure or a hook that needs attention.

If a server or driver stops responding, Filby UI keeps the last results and disables actions. After the retry timeout, use Refresh to check the server again. Driver reads resume on the normal schedule. If a server version cannot be read, the page may still show the last known version.

Set these options under `releases`. Durations use [parse-duration](https://www.npmjs.com/package/parse-duration) syntax.

| Property | Default | Purpose |
| --- | --- | --- |
| refreshInterval | 1m | Refresh the page and release markers. Use 0s for manual refresh |
| retryInterval | 10s | Delay between retries and time allowed to read a change’s version. Must be positive |
| retryTimeout | 1m | How long to retry before reporting a persistent failure. Must be positive |
| pageSize | 10 | Drafts or changes per request, from 5 to 100 |

## Embedding

Filby UI’s `createUi()` returns a Fetch API handler you can mount in an existing web application. This lets you serve the UI alongside your own routes and apply your application’s authentication and authorisation to the UI.

Install `@filby/ui`. This example mounts the UI at `/ui` in a Hono application with an initialised Filby instance.

```js
import { createUi } from '@filby/ui';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Reference data', filby }],
});

app.all('/ui/*', (c) => ui.fetch(c.req.raw));
```

Open `/ui` on the application. With a Filby instance, the UI reads data in process. To connect to a service running elsewhere, use its URL in the server entry.

`createUi` checks its options against the same schema as the launcher checks a file, and throws an error whose message has a line for each fault. A Filby instance and a driver cannot be written in JSON, so only `createUi` takes them.

`createUi` imports no packages, so an application supplies each [driver](#drivers) itself. Import the driver's `createFilbyDriver` function and pass it under the name that the servers give as `source.driver`, with the driver's options.

```js
import { createFilbyDriver } from '@filby/github-driver';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Reference data', filby, source: { driver: 'repository', branch: 'main' } }],
  drivers: { repository: { factory: createFilbyDriver, options: { repository: 'example/reference-data', clientId: 'Iv23xxxxxxxxxxxxxxxx' } } },
});
```

A driver with no options can be passed as the function alone. A driver that the application has already created can be passed in place of the function, and must then know each server by the id in its UI links, such as `reference-data`.

The routes that sign a user in and out, and those that propose, approve, merge and withdraw, accept a request only from a page of the UI itself, so serve the UI and its routes from one origin. The handler sends `Content-Security-Policy: frame-ancestors 'self'` with every page and with every answer of its own, so only a page of the same origin can show the UI in a frame. What it passes on from a server's API keeps the server's `Content-Type`, `ETag`, `Last-Modified`, `Cache-Control` and `X-Total-Count` headers, with `Location` and `Link` rewritten to the UI's own paths, and no others. It therefore has no `Content-Security-Policy` header.

## Tutorial

From the repository root, run `npm ci` and then `npm run example:holiday-park`. In a second terminal run `npm run example:ui` and open [localhost:4000](http://localhost:4000).

Choose Sign in to In-Memory Stub. Use `rose`, `donna` or `sarah` as both username and password. Propose a release as Rose and approve it as Donna. Staging and Production share a single example service, so both report the same applied migrations.

Inspect projections, compare change sets, trace data to its migration and check hook notifications in the [holiday park tutorial](https://github.com/acuminous/filby/blob/main/tutorials/02-explore-the-holiday-park.md).

## Development

Run these from the repository root:

```bash
npm ci
npm run build --workspace ui
npm test --workspace ui
npm run lint
```

To run a Vite dev server with hot reload against the example service, first start the service with `npm run example:holiday-park`. Then run:

```bash
FILBY_UI_CONFIG=../examples/holiday-park/filby-ui.json npm run dev --workspace ui
```

The development command resolves the config from `ui/` and serves it at the root. Without a config it starts with an empty server list. To test the production launcher against the example, use `npm run example:ui` from the repository root. It builds the UI and serves it on port 4000 by default.

## Licence

[ISC](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)
