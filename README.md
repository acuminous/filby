# Filby

Filby is a suite of tools for managing reference data that changes over time, such as prices, tax rates and product catalogues. Each change takes effect on a specified date and time. Previous values are retained after they are replaced, so an application can read the data at any point in time, past, present or future.

Two typical uses are:

- *A product information management (PIM) system.* Product catalogues and price lists are kept in your repository, published on a date and served to every channel. A hook sends each change to a CMS as soon as it is loaded into Filby, and schedules it for publication on its effective date.
- *External reference data.* Data is decided and published by someone outside the organisation, such as tax rates, regulatory limits, bank holidays or a supplier’s price list. It is often published only as a web page, a PDF or an announcement, with no feed to subscribe to. Load each change when it is announced, with the date it takes effect. Applications can then retrieve the values that apply on any given date.

## Contents

- [Benefits](#benefits)
- [Tools](#tools)
- [Development](#development)
- [Licence](#licence)
- [Who is Filby?](#who-is-filby)

## Benefits

- Schedule changes in advance. Load a price list with the date it takes effect. Applications can preview the prices immediately, and requests for current prices pick them up on that date.
- Use consistent reference data across services. Pass a change set id between services that are working on the same operation so each reads the same snapshot, even if new data goes live while they work.
- Keep copies in sync. Applications can fetch JSON or CSV, cache a response by change set id and subscribe to notifications when new data is loaded or takes effect. Small datasets can also be [exported](framework/REFERENCE.md#export-a-projection) and then bundled with an application.
- Serve different views of the same data. A product listing might need just the name and price, while a product page also needs specifications and accessories. Filby calls each view a projection.
- Maintain backwards compatibility as your API evolves. To rename a field, for example, publish a [new version of the projection](framework/README.md#new-versions) alongside the old one. Both versions can serve the same up-to-date data, so each client can switch when it is ready.
- Apply your existing governance rules to data changes. Keep definitions and data in source control so a price change can go through the same reviews, tests and approvals as a code change. Use the same migration files in development, CI and production. [Filby UI](ui/README.md#releases) shows who proposed, approved and merged each release, and when.

## Tools

You can build and run a reference data service using the framework alone. Add Filby UI to explore the data your service publishes and a driver to manage releases through your source control system.

| Tool | Directory | Purpose |
| --- | --- | --- |
| [Framework](#framework) | [`framework/`](framework) | Build a service that manages and serves reference data. |
| [User Interface](#user-interface) | [`ui/`](ui) | Explore reference data and manage releases. |
| [Driver Interface](#driver-interface) | [`driver-interface/`](driver-interface) | Define how Filby UI connects to source control to manage releases through a GitOps workflow. |
| [GitHub Driver](#github-driver) | [`github-driver/`](github-driver) | Connect Filby UI to GitHub. |
| [In-Memory Driver](#in-memory-driver) | [`in-memory-driver/`](in-memory-driver) | Explore and test the GitOps workflow without a real repository. |
| [PostgreSQL Session Store](#postgresql-session-store) | [`pg-session-store/`](pg-session-store) | Keep users signed in across restarts and share sessions between instances of Filby UI. |
| [Sandbox](#sandbox) | [`sandbox/`](sandbox) | Test Filby UI locally against simulated deployment scenarios and server failures. |
| [Tutorials](#tutorials) | [`tutorials/`](tutorials) | Learn how to use Filby through step-by-step guides. |
| [Examples](#examples) | [`examples/`](examples) | Explore a working reference data service and its migrations. |

### Framework

[Filby Framework](framework/README.md) is a Node.js library and command line tool. You describe changes to your reference data in migration files, and the framework loads them into PostgreSQL with the date and time each change takes effect. It then serves the data over HTTP as JSON or CSV, and can notify your application when new data is loaded or goes live.

### User Interface

[Filby UI](ui/README.md) is a web application for servers that expose the projection and admin APIs provided by the [framework](#framework). Use it to explore your reference data, monitor notifications and manage releases.

- **Inspect projections** Explore the data feeds available to applications, inspect their structure and retrieve historical, current and scheduled data.
- **Inspect entities** Examine the underlying records, see how individual values have changed over time and trace them back to the migrations that supplied them.
- **Inspect enums** See the permitted values for a field and which fields share the same set of values.
- **Monitor hooks** Check the delivery status of notifications to other applications and investigate failures.
- **Manage releases** Connect Filby UI to the repository that holds your migrations to manage releases through a GitOps workflow. Configure deployment pipelines to promote changes between environments, for example from Staging to Production.

The following screenshots are from the [holiday park example](examples/holiday-park).

<p align="center">
  <img src="docs/images/grades-timeline.jpg" alt="Grades timeline showing when the 2025, 2026 and 2027 caravan catalogues take effect"><br>
  <em>Projection timeline. See how a data feed changes over time, including previous, current and scheduled changes.</em>
</p>

<p align="center">
  <img src="docs/images/grades-design.jpg" alt="Projection design showing the relationship between caravan grades, models and required features"><br>
  <em>Projection design. See how a data feed is assembled from related records. In this example, each caravan grade is linked to the features it requires and the models that qualify.</em>
</p>

<p align="center">
  <img src="docs/images/grades-json.jpg" alt="JSON response showing caravan models that qualify for the Gold grade, with the corresponding HTTP request"><br>
  <em>JSON view. Filter the data to see which caravan models qualify for the Gold grade. Copy the HTTP request to retrieve the same data from your application.</em>
</p>

<p align="center">
  <img src="docs/images/releases.jpg" alt="Production Releases page showing two changes awaiting approval and one deployed change"><br>
  <em>Releases. Follow changes through a deployment pipeline. Here, Donna Noble’s proposal to release two changes from Staging to Production is awaiting approval.</em>
</p>

### Driver Interface

A driver connects Filby UI to your source control system. Filby provides a [GitHub Driver](#github-driver). If you use a different source control system, you can write your own driver. The [Driver Interface](driver-interface/README.md) package provides the TypeScript definitions your driver must conform to and a suite of compliance tests to verify its behaviour.

### GitHub Driver

The [GitHub Driver](github-driver/README.md) connects Filby UI to a GitHub repository. Each server has its own branch. To release changes from Staging to Production, for example, the driver creates a branch at the selected change and opens a pull request into the production branch. Users can propose, approve and merge releases directly from Filby UI using their own GitHub accounts. GitHub enforces the repository permissions and branch protection rules.

### In-Memory Driver

The [In-Memory Driver](in-memory-driver/README.md) lets you explore the GitOps workflow without a real repository or a source control account. It is also useful for testing changes to Filby during development. The driver stores users, drafts, changes and releases in memory. All changes are lost when the driver stops. The holiday park example and the [sandbox](#sandbox) both use this driver.

### PostgreSQL Session Store

By default, Filby UI keeps sessions in memory. Users must sign in again if the instance restarts or their next request reaches a different instance. The [PostgreSQL Session Store](pg-session-store/README.md) lets instances share sessions and retain them across restarts.

### Sandbox

The [Sandbox](sandbox/README.md) lets you test Filby UI locally in situations that can be difficult to reproduce with real servers. For example, you can simulate a partially deployed release, an unresponsive server or multiple instances of a service running different versions. Use the control page to switch between scenarios or change the state of individual servers. A JSON API lets you automate the same operations in tests. The sandbox requires neither a database nor a source control account.

### Tutorials

You can follow the first three tutorials on your own machine. For the fourth, you’ll need a test repository on GitHub and a colleague to review your changes.

1. [Upgrade from 0.14.0 to 1.0.0](tutorials/01-upgrade-from-0.14.md). Update your application and test the migrations against a copy of the existing database and an empty database.
2. [Build a VAT rates service](tutorials/02-build-a-vat-rates-service.md). Load VAT rates from CSV, add and remove a temporary rate, then look it up for a ticket sold before it expired.
3. [Explore the holiday park service](tutorials/03-explore-the-holiday-park.md). Use Filby UI to inspect projections that combine several entities, preview a catalogue release and see how clients can adopt a new projection version.
4. [Manage Filby releases with GitHub](tutorials/04-manage-releases-with-github.md). Connect Filby UI to GitHub and take a migration from a draft pull request through Development, Staging and Production.

### Examples

The [holiday park service](examples/holiday-park) is a working example with park information, a caravan catalogue, seasonal pricing and VAT rates. It shows how an application integrates with Filby Framework and responds to notifications. When you first open the example in Filby UI, you are offered a guided tour of the data and the features of the interface. You can repeat the tour at any time by selecting Tour. The [holiday park tutorial](tutorials/03-explore-the-holiday-park.md) explores the example in more depth.

## Development

Filby is developed in a monorepo using [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces/). Each package has its own directory, dependencies and scripts. npm links the local packages together so that changes to one package can be developed and tested alongside the packages that depend on it. The framework, user interface, driver interface, GitHub driver and PostgreSQL session store are independently versioned, each with its own changelog and npm release process.

You will need Node.js 22.15 or later and Docker with Compose. Install the dependencies for all workspaces from the repository root.

```bash
npm ci
```

### Running the tests

From the repository root, start the PostgreSQL containers and run the tests for all workspaces.

```bash
npm run test:all
```

If the containers are already running, you can repeat the tests with `npm test --workspaces`. To check the code against the project’s formatting and linting rules, run the following command.

```bash
npm run lint
```

### Running the holiday park example

From the repository root, start the holiday park service.

```bash
npm run example:holiday-park
```

Leave the service running. In another terminal, also at the repository root, start Filby UI.

```bash
npm run example:ui
```

Open [Filby UI](http://localhost:4000) and follow the [holiday park tutorial](tutorials/03-explore-the-holiday-park.md) to explore the data.

### Running the sandbox

From the repository root, start the [sandbox](#sandbox).

```bash
npm run sandbox
```

Open [Filby UI](http://localhost:4100) and the [control page](http://localhost:4101) in separate browser tabs.

## Licence

[ISC](LICENSE.txt)

## Who is Filby?

In the opening chapter of H. G. Wells’s [*The Time Machine*](https://www.amazon.co.uk/Time-Machine-H-G-Wells/dp/1614271976), the Time Traveller invites his dinner guests to consider time as a fourth dimension.

> *There is no difference between Time and any of the three dimensions of Space except that our consciousness moves along it.*

The party debates why, if we can move freely through space, we cannot also move backwards and forwards through time. The Time Traveller goes on to describe a machine that would make such a journey possible. One of his guests, Filby, introduced by Wells as “an argumentative person with red hair”, responds with laughter.

I named the project after the man who thought time travel was impossible.

