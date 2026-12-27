# Explore the holiday park service

The [VAT rates tutorial](02-build-a-vat-rates-service.md) uses a projection that reads a single entity. The holiday park service adds parks, amenities and a product catalogue, with projections that bring related records together. Use Filby UI to inspect those projections, compare data across change sets and see how a projection can evolve while clients continue to use it.

| In this tutorial | What you’ll do |
| --- | --- |
| [Run the example](#1-run-the-example) | Start PostgreSQL, the API and Filby UI |
| [Inspect a projection with nested data](#2-inspect-a-projection-with-nested-data) | Filter the Grades projection, read its JSON and see where each field comes from |
| [Compare catalogue releases](#3-compare-catalogue-releases) | Read an earlier price list and open a scheduled release |
| [Trace a VAT rate back to its CSV](#4-trace-a-vat-rate-back-to-its-csv) | Use the same rate history as Tutorial 2 to look up a rate by date |
| [See what changed on a park record](#5-see-what-changed-on-a-park-record) | Compare the change with the full record |
| [Extend and version projections](#6-extend-and-version-projections) | Add an optional field to v1 and publish a breaking change as v2 |
| [Inspect an enum](#7-inspect-an-enum) | See the allowed values and which fields use them |
| [Check hook notifications](#8-check-hook-notifications) | See how the service notifies another system when data is loaded |
| [Finish up](#9-finish-up) | Stop the UI and API and remove the sample database |

## Prerequisites

- Node.js 22.15 or later
- Docker with Compose

The example uses PostgreSQL 16 Alpine. Stop any API or UI still running from an earlier tutorial with Ctrl+C in its terminal. The holiday park API uses port 3000 and the UI uses port 4000.

## 1. Run the example

If you need a copy of the repository, clone it first.

```bash
git clone https://github.com/acuminous/filby.git
cd filby
```

If the `filby-holiday-park-db` container is left over from a previous run, remove it and its sample data before starting again.

```bash
docker compose rm --stop --force --volumes filby-holiday-park-db
```

In a fresh terminal at the repository root, install the dependencies and run the example. The command starts its own PostgreSQL container on port 5435, waits for it to be ready, then starts the API. The service applies its migrations on startup.

```bash
npm ci
npm run example:holiday-park
```

Leave the API running. In a second terminal at the repository root, start Filby UI and open the [projection catalogue](http://localhost:4000/park-db-staging/projections).

```bash
npm run example:ui
```

The first time it opens, the UI offers a guided tour of the example. Choose Not now to follow this tutorial first. The Tour button at the foot of the menu starts the tour whenever you want it.

Each row is a projection, a view of the data that an application can request. Parks (Minimal) serves records for a list or picker. Parks (Detailed) also includes amenities, beach routes, seasons and models.

![Projection catalogue showing each projection’s description, root entity and change set count](../docs/images/projections.jpg)

## 2. Inspect a projection with nested data

Grades is a projection an application could use to display a caravan grade and its requirements. Each response includes the grade, the models that qualified by year and the attributes those models need. Follow one response from the timeline to the design.

1. Choose Grades v1 in the catalogue. Open “2026 catalogue and price list”, change set 7. The timeline shows when the catalogue took effect and when this copy of the service loaded it. Selecting a change set gives you that snapshot.

   ![Grades timeline showing effective dates and change set ids for the three catalogues](../docs/images/grades-timeline.jpg)

2. Choose Filter, then code. Select Gold and choose Apply. Expand the Gold row to see the qualifying models and required attributes. Willerby Avonmore, Carnaby Cascade and Willerby Rio each qualify for model years 2025 and 2026.

   ![Expanded Gold row showing qualifying model and year combinations](../docs/images/grades-gold.jpg)

3. Choose JSON to see the same response an application receives. It contains one grade with two lists, **models** and **attributes**. The Copy URL button beside the request copies the API URL with the change set id and filter. Projections without nests also offer a CSV tab. You’ll use it for VAT Rates in step 4.

   ![Grades JSON view with the Gold filter, nested models and the API request above the response](../docs/images/grades-json.jpg)

   ```bash
   curl 'http://localhost:3000/api/projections/Grades/v1?fby_change_set_id=7&code=Gold'
   ```

4. Follow Grades v1 in the breadcrumb and open [Design](http://localhost:4000/park-db-staging/projections/Grades/v1/design). The root entity, Grade, supplies one document per grade. A *nest* adds a list of related records, such as the Grade Model entries that supply the qualifying years. Each entry uses a *lookup* to fetch a single Model record for its code and name. A second nest supplies the list of required attributes. See the [Grades declaration](../examples/migrations/0000.define-schema.yaml).

   ![Grades design showing the models and attributes nests and the Model lookup](../docs/images/grades-design.jpg)

## 3. Compare catalogue releases

Use the catalogue timeline to see how prices have changed and to check an upcoming release. For example, to investigate which list price was available on 1 June 2025, open [Catalogue v1](http://localhost:4000/park-db-staging/projections/Catalogue/v1). Choose the latest change set effective on or before that date, change set 4. Filter by code VIC and expand Victory, then the Victory Vermont. Its 2025 list price was £15,995.

Use the change set picker above the table to open the 2027 catalogue, change set 12. The filter carries across. The model is now called Victory Vermont Classic and the 2027 list price is £16,950.

![Victory Vermont Classic expanded in the 2027 catalogue with its model-year prices and accessories](../docs/images/catalogue-prices.jpg)

Teams can load a catalogue in advance and use its effective date to coordinate a release. They can preview the new data by id as soon as it’s loaded. Requests for the current catalogue switch when the change set takes effect.

A fixed change set id also lets several services read the same snapshot while they carry out a shared operation, even if a new catalogue goes live partway through. For historical analysis, use the date to find the snapshot for the period you’re investigating.

## 4. Trace a VAT rate back to its CSV

The example loads the same four VAT change sets as Tutorial 2. Open the [VAT Rates timeline](http://localhost:4000/park-db-staging/projections/VAT%20Rates/v1) to see the 2010 baseline, the rise to 20%, and the addition and removal of the temporary family attraction rate. Filby assigns ids across the whole database, so the last two VAT change sets have different ids here.

![VAT Rates timeline showing the four change sets from the 2010 baseline to the end of the temporary rate](../docs/images/vat-rates-timeline.jpg)

For the ticket bought at the gate on 1 September 2026, choose change set 9. Open CSV and find the Family Attraction row. Its rate was 5%. Use the newer change set arrow to open change set 11, effective 2 September. The row has gone. The standard and reduced rates are still present.

![VAT Rates CSV at change set 9, showing Family Attraction at 5% and the request above the response](../docs/images/vat-rates-csv.jpg)

Return to the timeline and follow the migration filename under change set 9. The [June migration](../examples/migrations/0008.temporary-reduced-rate.yaml) uses `SET` to add the rate from [its CSV](../examples/migrations/csv/vat-rates/vat-rate-changes-2026-06-25.csv). The [September migration](../examples/migrations/0010.temporary-reduced-rate-ends.yaml) uses `DELETE` with [a CSV containing only the key](../examples/migrations/csv/vat-rates/vat-rate-changes-2026-09-02.csv).

## 5. See what changed on a park record

The projection shows the records as they stood on a date. To see what an individual change set wrote, open the entity’s timeline. Choose Entities in the sidebar, open [Park v1](http://localhost:4000/park-db-staging/entities/Park/v1) and filter by code RI to find Richmond and its later rename to Skegness.

![Park timeline filtered to code RI, showing the initial load and the rename](../docs/images/park-history.jpg)

Open change set 8 and choose Delta. It shows the previous name and the new name under the same park code. Choose Aggregate to see the complete park record at that change set. The [2026 season migration](../examples/migrations/0007.season-2026.yaml) loads the rename from the [park CSV](../examples/migrations/csv/season-2026/park.csv).

![Park delta showing the name change from Richmond to Skegness](../docs/images/park-rename.jpg)

You can also see a removal. The [Greenacres migration](../examples/migrations/0009.greenacres-sold.yaml) deletes code GA from change set 10. Parks (Minimal) still returns [the park at change set 9](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=9&code=GA). The same filter [at change set 10](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=10&code=GA) returns an empty array.

## 6. Extend and version projections

### Add an optional field to v1

Open the [Park v1 Design tab](http://localhost:4000/park-db-staging/entities/Park/v1/design). The Since column for `opened` shows change set 13. Filby leaves the field out of earlier snapshots. From change set 13 onward, the field carries the opening date or `null` if no date was supplied.

![Park Design tab showing the opened field is nullable and first appears at change set 13](../docs/images/park-opened-since.jpg)

Compare Devon Cliffs [at change set 12](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=12&code=DC) and [at change set 13](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=13&code=DC). The later response adds `"opened": "1955-05-28"`. This is a backwards-compatible addition for clients that accept extra fields. They can keep reading the fields they already use from v1. See the [opening dates migration](../examples/migrations/0012.park-opening-dates.yaml).

### Publish a breaking change as v2

Parks (Detailed) v1 returns one season record per customer type with separate fields for the current and next season. Parks (Detailed) v2 returns a separate record for each year and customer type, with `opens` and `closes` fields. A client reading `current_season_start` would need to change its code, so the example publishes v2 alongside v1. Compare Devon Cliffs in [Parks (Detailed) v1](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v1?fby_change_set_id=13&code=DC) and [Parks (Detailed) v2](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v2?fby_change_set_id=14&code=DC).

The new shape comes from a new version of the Park Season entity. Open [Park Season v2 Design](http://localhost:4000/park-db-staging/entities/Park%20Season/v2/design). Its key includes the year so a park can have more than one season for the same customer type. You can switch to v1 using the version picker. See the [seasons migration](../examples/migrations/0013.seasons-by-year.yaml).

![Park Season v2 Design showing park code, customer type and year as key fields](../docs/images/park-season-design.jpg)

## 7. Inspect an enum

An enum defines the values a field can take and the order they sort in. On the Park Season v2 Design tab, follow [customer_type](http://localhost:4000/park-db-staging/enums/customer_type) in the Type column. The Customer Type enum lists Guest first and Owner second, the same order you see in the projection’s seasons list.

The Used by table shows which fields use the enum. Follow Park Season v2 to return to its design.

![Customer Type enum showing Guest and Owner, with a link back to Park Season v2](../docs/images/customer-type-enum.jpg)

## 8. Check hook notifications

A hook lets the application respond to a Filby event, for example by sending a webhook to another service. Choose [Hooks](http://localhost:4000/park-db-staging/hooks) in the sidebar and open **httpbin/add-change-set/parks-minimal-v1**. The example sends a webhook when a change set affecting Parks (Minimal) v1 is loaded, even if the change takes effect later.

In Notifications, check the last attempt and status for Parks (Minimal) v1. This is where you can see whether a notification is waiting, needs a retry or has exhausted its attempts.

![The Parks (Minimal) hook showing its event and Notifications table](../docs/images/hook-notifications.jpg)

## 9. Finish up

Press Ctrl+C in each terminal running the UI and API. Then run the following command from the repository root to stop and remove the tutorial’s PostgreSQL container and its sample data.

```bash
docker compose rm --stop --force --volumes filby-holiday-park-db
```
