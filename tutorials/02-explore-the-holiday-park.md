# 2. Explore the holiday park service

Which caravans qualified for Gold in 2026? What VAT rate applied to a family attraction ticket sold that August? Use the holiday park service to answer both questions, then follow a value from the API response back to the file that supplied it.

| In this tutorial | What you'll do |
| --- | --- |
| [Run the example](#run-the-example) | Start the service and open the UI |
| [Find the Gold models](#find-the-gold-models) | Read a catalogue, then see how Filby builds it |
| [Compare price lists](#compare-price-lists) | Retrieve the price from the catalogue a customer used |
| [Check the VAT on a sale](#check-the-vat-on-a-sale) | Find a rate by date and trace it back to a CSV file |
| [Trace a park rename](#trace-a-park-rename) | See what changed on a single record |
| [Compare two versions of the park data](#compare-two-versions-of-the-park-data) | See when a new field first appears and how two versions coexist |
| [Example queries](#example-queries) and [source files](#source-files) | Try the API directly or adapt the service for your own project |

## Run the example

You need Node.js 22.15 or later and Docker Compose. If you followed the VAT tutorial, stop its service to free port 3000. If you need a copy of the repository, clone it first.

```bash
git clone https://github.com/acuminous/filby.git
cd filby
```

From the repository root, start the service. This starts PostgreSQL in Docker, applies the example migrations and serves the API on port 3000.

```bash
npm ci
npm run example
```

In a second terminal at the repository root, start the UI.

```bash
npm run example:ui
```

Open the [projection catalogue](http://localhost:4000/example/projections). Each entry is a view of the data that an application can request. For instance, Parks (Minimal) supplies names and addresses, while Parks (Detailed) also includes amenities, beach routes, seasons and models.

![Example projection catalogue with the description, root entity and change set count for each projection](../docs/images/projections.jpg)

## Find the Gold models

1. Choose Grades v1. On its timeline, find “2026 catalogue and price list”, change set 5. The date on the left tells you when this catalogue took effect. The smaller “applied” date tells you when the migration ran on your copy of the service. Choose change set 5 to follow the example even if another catalogue is live today.

   ![Grades timeline showing the three annual catalogues and their effective dates](../docs/images/grades-timeline.jpg)

2. Choose Filter, then code. Select Gold and choose Apply. Expand the Gold row using the arrow beside it. There are six model entries: the Willerby Avonmore, Carnaby Cascade and Willerby Rio each qualify for two model years, 2025 and 2026. Scroll down to see the five required attributes, including Double Glazing and Central Heating.

   ![Gold expanded to show six model and year combinations below the active code filter](../docs/images/grades-gold.jpg)

3. Choose JSON to read the same result as an application would. The response contains one grade with two lists, models and attributes. Copy URL gives you the API request, which you can also run in a terminal.

   ```bash
   curl 'http://localhost:3000/api/projections/Grades/v1?fby_change_set_id=5&code=Gold'
   ```

4. Follow Grades v1 in the breadcrumb and open [Design](http://localhost:4000/example/projections/Grades/v1/design). Start at Grade on the left. The models branch joins each grade to its Grade Model records, which supply the year. Each record looks up a Model for its code and name. The attributes branch joins the same grade to its list of requirements. These are the two lists you saw in the response. The [Grades declaration](../examples/migrations/0001.define-schema.yaml) defines both.

   ![Grades design showing Grade branching to Grade Model and Grade Attribute, with a lookup from Grade Model to Model](../docs/images/grades-design.jpg)

## Compare price lists

Suppose a customer ordered a Victory caravan on 1 June 2025. Open [Catalogue v1](http://localhost:4000/example/projections/Catalogue/v1) and choose the last change set effective on or before the order date. That is change set 2, the 2025 catalogue. Filter by code VIC and expand Victory, then its model. The 2025 list price was £15,995.

Use the change set picker above the table to move to change set 10, the 2027 catalogue. The filter carries across. The model is now called Victory Vermont Classic and its prices include £16,450 for 2026 and £16,950 for 2027. You can open this catalogue as soon as its migration has run, even before its effective date.

![Victory and its model expanded in the 2027 catalogue, showing three annual list prices and the accessories](../docs/images/catalogue-prices.jpg)

An order that stores change set id 2 can still retrieve the original catalogue. Open the [2025 Victory response](http://localhost:3000/api/projections/Catalogue/v1?fby_change_set_id=2&code=VIC) and the [2027 Victory response](http://localhost:3000/api/projections/Catalogue/v1?fby_change_set_id=10&code=VIC) to compare them.

## Check the VAT on a sale

Open the [VAT Rates timeline](http://localhost:4000/example/projections/VAT%20Rates/v1). For a ticket sold in August 2026, two entries matter. Change set 7 introduced a temporary reduction on 25 June. Change set 9 ended it on 2 September. The August sale falls between those dates, so choose change set 7.

![VAT Rates timeline with the start and end of the temporary reduction](../docs/images/vat-rates-timeline.jpg)

Choose CSV and find the Family Attraction row. The rate was 5%. Use the newer change set arrow to move to change set 9. The same row now reads 20% and the other three rates are unchanged. The CSV view lets you download the response or copy the request used to fetch it.

![Change set 7 as CSV, with a Family Attraction rate of 5 and the API request above it](../docs/images/vat-rates-csv.jpg)

Return to the timeline and open the migration filename below change set 7. The [June migration](../examples/migrations/0008.temporary-reduced-rate.yaml) gives the effective date and names the [CSV file with the reduced rate](../examples/migrations/csv/temporary-reduced-rate/vat-rate.csv). The [September migration](../examples/migrations/0010.temporary-reduced-rate-ends.yaml) loads a [second file](../examples/migrations/csv/temporary-reduced-rate-ends/vat-rate.csv) to restore the rate. To reproduce the lookup from an application, fetch the change log and then the snapshot for the sale date.

```bash
curl 'http://localhost:3000/api/changelog?projection=VAT%20Rates&version=1'
curl 'http://localhost:3000/api/projections/VAT%20Rates/v1?fby_change_set_id=7&fby_format=csv'
```

## Trace a park rename

A customer knows a park as Richmond, but a later catalogue calls it Skegness. Choose Entities in the sidebar and open Park v1. On the timeline, filter by the park's code, RI. The filtered history shows the initial park load and the change set that renamed it.

![Park entity timeline filtered to code RI, showing its original load and rename](../docs/images/park-history.jpg)

Open change set 6 and choose Delta. The name changed from Richmond to Skegness and the code stayed RI. Choose Aggregate to see the complete park record as it stood after the rename. The [migration](../examples/migrations/0007.season-2026.yaml) loads the new name from the [2026 park file](../examples/migrations/csv/season-2026/park.csv).

![Park delta for code RI showing Skegness and the previous name Richmond](../docs/images/park-rename.jpg)

Try the same investigation with Greenacres, code GA. The [sale migration](../examples/migrations/0009.greenacres-sold.yaml) removes it in change set 8. The minimal projection returns [the park at change set 7](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=7&code=GA) and [an empty array at change set 8](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=8&code=GA).

## Compare two versions of the park data

The example makes two changes to the information published about a park. The first adds its opening date. Compare Devon Cliffs in Parks (Minimal) v1 [at change set 10](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=10&code=DC) and [at change set 11](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=11&code=DC). The later response includes an extra field, `"opened": "1955-05-28"`. Existing clients can keep using v1. The [opening dates migration](../examples/migrations/0012.park-opening-dates.yaml) also adds berths and bedrooms to the model details and an opened_since filter to Parks (Detailed).

The second change affects how clients read seasons. Parks (Detailed) v1 has fields for the current and next season. In v2 there is a row for each year and customer type. Open the [Park Season v2 design](http://localhost:4000/example/entities/Park%20Season/v2/design). The key now includes year alongside park_code and customer_type. Select v1 beside the title to compare the two designs.

![Park Season v2 design with park code, customer type and year marked as its key](../docs/images/park-season-design.jpg)

Read the seasons list for Devon Cliffs in [v1 at change set 11](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v1?fby_change_set_id=11&code=DC) and [v2 at change set 12](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v2?fby_change_set_id=12&code=DC). The v2 response includes four seasons, covering guests and owners in 2026 and 2027. The [seasons migration](../examples/migrations/0013.seasons-by-year.yaml) publishes v2 alongside v1, so applications can switch independently.

## Example queries

Open a request below, or use [Swagger UI](http://localhost:3000/documentation) to try other parameters. All requests use GET. A request without a change set id redirects to the live snapshot and preserves the filters. With curl, add `-L` to follow the redirect or `-i` to see the 307 response and its Location header.

| Example | Request relative to /api |
| --- | --- |
| Current details for Devon Cliffs | [/projections/Parks%20%28Detailed%29/v1?code=DC](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v1?code=DC) |
| Current summary for Devon Cliffs | [/projections/Parks%20%28Minimal%29/v1?code=DC](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?code=DC) |
| Catalogue change history | [/changelog?projection=Catalogue&version=1](http://localhost:3000/api/changelog?projection=Catalogue&version=1) |
| Catalogue on 1 June 2025 | [/projections/Catalogue/v1?fby_change_set_id=2&code=VIC](http://localhost:3000/api/projections/Catalogue/v1?fby_change_set_id=2&code=VIC) |
| VAT rates in August 2026 | [/projections/VAT%20Rates/v1?fby_change_set_id=7](http://localhost:3000/api/projections/VAT%20Rates/v1?fby_change_set_id=7) |
| The same VAT rates as CSV | [/projections/VAT%20Rates/v1?fby_change_set_id=7&fby_format=csv](http://localhost:3000/api/projections/VAT%20Rates/v1?fby_change_set_id=7&fby_format=csv) |
| Preview the 2027 catalogue and prices | [/projections/Catalogue/v1?fby_change_set_id=10&code=VIC](http://localhost:3000/api/projections/Catalogue/v1?fby_change_set_id=10&code=VIC) |
| A park after its rename | [/projections/Parks%20%28Detailed%29/v1?fby_change_set_id=6&code=RI](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v1?fby_change_set_id=6&code=RI) |
| A park after its deletion | [/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=8&code=GA](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=8&code=GA) |
| Parks with the opening date that was added in place | [/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=11](http://localhost:3000/api/projections/Parks%20%28Minimal%29/v1?fby_change_set_id=11) |
| Parks opened since 1960 | [/projections/Parks%20%28Detailed%29/v1?fby_change_set_id=11&opened_since=1960-01-01](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v1?fby_change_set_id=11&opened_since=1960-01-01) |
| A season for each year, from version 2 | [/projections/Parks%20%28Detailed%29/v2?fby_change_set_id=12&code=DC](http://localhost:3000/api/projections/Parks%20%28Detailed%29/v2?fby_change_set_id=12&code=DC) |

## Source files

The example is a TypeScript service built with Hono. The UI reads its projection and administrative APIs. You can also read the [OpenAPI document](http://localhost:3000/api/openapi.json) or check notification polling at the [health endpoint](http://localhost:3000/health).

| File or directory | What you'll find |
| --- | --- |
| [config.ts](../examples/holiday-park/config.ts) | Database connection, migration paths, links to source control, notification polling and webhook destinations |
| [lib/Application.ts](../examples/holiday-park/lib/Application.ts) | How the service initialises Filby, subscribes to hooks and mounts the projection, admin and health routes |
| [index.ts](../examples/holiday-park/index.ts) | Starting the HTTP server and shutting it down |
| [filby-ui.json](../examples/holiday-park/filby-ui.json) | The UI connection to the example service |
| [Migrations](../examples/migrations) and [CSV files](../examples/migrations/csv) | Entity and projection declarations, the data they load and the dates each change takes effect |
| [test/api.test.ts](../examples/holiday-park/test/api.test.ts) | Requests and expected responses for the queries in this tutorial |

To build your own service, follow [Build a VAT rates service](01-build-a-vat-rates-service.md). The [framework README](../framework/README.md) covers the migration syntax, projection API and configuration.
