# Filby

Filby is a suite of tools for managing reference data that changes over time, such as prices, tax rates and product catalogues. Each change takes effect on a specified date and time. Previous values are retained after they are replaced, so an application can read the data at any point in time, past, present or future.

Two typical uses are:

- **A product information management (PIM) system**. Product catalogues and price lists are kept in your repository, published on a date and served to every channel. A hook sends each change to a CMS as soon as it is loaded into Filby, and schedules it for publication on its effective date.
- **External reference data**. Data is decided and published by someone outside the organisation, such as tax rates, regulatory limits, bank holidays or a supplier's price list. It is often published only as a web page, a PDF or an announcement, with no feed to subscribe to. Load each change when it is announced, with the date it takes effect. Applications can then retrieve the values that apply on any given date.

## Contents

- [Benefits](#benefits)
- [Project organisation](#project-organisation)
- [Development](#development)
- [Who is Filby?](#who-is-filby)
- [License](#license)

## Benefits

- Schedule changes in advance. Load a price list with the date it takes effect. Applications can preview the prices immediately, and requests for current prices pick them up on that date.
- Use consistent reference data across services. Pass a change set id between services that are working on the same operation so each reads the same snapshot, even if new data goes live while they work.
- Keep copies in sync. Applications can fetch JSON or CSV, cache a response by change set id and subscribe to notifications when new data is loaded or takes effect. Small datasets can also be [exported](framework/REFERENCE.md#export-a-projection) and then bundled with an application.
- Serve different views of the same data. A product listing might need just the name and price, while a product page also needs specifications and accessories. Filby calls each view a projection. You can publish a new version alongside the old one and let each client switch when it is ready.
- Review changes before release. Keep definitions and data in source control so a price change can go through the same review and tests as a code change. Use the same migration files in development, CI and production.

## Project organisation

Filby is developed in one repository, organised as an npm workspace. The framework and the UI are published to npm as separate packages, each with its own version and changelog. The tutorials and the example are kept beside them, so a change to the framework or the UI can update them in the same pull request.

| Directory | Contents |
| --- | --- |
| [`framework/`](framework) | The `@filby/framework` package |
| [`ui/`](ui) | The `@filby/ui` package |
| [`tutorials/`](tutorials) | Step by step guides |
| [`examples/`](examples) | The holiday park service and its migrations |

### Framework

[Filby Framework](framework/README.md) is a Node.js library and command line tool. You describe your reference data in migration files, and the framework loads it into PostgreSQL with the date and time each change takes effect. It then serves the data over HTTP as JSON or CSV, and notifies your application when new data is loaded or goes live.

### UI

[Filby UI](ui/README.md) is a web application for any service built with the framework. Use it to see what is live, preview scheduled changes and trace a value back to the migration that supplied it. When it is connected to the repository that holds a service's migrations, its Releases page shows which changes each server has been given and whether the server has applied them, and a team can propose, approve and merge a release from it. The screenshots are from the holiday park example.

![The Grades projection timeline in Filby UI, with a change set for each year's catalogue](docs/images/grades-timeline.jpg)

*The timeline of the Grades projection. Each change set has the date it takes effect, and the one in force is marked live.*

![The Grades projection design in Filby UI, with its filter and a diagram of the entities it reads](docs/images/grades-design.jpg)

*The design of the Grades projection: the filter it accepts, and the entities and fields it returns.*

![The Gold grade shown as JSON in Filby UI, beneath the request that returns it](docs/images/grades-json.jpg)

*The Gold grade at change set 7, as JSON. The request above the response can be copied and run.*

![The Releases page of the Production environment in Filby UI, with two available changes and one deployed](docs/images/releases.jpg)

*The Releases page for Production. Two changes approved on Staging are available to propose, and one is deployed.*

### Tutorials

The tutorials are the quickest way to learn Filby. Each is a sequence of steps to follow on your own machine.

1. [Build a VAT rates service](tutorials/01-build-a-vat-rates-service.md). Load VAT rates from CSV, add and remove a temporary rate, then look it up for a ticket sold before it expired.
2. [Explore the holiday park service](tutorials/02-explore-the-holiday-park.md). Use Filby UI to inspect projections that combine several entities, preview a catalogue release and see how clients can adopt a new projection version.
3. [Upgrade from 0.14.0 to 1.0.0](tutorials/03-upgrade-from-0.14.md). Update your application and test the migrations against a copy of the existing database and an empty database.

### Examples

The [holiday park example](examples/holiday-park) is a working service with park data, a caravan catalogue, seasonal pricing and VAT rates. It shows how an application mounts Filby's HTTP handlers and responds to notifications. Filby UI includes a guided tour of it, and the second tutorial explores it in more depth.

## Development

Install dependencies from the repository root. The framework and holiday park tests use the PostgreSQL containers in Docker Compose.

```bash
npm ci
npm run docker
npm test
npm test --workspace examples/holiday-park
npm test --workspace ui
npm run lint
```

To try the suite locally, run `npm run example:holiday-park` from the repository root. In another terminal, run `npm run example:ui` and open [Filby UI](http://localhost:4000). Follow the [holiday park tutorial](tutorials/02-explore-the-holiday-park.md) to explore the data.

To work on the Releases page of Filby UI, run `npm run sandbox` and open the [control page](http://localhost:4101). The [sandbox](sandbox) runs Filby UI against stubs, and the control page puts them in states that real servers rarely reach, such as a server that has stopped answering. It needs no database.

## Licence

[ISC](LICENSE.txt)

## Who is Filby?
Filby is one of the Time Traveller’s dinner guests in H. G. Wells’s The Time Machine. Wells introduces him as “an argumentative person with red hair”. When his host proposes building a machine to travel through time, Filby laughs.  I like the irony in naming a framework that lets reference data travel through time after a man who laughed at the idea. Hence the name.

<p align="center">
  <img src="docs/images/the-time-machine-cover.jpg" alt="Cover of The Time Machine by H. G. Wells, 1895" width="240">
</p>
<p align="center"><sub>Cover of <i>The Time Machine</i> by H. G. Wells, 1895. Public domain, via <a href="https://commons.wikimedia.org/wiki/File:Timemachinebook.jpg">Wikimedia Commons</a>.</sub></p>

*There is no difference between Time and any of the three dimensions of Space except that our consciousness moves along it.*
<p align="right"><a href="https://www.amazon.co.uk/Time-Machine-H-G-Wells/dp/1614271976">The Time Machine - H. G. Wells</a></p>
