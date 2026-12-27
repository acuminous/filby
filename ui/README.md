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
  - [Environments](#environments)
  - [Credentials for a server](#credentials-for-a-server)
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

Once the service is running, open the UI at [localhost:4000](http://localhost:4000). To sign in, choose Sign in to In-Memory Stub and enter the user name `rose` and the password `rose`. The users `donna` and `sarah` sign in the same way, so that one user can propose a release, another can approve it and either can merge it. The menu lists Park DB with two servers beneath it, Staging and Production, so that the Releases pages have drafts on the first and changes available to the second. Both are the one holiday park service, so they report the same migrations.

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

The file is JSON, and holds these options. [`createUi`](#embedding) takes the same options in code.

| Option | Default | Purpose |
| --- | --- | --- |
| servers | Required | Services in menu order. Opening the UI at its root shows the first service's projections. |
| basePath | Root | Mount path of the UI itself, for example /ui. Set this to match the path your application serves. |
| drivers | | Options for each driver that a server's source names, keyed by the driver's name. See [Drivers](#drivers). |
| hooks | | How the hooks pages refresh. Its one property, `refreshInterval`, is how often Filby UI reads the status of each server's hooks again, for the hooks tables and for the marker on the Hooks entry in the menu. It is a duration such as `30s` or `5m`, and `1m` if you leave it out. Use `0s` to stop the reading. The Refresh button on a hooks page then has no countdown, and the status is read again only when it is pressed. |
| releases | | How the Releases pages read and refresh. See [Releases](#releases). |
| timeFormat | relative | How the Releases pages and the hook tables show a time: `relative`, such as 3 hours ago, or `precise`, the date and time. |

Each server entry takes a `name` and a `url`. In code, an entry can take `filby` in place of `url`.

| Property | Default | Purpose |
| --- | --- | --- |
| name | Required | Display name and, with the environment, the source of the server id in UI links. It needs a character from a to z or 0 to 9. |
| environment | | The environment of this server, such as `Production`. See [Environments](#environments). |
| url | Required | Address of a remote Filby application, starting with http:// or https://. |
| filby | | Initialised Filby instance for in-process access. For `createUi` only, in place of `url`. |
| apiPath | /api | For a URL entry, where the application mounts fetchProjections. |
| adminPath | /admin | For a URL entry, where the application mounts fetchAdmin. |
| headers | | For a URL entry, headers sent with every upstream request. Give an `Authorization` header through the [environment](#credentials-for-a-server), not here. |
| tour | | A guided tour of the server, as `{ "steps": [...] }`, which the UI offers the first time the server is opened. Each step takes a `path`, which is the page it is shown on and starts with /, a `title` and a `text`. It can take a `target`, the CSS selector of the element it points at. |
| source | | Where the server's changes are kept, and the driver that reads them. See [Drivers](#drivers). |
| upstream | | The environment that this server receives releases from, which is another server of the same name. See [Drivers](#drivers). |

Filby UI checks the file against a JSON schema as it starts. When the file does not match, the launcher stops and prints a line for each fault. Each line gives the path of the option, such as `/servers/0/url` for the `url` of the first server, and what is allowed there. An option that the schema does not list is a fault, so a misspelt name is reported and not ignored.

The schema is published with the package as `schema.json`. Name it in the file as `$schema`, and an editor that reads JSON schemas checks and completes the file as you type. With `@filby/ui` installed in the project that holds the file, give the path from the file to the schema.

```json
{
  "$schema": "./node_modules/@filby/ui/schema.json",
  "servers": [{ "name": "Reference data", "url": "http://localhost:3000" }]
}
```

When nothing is installed, as when `npx` fetches the UI, give the address of the schema for the version you run, such as `https://raw.githubusercontent.com/acuminous/filby/ui-v1.1.0/ui/schema.json`.

The launcher uses each value as the file gives it, and takes none of them from the environment. Secrets are the exception, so that the file need not hold them. A [driver](#drivers) reads its secrets, such as a token, from environment variables that its own documentation names, and Filby UI reads the [credentials for a server](#credentials-for-a-server) from a variable named after it. To keep those variables in a file, name it with `--env`.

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

A team's changes are kept in a system outside Filby, such as a source control service. A driver connects Filby UI to that system, so that users can sign in to it from the UI as themselves. A driver is a package of its own, and the UI works without one.

Give a server a `source` to say where its changes are kept. The `source` names the driver's package as `driver`, and holds whatever that driver needs to find this server's changes, such as a repository and a branch. A server that receives its changes from another server also has an `upstream`, which gives the environment of that server. The two share a name, so both need an `environment`. In this example, changes enter at the Staging server of Park DB and are released from there to its Production server.

```json
{
  "servers": [
    {
      "name": "Park DB",
      "environment": "Staging",
      "url": "https://staging.example.com",
      "source": { "driver": "@example/repository-driver", "repository": "example/reference-data", "branch": "main" }
    },
    {
      "name": "Park DB",
      "environment": "Production",
      "url": "https://prod.example.com",
      "source": { "driver": "@example/repository-driver", "repository": "example/reference-data", "branch": "production" },
      "upstream": "Staging"
    }
  ],
  "drivers": {
    "@example/repository-driver": { "organisation": "example" }
  }
}
```

A server with a `source` and no `upstream` is the first server of a pipeline. A server and its upstream use the same driver, and the upstream has a `source` of its own. Servers still appear in the menu in the order the file lists them, which need not be the order of a pipeline.

Options that belong to a driver as a whole go under `drivers`, keyed by the name that `source.driver` gives. The driver's own documentation lists its options, the keys it reads from a `source` and the [environment variables](#configuration) it reads its secrets from. Filby UI passes both to the driver and keeps them from the browser. The [in-memory driver](https://github.com/acuminous/filby/tree/main/in-memory-driver#readme) keeps users and changes in memory for examples and tests, and the holiday park example uses it.

As it starts, Filby UI also checks that the servers and the drivers fit together, which the schema cannot say. It stops with a message that names the server or the driver at fault, such as a server whose `upstream` is an environment that no server of its name has.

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

While a driver is configured and nobody is signed in to it, a banner at the top of every page holds a button named after the driver's system, such as Sign in to In-Memory Stub. The banner stays in view as the page scrolls. With more than one driver, it holds a button for each one that has nobody signed in.

How a user signs in depends on the driver.

| Method | What the user does |
| --- | --- |
| Password | Enters a user name and a password in the banner. |
| Device | Enters the code that the banner shows at the link beside it, on any device. The UI checks as often as the driver asks, and signs the user in once the code is accepted. |
| Redirect | Follows the system's own sign-in page, which returns to the page the user left. |

When a sign-in is refused, the banner shows the reason that the system gave. Once a user is signed in, the foot of the menu shows their name with Sign out beneath it.

The UI's server keeps each driver's session in a cookie that scripts in the page cannot read, limited to the UI's base path. The cookie lasts until the user signs out or closes the browser. Serve the UI over https anywhere other than a developer's own machine. Behind a proxy that ends the https connection, have the proxy send `X-Forwarded-Proto: https`, so that the cookie is marked as secure.

### Releases

A server with a `source` has a Releases entry in its menu. The page lists the newest changes that the driver finds on the server's branch, and compares them with the migrations the server reports as applied. Above those it lists what is on its way to the branch. Use it to see what a server is about to be given, what it has been given and whether it has applied it, and to propose, approve, merge and withdraw a release.

![The Releases page of the Production environment, with two available changes and one deployed](https://raw.githubusercontent.com/acuminous/filby/main/docs/images/releases.jpg)

*The Releases page for Production in the holiday park example. Two changes approved on Staging are available to propose, and one is deployed.*

What is on its way depends on where the server is in its pipeline. The first server lists every open draft for its branch, whoever prepared it. A server with an upstream lists every available change, which is a change that is on the upstream's branch and not yet on its own. A change is available as soon as it reaches the upstream's branch, whether or not the upstream server has applied it. Both lists are newest first.

The list of changes on the branch starts at the newest change and ends with the most recent deployed release. Every change that the server has not yet fully applied is above that release, so the page shows what is outstanding and the last thing that arrived, and nothing older. The most recent deployed release is the release that carried the newest change whose migrations the server has all applied, and every change in that release is shown. On the first server of a pipeline, where changes arrive without a release, the list ends with that one change. Where the page knows which version the server is running, the list also runs on until it reaches a change with that version or a lower one, for the reason given after the table of statuses.

The bar under the title names the server, with the highest migration level that the server has applied and the version it is running. Beneath it, directly above the table, is the server's branch, after the branch of its upstream where it has one, as in `main → staging`. The number beside the database icon is the highest migration level on the server's branch, and the version beside the package icon is the package version of the newest change on that branch. The bar describes the server and the line beneath it describes the branch, so the two can be compared. At the right of the bar is the number of changes that are pending, after an upward arrow, or a tick and Up to date when there are none. Drafts and available changes are not on the branch, so they are left out of the level and of the count.

After the migration level, beside a package icon, is the version of the application that the server is running. Each running instance of the application reports its version to Filby, as [Instances](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#instances) describes, and the page reads the list with the migrations. When the instances report different versions, as they can part-way through a deployment, the bar shows the lowest and the highest, as in 1.4.2 – 1.5.0. Versions are ordered as semantic versions. A version that is not a semantic version is shown as it was reported, and counts as lower than one that is. The bar has no version when no instance reports one, or when the server has no list of instances to read. If the list cannot be read for another reason, such as a 500 response or an answer that is not a list of instances, a message under the title says so, as in Error retrieving Staging server package version. The bar keeps the version that the page last read, or has none if it has not read one since it opened. The message goes, and the version is brought up to date, the next time the list is read.

When the page opens it asks the driver once for the newest ten drafts or available changes, and once for the newest ten changes on the branch. Where there are more than ten drafts or available changes, Next on the last page asks for ten more, and the changes on the branch follow the last of them. If the changes on the branch reach the end of the most recent deployed release, or the end of the branch, the list is complete. Otherwise Next on the last page asks the driver for ten more, so every change that is not yet deployed can be reached. Until the list is complete the paging control shows the rows in view without a total. A server applies migrations in level order, so the count is exact once the page has read one change whose migrations are all applied. Where the page compares package versions, it must also have read a change that the server is certain to be running, which is described below. Before that the count is a minimum, as in 10+ changes pending. The bar shows no count while the page has read nothing that is pending and cannot yet say that nothing is. The branch's migration levels come from the changes the page has read, so a namespace appears there once one of its changes has been read.

Each row is one draft or change, with the levels of the migrations it adds, a link to each migration file, its author and its approver. A change that includes code also has its package version, beside a package icon. The two tags show what a change holds: a migration level for migrations, and a package version for code.

| Status | Meaning | Line beneath |
| --- | --- | --- |
| Draft | A draft that has not been proposed. | Prepared, and when. |
| Awaiting approval | A draft that has been proposed, or an available change that the server's proposed release carries. | Proposed by and who, or Proposed by you, and when. |
| Awaiting merge | A draft that has been approved and not merged, or an available change that the server's approved release carries. | The Proposed by line, then an Approved by line for each approval, with who and when. |
| Available | An available change that can be proposed. | Nothing. |
| Blocked by proposal | An available change that the server's proposed or approved release does not carry. A server has one such release at a time. | As for Available. |
| Blocked by deployment | An available change, while a change on the server's branch is awaiting deployment. | As for Available. |
| Blocked by partially deployed release | An available change, while a change on the server's branch is partially deployed. | As for Available. |
| Awaiting deployment | The server has applied none of the migrations the change adds, or the change includes code and the server is running a version lower than the change's package version. | When the change was merged. |
| Partially deployed | The change adds several migrations, and the server has applied some of them. Each migration that is not applied has an amber mark. | When the change was merged. |
| Deployed | The server has applied every migration the change adds, and is running any code the change includes. | When the server applied the migrations. For a change that adds none, Merged and when. |
| Merged | The change adds no migrations, and the page cannot compare its package version with the version the server is running. | When the change was merged. |

A change that a release carried to the server has a line for each step of that release in place of the line above: Proposed by, Approved by and Merged by, each with the user and the time. A release with several approvals has an Approved by line for each. Once the server has applied the change's migrations, a fourth line reads Deployed, with the time it applied them.

Each time in the table reads as how long ago it was, such as 3 hours ago. Pointing at the cell shows the date and time in its place for as long as the pointer stays, and the cell keeps its size. Clicking the cell changes every time on the page to the date and time, and clicking again changes them back. The Scheduled and Last attempt columns of the hook tables work the same way. Set the [`timeFormat`](#configuration) option to `precise` to start with the date and time, in which case pointing shows how long ago it was. Effective dates are always shown as a date and time.

An available change carries a warning when it adds a migration that the upstream server has not applied. On the Releases page of a server whose upstream is the Development environment, it reads "Not yet deployed to Development". The warning is in an amber outline beneath the change, and each change it applies to has its own. It does not stop the change being proposed. The page shows no warning about migrations while the upstream server does not answer.

A change's package version is the `version` in the application's `package.json` as the change left it, which is the version a server reports once it runs that code. A change that includes code needs a higher version than the change before it, because the version is all the page has to tell one build of the application from another. A change that holds migrations only can keep the version. The driver reads it for each change on the branch and each available change, where the driver can. The page shows it in a tag after the migration levels of a change that includes code. A change that holds migrations only has no tag, and nor has a draft. The page lists the changes first and adds each version as the driver gives it, so a change can be without its tag for a moment. It asks for one change in each request, with 4 requests at a time, so a slow answer for one change does not hold up the others. The page asks for a change's version once and keeps it, so a refresh asks only for the changes it has not read.

An applied migration shows that the migration reached the database. It does not show which build of the application is running, so the page uses the package version for code. A change that includes code is Awaiting deployment until the version the server is running reaches the change's package version, and Deployed after. When the server's instances report different versions, the page compares with the lowest. The two parts of a change are judged separately. When a change that includes code has the same package version as the change before it, a server on that version may be running either, and the page cannot tell which. It does not call that change's code deployed until the server runs a higher version, or has applied the migrations of that change or of a newer one, which shows that it runs a build with both.

| Type | Migrations applied | Version reached | Status |
| --- | --- | --- | --- |
| Code only | | No | Awaiting deployment |
| Code only | | Yes | Deployed |
| Migrations and code | None | Either | Awaiting deployment |
| Migrations and code | Some | Either | Partially deployed |
| Migrations and code | All | No | Awaiting deployment |
| Migrations and code | All | Yes | Deployed |

A change that is awaiting deployment for its code counts as pending in the bar, and blocks the available changes as any other does. A change that a release carried to the server also names who proposed, approved and merged the release. Versions are compared as semantic versions, and build metadata is ignored. A version that is not a semantic version, such as `v1.5.0` or `1.5`, cannot be compared, so the page works out nothing from it.

A list that ended at the newest change with its migrations applied could hide an older change whose code the server does not run. So where the page compares versions, the list of changes on the branch also runs on until it reaches a change, of any type, whose package version is lower than the version the server is running, or is that version and either differs from the version of the change before it or comes with migrations the server has applied. This relies on package versions never going down along a branch. While the page has no package version to compare for any change it has read, the list ends by migrations alone. The count is then not exact if one of the listed changes includes code and has no version to compare, because the server may not be running it. This is so while a version is still being read, after a read has failed, for a version that is not a semantic version, and for a change that shares the version the server is running with the change before it. The bar shows a minimum, as in 1+ changes pending, or no count when it has found nothing pending. Such a change keeps the status its migrations give it, and does not block the available changes.

An available change carries the same warning when it includes code and its package version is higher than the lowest version the upstream server's instances report. The warning does not say which of the two it is about, and a change that is behind in both has one. A change with the same version as the upstream server carries no warning, unless the change before it has that version too. The upstream server can then report the version before the later change is deployed, and the page cannot tell. The warning reads "May not be deployed to Development". It goes once the upstream server runs a higher version, or has applied the migrations of that change or of a newer one. Where the upstream server has not applied the migrations of such a change, the change carries "Not yet deployed to Development" and not this warning.

The page says when it cannot read a version, in a red outline.

| Message | Shown | Effect |
| --- | --- | --- |
| Error retrieving this change's package version | Beneath the change, whether it is available or on the branch | The change has no version tag, and its status is worked out as though the driver read no versions. The page asks again at each refresh. A version that the driver does not give within `retryInterval` counts as not read. |
| Error retrieving Staging server package version | Under the branches, with the name of the page's own server | The bar keeps the version the page last read, and the statuses, the count and the blocking go on using it. A page that has not read the version since it opened works out nothing from it. |
| Error retrieving Development server package version | Under the branches, with the name of the upstream server | No change carries the warning about code until the version is read again. |

Both messages about servers are shown when both versions cannot be read, the upstream server's first. The message for the upstream server is shown for any failure to read its instances, including a server that does not answer.

A server with no instance that reports a version, or with no list of instances to read, gives no message, because the page then has nothing to compare. The same holds for a version that is not a semantic version. In each case the page falls back to migrations alone: a change with code is Deployed once its migrations are applied, a change that adds no migrations is Merged, and no warning mentions code.

A release can be merged in the system behind the driver without a merge commit, as a squash or a rebase does on a source control service. The driver cannot then tell which changes the server received, so they stay Available and the table is out of step with the server. An amber bar between the branches and the table says so, as in "Release #12 was merged into the staging branch without a merge commit resulting in the changes table becoming out of step with the server. Proposing, approving and merging the most recent change will bring them back in step." The release is named as the driver names it, and its name is a link to it where the driver gives one. For a release with no name the bar begins "A release was merged". The branch is the one the server is released to, as the line above the bar shows it.

The bar has no button of its own. Use the Propose button on the row of the most recent change, then approve and merge that release as any other. The bar stays while the release is open, and goes when it is merged, because the server's branch then holds the earlier changes too. No change carries a warning of its own. A release merged from the Releases page is never in this state.

A signed-in user moves a draft or a change forward with the buttons in the last column. Filby pushes nothing to a server. A release is a request in the system behind the driver, such as a pull request into the server's branch, and the team's deployment pipeline applies it once it has merged.

| Button | On | What it does |
| --- | --- | --- |
| Propose | A draft with the status Draft, and each change with the status Available | Proposes the draft. On an available change, proposes a release to the server that carries that change and every available change before it. |
| Approve | A proposed draft, and the newest change of a proposed or an approved release | Records the user's approval. The draft or the changes of the release are then Awaiting merge. Nothing reaches the branch yet. A release that is already approved can be given another approval. |
| Merge | An approved draft, and the newest change of an approved release | Merges. The draft becomes a change on the branch, or the changes of the release move to the server's branch. |
| Withdraw or Reject | A proposed or an approved draft, and the newest change of a proposed or an approved release | Returns the draft to Draft, or closes the release so that its changes are Available again. Nothing has been merged, so nothing is rolled back. The button reads Withdraw for the user who proposed, and Reject for anyone else. |

With a driver that merges as it approves, Approve does both, and the page never shows Awaiting merge or Merge. Propose takes a point in the list and not a selection, so every available change before the chosen one comes with it. While the pointer or the keyboard focus is on a button, the rows it acts on are tinted.

Each button opens a dialogue, and nothing changes until the user confirms there. The dialogues for Propose, Approve and Merge name the server in their titles, as in Propose a release to Staging. The dialogue names the branches, with the migration level and the version that the bar above the table gives for the server. It lists every change the action carries, including those on later pages of the table. Each has the title, the tags and the migration files that its row has on the page. For Propose, Approve and Merge, each change has its warning beneath it, and the dialogue repeats the messages that the page shows when it cannot read a package version. The Withdraw and Reject dialogues have neither. The list appears as soon as the changes are read, and the package version of a change on a later page appears when the driver gives it. Cancel and the Escape key close the dialogue without changing anything.

The page offers a button only where the driver says the user may act, and offers none to a visitor who has not signed in. The system behind the driver decides who may approve and who may merge. With the in-memory driver, the author of a draft and the user who proposed a release cannot approve it, and see Withdraw without Approve. Either can merge it once someone else has approved it. A user who proposes a draft that someone else authored can approve it. The system judges every request when it is made, so it can refuse one that the page offered. The dialogue then stays open and shows the reason it gave. When no answer comes within 30 seconds the dialogue says so and offers Cancel alone. The page cannot tell whether the action took effect, so closing the dialogue reads the page and the markers in the menu again, and the user acts from what they then show. Closing a dialogue that showed a refusal does the same. Once an action succeeds, the page and the markers in the menu are read again at once, and the buttons are disabled until that reading arrives.

The page reads the branch and the server again every 60 seconds, and counts down to the next reading. Refresh reads both at once. Nothing is read while the browser tab is hidden, and the page catches up when the tab is shown again. While the page stays open it keeps the changes it has read, including those reached with Next, so a refresh asks the driver only for the changes that are newer than those. Drafts and available changes move on, so a refresh reads them again, as far as the reader has paged. If the driver fails to read them, or refuses a later block of them, the page keeps the rows it holds and shows the error beneath the table. Signing in or out starts the reading again.

What a visitor sees before signing in depends on the driver. Where the driver shows nothing without a signed-in user, the page has a sign-in button in place of the table. Where it shows the changes and not the drafts, the page lists the changes alone.

A marker on a server's icon in the menu, 10 pixels across, says that the server needs someone. The Releases and Hooks entries carry the same marker at their right.

| Marker | On | Shown while |
| --- | --- | --- |
| A blue circle with a white i | The server's icon and its Releases entry | The signed-in user can propose a draft or a release, can approve one that someone else proposed, or can merge one that has been approved. |
| An amber warning triangle | The server's icon and its Releases entry | A change on the server's branch is partially deployed. |
| An amber warning triangle | The server's icon and its Releases entry | The newest release merged to the server was merged without a merge commit. It takes the place of the blue marker, and gives way to the marker for a partially deployed change. |
| A red circled exclamation mark | The server's icon and its Hooks entry | A hook on the server is overdue, failing, in error or has failed. It takes the place of the Hooks count. |
| An amber warning triangle | The server's icon and its Releases entry | The server's migrations or the driver's changes cannot be read, and Filby UI is still trying. It takes the place of the other amber markers and the blue marker until the server answers. |
| A red circled exclamation mark | The server's icon and its Releases entry | The server's migrations or the driver's changes could not be read for `releases.retryTimeout`. |

A server's icon shows one marker, which is red before amber and amber before blue. The blue marker depends on who is signed in, so two users can see different markers for one server. It is not shown for a proposal that the user cannot approve, for an approved release that the user cannot merge, or while a server with an upstream has a change awaiting deployment, because nothing can then be proposed to it. A visitor who has not signed in never sees the blue marker, sees the amber one where the driver lets a visitor read the changes, and always sees the red one.

For each server with a `source`, the menu asks the driver what is waiting for the signed-in user and for the newest ten changes on the branch, and asks the server for its applied migrations. For a server with an upstream it asks the driver for the newest merged release too. It also asks the server for its instances, and asks the driver once for the package version of each of those changes. It asks again every 60 seconds while the browser tab is in view. The hook status is read separately, for every server, as often as the `hooks` option says. A reading that falls due while the tab is hidden is made when the tab is shown again. When the server or the driver fails a reading, the menu shows the amber triangle, and then the red circle, described above. While a server's Releases page is on screen, the menu takes all of this from that page. When those ten changes do not reach a deployed change and the branch has older changes, the menu cannot tell whether a change is awaiting deployment unless one of the ten is. It then shows the blue marker for anything the driver says is waiting.

A server whose migrations cannot be read may be restarting after a deployment, so the page tries again before it reports an error. It keeps the rows, the statuses, and the server's migration level and version as it last confirmed them. The server bar turns amber and says what went wrong in place of the count. The buttons are disabled until the server answers, since the statuses can no longer be confirmed. For a refused connection, a request that times out and a 502 or 504 response it says Not responding. For any other failure, such as a 404, 500 or 503 response, it shows the error. The page then asks the server again every 10 seconds, without asking the driver, and counts down to each attempt. It returns to normal as soon as the server answers. After 1 minute without an answer the server bar turns red and shows the error without the level and version, and the page stops asking. The table stays as it was. Refresh then asks once. The page returns to normal if the server answers, and otherwise keeps showing the error.

A failure of the driver is handled separately, and affects the table and not the server bar. When the driver fails to read the changes on the branch, the page keeps the rows it holds, shows the error in amber at the right of the line of branches, and disables the buttons, since it can no longer confirm what they would act on. It then asks the driver again every 10 seconds, without asking the server, for up to 1 minute. After that the error turns red and the page goes back to reading every 60 seconds. If the driver fails as the page opens, there are no rows to keep and the error is shown in place of the table. A page that opens while the server is not answering lists the changes with no status until the server answers.

The `releases` option changes these figures for every server. Write a duration as a string such as `30s` or `5m`, in [parse-duration](https://www.npmjs.com/package/parse-duration) syntax. The two retry durations must be greater than zero. Filby UI checks each value as it starts, as [Configuration](#configuration) describes.

| Property | Default | Purpose |
| --- | --- | --- |
| refreshInterval | 1m | How often a Releases page reads the branch and the server again, and how often the menu reads for the markers that come from releases. Use 0s to stop both refreshing by themselves. The page then has no countdown, and reads again only when Refresh is pressed. |
| retryInterval | 10s | How often the page asks a server whose migrations it could not read, or a driver that failed to read the changes. These requests go to the server and not to the driver, so they continue when refreshInterval is 0s. It is also how long the page waits for the driver to give package versions. |
| retryTimeout | 1m | How long the page keeps asking at that rate before the error turns red. |
| pageSize | 10 | How many drafts or changes the page asks the driver for at a time, as a whole number from 5 to 100. |

```json
{
  "servers": [{ "name": "Staging", "url": "https://staging.example.com", "source": { "driver": "@example/repository-driver" } }],
  "releases": { "refreshInterval": "5m", "pageSize": 20 }
}
```

The server must run Filby Framework 1.1 or later, which adds the [list of applied migrations](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#applied-migrations) and the [list of instances](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#instances) that the page reads. A migration is matched by its namespace and level. With more than one namespace, each level on the page is shown with its namespace. Filby's own migrations are not counted.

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
import { createFilbyDriver } from '@example/repository-driver';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Reference data', filby, source: { driver: 'repository', repository: 'example/reference-data', branch: 'main' } }],
  drivers: { repository: { factory: createFilbyDriver, options: { organisation: 'example' } } },
});
```

A driver with no options can be passed as the function alone. A driver that the application has already created can be passed in place of the function, and must then know each server by the id in its UI links, such as `reference-data`.

The routes that sign a user in and out, and those that propose, approve, merge and withdraw, accept a request only from a page of the UI itself, so serve the UI and its routes from one origin. The handler sends `Content-Security-Policy: frame-ancestors 'self'` with every page and with every answer of its own, so only a page of the same origin can show the UI in a frame. What it passes on from a server's API keeps the server's `Content-Type`, `ETag`, `Last-Modified`, `Cache-Control` and `X-Total-Count` headers, with `Location` and `Link` rewritten to the UI's own paths, and no others. It therefore has no `Content-Security-Policy` header.

## Tutorial

Inspect projections, compare change sets, trace data to its migration and check hook notifications in the [holiday park tutorial](https://github.com/acuminous/filby/blob/main/tutorials/03-explore-the-holiday-park.md).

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
