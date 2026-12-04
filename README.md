[![Node.js CI](https://github.com/acuminous/filby/workflows/Node.js%20CI/badge.svg)](https://github.com/acuminous/filby/actions?query=workflow%3A%22Node.js+CI%22)

# Filby

Filby is a suite of tools for managing reference data that changes over time, such as prices, tax rates and product catalogues. Each change takes effect on a specified date and time. Previous values are retained after they are replaced, so an application can read the data at any point in time, past, present or future.

Two typical uses are:

- **A product information management (PIM) system**. Product catalogues and price lists are kept in your repository, published on a date and served to every channel. A hook sends each change to a CMS as soon as it is loaded into Filby, and schedules it for publication on its effective date.
- **External reference data**. Data is decided and published by someone outside the organisation, such as tax rates, regulatory limits, bank holidays or a supplier's price list. It is often published only as a web page, a PDF or an announcement, with no feed to subscribe to. Load each change when it is announced, with the date it takes effect. Applications can then retrieve the values that apply on any given date.

## Contents

- [Benefits](#benefits)
- [Tools and examples](#tools-and-examples)
- [Tutorials](#tutorials)
- [Development](#development)
- [Who is Filby?](#who-is-filby)
- [License](#license)

## Benefits

- Schedule changes in advance. Load a price list with the date it takes effect. Applications can preview the prices immediately, and requests for current prices pick them up on that date.
- Use consistent reference data across services. Pass a change set id between services that are working on the same operation so each reads the same snapshot, even if new data goes live while they work.
- Keep copies in sync. Applications can fetch JSON or CSV, cache a response by change set id and subscribe to notifications when new data is loaded or takes effect. Small datasets can also be [exported](framework/README.md#export-a-projection) and then bundled with an application.
- Serve different views of the same data. A product listing might need just the name and price, while a product page also needs specifications and accessories. Filby calls each view a projection. You can publish a new version alongside the old one and let each client switch when it is ready.
- Review changes before release. Keep definitions and data in source control so a price change can go through the same review and tests as a code change. Use the same migration files in development, CI and production.

## Tools and examples

| Component | What it does |
| --- | --- |
| [Framework](framework/README.md) | A Node.js library and command line tool for defining your data, loading it into PostgreSQL and serving it over HTTP. |
| [UI](ui/README.md) | See what is live, preview scheduled changes and trace a value back to the migration that supplied it. |
| [Holiday park example](examples/holiday-park) | A working service with park data, a caravan catalogue, seasonal pricing and VAT rates. Follow the [holiday park tutorial](tutorials/02-explore-the-holiday-park.md) to run it locally and try the queries. |

### Filby UI in the holiday park example

![Projection catalogue, Grades timeline and Grades design shown side by side](docs/images/filby-ui-overview.png)

Open the [projection catalogue](docs/images/projections.jpg), [Grades timeline](docs/images/grades-timeline.jpg) or [Grades design](docs/images/grades-design.jpg) at full size.

## Tutorials

1. [Build a VAT rates service](tutorials/01-build-a-vat-rates-service.md). Load VAT rates from CSV, add and remove a temporary rate, then look it up for a ticket sold before it expired.
2. [Explore the holiday park service](tutorials/02-explore-the-holiday-park.md). Use Filby UI to inspect projections that combine several entities, preview a catalogue release and see how clients can adopt a new projection version.
3. [Upgrade from 0.14.0 to 1.0.0](tutorials/03-upgrade-from-0.14.md). Update your application and test the migrations against a copy of the existing database and an empty database.

## Development

The repository is an npm workspace. Install dependencies from the root. The framework and holiday park tests use the PostgreSQL containers in Docker Compose.

```bash
npm ci
npm run docker
npm test
npm test --workspace examples/holiday-park
npm test --workspace ui
npm run lint
```

To try the suite locally, run `npm run example:holiday-park` from the repository root. In another terminal, run `npm run example:ui` and open [Filby UI](http://localhost:4000). Follow the [holiday park tutorial](tutorials/02-explore-the-holiday-park.md) to explore the data.

## Licence

[ISC](LICENSE.txt)

## Who is Filby?
Filby is one of the Time Traveller’s dinner guests in H. G. Wells’s The Time Machine. Wells introduces him as “an argumentative person with red hair”. When his host proposes building a machine to travel through time, Filby laughs. 

I named this library after him of the irony in naming a framework that lets reference data travel through time after a man who laughed at the idea.

*There is no difference between Time and any of the three dimensions of Space except that our consciousness moves along it.*
<p align="right">-<a href="https://www.amazon.co.uk/Time-Machine-H-G-Wells/dp/1614271976">The Time Machine - H. G. Wells</a></p>

<p align="center">
  <img src="docs/images/the-time-machine-cover.jpg" alt="Cover of The Time Machine by H. G. Wells, 1895" width="240">
</p>
<p align="center"><sub>Cover of <i>The Time Machine</i> by H. G. Wells, 1895. Public domain, via <a href="https://commons.wikimedia.org/wiki/File:Timemachinebook.jpg">Wikimedia Commons</a>.</sub></p>
