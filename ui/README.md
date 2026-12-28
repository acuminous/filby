[![NPM version](https://img.shields.io/npm/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![UI CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/ui-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/ui-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=ui&style=flat-square)](https://app.codecov.io/gh/acuminous/filby?flags%5B0%5D=ui)
[![Node version](https://img.shields.io/node/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![TypeScript definitions](https://img.shields.io/npm/types/@filby/ui.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/ui/lib/index.d.ts)
[![Licence](https://img.shields.io/npm/l/@filby/ui.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)

# Filby UI

Filby UI is a web application for exploring the reference data your applications use. You can check which prices applied when a customer made a booking, preview next season’s catalogue or trace a change in a park’s name back to the migration that supplied it. You can also inspect the data returned by the API and copy the request to use in your own application.

Filby UI connects to services built with [Filby Framework](https://github.com/acuminous/filby/tree/main/framework). It shows you when other applications have been notified of changes and which notifications have failed. Connect Filby UI to the repository containing your service and its migrations to manage releases. You can then promote changes from Staging to Production and check which changes each server has deployed.

## Contents

- [Trying Filby UI](#trying-filby-ui)
- [Installation](#installation)
- [Configuration](#configuration)
  - [Running the supplied server](#running-the-supplied-server)
  - [Embedding](#embedding)
  - [Environments](#environments)
  - [Drivers](#drivers)
  - [Sessions](#sessions)
  - [Secrets](#secrets)
- [Using Filby UI](#using-filby-ui)
  - [Projections](#projections)
  - [Entities](#entities)
  - [Enums](#enums)
  - [Hooks](#hooks)
  - [Releases](#releases)
- [Reference](#reference)
- [Development](#development)
- [Licence](#licence)

## Trying Filby UI

The [holiday park example](https://github.com/acuminous/filby/tree/main/examples/holiday-park) includes a working Filby service and a preconfigured instance of Filby UI. It models a holiday park operator’s reference data, including its parks, accommodation, prices and VAT rates. Follow the [instructions for running the example](https://github.com/acuminous/filby#running-the-holiday-park-example) and take the guided tour when you first open Filby UI. Choose *Tour* to repeat it at any time.

The [holiday park tutorial](https://github.com/acuminous/filby/blob/main/tutorials/03-explore-the-holiday-park.md) shows you how to investigate changes to the data. You can also [try the release workflow](https://github.com/acuminous/filby/tree/main/in-memory-driver#trying-the-gitops-workflow) with the example’s simulated repository and user accounts.

## Installation

You can run Filby UI using the supplied web server or embed it in your own Node.js application. Both options require Node.js 22.15 or later and a service built with Filby Framework 1.0 or later. To manage releases, use Filby Framework 1.1 or later. Install the package in the project from which you’ll run Filby UI.

```bash
npm install @filby/ui
```

## Configuration

### Running the supplied server

Use the supplied server to give your team one place to explore several Filby services and environments. Each service must expose two APIs over HTTP. The [projection API](https://github.com/acuminous/filby/tree/main/framework#projection-api) supplies the data your applications consume. The [admin API](https://github.com/acuminous/filby/tree/main/framework#admin-api) describes how that data is structured, how it has changed and which notifications have been sent.

Save the following as `filby-ui.json` in the project root, replacing the name and URL with those of your service. The optional `$schema` field lets editors and coding agents validate the file and suggest settings using the schema shipped with your version of Filby UI. The [latest schema](https://raw.githubusercontent.com/acuminous/filby/main/ui/schema.json) is also available on GitHub.

```json
{
  "$schema": "./node_modules/@filby/ui/schema.json",
  "servers": [
    { "name": "Park DB", "url": "http://localhost:3000" }
  ]
}
```

Start Filby UI from the same directory. By default, the supplied server listens on port 4000 on all network interfaces. Use the `HOST` and `PORT` environment variables to change the address and port. For example, set `HOST=127.0.0.1` to restrict access to the local machine.

```bash
npx filby-ui --config filby-ui.json
```

Open [Filby UI](http://localhost:4000) to see the data feeds published by your service. By default, Filby UI expects the projection API at `/api` and the admin API at `/admin`. If your service uses different paths, set [apiPath and adminPath](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#servers).

Filby UI allows 30 seconds per attempt to receive a full response from a Filby server. If a large projection takes longer to download, add [`"requestTimeout": "1m"`](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#request-timeout) alongside `servers` in `filby-ui.json`.

### Embedding

If you already have an admin application, you can serve Filby UI alongside its other pages and use the same authentication and access controls. You can connect to remote services by URL or, if your application hosts Filby Framework, pass the initialised Filby instance directly. The [Hono example](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#embedding-filby-ui) shows how to serve Filby UI at `/ui` without exposing the framework’s APIs separately over HTTP.

Create the UI with `const ui = createUi(options)`. The `requestTimeout` option applies only to servers you specify by URL. If you supply a [session store](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#supplying-a-session-store), call `await ui.ready()` to prepare it before accepting requests. Route requests for Filby UI to `ui.fetch(request)` and call `await ui.close()` when your application shuts down.

### Environments

Park DB runs in Staging and Production. Changes reach Staging first, so Staging is the *upstream* environment for Production. Give both servers the same service `name` and a distinct `environment`. Set `"upstream": "Staging"` on Production, using the environment name exactly as it appears on the Staging server. The first environment in the pipeline has no upstream.

This example uses the [GitHub Driver](#drivers) to release changes from the `staging` branch to the `production` branch. Each server’s `source` identifies its driver and branch. Both servers share the repository and GitHub App Client ID under `drivers`.

```json
{
  "$schema": "./node_modules/@filby/ui/schema.json",
  "servers": [
    {
      "name": "Park DB",
      "environment": "Staging",
      "url": "https://staging.example.com",
      "source": { "driver": "@filby/github-driver", "branch": "staging" }
    },
    {
      "name": "Park DB",
      "environment": "Production",
      "url": "https://production.example.com",
      "source": { "driver": "@filby/github-driver", "branch": "production" },
      "upstream": "Staging"
    }
  ],
  "drivers": {
    "@filby/github-driver": {
      "repository": "example/reference-data",
      "clientId": "Iv23xxxxxxxxxxxxxxxx"
    }
  }
}
```

The first server in the list determines which data feeds you see when you open Filby UI. The `upstream` settings determine the release order. If you only want to explore the data in each environment, keep `name`, `environment` and `url` for each server and omit `source`, `upstream` and `drivers`.

### Drivers

A driver connects Filby UI to the source control repository containing your service and its migrations. It acts on behalf of the signed-in user. In the [Park DB example](#environments), proposing a release to Production opens a GitHub pull request into the `production` branch. See [GitOps and deployment pipelines](https://github.com/acuminous/filby/tree/main/driver-interface#gitops-and-deployment-pipelines) for a worked example.

To use the [GitHub Driver](https://github.com/acuminous/filby/tree/main/github-driver), [configure a GitHub App and branch rules](https://github.com/acuminous/filby/tree/main/github-driver#configuring-github), then install the driver alongside Filby UI.

```bash
npm install @filby/github-driver
```

Replace the server URLs, repository and Client ID in the example with your own. Restart Filby UI and choose *Sign in to GitHub*. Follow the link, enter the code shown and authorise the app. GitHub applies your repository permissions and branch rules to actions you take in Filby UI.

### Sessions

By default, Filby UI keeps sessions in memory. Users have to sign in again if the instance restarts or another instance handles their next request. A shared store keeps sessions across restarts and makes them available to every instance. The [idle timeout](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#idle-timeout) still applies and defaults to 20 minutes.

The [GitHub Driver](https://github.com/acuminous/filby/blob/main/github-driver/README.md#sessions-and-sign-out) supports shared sessions. To use PostgreSQL with the [Park DB example](#environments), install the [PostgreSQL Session Store](https://github.com/acuminous/filby/blob/main/pg-session-store/README.md) alongside Filby UI.

```bash
npm install @filby/pg-session-store
```

This example shows Staging on its own and limits each instance of Filby UI to five database connections. If you already have both environments configured, copy only the `sessions` property into `filby-ui.json` alongside `servers`. Set `store.package` to the name of the npm package and put its [connection settings](https://github.com/acuminous/filby/blob/main/pg-session-store/README.md#connection-and-table-options) in `store.options`.

```json
{
  "servers": [
    {
      "name": "Park DB",
      "environment": "Staging",
      "url": "https://staging.example.com",
      "source": { "driver": "@filby/github-driver", "branch": "staging" }
    }
  ],
  "drivers": {
    "@filby/github-driver": {
      "repository": "example/reference-data",
      "clientId": "Iv23xxxxxxxxxxxxxxxx"
    }
  },
  "sessions": {
    "store": {
      "package": "@filby/pg-session-store",
      "options": {
        "host": "db.internal",
        "database": "filby_ui",
        "user": "filby_ui",
        "pool": { "max": 5 }
      }
    }
  }
}
```

Filby UI encrypts session data before writing it to the store. Generate a key once and keep it across restarts. Every instance must use the same key and connect to the same session table.

```bash
openssl rand -base64 32
```

Save the generated key in `.env` on each instance. If the database requires a password, set `FILBY_PG_SESSION_STORE_PASSWORD` or use the existing `PGPASSWORD` value. Keep `.env` out of source control.

```dotenv
FILBY_UI_SESSION_KEY="your-generated-key"
FILBY_PG_SESSION_STORE_PASSWORD="your-database-password"
```

Start Filby UI from the directory containing `filby-ui.json` and `.env`. The supplied server prepares the store before accepting requests.

```bash
npx filby-ui --config filby-ui.json --env .env
```

### Secrets

> [!CAUTION]
> Filby UI accepts an `Authorization` header in a server’s `headers` setting. Anyone who can read `filby-ui.json` can then read the credential. Supply credentials through environment variables and keep any `.env` file containing secrets out of source control.

The GitHub Driver uses the GitHub App’s public Client ID to sign users in. To [revoke tokens on sign-out](https://github.com/acuminous/filby/tree/main/github-driver#sessions-and-sign-out), supply the optional client secret through the `FILBY_GITHUB_CLIENT_SECRET` environment variable. The driver rejects client secrets in `filby-ui.json`. If you use another driver, check its documentation for any secrets it requires.

#### Credentials for a server

If your Filby service requires an `Authorization` header, supply the complete value in `FILBY_UI_<ID>_AUTHORIZATION`. Filby UI sends it with every API request to that server. All users of this instance of Filby UI share the server credential. Each user signs in to source control separately.

Filby UI combines the service name and optional environment to form a [server ID](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#server-ids-and-credentials). For the variable name, convert the ID to uppercase and replace hyphens with underscores.

| Service | Environment | Server ID | Environment variable |
| --- | --- | --- | --- |
| Park DB | | park-db | FILBY_UI_PARK_DB_AUTHORIZATION |
| Park DB | Staging | park-db-staging | FILBY_UI_PARK_DB_STAGING_AUTHORIZATION |
| Park DB | Production | park-db-production | FILBY_UI_PARK_DB_PRODUCTION_AUTHORIZATION |

For example, supply separate bearer tokens for Staging and Production in `.env` and add `--env .env` to the launch command.

```dotenv
FILBY_UI_PARK_DB_STAGING_AUTHORIZATION="Bearer staging-token"
FILBY_UI_PARK_DB_PRODUCTION_AUTHORIZATION="Bearer production-token"
```

## Using Filby UI

The following examples use the holiday park service. Filby records changes to reference data in [change sets](https://github.com/acuminous/filby/tree/main/framework#loading-data). Each change set has an effective date, so you can load next season’s prices today and preview them before they go live.

### Projections

A [projection](https://github.com/acuminous/filby/tree/main/framework#projections) is a view of the data that an application can request. Choose a projection and use its timeline to select an earlier, current or scheduled snapshot. You can filter the records, explore related data and copy the API request. View or download the result as JSON, or as CSV for projections without nested lists.

<p align="center">
  <img src="../docs/images/catalogue-prices.jpg" alt="The 2027 catalogue filtered to Victory, with the Victory Vermont Classic expanded to show prices by model year."><br>
  <em>Catalogue projection. Preview the 2027 list price of £16,950 for the Victory Vermont Classic.</em>
</p>

### Entities

An [entity](https://github.com/acuminous/filby/tree/main/framework#entities) describes the underlying records, such as parks or caravan models. To investigate a change to a particular park, open the Park entity and filter its history by park code. Choose *Delta* to see what changed or *Aggregate* to see the complete record after the change. Follow the migration link to find the source of the data.

<p align="center">
  <img src="../docs/images/park-rename.jpg" alt="Park change set 8 showing the previous name Richmond and the new name Skegness for park code RI."><br>
  <em>Entity history. Richmond was renamed Skegness, but its park code remained RI.</em>
</p>

### Enums

An [enum](https://github.com/acuminous/filby/tree/main/framework#enums) defines the values a field can take and their sort order. Open an enum to check which values are valid and find the fields that use it. This helps you identify which records might be affected if you introduce a new value.

<p align="center">
  <img src="../docs/images/customer-type-enum.jpg" alt="Customer Type values and the fields that use them, including the customer type on Park Season."><br>
  <em>Customer Type enum. A customer can be a Guest or an Owner. Guest sorts first.</em>
</p>

### Hooks

A hook lets a service respond to an event, such as a new catalogue being loaded or going live. The framework guide lists the [events that can trigger a hook](https://github.com/acuminous/filby/tree/main/framework#defining-hooks) and shows how to subscribe to them. Use *Hooks* to check when Filby last attempted to deliver a notification and whether it succeeded. If delivery failed, you can see whether Filby [will retry](https://github.com/acuminous/filby/tree/main/framework#delivery-and-retries) or has exhausted its attempts.

Filby UI checks for updates every minute by default. A red *Refresh* button means the latest check failed. The page still shows the results of the last successful check. Choose *Refresh* to try again.

<p align="center">
  <img src="../docs/images/hook-notifications.jpg" alt="The Parks (Minimal) hook shows its last delivery attempt and a status of OK."><br>
  <em>Hook notifications. This webhook runs when Filby loads a change to the parks data, even if the change takes effect later.</em>
</p>

### Releases

The *Releases* page compares the changes on an environment’s branch with the migrations and application versions reported by its server. The first environment in a pipeline shows open drafts. Each subsequent environment shows changes available for release from its upstream environment.

<p align="center">
  <img src="../docs/images/releases.jpg" alt="Rose Tyler viewing Production releases for Park DB. Donna Noble’s proposal has Approve and Reject buttons."><br>
  <em>Production releases. Two changes from Staging are awaiting approval. Seasons by year has already been deployed.</em>
</p>

In the holiday park example, Donna Noble has already proposed a release to Production. Sign in as Rose Tyler and choose *Approve* beside *Shorten the webhook timeout*. Review both changes in the confirmation dialogue and choose *Approve* again.

<p align="center">
  <img src="../docs/images/release-approval.jpg" alt="Approve the release to Production dialogue listing Shorten the webhook timeout and Add examples to the OpenAPI document."><br>
  <em>Release approval. Once Rose approves the release, Donna can merge it.</em>
</p>

Only one release can be open for a server at a time. To try proposing a release yourself, choose *Reject* instead of *Approve* and confirm the rejection. Both changes return to *Available*, each with a *Propose* button. Choose *Propose* beside the most recent change you want to include. The release also includes every earlier change still available to that environment.

<p align="center">
  <img src="../docs/images/release-proposal.jpg" alt="Propose a release to Production dialogue listing Shorten the webhook timeout and Add examples to the OpenAPI document."><br>
  <em>Release proposal. Selecting “Shorten the webhook timeout” also includes the earlier change, “Add examples to the OpenAPI document”.</em>
</p>

Once the release has been approved and merged, your deployment pipeline deploys the service and Filby Framework applies its migrations. Filby UI updates the [deployment status](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#deployment-status) as the server reports progress. A change marked only *Other*, such as an edit to an existing migration, stays *Merged*. It adds no migration or code for Filby UI to check.

In the holiday park example, the two simulated branches share a single running service, so merging a release changes the repository without deploying anything. To follow a release through separate deployments, see [Manage Filby releases with GitHub](https://github.com/acuminous/filby/blob/main/tutorials/04-manage-releases-with-github.md).

## Reference

The [Filby UI reference](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md) covers configuration options, guided tours, deployment status and embedding.

## Development

From the repository root, install the dependencies, run the UI tests and check the code against the project’s linting rules.

```bash
npm ci
npm test --workspace ui
npm run lint
```

For [local development](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#local-development), use the holiday park example with hot reload or the [Sandbox](https://github.com/acuminous/filby/tree/main/sandbox) to simulate deployments and failures.

## Licence

[ISC](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)
