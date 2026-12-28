# Build a VAT rates service

Build a service that tracks UK VAT rates over time. You’ll use it to look up the rate that applied to a family attraction ticket on the day of admission.

## Prerequisites

- Node.js 22.15 or later
- An empty database running PostgreSQL 15 or later

You can run PostgreSQL locally with Docker. If `filby-vat-db` is still running from an earlier attempt, run `docker stop filby-vat-db` first. Docker removes this container and its data when it stops. The following command starts a fresh `vat_rates` database on local port 5434.

```bash
docker run --detach --rm --name filby-vat-db \
  --publish 127.0.0.1:5434:5432 \
  --env POSTGRES_DB=vat_rates \
  --env POSTGRES_USER=filby \
  --env POSTGRES_PASSWORD=filby \
  postgres:16-alpine
```


## 1. Initialise the project

Create a Node.js project for the service. Filby manages the rates, and Hono serves them over HTTP. The `migrations` directory will hold the files that tell Filby how to store and publish the data.

```bash
mkdir filby-vat-rates-tutorial
cd filby-vat-rates-tutorial
npm init -y
npm install @filby/framework hono @hono/node-server
mkdir -p migrations/csv
```

In the terminal where you’ll run the service, set Filby’s connection details. If you’re using an existing database, substitute its details and use a database user who can create tables and functions.

```bash
export PGHOST=127.0.0.1 PGPORT=5434 PGDATABASE=vat_rates
export PGUSER=filby PGPASSWORD=filby
```

## 2. Define the schema

The first migration defines the service's schema. It tells Filby what to store for each VAT rate and how the checkout application can retrieve the rates.

- An **entity** describes a type of record. Each **VAT Rate** record has a code, a name and a percentage. The code identifies the same rate even when its percentage changes.
- A **projection** defines a view of the data that an application can request. The **VAT Rates** projection returns all three fields for each rate, ordered by code.

Create `migrations/0001.define-schema.yaml` from the snippet below.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0001.define-schema.yaml
- operation: ADD_ENTITY
  name: VAT Rate             # Entities are always versioned. Filby assigns version 1 by default.
  fields:
    Code: TEXT               # A text field holding the rate's code, such as "Standard".
    Name: TEXT               # Another text field holding the rate's name.
    Rate:
      type: NUMERIC(5,2)     # Up to five digits in total, with two decimal places.
      # The PostgreSQL client returns NUMERIC as a string to preserve precision.
      json: number           # These rates can safely be returned as JSON numbers.
  key:
    - Code                   # Use Code to identify the record when updating or deleting.

- operation: ADD_PROJECTION
  name: VAT Rates
  root: VAT Rate@1           # Return the VAT Rate version 1 entity data.
  order:
    - field: Code            # Sort the documents by code, ascending by default.
```

## 3. Supply the initial rates

The service’s history starts on 1 January 2010, when the standard rate returned to 17.5%. The reduced rate was already 5%. See [HMRC’s table of historic UK VAT rates](https://www.gov.uk/guidance/vat-guide-notice-700#historic-vat-rates-in-the-uk).

Create `migrations/csv/vat-rate-changes-2010-01-01.csv` with both rates. The column headings match the field names from the schema.

```csv
Code,Name,Rate
Standard,Standard rate,17.50
Reduced,Reduced rate,5.00
```

A Filby *change set* groups records under one effective date. Create `migrations/0002.initial-rates.yaml` to load both rates as the baseline.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0002.initial-rates.yaml
- operation: ADD_CHANGE_SET
  description: VAT rates at the start of 2010
  effective: 2010-01-01
  timezone: Europe/London           # Apply the change at local midnight on this date.
  changes:
    - entity: VAT Rate@1
      action: SET                   # SET adds or supersedes entity records. DELETE suppresses them.
      source: ./csv/vat-rate-changes-2010-01-01.csv
```

## 4. Change the standard rate, then add and remove a temporary rate

### Change the standard rate

On 4 January 2011 the standard rate rose to 20%. Filby carries the reduced rate forward, so only the **Standard** row needs updating.

Create `migrations/csv/vat-rate-changes-2011-01-04.csv` with the new standard rate.

```csv
Code,Name,Rate
Standard,Standard rate,20.00
```

Create `migrations/0003.standard-rate-change.yaml` to apply the increase.

```yaml
- operation: ADD_CHANGE_SET
  description: Standard rate rises to 20%
  effective: 2011-01-04
  timezone: Europe/London
  changes:
    - entity: VAT Rate@1
      action: SET
      source: ./csv/vat-rate-changes-2011-01-04.csv
```

### Add and remove the family attraction rate

A [5% VAT rate for family attractions](https://www.gov.uk/government/publications/revenue-and-customs-brief-5-2026-temporary-reduced-rate-of-vat-for-childrens-meals-tickets-and-family-attractions/temporary-reduced-rate-of-vat-for-childrens-meals-tickets-and-family-attractions) covered admission to places such as theme parks and zoos from 25 June to 1 September 2026.

Create `migrations/csv/vat-rate-changes-2026-06-25.csv`.

```csv
Code,Name,Rate
Family Attraction,Admission to qualifying attractions,5.00
```

The last day the Family Attraction rate applied was 1 September 2026. To remove it from 2 September, create `migrations/csv/vat-rate-changes-2026-09-02.csv` with only the key of the rate to delete. The Standard and Reduced rates will remain.

```csv
Code
Family Attraction
```

Create `migrations/0004.attraction-rates.yaml` to apply the addition and deletion.

```yaml
- operation: ADD_CHANGE_SET
  description: Add family attraction rate
  effective: 2026-06-25
  timezone: Europe/London
  changes:
    - entity: VAT Rate@1
      action: SET
      source: ./csv/vat-rate-changes-2026-06-25.csv

- operation: ADD_CHANGE_SET
  description: Temporary attraction rate ends
  effective: 2026-09-02
  timezone: Europe/London
  changes:
    - entity: VAT Rate@1
      action: DELETE
      source: ./csv/vat-rate-changes-2026-09-02.csv
```

## 5. Validate the migrations

```bash
npx filby validate migrations
```

## 6. Create the service

Create `server.mjs` in the project directory.

```js
import { Filby } from '@filby/framework';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';

const filby = new Filby({ migrations: ['migrations'] });

// Connect to PostgreSQL and apply pending migrations. On the first run these
// create the schema and load the VAT rates. Later runs apply only new migrations.
await filby.init();

const app = new Hono();

// Let Filby handle requests under /api using its projection API.
app.all('/api/*', (c) => filby.fetchProjections(c.req.raw, { basePath: '/api' }));

const server = serve({ fetch: app.fetch, port: 3000 });

// Shutdown gracefully
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      await filby.stop();
    });
  });
}
```

## 7. Start the service

```bash
node server.mjs
```

## 8. Look up the rates for a sale

Open a second terminal and request the current VAT rates. Filby redirects to the change set in force at the time of the request (1 December 2026 in this example). The `-L` option tells curl to follow that redirect.

```bash
curl -L 'http://localhost:3000/api/projections/VAT%20Rates/v1'
```

The response contains the standard rate of 20% and the reduced rate of 5%. The temporary attraction rate has ended.

```json
[
  { "code": "Reduced", "name": "Reduced rate", "rate": 5 },
  { "code": "Standard", "name": "Standard rate", "rate": 20 }
]
```

Now look up the rate for a family attraction ticket bought at the gate on 1 September 2026, the last day of the temporary rate. First, request the projection’s change log. The response shows the effective times in UTC.

```bash
curl 'http://localhost:3000/api/changelog?projection=VAT%20Rates&version=1'
```

```json
[
  {
    "id": 1,
    "effective": "2010-01-01T00:00:00.000Z",
    "description": "VAT rates at the start of 2010",
    "lastModified": "2026-12-01T10:00:00.000Z",
    "entityTag": "a17f0a8c42bd4615a0e3"
  },
  {
    "id": 2,
    "effective": "2011-01-04T00:00:00.000Z",
    "description": "Standard rate rises to 20%",
    "lastModified": "2026-12-01T10:00:00.025Z",
    "entityTag": "490f498a80c74000a60d"
  },
  {
    "id": 3,
    "effective": "2026-06-24T23:00:00.000Z",
    "description": "Add family attraction rate",
    "lastModified": "2026-12-01T10:00:00.050Z",
    "entityTag": "c62b3ad991e24a36bdf1"
  },
  {
    "id": 4,
    "effective": "2026-09-01T23:00:00.000Z",
    "description": "Temporary attraction rate ends",
    "lastModified": "2026-12-01T10:00:00.050Z",
    "entityTag": "7f59ad6b29084358a14e"
  }
]
```

Choose the entry with the latest **effective** timestamp on or before admission. If two entries share that timestamp, use the higher id. Change set 3 was in force when the ticket was bought, so request the projection at id 3.

```bash
curl -i 'http://localhost:3000/api/projections/VAT%20Rates/v1?fby_change_set_id=3'
```

```json
[
  { "code": "Family Attraction", "name": "Admission to qualifying attractions", "rate": 5 },
  { "code": "Reduced", "name": "Reduced rate", "rate": 5 },
  { "code": "Standard", "name": "Standard rate", "rate": 20 }
]
```

The ticket was subject to 5% VAT on 1 September 2026.

> A projection at a fixed change set id never changes, so an application can keep its copy indefinitely. With `-i` you can see the `Cache-Control: max-age=31536000, immutable` header, which tells HTTP caches they can reuse the response for a year without revalidation. The change log and the current-rate redirect use `no-cache` so clients can pick up new rates.

You can also preview a scheduled change. If you had loaded change set 4 before 2 September, you could already have requested that id to see which rates would remain when the temporary rate ended.

## 9. Finish up

Press Ctrl+C in the terminal running the service. If you started PostgreSQL with the tutorial’s Docker command, stop the container. Docker removes the container and its database when it stops.

```bash
docker stop filby-vat-db
```

Next, [explore the holiday park service](03-explore-the-holiday-park.md) to see how one projection can combine several entities. The [framework guide](../framework/README.md#guide) covers migration syntax and the API in more detail.
