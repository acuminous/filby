# Filby UI reference

For installation, a guided tour and examples of each screen, see the [Filby UI guide](README.md). This reference covers the settings in `filby-ui.json`, how Filby UI determines deployment status and how to embed it in another application.

## Contents

- [Configuration file](#configuration-file)
  - [Servers](#servers)
  - [Server IDs and credentials](#server-ids-and-credentials)
  - [Drivers and pipelines](#drivers-and-pipelines)
  - [Refresh and retry settings](#refresh-and-retry-settings)
  - [Guided tours](#guided-tours)
- [Releases](#releases)
  - [Proposals and approvals](#proposals-and-approvals)
  - [Deployment status](#deployment-status)
- [Embedding Filby UI](#embedding-filby-ui)
  - [Supplying drivers](#supplying-drivers)
  - [Access and sessions](#access-and-sessions)
- [Local development](#local-development)

## Configuration file

The launcher reads a JSON file specified by `--config`. Relative paths passed to `--config` and `--env` are resolved from the working directory. Set `PORT` to change the default listening port of 4000. Values already set in the environment take precedence over those in the file supplied with `--env`.

The only required top-level property is `servers`. The following example serves Filby UI at [http://localhost:4000/ui](http://localhost:4000/ui) and connects it to a service whose APIs are mounted at `/data` and `/manage`.

```json
{
  "$schema": "./node_modules/@filby/ui/schema.json",
  "basePath": "/ui",
  "servers": [
    {
      "name": "Park DB",
      "url": "http://localhost:3000",
      "apiPath": "/data",
      "adminPath": "/manage"
    }
  ],
  "timeFormat": "precise"
}
```

| Optional setting | Purpose |
| --- | --- |
| $schema | Give your editor or coding agent the path or URL of the configuration schema. |
| basePath | Serve Filby UI under a path such as /ui. Defaults to the site root. |
| drivers | Supply [shared settings for each driver](#drivers-and-pipelines), keyed by its npm package name. |
| hooks | Set the [refresh interval](#refresh-and-retry-settings) for hook notifications. |
| releases | Set [refresh intervals, retries and page size](#refresh-and-retry-settings) for releases. |
| timeFormat | Display times on Hooks and Releases as relative (the default, for example “3 hours ago”) or precise dates and times. |

The package includes [schema.json](schema.json). Point `$schema` at the installed copy to match your UI version. If the editor needs a URL, use the [schema on the main branch](https://raw.githubusercontent.com/acuminous/filby/main/ui/schema.json) or replace `main` with the release tag, for example `ui-v1.1.0`.

### Servers

Each entry in `servers` needs a `name` and a `url`. Use the service name, such as `Park DB`, and the HTTP or HTTPS address that Filby UI can reach from the machine where it runs. The URL can include a path. For example, a server at `https://example.com/parks` with the default API paths receives requests under `/parks/api` and `/parks/admin`.

| Optional setting | Purpose |
| --- | --- |
| environment | Distinguish deployments of the same service, such as Staging and Production. |
| apiPath | Path to the projection API relative to the server URL. Defaults to /api. |
| adminPath | Path to the admin API relative to the server URL. Defaults to /admin. |
| headers | Send additional HTTP headers with every request to this server. Use an object with a string value for each header. |
| source | Enable releases by specifying the driver and the settings it needs for this server. |
| upstream | Name the environment of the same service that supplies releases to this server. |
| tour | Offer a [guided tour](#guided-tours) the first time someone opens this server. |

### Server IDs and credentials

Filby UI combines the service name and optional environment to form a server ID. It converts the result to lower case, replaces each run of characters outside a–z and 0–9 with a single hyphen and removes leading and trailing hyphens. Each name and environment must contain at least one ASCII letter or digit. IDs must be unique, so `Park DB` and `Park-DB` would clash if they had the same environment.

The ID identifies the server in links and determines the name of its credentials variable. For example, Park DB in Production has the ID `park-db-production`. Its Releases page is at `/park-db-production/releases` under the UI base path, and its credentials come from `FILBY_UI_PARK_DB_PRODUCTION_AUTHORIZATION`. When renaming a service or environment, check both existing links and the variable name.

For a server configured by URL, Filby UI uses the complete value of the variable as the `Authorization` header, overriding any value in `headers`. Without the variable it uses the configured headers. See [Credentials for a server](README.md#credentials-for-a-server) for a `.env` example and [Access and sessions](#access-and-sessions) for the implications of sharing credentials.

### Drivers and pipelines

Set `source.driver` to the name of the driver package. Install it in the project containing `filby-ui.json`. The launcher looks for the package relative to that file, then relative to Filby UI. A server without a `source` still supports browsing data and monitoring hooks.

The [Park DB example](README.md#environments) uses the GitHub Driver. The `drivers` entry holds the repository and app settings shared by all environments. Each server’s `source` identifies the driver and the branch for that environment.

| Setting | Example | Scope |
| --- | --- | --- |
| drivers["@filby/github-driver"].repository | example/reference-data | The repository containing the service and migrations. |
| drivers["@filby/github-driver"].clientId | Iv23xxxxxxxxxxxxxxxx | The GitHub App used to sign in. |
| source.driver | @filby/github-driver | The driver for this server. |
| source.branch | production | The branch deployed to this server. |
| upstream | Staging | The environment from which Production receives releases. |

Use the exact environment name for `upstream`, including capitalisation. Both servers must have the same service name, use the same driver and have their own `source`. A pipeline cannot contain a cycle. The GitHub Driver supports one repository with a single starting environment and a distinct branch for each environment. See [GitHub Driver options](../github-driver/README.md#driver-options) for migration folders, namespaces and the package file.

Other drivers can use different settings. For example, a driver supporting several repositories could take a repository in each server’s `source`. The [driver factory](../driver-interface/REFERENCE.md#driver-factory) receives the shared settings as `options` and each server’s settings separately. Filby UI removes `source.driver` and converts `upstream` to the corresponding server ID.

### Refresh and retry settings

Use durations such as `30s` or `5m`. Setting a refresh interval to `0s` disables periodic refresh for that feature. You can still choose *Refresh*, and the Releases page still retries failed requests. Both retry durations must be positive.

| Setting | Default | Purpose |
| --- | --- | --- |
| hooks.refreshInterval | 1m | How often to check hook notification status. |
| releases.refreshInterval | 1m | How often to check for new changes, proposals and deployments. |
| releases.retryInterval | 10s | Delay between attempts to read migrations or branch changes after a failure. Also limits how long the UI waits for a package version. |
| releases.retryTimeout | 1m | How long to keep retrying at the shorter interval. |
| releases.pageSize | 10 | Number of drafts or changes requested from the driver at a time. Accepts integers from 5 to 100. |

These settings apply to every server. For example, add `"hooks": { "refreshInterval": "30s" }` alongside `servers` to check hooks twice a minute. To change how many drafts or changes Filby UI requests at a time, add `"releases": { "pageSize": 20 }` to the [Park DB configuration](README.md#environments).

### Guided tours

Define `tour.steps` on the server you want to introduce. Each step needs a `path`, `title` and `text`. The path starts with `/` and is relative to the server, so omit the UI base path and server ID. To highlight an element, supply its CSS selector as `target`. The title and text are plain text.

```json
{
  "servers": [
    {
      "name": "Park DB",
      "url": "http://localhost:3000",
      "tour": {
        "steps": [
          {
            "path": "/projections",
            "title": "Data feeds",
            "text": "Each projection is a view of the data your application can request.",
            "target": "table.index"
          },
          {
            "path": "/projections/Catalogue/v1",
            "title": "Catalogue history",
            "text": "Choose a change set to see the prices that applied on a particular date."
          }
        ]
      }
    }
  ]
}
```

A step can open a page on another environment of the same service. Set `environment` on the step, for example `Production`, and give the `path` within that server. The *Tour* button also appears on that server and starts the same tour.

Some pages show more to a signed-in user, such as the drafts and action buttons on *Releases*. To include these in a tour, add a step with `signIn` set to the required user’s ID. Use the step’s `text` to tell the reader what to enter.

The tour highlights the sign-in banner and waits for the reader to sign in as the specified user. If the reader has closed the banner, the tour reopens it first. If someone else is signed in, the tour asks them to sign out first. The tour skips this step if the specified user is already signed in and returns to it if they sign out later.

```json
{ "path": "/releases", "signIn": "rose", "title": "Sign in", "text": "Sign in as rose with the password rose." }
```

The browser records whether it has offered a tour for each server ID. Users can repeat the tour at any time by choosing *Tour*. See the [holiday park configuration](../examples/holiday-park/filby-ui.json) for a tour that visits several screens and both environments.

## Releases

The first environment in a pipeline receives drafts. Merging a draft adds a change to its branch. You can then propose a release containing that change to the next environment, even before the upstream service has deployed it. The destination branch records what should be running and the server reports what is running.

### Proposals and approvals

Proposing a release includes the selected change and every earlier change still available to the destination. The confirmation dialogue lists all the changes in the proposal, including any on other pages. Each destination can have one open release at a time. The driver acts as the signed-in user, subject to the repository’s permissions and review rules.

| Status | Meaning |
| --- | --- |
| Draft | A draft has yet to be proposed for review. |
| Available | The upstream branch contains a change that can be proposed for release. |
| Awaiting approval | Someone has proposed the draft or release for review. |
| Awaiting merge | The draft or release has been approved and still needs to be merged. |
| Blocked by proposal | An open release excludes this change. Complete or withdraw the proposal before making another. |
| Blocked by deployment | A change on the destination branch is still awaiting deployment. |
| Blocked by partially deployed release | The destination server has applied only some of the migrations in a change. |

Some drivers merge on approval. Otherwise, approval and merge are separate actions. *Withdraw* cancels your own proposal and *Reject* cancels someone else’s, subject to permissions. Cancelling a proposal returns a proposed draft to draft status or makes the changes in a release available again. It has no effect on changes already merged.

### Deployment status

Filby UI compares the migrations on a branch with the server’s [applied migrations](../framework/REFERENCE.md#applied-migrations), matching each by namespace and level. It excludes Filby’s internal migrations. For changes that include code, Filby UI also compares the package version in source control with the versions reported by the [running instances](../framework/REFERENCE.md#instances).

| Status | Meaning |
| --- | --- |
| Awaiting deployment | The server has applied none of the new migrations, or it has applied all of them but is still running earlier code. Code-only changes also wait for the new version. |
| Partially deployed | The server has applied some of the change’s migrations and still has others to apply. |
| Deployed | The server has applied the migrations and meets the version requirement where Filby UI can check it. |
| Merged | A code-only change has reached the branch but Filby UI cannot establish whether its code is running. |

For example, a change adds migrations 7 and 8 and updates the application to 1.5.0. After migration 7, the change is *Partially deployed*. After migration 8, it is *Awaiting deployment* if an instance still runs 1.4.0. Once all reporting instances run 1.5.0 or later, it is *Deployed*.

For reliable deployment checks, increment the package version whenever you change code and configure each instance to report its version. During a rolling deployment Filby UI compares the lowest reported version. If successive changes share a version, the version alone cannot establish which code is running. A higher version or an applied migration from that change or a later one can resolve the ambiguity.

If either version is unavailable or cannot be compared as a semantic version, Filby UI uses migrations alone. A change containing both code and migrations can therefore appear *Deployed* once the migrations are applied. For a code-only change, check the deployment directly if the status remains *Merged*.

The pending count includes changes awaiting deployment and partially deployed changes on the destination branch. It excludes drafts and changes still on the upstream branch. A count such as *2+ changes pending* is a lower bound. Filby UI may need to read older changes or resolve package versions before it can give an exact count.

## Embedding Filby UI

`createUi(options)` returns an object with a Fetch API handler, `fetch(request)`. Use it to serve Filby UI alongside existing routes. In this Hono example, `app` is your application and `filby` is an initialised Filby Framework instance.

```js
import { createUi } from '@filby/ui';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Park DB', filby }],
});

app.all('/ui/*', (c) => ui.fetch(c.req.raw));
```

Open `/ui` on the application. Filby UI calls `fetchProjections` and `fetchAdmin` on the instance directly. To reach a remote server instead, supply `url` in place of `filby`. A single UI can use both local and remote servers. Keep the mount path and `basePath` in sync, including when a reverse proxy forwards requests.

### Supplying drivers

The launcher imports driver packages by name. When embedding Filby UI, supply the factory and its options yourself. This example connects an existing Filby instance to the GitHub branch deployed to Production.

```js
import { createUi } from '@filby/ui';
import { createFilbyDriver } from '@filby/github-driver';

const ui = createUi({
  basePath: '/ui',
  servers: [
    {
      name: 'Park DB',
      environment: 'Production',
      filby,
      source: { driver: 'github', branch: 'production' },
    },
  ],
  drivers: {
    github: {
      factory: createFilbyDriver,
      options: {
        repository: 'example/reference-data',
        clientId: 'Iv23xxxxxxxxxxxxxxxx',
      },
    },
  },
});

app.all('/ui/*', (c) => ui.fetch(c.req.raw));
```

The key in `drivers` must match `source.driver`. A factory that needs no options can be passed directly. You can also pass an existing driver instance configured with the same server IDs Filby UI uses. See the [TypeScript definitions](lib/index.d.ts) for the supported forms.

### Access and sessions

Signing in to source control authorises actions in the repository. It does not restrict who can open Filby UI or read data through its API routes. If the data is private, apply your application’s access controls to the whole UI mount, including its API routes. This is particularly important when using shared server credentials.

Serve the UI and its routes from the same origin. Sign-in and release actions require requests from the UI’s own origin, and pages can only be framed by the same origin. Use HTTPS outside local development. If TLS terminates at a reverse proxy, configure it to set `X-Forwarded-Proto: https` so Filby UI marks its session cookies as secure.

Filby UI uses a separate HTTP-only session cookie for each driver, scoped to the UI base path. When a driver keeps sessions in memory, route each user’s requests to the same instance from the start of sign-in. See [GitHub Driver sessions](../github-driver/README.md#sessions-and-sign-out) for its session affinity and sign-out behaviour.

## Local development

For hot reload, start the [holiday park service](../README.md#running-the-holiday-park-example) and run the following command from the repository root in a second terminal.

```bash
FILBY_UI_CONFIG=../examples/holiday-park/filby-ui.json npm run dev --workspace ui
```

The Vite development server resolves this path from the `ui` workspace and serves the UI at the root. Without `FILBY_UI_CONFIG` it starts with an empty server list. Use the [Sandbox](../sandbox/README.md) to reproduce deployment failures and test release actions without a database or source control account.
