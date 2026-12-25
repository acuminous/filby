[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=ui&style=flat-square)](https://codecov.io/gh/acuminous/filby)
[![Node version](https://img.shields.io/node/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![Licence](https://img.shields.io/npm/l/@filby/ui.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)

# Filby UI

Explore the data a Filby service publishes. Browse projections (views of the data) and inspect the fields and related records they return. See what’s in force now, compare snapshots and preview scheduled updates.

Copy the API request to run it yourself. You can copy or download the results as JSON. Projections without nested lists also support CSV.

[![Filby UI showing the navigation sidebar, search bar, filters and a diagram of related data](https://raw.githubusercontent.com/acuminous/filby/main/docs/images/parks-detailed-design-preview.jpg)](https://github.com/acuminous/filby/blob/main/docs/images/parks-detailed-design.jpg)

*Filby UI in the browser. Select the screenshot to see the full page.*

## Contents

- [Prerequisites](#prerequisites)
- [Launching](#launching)
- [Configuration](#configuration)
- [Drivers](#drivers)
  - [Installing a driver](#installing-a-driver)
  - [Signing in](#signing-in)
  - [Releases](#releases)
- [Embedding](#embedding)
- [Tutorial](#tutorial)
- [Development](#development)
- [License](#license)

## Prerequisites

- Node.js 22.15 or later
- Docker with Compose to run the holiday park example

## Launching

Launch Filby UI from the root of a Filby repository checkout using the configuration supplied with the holiday park example. Inside the checkout, `npx` runs the checkout's own copy of Filby UI. The example signs users in through the in-memory driver, which is also part of the repository. Install the dependencies and build both before launching.

```bash
npm ci
npm run build --workspace in-memory-driver
npm run build --workspace ui
npx @filby/ui --config examples/holiday-park/filby-ui.json
```

The UI needs a running Filby service to display data. The supplied configuration connects to the holiday park service on port 3000. Start that service in a second terminal from the repository root.

```bash
npm run example:holiday-park
```

Once the service is running, open the UI at [localhost:4000](http://localhost:4000). To sign in, choose Sign in to In-Memory Repository and enter the user name `ada` and the password `ada`.

## Configuration

To connect to your own service, use an application running Filby Framework 1.0 or later with its [projection API](https://github.com/acuminous/filby/tree/main/framework#serving-over-http) and [administrative API](https://github.com/acuminous/filby/tree/main/framework#admin-api) mounted. Save a `filby-ui.json` with its name and URL.

```json
{
  "servers": [{ "name": "Reference data", "url": "http://localhost:3000" }]
}
```

```bash
npx @filby/ui --config filby-ui.json
```

The launcher resolves the configuration path from the working directory. Set `PORT` to change the UI’s listening port from 4000.

The launcher and `createUi` use the same options.

| Option | Default | Purpose |
| --- | --- | --- |
| servers | Required | Services in menu order. Opening the UI at its root shows the first service's projections. |
| basePath | Root | Mount path of the UI itself, for example /ui. Set this to match the path your application serves. |
| drivers | | Options for each driver that a server's source names, keyed by the driver's name. See [Drivers](#drivers). |
| releases | | How the Releases pages read and refresh. See [Releases](#releases). |

Each server entry takes a `name` and either `filby` or `url`.

| Property | Default | Purpose |
| --- | --- | --- |
| name | Required | Display name and source of the server id in UI links. |
| filby | | Initialised Filby instance for in-process access. |
| url | | Address of a remote Filby application. |
| apiPath | /api | For a URL entry, where the application mounts fetchProjections. |
| adminPath | /admin | For a URL entry, where the application mounts fetchAdmin. |
| headers | | For a URL entry, headers sent with every upstream request. |
| source | | Where the server's changes are kept, and the driver that reads them. See [Drivers](#drivers). |
| release | | The server that this one receives releases from, as `{ "from": "<name>" }`. See [Drivers](#drivers). |

## Drivers

A team's changes are kept in a system outside Filby, such as a source control service. A driver connects Filby UI to that system, so that users can sign in to it from the UI as themselves. A driver is a package of its own, and the UI works without one.

Give a server a `source` to say where its changes are kept. The `source` names the driver's package as `driver`, and holds whatever that driver needs to find this server's changes, such as a repository and a branch. A server that receives its changes from another server also has a `release`, which names that server. The server it names is called its upstream. In this example, changes enter at Staging and are released from there to Production.

```json
{
  "servers": [
    {
      "name": "Staging",
      "url": "https://staging.example.com",
      "source": { "driver": "@example/repository-driver", "repository": "example/reference-data", "branch": "main" }
    },
    {
      "name": "Production",
      "url": "https://prod.example.com",
      "source": { "driver": "@example/repository-driver", "repository": "example/reference-data", "branch": "production" },
      "release": { "from": "Staging" }
    }
  ],
  "drivers": {
    "@example/repository-driver": { "organisation": "example" }
  }
}
```

A server with a `source` and no `release` is the first server of a pipeline. A server and its upstream use the same driver, and the upstream has a `source` of its own. Servers still appear in the menu in the order the file lists them, which need not be the order of a pipeline.

Options that belong to a driver as a whole go under `drivers`, keyed by the name that `source.driver` gives. The driver's own documentation lists its options and the keys it reads from a `source`. Filby UI passes both to the driver and keeps them from the browser. The [in-memory driver](https://github.com/acuminous/filby/tree/main/in-memory-driver#readme) keeps users and changes in memory for examples and tests, and the holiday park example uses it.

Filby UI checks the configuration as it starts, and stops with a message that names the server or the driver at fault.

### Installing a driver

The launcher imports each package that a `source` names before it serves the UI. It looks for the package from the directory of the configuration file, and then beside Filby UI itself. Install the driver in the project that holds the configuration file.

```bash
npm install @filby/ui @example/repository-driver
npx filby-ui --config filby-ui.json
```

`npx` can also fetch the driver with the UI, with nothing installed beforehand.

```bash
npx -p @filby/ui -p @example/repository-driver filby-ui --config filby-ui.json
```

When a package is not installed, the launcher stops and prints both commands for that package. It also stops when a driver was built for a version of the [driver interface](https://github.com/acuminous/filby/tree/main/driver-interface#versions) that is not compatible with the UI's own.

### Signing in

While a driver is configured and nobody is signed in to it, a banner at the top of every page holds a button named after the driver's system, such as Sign in to In-Memory Repository. The banner stays in view as the page scrolls. With more than one driver, it holds a button for each one that has nobody signed in.

How a user signs in depends on the driver.

| Method | What the user does |
| --- | --- |
| Password | Enters a user name and a password in the banner. |
| Device | Enters the code that the banner shows at the link beside it, on any device. The UI checks as often as the driver asks, and signs the user in once the code is accepted. |
| Redirect | Follows the system's own sign-in page, which returns to the page the user left. |

When a sign-in is refused, the banner shows the reason that the system gave. Once a user is signed in, the foot of the menu shows their name with Sign out beside it.

The UI's server keeps each driver's session in a cookie that scripts in the page cannot read, limited to the UI's base path. The cookie lasts until the user signs out or closes the browser. Serve the UI over https anywhere other than a developer's own machine. Behind a proxy that ends the https connection, have the proxy send `X-Forwarded-Proto: https`, so that the cookie is marked as secure.

### Releases

A server with a `source` has a Releases entry in its menu. The page lists the newest changes that the driver finds on the server's branch, and compares them with the migrations the server reports as applied. Use it to see what a server has been given and whether it has applied it.

The list starts at the newest change and ends with the most recent deployed release. Every change that the server has not yet fully applied is above that release, so the page shows what is outstanding and the last thing that arrived, and nothing older. The most recent deployed release is the release that carried the newest change whose migrations the server has all applied, and every change in that release is shown. On the first server of a pipeline, where changes arrive without a release, the list ends with that one change.

Under the title is the server's branch, after the branch of its upstream where it has one, as in `main → staging`. The number beside the database icon is the highest migration level on the server's branch. The bar above the table names the server, with the highest migration level that the server has applied. At its right is the number of changes that are pending, after an upward arrow, or a tick and Up to date when there are none.

After the migration level, beside a package icon, is the version of the application that the server is running. Each running instance of the application reports its version to Filby, as [Instances](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#instances) describes, and the page reads the list with the migrations. When the instances report different versions, as they can part-way through a deployment, the bar shows the lowest and the highest, as in 1.4.2 – 1.5.0. Versions are ordered as semantic versions. A version that is not a semantic version is shown as it was reported, and counts as lower than one that is. The bar has no version when no instance reports one, or when the server has no list of instances to read. If the list cannot be read for another reason, such as a 500 response or an answer that is not a list of instances, a message under the branches says so, as in Error retrieving Staging server package version. The bar keeps the version that the page last read, or has none if it has not read one since it opened. The message goes, and the version is brought up to date, the next time the list is read. The rest of the page works as usual.

When the page opens it asks the driver once, for the newest ten changes. If those reach the end of the most recent deployed release, or the end of the branch, the list is complete. Otherwise Next on the last page asks the driver for ten more, so every change that is not yet deployed can be reached. Until the list is complete the paging control shows the rows in view without a total. A server applies migrations in level order, so the count is exact once the page has read one deployed change. Before that it is a minimum, as in 10+ changes pending. The bar shows no count while the page has read neither a pending change nor a deployed one. The branch's migration levels come from the changes the page has read, so a namespace appears there once one of its changes has been read.

Each row is one change, with the levels of the migrations it adds, a link to each migration file, its author and its approver. Type says whether the change holds migrations, code or both.

| Status | Meaning | Time beneath |
| --- | --- | --- |
| Awaiting deployment | The change adds migrations, and the server has applied none of them. | When the change was merged. |
| Partially deployed | The change adds several migrations, and the server has applied some of them. Each migration that is not applied has an amber mark. | When the change was merged. |
| Deployed | The server has applied every migration the change adds. | When the server applied them. |
| Merged | The change adds no migrations. | When the change was merged. |

A status describes migrations only. An applied migration shows that the migration reached the database, and does not show which build of the application is running, so a change with no migrations stays Merged. A change that a release carried to the server also names who proposed and who approved the release.

The page reads the branch and the server again every 60 seconds, and counts down to the next reading. Refresh reads both at once. Nothing is read while the browser tab is hidden, and the page catches up when the tab is shown again. While the page stays open it keeps the changes it has read, including those reached with Next, so a refresh asks the driver only for the changes that are newer than those. Signing in or out starts the reading again.

What a visitor sees before signing in depends on the driver. Where the driver shows nothing without a signed-in user, the page has a sign-in button in place of the table.

A server that stops answering may be restarting after a deployment. The page treats a refused connection, a request that times out and a 502, 503 or 504 response in this way. It keeps the rows, the statuses, and the server's migration level and version as it last confirmed them, and the bar above the table says Not responding in place of the count. The page then asks the server again every 10 seconds, without asking the driver, and counts down to each attempt. It returns to normal as soon as the server answers. After 1 minute without an answer it shows the error in place of the table and stops asking, and Refresh starts again. A page that opens while the server is not answering lists the changes with no status until the server answers. Any other failure to read the migrations, such as a 404 or a 500, is shown as an error at once.

The `releases` option changes these figures for every server. Write a duration as a string such as `30s` or `5m`, in [parse-duration](https://www.npmjs.com/package/parse-duration) syntax. Filby UI checks each value as it starts, and stops with a message that names the option, the value it was given and what is allowed.

| Property | Default | Purpose |
| --- | --- | --- |
| refreshInterval | 1m | How often a Releases page reads the branch and the server again. Use 0s to stop it refreshing by itself. The page then has no countdown, and reads again only when Refresh is pressed. |
| retryInterval | 10s | How often the page asks a server that is not responding. These requests go to the server and not to the driver, so they continue when refreshInterval is 0s. |
| retryTimeout | 1m | How long the page keeps asking a server that is not responding before it shows the error. |
| pageSize | 10 | How many changes the page asks the driver for at a time, as a whole number from 5 to 100. |

```json
{
  "servers": [{ "name": "Staging", "url": "https://staging.example.com", "source": { "driver": "@example/repository-driver" } }],
  "releases": { "refreshInterval": "5m", "pageSize": 20 }
}
```

The server must run Filby Framework 1.1 or later, which adds the [list of applied migrations](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#applied-migrations) that the page reads. A migration is matched by its namespace and level. With more than one namespace, each level on the page is shown with its namespace. Filby's own migrations are not counted.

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

`createUi` imports no packages, so an application supplies each [driver](#drivers) itself. Import the driver's `createFilbyDriver` function and pass it under the name that the servers give as `source.driver`, with the driver's options.

```js
import { createFilbyDriver } from '@example/repository-driver';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Reference data', filby, source: { driver: 'repository', repository: 'example/reference-data', branch: 'main' } }],
  drivers: { repository: { factory: createFilbyDriver, options: { organisation: 'example' } } },
});
```

A driver with no options can be passed as the function alone. A driver that the application has already created can be passed in place of the function, and must then know each server by the id in its UI links, such as `reference-data`.

The sign-in routes accept a request only from a page of the UI itself, so serve the UI and its routes from one origin.

## Tutorial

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

## License

[ISC](LICENSE.txt)
