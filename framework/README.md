[![NPM version](https://img.shields.io/npm/v/@filby/framework.svg?style=flat-square)](https://www.npmjs.com/package/@filby/framework)
[![Node.js CI](https://github.com/acuminous/filby/workflows/Node.js%20CI/badge.svg)](https://github.com/acuminous/filby/actions?query=workflow%3A%22Node.js+CI%22)
[![Codecov](https://codecov.io/gh/acuminous/filby/graph/badge.svg)](https://codecov.io/gh/acuminous/filby)

# Filby - A framework for managing reference data that changes over time

*There is no difference between Time and any of the three dimensions of Space except that our consciousness moves along it.*
<p align="right">-<a href="https://www.amazon.co.uk/Time-Machine-H-G-Wells/dp/1614271976">The Time Machine - H. G. Wells</a></p>

## Contents

- [Introduction](#introduction)
- [User interfaces](#user-interfaces)
- [Benefits](#benefits)
- [How it works](#how-it-works)
- [Getting started](#getting-started)
- [Guide](#guide)
- [Upgrading from 0.14.0 to 1.0.0](#upgrading-from-0140-to-100)
- [Reference](#reference)
- [Example application](#example-application)

## Introduction

Filby is a framework for managing reference data that changes over time, such as product catalogues, price lists, tax rates and calendars. Like a time series database, it stores successive values over time and lets applications query them by date. However, rather than storing high volumes of measurements such as sensor readings, Filby focuses on data that changes infrequently. Each change takes effect on a specified date and can be scheduled in advance. Previous values are retained after they are replaced, so an application can read the data as it stood, stands or will stand at any point in time, past, present or future.

Two typical uses are:

- **A developer-first product information management (PIM) system.** Product catalogues and price lists are kept in your repository, published on a date and served to every channel. A hook sends each change to a CMS as soon as it is loaded into Filby, and schedules it for publication on its effective date.
- **External reference data.** Data is decided and published by someone outside the organisation, such as tax rates, regulatory limits, bank holidays or a supplier's price list. It is often published only as a web page, a PDF or an announcement, with no feed to subscribe to. Load each change when it is announced, with the date it takes effect. Applications can then retrieve the values that apply on any given date.

In both cases, you describe your data and how it is served in migration files, using a small domain-specific language (DSL). The example below walks through this process step by step, using YAML migrations and data imported from CSV.

**Step 1. Define an entity and a projection**

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0001.define-schema.yaml
- operation: ADD_ENTITY
  name: VAT Rate
  fields:
    Code: TEXT
    Name: TEXT
    Rate:
      type: NUMERIC(5,2)
      json: number
  key:
    - Code

- operation: ADD_PROJECTION
  name: VAT Rates
  root: VAT Rate@1
  order:
    - field: Code
```

`json: number` serves each rate as a JSON number. [ADD_ENTITY](#add_entity) explains the choice.

**Step 2. Load CSV data with an effective date**

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0002.rates-2025.yaml
- operation: ADD_CHANGE_SET
  description: 2025 rates
  effective: 2025-01-01T00:00:00Z
  changes:
    - entity: VAT Rate@1
      action: SET
      source: ./csv/rates-2025.csv
```

```
Code,Name,Rate
Standard,Standard rate,20.00
Reduced,Reduced rate,5.00
```

**Step 3. Serve the data over HTTP**

```js
const filby = new Filby({ database: { user: 'filby', database: 'filby' } });
await filby.init();
app.all('/api/*', (c) => filby.fetchProjections(c.req.raw, { basePath: '/api' }));
```

The example above uses [Hono](https://hono.dev/). `filby.fetchProjections` takes a web standard Request and returns a Response, so it works with most popular HTTP servers. Express needs a short adapter; see [Serving over HTTP](#serving-over-http).

**Step 4. Read the change log and query the data at a chosen change set**

```
GET /api/changelog?projection=VAT%20Rates&version=1
```

```json
[
  { "id": 1, "effective": "2025-01-01T00:00:00.000Z", "description": "2025 rates", "lastModified": "2024-12-02T09:14:51.120Z", "entityTag": "6a8f467b146c4695a674" }
]
```

```
GET /api/projections/VAT%20Rates/v1?fby_change_set_id=1
```

```json
[
  { "code": "Reduced", "name": "Reduced rate", "rate": 5 },
  { "code": "Standard", "name": "Standard rate", "rate": 20 }
]
```

If you omit the change set id, Filby redirects the request to the change set currently in force.

You can load next year's rates today with an effective date of 1 January. Filby assigns a change set id immediately, so clients can fetch the rates before they take effect. Data a client has already retrieved remains unchanged.

The [example application](#example-application) uses Filby to manage data for a holiday park business. It includes parks, beaches, amenities, a caravan catalogue, prices and VAT rates, loaded from CSV through twelve change sets. Its [example queries](#example-queries) show how to retrieve everything from a park's current product range to next year's price list.

## User interfaces

[Filby UI](https://github.com/acuminous/filby/tree/main/ui), in the `ui` folder of the Filby repository, provides a read-only web interface to any application that serves Filby's API and its [administrative routes](#serving-administrative-routes-over-http). You can browse projections, entities, enums and hooks, and see how each one is declared. A projection's timeline lists its change sets and marks the one in force, and each change set opens its documents with their nests and lookups displayed as tables. An entity's timeline opens the records that each change set changed. The UI also shows whether each hook's notifications are being delivered. It is published as `@filby/ui`. To start it against a running application, name the application and give its address in a file such as `filby-ui.json`:

```json
{
  "servers": [{ "name": "Example", "url": "http://localhost:3000" }]
}
```

Then start the UI with that file:

```bash
npx @filby/ui --config filby-ui.json
```

Filby UI is read-only. This may sound like a significant limitation, but it is a deliberate design choice. Supporting edits would require authentication, authorisation, review and promotion workflows. Your existing source control management (SCM) system and deployment tooling can provide these capabilities without Filby having to implement and maintain them.

Schema design also requires more modelling expertise than may initially be apparent. Consider the beaches in the holiday park example application. Suppose marketing asks for each park's distance to the beach. That sounds like a single field, but a park might have a short route down steep steps and a longer, step-free route. Each route has its own distance and accessibility. Capturing this accurately means modelling beach routes, rather than adding a "distance to beach" field.

Software engineers are well placed to make these modelling decisions. Defining the model in migration files lets them use familiar source control tools to review and release changes to both the model and its data.

## Benefits

Most systems depend on reference data: rates, codes, catalogues, calendars and other slow-moving facts. These values get copied into caches, client bundles, application databases and data lakes. The copies may be correct when they are made, but they can go stale.

When values change, the old ones may still be needed. Analytics needs historical data, and a transaction that started before a change may need the original values until it finishes. Future changes need to be prepared and checked before they take effect, sometimes at midnight across several systems. The shape of the data also evolves, and clients need time to adapt.

Filby groups related changes, such as a new price list, and gives each group an effective date and an id. Applications can request the data that applies on a particular date, or use an id to keep requesting exactly the same version. Loading new changes does not alter the data returned by existing ids.

This provides several benefits:

- **Consistency.** Clients can check for updates, receive change notifications or fetch future data before it takes effect. A transaction can keep using the same id throughout, even when newer data becomes current.
- **Performance.** Data requested using a particular id never changes, so Filby sends caching headers that allow responses to be cached indefinitely. Larger data sets can be exported and bundled with an application, or held locally and refreshed when updates are available.
- **History.** Earlier versions of the data remain available. A report can be re-run using the same id it originally used, and a price from 2025 can still be looked up in 2027.
- **Timing.** Future changes can be loaded, checked and cached in advance. Filby makes them current automatically at the specified time and sends a notification, without requiring a deployment at that moment.
- **Schema versioning.** When the shape of the data changes, the new shape can be published alongside the old one. Each client moves across when it is ready.
- **Right-sized responses.** You define views of the data for different clients. A product list page can request a summary, while a product details page requests the full details. These views are defined on the server, where their structure and cost can be reviewed.
- **Local testing.** The files that define and populate the data live in your repository, so developers can load the same data into a local Postgres database. A test can request a particular id and receive the same data every run.

Changes can also be inserted earlier in the timeline, for example to correct or backfill data, without altering the data returned by existing ids. See [Correcting and re-issuing data](#correcting-and-re-issuing-data).

## How it works

The best way to understand Filby is to think of it as source control for reference data. In git, a commit bundles related changes to source code, and the commit log gives it a hash. In Filby, a change set bundles related changes to reference data, and the change log gives it an id. An application requests the data at a change set id, much as you would check out a commit, and gets the same data every time.

Reference data is added as change sets in CSV, YAML, JSON or SQL migration files. Filby applies them to a PostgreSQL database, and your application mounts Filby's HTTP handler. A client reads a projection's change log, picks a change set and asks for the data at it, and a webhook or any other handler hears when something changes.

<pre>
                         Change
                      Notification                             Webhook
                      ┌─────────┐   ┌──────────────────────────────────────────────────────────┐
                      │         │   │                                                          │
                      │         ▼   │                                                          ▼
┌────────┐      ┌───────────┬──────────┐ GET /api/changelog?projection=$p&version=$v      ┌──────────┐
│        │      │           │          │◀─────────────────────────────────────────────────│          │
│        │      │           │ Example  │                                                  │          │
│   DB   │◀────▶│   Filby   │   App    │                                                  │  Client  │
│        │      │           │          │ GET /api/projections/$p/v$v?fby_change_set_id=$c │          │
│        │      │           │          │◀─────────────────────────────────────────────────│          │
└────────┘      └───────────┴──────────┘                                                  └──────────┘
                      ▲
                      │
                      │
┌─────────────────────────────────────────────┐
│                                             │
│               Reference Data                │
│                 Change Sets                 │
│                                             │
└─────────────────────────────────────────────┘
     ▲           ▲           ▲           ▲
     │           │           │           │
     │           │           │           │
┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐
│         │ │         │ │         │ │         │
│   CSV   │ │  YAML   │ │  JSON   │ │   SQL   │
│         │ │         │ │         │ │         │
└─────────┘ └─────────┘ └─────────┘ └─────────┘
</pre>

Inside Filby, the pieces relate like this.

<pre>
┌─────────────────┐
│                 │
│                 │ announces changes via
│   Projection    │───────────────────────────┐
│                 │                           │
│                 │                           │
└─────────────────┘                           │
         │ depends on                         │
         │                                    │
         │                                    │
        ╱│╲                                  ╱│╲
┌─────────────────┐                  ┌─────────────────┐                   ┌─────────────────┐
│                 │                  │                 │                   │                 │
│                 │                  │                 │╲ delivered via    │                 │
│     Entity      │                  │  Notification   │───────────────────│      Hook       │
│                 │                  │                 │╱                  │                 │
│                 │                  │                 │                   │                 │
└─────────────────┘                  └─────────────────┘                   └─────────────────┘
         │ aggregates                        ╲│╱ is raised by
         │                                    │
         │                                    │
        ╱│╲                                   │
┌─────────────────┐                  ┌─────────────────┐
│                 │                  │                 │
│                 │╲ is grouped by   │                 │
│   Data Frame    │──────────────────│   Change Set    │
│                 │╱                 │                 │
│                 │                  │                 │
└─────────────────┘                  └─────────────────┘
</pre>

An **entity** is a type of reference data: a park, a VAT rate, a caravan model. It is declared with a name, a version, the key fields that determine a unique record, the regular data fields, and optionally some checks, which become PostgreSQL check constraints. A field may be of any PostgreSQL type, including an enum declared in the same DSL. An entity can gain fields in place, but any other change to its shape is a new version alongside the old one.

A **data frame** is a record of an entity as it was at a specific point in time: a `SET` frame carries the record's values, a `DELETE` frame says the record is gone. Frames are only ever added, so the history of a record is the sequence of its frames.

A **change set** groups data frames, for one entity or many, under one effective date, which is the date from which its frames are in force.

An **aggregate** is the collapsed state of an entity at a change set, built from the frames, with deleted records omitted. Filby creates an aggregate function for every entity version, and everything else reads through it.

A **projection** is a versioned view over one or more aggregates, and the unit a client consumes. Most are declared by naming a root entity, with optional parameters, ordering and paging; related entities can be nested under the root, and the fields each level carries can be chosen. A projection can gain fields, nests, lookups and parameters in place, but any other change is a new version. A projection the DSL cannot express may be written as a SQL function. Either way Filby knows which entities the projection depends on, so it can notify clients when the data behind the projection changes.

A **hook** names an event your application wants to hear about: a projection added or dropped, a change set added or change set taking effect. A **notification** is raised for a hook whenever its event happens, and delivered to the handler your application registered, with retries, so downstream copies of the data can stay current without polling.

## Getting started

Filby needs Node.js 22.15 or later and PostgreSQL 15 or later, and is tested against PostgreSQL 16.

Filby is published as `@filby/framework`. It is an ES module, and a CommonJS application can load it with `require('@filby/framework')`. A TypeScript project that compiles to CommonJS needs `module` set to `commonjs`, or to `nodenext` with TypeScript 5.8 or later.

```bash
npm install @filby/framework
```

Construct Filby with the database connection details and the directory holding your migrations, and call `init()` once at startup. `init()` connects and applies the migrations that have not yet been applied.

```js
import { Filby } from '@filby/framework';

const filby = new Filby({
  database: { user: 'filby', database: 'filby', password: 'filby' },
  migrations: ['migrations'],
});

await filby.init();
```

A migration is a YAML, JSON or SQL file named `<level>.<description>.<extension>`, such as `0001.define-schema.yaml`, applied once, in level order. Start with a file that declares entities and projections, as in the [Introduction](#introduction), and add a file per change set after it. `npx filby validate migrations` checks the files without a database; see [Command line](#command-line). The [Configuration](#configuration) reference lists every option and its default.

Once `init()` has resolved, mount `filby.fetchProjections` to serve the data over HTTP, or call `getDocuments` and the other methods under [API](#api) directly. Subscribe to any hooks, then call `filby.startNotifications()`, and call `filby.stop()` on shutdown.

```js
import { Filby } from '@filby/framework';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const filby = new Filby({
  database: { user: 'filby', database: 'refdata', password: 'secret' },
  migrations: ['migrations'],
});

const app = new Hono();
app.all('/api/*', (c) => filby.fetchProjections(c.req.raw, { basePath: '/api' }));

filby.subscribe('webhook/vat-rates', async (notification, { signal }) => {
  await fetch('https://example.com/hooks/vat-rates', { method: 'POST', body: JSON.stringify(notification), signal });
});

await filby.init();
await filby.startNotifications();
const server = serve({ fetch: app.fetch, port: 3000 });

process.on('SIGTERM', async () => {
  server.close();
  await filby.stop();
});
```

## Guide

#### ADD_ENTITY

An entity describes a type of record, such as a park or a price. Declare one with `ADD_ENTITY`, specifying:

- `name`: the entity's name.
- `fields`: the field names and their types.
- `key`: one or more fields that identify a record. When there are multiple key fields, their combined values identify the record.

You can also provide a `version`, a `description` and named validation `checks`. The version defaults to 1.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0001.define-schema.yaml
- operation: ADD_ENTITY
  name: Park
  fields:
    Code: TEXT
    Name:
      type: TEXT
      nullable: false
    Region: TEXT
  key:
    - Code
  checks:
    park_code_len: (LENGTH(code) = 2)
```

Fields use PostgreSQL types, including `TEXT`, `DATE`, `NUMERIC(5,2)`, `TIMESTAMP WITH TIME ZONE` and arrays such as `TEXT[]`. A field can use the shorthand form `Code: TEXT`, or specify its type and other properties explicitly, as shown for `Name`.

Key fields cannot be null. Other fields are nullable by default. Declaring a non-key field with `nullable: false` makes it required in every `SET` frame, so the migration fails if a row omits the field, gives it a null value or leaves its CSV cell empty. The error names the file and row. Generated OpenAPI documentation also describes the field as required. `DELETE` frames only need their key fields, so the rule does not apply to them.

A `BIGINT`, `INT8`, `NUMERIC` or `DECIMAL` field must also say whether its values are served as strings or as numbers. PostgreSQL holds more digits in these types than a JSON number reliably keeps, so neither answer suits every field. A rate or a measurement reads naturally as a number. An amount of money or an identifier is safer as a string, which keeps every digit and any trailing zeros. Declare the choice with `json`, which the shorthand form cannot carry:

```yaml
- operation: ADD_ENTITY
  name: VAT Rate
  fields:
    Code: TEXT
    Rate:
      type: NUMERIC(5,2)
      json: number
  key:
    - Code

- operation: ADD_ENTITY
  name: Price
  fields:
    Model Code: TEXT
    Year: INTEGER
    List Price:
      type: NUMERIC(10,2)
      json: string
  key:
    - Model Code
    - Year
```

A rate stored as `20.00` is served as `20`, and a list price stored as `24995.00` is served as `"24995.00"`.

A number drops trailing zeros, so choose `string` for a value whose scale matters. Filby accepts `json: number` only where a number holds every value exactly. With `json: number`, a `NUMERIC` or `DECIMAL` field must declare a precision of 15 or less, as `NUMERIC(5,2)` does. A `BIGINT` or `INT8` field with `json: number` may hold only values from -9007199254740991 to 9007199254740991, and a migration that loads a value outside that range fails. `json: string` has neither limit. The same rules apply to an array of one of these types, such as `NUMERIC(5,2)[]`, whose elements are served as the field declares. A field of any other type must not declare `json`.

The choice applies wherever Filby returns the field: projection documents and [CSV feeds](#csv-feeds), `getDocuments` and `getAggregates`, the routes that [serve an entity's data](#reading-an-entitys-data), and [exported bundles](#distributing-projections-as-modules). The OpenAPI document describes the field to match. The choice belongs to the entity version, like the field's type, so changing it needs a new version. A [custom SQL](#custom-sql) projection is the exception, because it serves whatever its function returns.

Checks are SQL expressions that validate field values. Keep the surrounding parentheses and use canonical field names: lowercase with spaces replaced by underscores. The example checks that `code` contains exactly two characters. Checks only apply to `SET` frames. A `DELETE` frame contains just the key of the record being removed, so its other fields are empty and are not checked.

Entity and field names can use Title Case with spaces. Filby canonicalises these names, so a field declared as `Park Code` appears as `park_code` in served documents. See [Names and dependencies](#names-and-dependencies).

To add fields to an existing entity, use `ALTER_ENTITY`. Any other change to its shape needs a new version. See [Evolving the schema](#evolving-the-schema).

#### ADD_ENUM

An enum defines a set of permitted values for a field. Declare it with `ADD_ENUM`, providing a `name` and a list of `values`. Declare the enum before an entity that uses it, then use its declared name as the field type.

```yaml
- operation: ADD_ENUM
  name: Customer Type
  values:
    - Guest
    - Owner

- operation: ADD_ENTITY
  name: Park Season
  fields:
    Park Code: TEXT
    Customer Type: Customer Type
    Current Season Start:
      type: DATE
      nullable: false
    Current Season End:
      type: DATE
      nullable: false
    Next Season Start: DATE
    Next Season End: DATE
  key:
    - Park Code
    - Customer Type
```

Here, each park season is identified by the combination of `Park Code` and `Customer Type`. The customer type must be either `Guest` or `Owner`.

Enum values retain their spelling and case, and their listed order determines their sort order. Values outside the declared list are rejected.

An enum can also be used as an array type by adding `[]` to its declared name, for example `Customer Type[]`.

To add values to an existing enum, use `ALTER_ENUM`. See [Evolving the schema](#evolving-the-schema).

### Loading data

A change set is added with `ADD_CHANGE_SET`: a description, an effective date and a list of changes, each naming an entity version, an action and the data. A `SET` frame records the values of a record from the effective date, and a `DELETE` frame records that the record is gone, so it needs only the key.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0002.parks.yaml
- operation: ADD_CHANGE_SET
  description: Parks
  effective: 2024-10-01
  timezone: Europe/London
  changes:
    - entity: Park@1
      action: SET
      data:
        - Code: DC
          Name: Devon Cliffs
          Region: South West
        - Code: PV
          Name: Primrose Valley
          Region: Yorkshire
    - entity: Park@1
      action: DELETE
      data:
        - Code: HF
```

YAML gets long, so a frame may take its rows from a CSV file instead, with `source`, a path relative to the migration file. The CSV needs a header row of the entity's field names. Put the action on the frame to apply it to every row, in which case the file must not have an `fby_action` column, or leave it off the frame and give the file an `fby_action` column with every cell filled. No field name can begin with `fby_`, so the column cannot be mistaken for one of the entity's fields. A file whose name ends in `.tsv`, in any case, is read as tab-separated.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0003.catalogue-2025.yaml
- operation: ADD_CHANGE_SET
  description: 2025 catalogue and price list
  effective: 2025-01-01T00:00:00Z
  changes:
    - entity: Price@1
      action: SET
      source: ./csv/catalogue-2025/price.csv
    - entity: Park@1
      source: ./csv/catalogue-2025/park.csv
```

```
Model Code,Year,List Price
RIO,2025,24995.00
AVO,2025,29995.00
```

```
fby_action,Code,Name,Region
SET,KP,Kiln Park,Wales
set,RP,Rockley Park,South West
DELETE,TP,,
```

The effective date may be a calendar date, such as `2024-10-01`, or a timestamp with an explicit offset, such as `2024-10-01T00:00:00Z`. A calendar date is midnight in the change set's `timezone`, an IANA name, so the stored instant follows daylight saving time. A calendar date without a `timezone` is rejected, because Filby never uses the process time zone: the same file would otherwise render differently on different machines. A timestamp with an offset is stored as written, with or without a `timezone`. The effective date may be in the future, which is how data is released ahead of time; see [Benefits](#benefits).

A field with no value, and an empty CSV cell, is stored as `NULL`. A nested map or list in YAML or JSON is stored as JSON, so it can be loaded into a `JSON` or `JSONB` column. Every other value, whether inline or in a CSV cell, is passed to Postgres as written and cast to the column type. Filby does not convert values that look like numbers, so `007` keeps its leading zeros in a `TEXT` column, `1.50` keeps its scale in a `NUMERIC` column and `9007199254740993` keeps every digit in a `BIGINT` column. A migration is all or nothing: if Postgres rejects any value, for any reason from a bad cast to a check violation, nothing from the migration is applied. A change set may hold only one frame per key for each entity.

### Projections

A projection defines the view of the data a consumer reads. It can select fields, combine related entities, and control filtering, sorting and paging. The simplest projection names a root entity and returns one document per record of that entity at the requested change set.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0004.define-projections.yaml
- operation: ADD_PROJECTION
  name: Parks
  description: Parks alone, for a list or a picker
  root: Park@1
```

`Park@1` selects version 1 of the `Park` entity. By default, documents contain all of the entity's fields and are sorted by its key.

```json
[
  { "code": "DC", "name": "Devon Cliffs", "region": "South West" },
  { "code": "PV", "name": "Primrose Valley", "region": "Yorkshire" }
]
```

##### Filtering, sorting and paging

Three optional properties control how records are selected and returned:

- `parameters` defines the filters consumers can supply.
- `order` defines the sort order.
- `paging` defines the default and maximum page sizes.

```yaml
- operation: ADD_PROJECTION
  name: Parks
  description: Parks alone, for a list or a picker
  root: Park@1
  parameters:
    code:
      field: Code
    name:
      field: Name
      match: prefix
    region:
      field: Region
      match: in
  order:
    - field: Name
  paging:
    page_size: 10
    page_max: 50
```

Each parameter names a field and a matching rule. The field usually belongs to the root entity, but it can also belong to a nested or looked-up entity, as described in [Filtering by nested fields](#filtering-by-nested-fields).

| Match | Behaviour |
| ----- | --------- |
| `equals` | Matches the supplied value exactly. This is the default. |
| `prefix` | Matches values beginning with the supplied text. Applies only to a text field. |
| `in` | Matches any of the supplied values. On an array field, matches arrays that share at least one value with the supplied values. |
| `contains` | Matches arrays that include the supplied value. Applies only to an array field. |
| `range` | Matches values between optional, inclusive lower and upper bounds. |
| `gt` | Matches values greater than the supplied value. |
| `gte` | Matches values greater than or equal to the supplied value. |
| `lt` | Matches values less than the supplied value. |
| `lte` | Matches values less than or equal to the supplied value. |

An array field accepts only `in` and `contains`. An empty or null array never matches.

Some parameter names are reserved. `change_set_id`, `page_offset` and `page_size` are the projection function's own arguments. Names that begin with `fby_` are kept for the query parameters Filby adds to a projection's HTTP route, such as `fby_page`. Names are compared after canonicalisation, so `Page Size` and `FBY Page` are reserved too. Applying a migration that declares a parameter with a reserved name fails.

`order` lists the fields to sort by. Each is ascending by default, or can use `DESC` for descending order. `nulls` can specify `FIRST` or `LAST`. Records with equal sort values are ordered by the entity's key. When no order is declared, the key determines the entire order.

`paging.page_size` sets the default page size, and `paging.page_max` sets the maximum. Without `paging`, consumers can still request pages. There is no default page size and no maximum, so a request that does not ask for a page returns every matching record.

See [Serving projections over HTTP](#serving-projections-over-http) for the corresponding query parameters and response headers.

##### Nests

A nest embeds related records under each parent document as a list. It specifies:

- `entity`: the child entity and version.
- `on`: a map from fields on the child to fields on the parent.
- `order`: an optional sort order, which defaults to the child's key.

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  description: Parks with their seasons
  root: Park@1
  nest:
    Seasons:
      entity: Park Season@1
      on:
        Park Code: Code
      order:
        - field: Customer Type
```

Each park contains its matching seasons. By default, the child's join fields are omitted because their values are already present on the parent.

```json
[
  {
    "code": "DC",
    "name": "Devon Cliffs",
    "region": "South West",
    "seasons": [
      {
        "customer_type": "Guest",
        "current_season_start": "2026-03-16",
        "current_season_end": "2026-11-03",
        "next_season_start": "2027-03-16",
        "next_season_end": "2027-11-03"
      },
      {
        "customer_type": "Owner",
        "current_season_start": "2026-03-01",
        "current_season_end": "2027-01-06",
        "next_season_start": "2027-03-01",
        "next_season_end": "2028-01-06"
      }
    ]
  }
]
```

A park with no seasons has an empty `seasons` list.

The two fields in each `on` pair must have the same type, although their lengths or precisions may differ. For example, a `VARCHAR(10)` field can join to a `VARCHAR(20)` field. An `INTEGER` field cannot join to a `BIGINT` field, and a `TEXT` field cannot join to a `VARCHAR` field. Filby rejects a projection that breaks this rule when its migration is applied.

Nests can contain further nests to any depth. Each level joins to its immediate parent. Here, each manufacturer contains its models, and each model contains its prices:

```yaml
- operation: ADD_PROJECTION
  name: Catalogue
  root: Manufacturer@1
  nest:
    Models:
      entity: Model@1
      on:
        Manufacturer Code: Code
      order:
        - field: Name
      nest:
        Prices:
          entity: Price@1
          on:
            Model Code: Code
          order:
            - field: Year
```

```json
[
  {
    "code": "VIC",
    "name": "Victory",
    "models": [
      {
        "code": "VER",
        "name": "Victory Vermont",
        "berths": 6,
        "prices": [
          { "year": 2025, "list_price": "15995.00" },
          { "year": 2026, "list_price": "16450.00" }
        ]
      }
    ]
  }
]
```

##### Lookups

A lookup embeds a single related record as an object.

For example, parks and amenities have a many-to-many relationship. A `Park Amenity` entity links them using a park code and an amenity code. Nesting these links under a park produces a list of amenity codes:

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  root: Park@1
  nest:
    Amenities:
      entity: Park Amenity@1
      on:
        Park Code: Code
```

An individual park document looks like this:

```json
{
  "code": "DC",
  "name": "Devon Cliffs",
  "amenities": [
    { "amenity_code": "INDOOR_POOL" },
    { "amenity_code": "SHOWBAR" }
  ]
}
```

Add a lookup to include the amenity each link refers to:

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  root: Park@1
  nest:
    Amenities:
      entity: Park Amenity@1
      on:
        Park Code: Code
      lookup:
        Amenity:
          entity: Amenity@1
          on:
            Code: Amenity Code
```

The lookup's `on` map relates fields on the looked-up entity to fields on the current record. Here, the amenity's `Code` matches the link's `Amenity Code`. As with a nest, the two fields in each pair must have the same type.

```json
{
  "code": "DC",
  "name": "Devon Cliffs",
  "amenities": [
    {
      "amenity_code": "INDOOR_POOL",
      "amenity": {
        "name": "Indoor Pool",
        "category": "Pool",
        "charge": "Free"
      }
    }
  ]
}
```

A lookup must join on every key field of the entity it looks up. This ensures that it finds at most one record. If no matching record exists at the requested change set, the lookup returns `null`.

Lookups can appear on the root or under any nest. They have no sort order and cannot contain further nests or lookups. If the related entity needs children of its own, use a nest instead.

##### Filtering by nested fields

A parameter can also select root records by the values of the records nested or looked up beneath them. Give the parameter's `field` as a path of names separated by dots. The path lists the nests and lookups to follow, using the names the projection declares, and ends with a field of the last entity. Here, `beach_surface` follows each park's `Beach Routes` nest to its `Beach` lookup and tests the beach's `Surfaces`:

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  root: Park@1
  parameters:
    beach_surface:
      field: Beach Routes.Beach.Surfaces
      match: contains
    route_access:
      field: Beach Routes.Accessibility
  nest:
    Beach Routes:
      entity: Beach Route@1
      on:
        Park Code: Code
      lookup:
        Beach:
          entity: Beach@1
          on:
            Code: Beach Code
```

`?beach_surface=Sandy` returns the parks with at least one route to a sandy beach. The filter selects which parks are returned without changing their contents, so each park still includes all of its routes, including routes to beaches that are not sandy. When the parameter is supplied, parks with no beach routes are excluded.

Each parameter is tested against one nested record at a time, so a `range` parameter matches only when a single route falls within both bounds. Different parameters are tested independently. `?beach_surface=Sandy&route_access=Step%20Free` returns the parks that have a route to a sandy beach and a step-free route, even when they are different routes.

Any match type can be used at the end of a path, including `contains` and `in` on an array field. A lookup cannot contain nests or lookups, so it can only be the last name before the field. The field does not need to appear in the documents. The OpenAPI document gives the parameter the type of the field at the end of the path. The projection's [declaration](#projection-declarations) says which field the parameter filters and whether documents carry it.

##### Selecting fields

Use `fields` to choose which fields appear in a document and their order. It can be specified on the root, a nest or a lookup.

Without `fields`, a document includes every field of its entity, except fields used to join it to its parent. With `fields`, it includes exactly the listed fields. A join field is included only if explicitly listed.

A nest may use `fields: []` to omit all of its own fields while retaining its nests or lookups. The root and a lookup must select at least one field.

Here, each park amenity link contributes only its `amenity` lookup:

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  root: Park@1
  fields:
    - Code
    - Name
  nest:
    Amenities:
      entity: Park Amenity@1
      on:
        Park Code: Code
      fields: []
      lookup:
        Amenity:
          entity: Amenity@1
          on:
            Code: Amenity Code
          fields:
            - Code
            - Name
            - Charge
```

```json
{
  "code": "DC",
  "name": "Devon Cliffs",
  "amenities": [
    {
      "amenity": {
        "code": "INDOOR_POOL",
        "name": "Indoor Pool",
        "charge": "Free"
      }
    }
  ]
}
```

Parameters and sorting can still use fields that are omitted from the output.

An entry in `fields` can also be a map with `field` and `as`. It carries the field under the name given by `as`. The alias belongs to this projection only. The entity, its data and its CSV files keep the original name. A field may be listed more than once to carry it under several names:

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  version: 2
  root: Park@1
  fields:
    - Code
    - field: Code
      as: Park Code
    - Name
```

```json
{
  "code": "DC",
  "park_code": "DC",
  "name": "Devon Cliffs"
}
```

Parameters, `order` and `on` still use the entity's field names, not the aliases. Each property of a document must have a different name. An alias must not repeat another property or a nest or lookup name at the same level. It must not begin with `fby_`. At the root, it must not take the name of a field that a nest or lookup joins on.

##### Names and dependencies

A nest or lookup name must not duplicate a field of its parent entity, or another nest or lookup name at the same level. Names beginning with `fby_` are reserved for Filby. A name cannot contain a dot, because dots separate the names in a parameter's path.

PostgreSQL truncates object names to 63 bytes, which is 63 characters when a name uses only ASCII characters. Filby builds the names of the objects it creates from the canonical name and version of each definition, adding prefixes and suffixes. Version 1 of the `Park` entity has a table called `park_v1`, a unique constraint called `uniq_park_v1_fby_change_set_id_code` and an aggregate function called `get_park_v1_aggregate`. Version 1 of the `Parks` projection has a function called `get_parks_v1`, and an enum becomes a type with its canonical name. Two long names that differ only after the point at which they are truncated therefore produce the same object names, as do versions 1 and 2 of a name long enough for the version number to be truncated. When that happens, the migration fails with an error that names both definitions.

The root, nested and looked-up entities are all dependencies of the projection. A change set affecting any of them appears in the projection's change log and notifies its hooks.

##### Custom SQL

For a shape the DSL cannot express, declare the projection's `dependencies` instead of a `root`, then implement its query function in a SQL migration.

Name the function `get_<projection>_v<version>` and give it a change set id parameter. Filby uses the declared dependencies to track relevant change sets, and both `filby.fetchProjections` and `getDocuments()` serve the projection by calling the function.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0007.define-price-list.yaml
- operation: ADD_PROJECTION
  name: Price List
  dependencies:
    - entity: Model@1
    - entity: Price@1
    - entity: VAT Rate@1
  paging:
    page_size: 50
    page_max: 500
```

This function reads models, prices and VAT rates at the same change set, keeping their values consistent:

```sql
-- migrations/0008.create-get-price-list-v1-function.sql
CREATE FUNCTION get_price_list_v1(p_change_set_id INTEGER)
RETURNS TABLE (
  code TEXT,
  name TEXT,
  year INTEGER,
  list_price NUMERIC(10,2),
  vat_code vat_code,
  vat_rate NUMERIC(5,2)
)
AS $$
  SELECT
    m.code,
    m.name,
    p.year,
    p.list_price,
    m.vat_code,
    r.rate AS vat_rate
  FROM get_model_v1_aggregate(p_change_set_id) m
  INNER JOIN get_price_v1_aggregate(p_change_set_id) p
    ON p.model_code = m.code
  INNER JOIN get_vat_rate_v1_aggregate(p_change_set_id) r
    ON r.code = m.vat_code
  ORDER BY m.manufacturer_code, m.name, p.year
$$ LANGUAGE sql STABLE;
```

`parameters`, `order`, `fields`, `nest` and `lookup` require a root entity and cannot be combined with `dependencies`. `paging` works as it does for a projection with a root, with each page counting the rows the function returns. Filby pages those rows in the order the function returns them, so pages are stable only if the function orders its rows, as `get_price_list_v1` does.

Filby cannot tell which entity field a column of the function came from, so the `json` that a field declares does not apply here. Each value is served as node-pg converts its PostgreSQL type, which makes `list_price` and `vat_rate` strings. To serve a number, cast the column in the function to a type that node-pg reads as one, such as `DOUBLE PRECISION`.

#### Serving projections over HTTP

When a projection is served through `filby.fetchProjections`, consumers supply filters and paging controls as query parameters. The projection's configuration determines which filters are available, how results are sorted and the default and maximum page sizes.

##### Filtering

The parameter names declared in the projection become HTTP query parameter names. For the `Parks` example above:

| Query string | Result |
| ------------ | ------ |
| `?code=DC` | Parks whose code is `DC`. |
| `?name=Dev` | Parks whose name begins with `Dev`. |
| `?region=Scotland&region=Wales` | Parks in either Scotland or Wales. |

For an `in` match, repeat the parameter for each permitted value.

A parameter configured with `range` uses `_from` and `_to` suffixes. For example, a numeric range parameter named `berths` accepts `?berths_from=4&berths_to=6`. Either bound can be omitted, and both bounds are inclusive.

The comparison modes `gt`, `gte`, `lt` and `lte` use the parameter name directly. For example, `?berths=4` means “greater than 4” when the parameter is configured with `gt`, or “at least 4” when configured with `gte`.

##### Paging

Every projection accepts two paging parameters:

| Query parameter | Purpose |
| --------------- | ------- |
| `fby_page` | Selects the page to return. Page numbers start at 1. |
| `fby_page_size` | Requests a page size, subject to any configured maximum. |

For example, `?fby_page=2&fby_page_size=20` requests page 2 with 20 root records per page. On a projection's route, Filby's own query parameters begin with `fby_`, so they cannot clash with a parameter that the projection declares.

The HTTP names `fby_page` and `fby_page_size` are separate from the YAML configuration properties `page_size` and `page_max`. A projection's `paging` supplies the default page size and the maximum. Without it, the parameters still work, but there is no default and no maximum:

| `paging` declared | Parameters sent | Result |
| ----------------- | --------------- | ------ |
| No | none | All matching records. |
| No | `fby_page` only | Page 1 is all matching records. A later page is past the last page. |
| No | `fby_page_size` only | The first page of that size, with no maximum. |
| No | both | That page, with no maximum. |
| Yes | none | The first page, of `page_size` records. |
| Yes | `fby_page` only | That page, of `page_size` records. |
| Yes | `fby_page_size` only | The first page, with the size reduced to `page_max` if it is larger. |
| Yes | both | That page, with the size reduced to `page_max` if it is larger. |

A page past the last page returns `200` with an empty array, and its headers still give the total and a link to the previous page.

Pages count root records. A page of ten parks includes all of their nested seasons; those seasons do not count towards the page size.

The response includes:

| Header | Contents |
| ------ | -------- |
| `X-Total-Count` | The total number of matching root records. |
| `Link` | Links to the next and previous pages, where available. |

### Hooks and notifications

Use hooks to run application code when projections are added or removed, new data is loaded, or a different change set becomes current.

#### Defining hooks

Declare a hook with `ADD_HOOK`, giving it a name and one of these events:

| Event | When it fires |
| ----- | ------------- |
| `ADD_PROJECTION` | A projection is added. |
| `DROP_PROJECTION` | A projection is dropped. |
| `ADD_CHANGE_SET` | A change set affecting a projection is added, regardless of its effective date. |
| `COMMENCE_CHANGE_SET` | A projection's current change set changes. |

For `ADD_CHANGE_SET` and `COMMENCE_CHANGE_SET`, set `projection` to restrict the hook to one projection, or omit it to receive notifications for every projection. `ADD_PROJECTION` and `DROP_PROJECTION` hooks always cover all projections.

A `COMMENCE_CHANGE_SET` hook also fires for change sets that were loaded before the hook, or before the projection it covers. When either is added, Filby schedules a notification for each live change set with a future effective date. Change sets that are already in effect are not notified.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0009.define-hooks.yaml
- operation: ADD_HOOK
  name: sns/commence-change-set/parks-v1
  event: COMMENCE_CHANGE_SET
  projection: Parks@1

- operation: ADD_HOOK
  name: data-lake/add-change-set/*
  event: ADD_CHANGE_SET
```

#### Handling notifications

Register a handler with `filby.subscribe`, using the hook's name exactly as declared. Subscribe before calling `startNotifications`. The following publishes a notification to SNS whenever the current change set for `Parks@1` changes:

```js
filby.subscribe(
  'sns/commence-change-set/parks-v1',
  async (notification, { signal }) => {
    await publishToSns(notification, { signal });
  }
);

await filby.startNotifications();
```

Give handlers separate hooks if they need independent retries. When multiple handlers subscribe to the same hook, a failure in one causes the retry to invoke all of them, including those that already succeeded. If your handler needs change set details, call `getChangeLog` or `getCurrentChangeSet` to retrieve them.

#### Delivery and retries

Filby polls for due notifications at `notifications.interval`, starting after `notifications.initialDelay`, and delivers due notifications in the order they fell due. You can run several application instances: Filby coordinates delivery through the database so that each notification is claimed by one instance per attempt.

Filby counts an attempt when it claims the notification, before the handlers run, and records the result once they finish. If a change set for the same projection is added while a hook's handlers are running, Filby delivers a new notification for it once the running delivery has finished. If the running delivery fails, it is not retried, because the new notification will deliver the later data. `COMMENCE_CHANGE_SET` notifications are the exception: each change set taking effect has its own notification, so different instances may deliver two of them for the same hook and projection at the same time.

If a handler throws or times out, Filby retries the notification. The retry delay starts at two seconds and doubles up to `notifications.maxRescheduleDelay`. Attempts stop when `notifications.maxAttempts` is reached. A hook with no subscriber also fails and is retried. If you see an error such as `No subscribers for hook 'sns/commence-change-set/parks-v1'`, check that the name passed to `filby.subscribe` matches the declared hook name.

Make handlers idempotent. Delivery is at least once, so a handler may receive the same notification again, for example if it completes just before its process is killed and success has not yet been recorded.

If a process stops while its handlers are running, the notification stays claimed until `notifications.handlerTimeout` plus five seconds has passed. The next poll, on any instance, then records the attempt as failed with an error such as `Delivery did not complete within 35000ms`, and retries the notification ahead of those that fell due after it. A notification that keeps stopping its process therefore runs out of attempts like any other. Filby does not emit `Filby.NOTIFICATION_ERROR` or `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` for these attempts, so watch the exhausted count described under [Health checks](#health-checks).

#### Timeouts and shutdown

The handler's second argument contains an [AbortSignal](https://nodejs.org/api/globals.html#class-abortsignal). Filby aborts it when:

- The handler exceeds `notifications.handlerTimeout`.
- Your application calls `filby.stopNotifications()` or `filby.stop()`.

When a handler times out, Filby marks the attempt as failed and signals the handler to stop. If your handler ignores the signal, it may still be running when Filby retries the notification, causing both attempts to do the same work.

#### Monitoring failures

Subscribe to these events to monitor notification failures:

| Event | When it fires |
| ----- | ------------- |
| `Filby.NOTIFICATION_ERROR` | After a failed delivery attempt is recorded, or when polling or a database connection fails. |
| `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` | After the final permitted delivery attempt fails. |

For delivery failures, the payload contains `error` and `notification`. The `error` is whatever the handler threw or rejected with, which need not be an `Error`. The final failed attempt emits both events, after the failure has been recorded.

```js
filby.subscribe(
  Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED,
  ({ error, notification }) => {
    console.error('Hook attempts exhausted', notification, error.stack);
  }
);
```

Polling and connection errors have an `error` but no `notification`. A failed poll is followed by another attempt at the next polling interval.

```js
filby.subscribe(
  Filby.NOTIFICATION_ERROR,
  ({ error, notification }) => {
    const message = notification
      ? 'Notification delivery failed'
      : 'Notification polling or connection failed';

    console.error(message, notification, error.stack);
  }
);
```

These monitoring events are emitted synchronously. Catch errors inside their listeners; errors thrown by a listener are discarded. Handler errors may contain secrets, so sanitise them before logging where necessary.

#### Health checks

Use `filby.getNotificationStatus()` to check whether polling has started, when the last successful poll occurred, how many failures have occurred since then, and how many notifications are pending, claimed, overdue or exhausted. The returned fields are described under [API](#api).

Watch both the overdue and exhausted counts, and investigate either one growing, even when polling is succeeding. Successful polling does not guarantee successful delivery, and a notification that has run out of attempts is counted only as exhausted. [Delivery status](#delivery-status) shows which hook and projection a growing count belongs to.

```js
app.get('/health', async (c) => {
  try {
    const status = await filby.getNotificationStatus();
    const healthy = status.started && status.failuresSinceLastSuccess === 0;
    return c.json(status, healthy ? 200 : 503);
  } catch {
    return c.json({ error: 'Notification status unavailable' }, 503);
  }
});
```

The `/health` route above belongs to your application, which chooses its path, its response and its rule for what counts as healthy. A tool that works with any Filby application cannot depend on a route like that. It can read the same figures from the `/status` route that `filby.fetchAdmin` serves, as described under [Delivery status](#delivery-status). `/status` reports the figures without deciding whether the application is healthy, so it does not replace a health route. Load balancers and orchestrators also usually call a health route without credentials, whereas the administrative routes are typically protected.

#### Delivery status

The counts from `getNotificationStatus()` cover every hook together. `filby.fetchAdmin(request, options)` serves the delivery status of each hook over HTTP, so you can see which hook is failing, for which projection, and when it last succeeded. [Serving administrative routes over HTTP](#serving-administrative-routes-over-http) explains how to mount the handler and why to protect it. The examples below assume it is mounted under `/admin`.

`GET /admin/status` returns the delivery status of every hook, and `GET /admin/hooks/<name>/status` returns one. Hook names often contain `/`, so URL-encode the name. Suppose the `data-lake/add-change-set/*` hook from [Defining hooks](#defining-hooks) last delivered `Parks` v1 on 20 November, and has failed four times since because the data lake rejects the request. `GET /admin/hooks/data-lake%2Fadd-change-set%2F*/status` returns:

```json
{
  "name": "data-lake/add-change-set/*",
  "event": "ADD_CHANGE_SET",
  "projection": null,
  "subscribers": 1,
  "maxAttempts": 10,
  "deliveries": [
    {
      "projection": { "name": "Parks", "version": 1 },
      "lastDelivered": "2026-11-20T09:14:03.000Z",
      "pending": [
        {
          "status": "PENDING",
          "scheduledFor": "2026-11-23T10:02:16.000Z",
          "attempts": 4,
          "lastAttempted": "2026-11-23T10:02:00.000Z",
          "exhausted": false
        }
      ]
    }
  ]
}
```

Each entry in `deliveries` covers one projection the hook has notified. `lastDelivered` is when the last successful delivery started, and `pending` lists the notifications that have not yet been delivered, in the order they are due. A `COMMENCE_CHANGE_SET` hook has a pending notification for each future change set. `exhausted` becomes `true` when a notification has used all `notifications.maxAttempts` attempts and will not be retried. The error from the last attempt is not served, because handler errors may contain secrets. Subscribe to `Filby.NOTIFICATION_ERROR` to see it, as described under [Monitoring failures](#monitoring-failures).

`subscribers` is the number of handlers subscribed to the hook on the instance that answered the request. A hook with no subscriber fails every attempt, so a `0` often explains a failing hook. `maxAttempts` is that instance's `notifications.maxAttempts`, so a tool can show the notification above as on its fourth attempt of ten. Behind a load balancer, these two values describe whichever instance answered, and other instances may differ, for example during a rolling deployment. Every other value in a hook's status is read from the database, so it is the same whichever instance answers.

`GET /admin/status` returns `{ "hooks": [...], "notifications": {...} }`. `hooks` has an entry like the one above for every hook, ordered by name. `notifications` holds the figures that `getNotificationStatus()` returns, in two parts. Suppose the notification above is the only one outstanding, and its retry is not yet due. `notifications` is then:

```json
{
  "counts": { "pending": 1, "claimed": 0, "overdue": 0, "exhausted": 0 },
  "instance": {
    "started": true,
    "poller": "idle",
    "lastSuccessfulPollAt": "2026-11-23T10:02:00.412Z",
    "failuresSinceLastSuccess": 0,
    "lastError": null
  }
}
```

`counts` is read from the database and covers every hook together, so every instance reports the same counts. `instance` describes polling on the instance that answered the request, so it can differ between instances, as `subscribers` can. Its `failuresSinceLastSuccess` and `lastError` describe failed polls rather than failed deliveries, so they are `0` and `null` here although the hook is failing. See [Status](#status) for the full response shape.

#### Migrations

Filby coordinates migrations and notification delivery across application instances. No new delivery starts while migrations are running. Handlers that are already running carry on, and Filby records their results once the migrations have finished. A migration therefore does not wait for slow handlers.

#### Reducing notification latency

Set `notifications.listen` to wake the notification poller when a notification is scheduled. Regular polling remains the safety net because database notifications sent while the listening connection is unavailable are lost. If the listening connection drops, Filby emits `Filby.NOTIFICATION_ERROR` and reconnects with an exponential backoff from one second up to a minute.

### Correcting and re-issuing data

The aggregates for a change set include the frames from every change set with a lower or equal id and an earlier or equal effective date. This only works while change set ids follow effective dates, which pre-releasing or backfilling data would break. Filby keeps them in order by re-issuing change sets.

When a migration file adds a change set with an earlier effective date than existing ones, Filby re-issues the live change sets with later effective dates. It does this once, at the end of the file, rather than after each change set. A re-issued change set has a new id, the same description, effective date and data frames as the original, and `reissuedFrom` set to the original's id. The original is superseded: `getChangeLog` and `getCurrentChangeSet` no longer return it, but `getChangeSet` and `getAggregates` still do, with their original results, so anything cached by its id stays correct. A re-issued change set schedules `ADD_CHANGE_SET` and `COMMENCE_CHANGE_SET` notifications like any other.

Put a backfill in one migration file, so that each later change set is re-issued once however many change sets the backfill contains. Spread over several files, the later change sets are re-issued once for each file.

Adding a change set with the same effective date as an existing one re-issues nothing. The new change set wins because it has the higher id, which is how data is corrected: add a change set with the same effective date and the corrected frames. The correction overrides the original from that date onwards, clients following the current change set see it at once, and the data at the original change set id is unchanged for anyone who cached it. Any pre-released change set with a later effective date is re-issued as usual. A correction in the same file as a backfill still wins.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0010.correct-parks.yaml
- operation: ADD_CHANGE_SET
  description: Parks (corrected)
  effective: 2024-10-01
  timezone: Europe/London
  changes:
    - entity: Park@1
      action: SET
      data:
        - Code: PV
          Name: Primrose Valley Holiday Park
          Region: Yorkshire
```

The DSL has no operation for dropping change sets or data frames, because they are meant to be immutable, but it is possible to delete them with a SQL migration. The aggregates of every later change set change, so anything cached by id is wrong afterwards. The delete cascades to the change set's data frames and to their rows in the entity tables, so delete the change set rather than its frames.

```sql
-- migrations/0011.delete-a-change-set.sql
START TRANSACTION;

DELETE FROM fby_change_set
 WHERE id = 4;

END TRANSACTION;
```

### Evolving the schema

An entity's shape can change in two ways. Adding fields does not break a client that ignores properties it does not recognise, so `ALTER_ENTITY` adds them to the existing entity version, as described in [Adding fields](#adding-fields). Any other change, such as removing, renaming or retyping a field, or changing the key or checks, needs a new entity version, as described in [New versions](#new-versions). A projection can grow in the same way: `ALTER_PROJECTION` adds fields, nests, lookups and parameters to an existing projection version, as described in [Adding to projections](#adding-to-projections).

#### Adding fields

Use `ALTER_ENTITY` to add fields to an existing entity version. Suppose `Park` version 1 already holds data and needs an opening date:

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0012.park-opened.yaml
- operation: ALTER_ENTITY
  name: Park
  version: 1
  add:
    Opened: DATE
```

`add` takes fields in the same forms as the `fields` of `ADD_ENTITY`, and appends them after the existing fields in the order listed. Nothing else about the entity can change.

Each added field records `since`, which is the id the next change set will take when the `ALTER_ENTITY` runs. Change set ids are assigned in the order the migrations add change sets, so `since` is the same in every database built from the same migrations. Documents at change set ids below `since` leave the field out, so a response that a client or cache already holds for one of those ids stays identical, including its `ETag` and `Last-Modified` headers. Documents at `since` and later ids carry the field, which is `null` until a change set gives it a value. If the next change set id is 12 when the migration above runs, a `Parks` document at change set 11 has no `opened` property, while at change set 12 it has `"opened": null`. The rule applies to `getDocuments`, `getAggregates`, `filby.export` and the HTTP routes.

`since` includes the change set it names. The `since` parameter of the change log works the other way, returning only the change sets after the one it names.

Each level of a projection, whether the root, a nest or a lookup, is judged separately:

| The level declares `fields` | Result |
| --------------------------- | ------ |
| No | The level carries the added field from `since` onwards. A nest still leaves out the fields it joins on. |
| Yes | The level is unchanged. To show the field, add it with `ALTER_PROJECTION`, as described in [Adding to projections](#adding-to-projections), or publish a new projection version that lists it. |

Neither case needs a new projection or hook version, and the alteration raises no notifications, because the documents at existing change set ids do not change. The field first appears in the next change set, which notifies hooks as usual. A custom SQL projection is not changed, so its function must select the field itself.

An added field is nullable, and Filby does not fill existing records with a default value, because that would change data outside a change set. `nullable: false` is accepted only while the entity has no data, because existing frames have no value for the field. An added field must not have the canonical name of an existing field, or of a nest or lookup of a projection level that carries every field of the entity.

To give existing records a value, add change sets with `SET` frames carrying whole rows. The aggregate takes each record's frame with the latest effective date, and of those the frame with the highest change set id. Frames added before the alteration hold `null` for the field. A backfill change set with an earlier effective date therefore gives a record its value only until that record's next frame. To give a record the value throughout its history, add a backfill for each change set that has a frame for the record, with the same effective date. Each backfill then wins over the original because its id is higher. Copying each existing change set and adding the column to its data does exactly this. A backfill with an earlier effective date than other change sets re-issues them, as described in [Correcting and re-issuing data](#correcting-and-re-issuing-data). The backfill can go in the same migration as the `ALTER_ENTITY`, because change sets added after it have ids of at least `since`.

Some clients validate documents against a copy of the schema taken before the alteration. The OpenAPI document declares `additionalProperties: false`, so such a client rejects documents from `since` onwards. Whether to add fields in place or publish a new version depends on the clients that read the projection.

#### Adding to projections

Use `ALTER_PROJECTION` to add fields, nests, lookups and parameters to an existing projection version. A level that declares `fields` carries exactly the fields it lists, so this is how it shows a field that `ALTER_ENTITY` added. Suppose the `Parks (Detailed)` projection from [Selecting fields](#selecting-fields) should show the opening date added above, give each amenity's category, and let clients filter by opening date:

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0013.parks-detailed-opened.yaml
- operation: ALTER_PROJECTION
  name: Parks (Detailed)
  version: 1
  add:
    fields:
      - Opened
    nest:
      Amenities:
        lookup:
          Amenity:
            fields:
              - Category
    parameters:
      opened_since:
        field: Opened
        match: gte
```

`add` lists only the additions:

| In `add` | Effect |
| -------- | ------ |
| `fields` | Appended to the root's `fields`, in the same forms as in `ADD_PROJECTION`, including `{ field, as }`. Refused when the root does not declare `fields`, because it already carries every field. |
| `nest` and `lookup` | A name without `entity` refers to an existing nest or lookup at that level. An existing nest takes `fields`, `nest` and `lookup`, and an existing lookup takes `fields`. Its `fields` are refused when it does not declare `fields`. A name with `entity` adds a new nest or lookup after the existing ones, with the same keys and rules as in `ADD_PROJECTION`. |
| `parameters` | Appended after the existing parameters, with the same rules as in `ADD_PROJECTION`. |

Nothing else about the projection can change. `order`, `paging`, joins, existing fields and aliases cannot be named, and a custom SQL projection or a dropped projection cannot be altered.

Each added field, nest and lookup records `since` in the same way as a field that `ALTER_ENTITY` adds, and documents at change set ids below `since` leave it out. A field appears at a level that lists it only from the `since` of the `ALTER_PROJECTION`, even if `ALTER_ENTITY` added it to the entity earlier. Additions are appended after the existing fields, nests and lookups of their level, so documents keep their property order. If the next change set id is 15 when the migration above runs, a park at change set 14 is exactly as it was, while from change set 15 it carries `opened` and each amenity carries `category`:

```json
{
  "code": "DC",
  "name": "Devon Cliffs",
  "opened": null,
  "amenities": [
    {
      "amenity": {
        "code": "INDOOR_POOL",
        "name": "Indoor Pool",
        "charge": "Free",
        "category": "Pool"
      }
    }
  ]
}
```

A new parameter does not change the response to any existing URL, so it works at every change set id, including those before the alteration. `?opened_since=1960-01-01` can be combined with `fby_change_set_id=14`, although documents at that id do not carry `opened`.

A new nest or lookup adds its entity to the projection's dependencies, so later change sets for that entity appear in the projection's change log and notify its hooks. The entity's earlier change sets join the change log too, although the documents at their ids are unchanged, because those ids are below `since`.

The alteration needs no new projection or hook version and raises no notifications, for the same reason as `ALTER_ENTITY`. Clients that reject unknown properties need a new projection version instead, as described in [Adding fields](#adding-fields).

#### New versions

To make any other change to an entity's structure, create a new version alongside the existing one. Publish a new projection version to expose it, so existing clients can continue using the old version until they are ready to move.

To rename a field without a new entity version, publish a new projection version that carries the field under an alias. See [Selecting fields](#selecting-fields).

References to entities and projections must include a version, such as `Park@2`. The `version` property defaults to 1 when declaring an entity with `ADD_ENTITY` or a projection with `ADD_PROJECTION`, but references never default. This keeps each reference explicit as new versions are introduced.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0014.park-v2.yaml
- operation: ADD_ENTITY
  name: Park
  version: 2
  fields:
    Code: TEXT
    Name:
      type: TEXT
      nullable: false
    Region: TEXT
    Postcode: TEXT
  key:
    - Code

- operation: ADD_PROJECTION
  name: Parks
  version: 2
  root: Park@2
  order:
    - field: Name
```

#### Adding enum values

Use `ALTER_ENUM` to add values to an existing enum. New values are appended after the existing ones, in the order listed. You cannot add a value that already exists.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0015.customer-type-staff.yaml
- operation: ALTER_ENUM
  name: Customer Type
  add:
    - Staff
```

Put any change set that uses a new enum value in a later migration file. Postgres cannot use the value within the transaction that adds it.

Each added value records `since`, which is the id the next change set will take when the `ALTER_ENUM` runs. For a field that `ALTER_ENTITY` adds, `since` decides which documents carry the field, as described in [Adding fields](#adding-fields). For an enum value, it only records when the value became available and changes nothing about documents. The [enum declaration](#enum-declarations) gives the `since` of each value.

#### Removing unused definitions

Use the corresponding `DROP_*` operation when a definition is no longer needed:

- `DROP_HOOK` removes a hook and its notifications.
- `DROP_PROJECTION` removes a projection version, any hooks scoped to it and its notifications. It also raises notifications for hooks subscribed to `DROP_PROJECTION`.
- `DROP_ENTITY` removes an entity version. You cannot remove it while a projection depends on it or a change set contains data for it.
- `DROP_ENUM` removes an enum and its values. You cannot remove it while a field uses it.

A dropped projection's name and version cannot be used again. Clients and caches may still hold documents fetched from its URLs, because Filby allowed them to be cached indefinitely. A different projection at the same URLs would give them conflicting data. To replace a dropped projection, add it with a higher version. Requests for a dropped projection return `410 Gone`.

Each operation requires the object to exist. The following example shows the syntax; entity and enum removal will fail if their dependencies have not been removed.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0016.drop-unused-objects.yaml
- operation: DROP_HOOK
  name: sns/commence-change-set/parks-v1

- operation: DROP_PROJECTION
  name: Parks
  version: 1

- operation: DROP_ENTITY
  name: Park
  version: 1

- operation: DROP_ENUM
  name: Customer Type
```

### Serving over HTTP

Use `filby.fetchProjections(request, options)` to serve projections, change logs and API documentation over HTTP. It accepts a standard [Request](https://developer.mozilla.org/en-US/docs/Web/API/Request) and returns a standard [Response](https://developer.mozilla.org/en-US/docs/Web/API/Response), with no dependency on a particular web framework.

#### Routes

All routes are relative to `options.basePath`, which defaults to an empty string.

| Method | Route | Returns |
| ------ | ----- | ------- |
| `GET` | `/projections` | A list of projections as `{ name, version, description }`, sorted by name and version. |
| `GET` | `/changelog?projection=<name>&version=<n>` | A projection's change log, as returned by `getChangeLog`. Accepts an optional `since=<id>`. |
| `GET` | `/projections/<name>/v<n>?fby_change_set_id=<id>` | The projection's documents at the specified change set, as a JSON array or as [CSV](#csv-feeds). |
| `GET` | `/openapi.json` | The generated OpenAPI document. |

Every route also answers `HEAD` requests, which some caches, link checkers and health checks use to read headers such as `ETag` without downloading the body. Filby responds with the status and headers a `GET` would receive, but no body. A `HEAD` request runs the same queries as a `GET`, so it costs as much. Any other method receives a `405`.

URL-encode projection names in paths. For example, `VAT Rates` becomes `/projections/VAT%20Rates/v1`.

If you omit `fby_change_set_id`, Filby returns a `307` redirect to the current change set, preserving the other query parameters. For example, `/projections/Parks/v1?code=DC` might redirect to `/projections/Parks/v1?code=DC&fby_change_set_id=8`.

#### Filtering and paging

Pass a projection's declared parameters in the query string:

- For a single value, use the parameter name: `?code=DC`.
- For an `in` match, repeat the parameter: `?region=Scotland&region=Wales`.
- For a `range` match, append `_from` and `_to` to the parameter name: `?berths_from=4&berths_to=6`. Either bound can be omitted.

Use `fby_page` and `fby_page_size` to page any projection. Page numbers start at 1. Where the projection declares `paging`, `fby_page_size` defaults to its `page_size`, and values above `page_max` are reduced to that maximum. Without `paging`, there is no default and no maximum. [Paging](#paging) lists the result of each combination.

#### CSV feeds

Some systems cannot call a JSON API, but can fetch a CSV file from a fixed address on a schedule. An advertising platform that reads a product feed is one example. Add `fby_format=csv` to a projection's URL to receive its documents as CSV. `fby_format=json` returns JSON, as does a request without `fby_format`.

Only a projection without nests can be served as CSV. A nest is a list of records under each document, which a single row cannot hold. A lookup is a single record, so its fields become columns. Declare a projection for each feed, rooted at the entity that one row represents. Leave out `paging` too. A request without paging parameters then returns every row, where a projection with `paging` would return only its first page.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0017.define-model-feed.yaml
- operation: ADD_PROJECTION
  name: Model Feed
  description: One row for each model, for an advertising platform
  root: Model@1
  fields:
    - Code
    - Name
    - Berths
  lookup:
    Manufacturer:
      entity: Manufacturer@1
      on:
        Code: Manufacturer Code
      fields:
        - Name
  order:
    - field: Code
```

Give the other system the URL without `fby_change_set_id`. Filby answers with a `307` redirect to the current change set, and the redirect keeps `fby_format`. A system that follows redirects therefore receives the data in force each time it fetches the feed.

```
GET /projections/Model%20Feed/v1?fby_format=csv
```

```csv
code,name,berths,manufacturer.name
RIO,Willerby Rio,6,Willerby
VER,Victory Vermont,6,Victory
```

The first row names the columns. They are the properties of a document, in the same order, and each field of a lookup is named `<lookup>.<field>`. Each following row is one document, in the projection's order. A page with no documents still has the first row.

Values are written as follows:

| Value | Written as |
| ----- | ---------- |
| `null` | An empty cell. A lookup that finds no record leaves all of its cells empty. |
| An array or an object, such as an enum array or a `JSONB` object | JSON text, such as `["Sandy","Shingle"]`. |
| Anything else | The value as it appears in a JSON document. A `TIMESTAMP WITH TIME ZONE` is therefore ISO 8601 in UTC, such as `2026-07-01T10:00:00.000Z`. A field declared with `json: number` is written as the number, so a stored `20.00` is written as `20`. |

A cell that contains a comma, a double quote or a line break is quoted as [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) requires. Filby does not otherwise escape a cell, so a system that reads the feed receives the value that is stored. A text value that begins with `=`, `+`, `-` or `@` is therefore written unchanged, and a spreadsheet may read it as a formula.

Every line ends with a carriage return and a line feed. The response has `Content-Type: text/csv; charset=utf-8`, and otherwise the same headers as the JSON response. Filters, `fby_page` and `fby_page_size` work as they do for JSON.

A request for CSV from a projection with nests receives a `400`, and so does a `fby_format` other than `json` or `csv`. Errors are JSON whichever format was requested.

A [custom SQL](#custom-sql) projection can also be served as CSV, which suits a feed that needs a query the DSL cannot express. Filby does not know the function's columns in advance, so it takes them from the first row. A response with no rows therefore has an empty body, with no header row.

#### Caching and response headers

Data requested at a specific change set id never changes. Projection responses include:

| Header | Purpose |
| ------ | ------- |
| `Cache-Control: max-age=31536000, immutable` | Allows the response to remain fresh in a cache for one year without revalidation. |
| `ETag` | Identifies the response using the change set's entity tag, in double quotes. |
| `Last-Modified` | Provides the modification date from the change set. |
| `X-Total-Count` | Gives the total number of matching root records. |
| `Link` | Links to the next and previous pages, where available. |

A change log gains an entry whenever a change set is added, so change log responses include `Cache-Control: no-cache`. A browser or CDN may store the change log, but must check with Filby before using it again. A non-empty change log also includes `ETag` and `Last-Modified` headers based on its latest entry.

Clients and caches can revalidate a response that has an `ETag` by sending its value in an `If-None-Match` request header. If the tag still matches, Filby replies `304 Not Modified` with no body, so the client keeps using its stored copy. Otherwise Filby sends the full response with its new `ETag`.

Every other response also includes `Cache-Control: no-cache`: the redirect to the current change set, the projection list, the OpenAPI document and every error. Each of them can change. The redirect points to a change set as soon as it takes effect. A cache that reused an earlier redirect would keep sending clients to the previous change set. An error stops being true when its cause goes away. For example, `Change set 12 does not exist` is wrong once change set 12 has been added. The projection list and OpenAPI document change when projections are added or dropped.

Without the header, a browser or CDN would apply its own default, which can be as long as a day. These responses have no `ETag`, so Filby sends them in full on every request.

#### Error handling

Expected errors return a JSON body in the form:

```json
{ "error": "..." }
```

See [HTTP](#http) for the status codes and response headers.

Unexpected errors, such as a lost database connection, are thrown. Handle these in your host application to log the failure and return an appropriate `500` response.

#### Framework integration

With [Hono](https://hono.dev/), pass the incoming request directly to Filby:

```js
app.all('/api/*', (c) =>
  filby.fetchProjections(c.req.raw, { basePath: '/api' })
);
```

With Express, adapt the incoming request and copy Filby's response back to Express:

```js
app.use('/api', async (req, res, next) => {
  try {
    const url =
      `${req.protocol}://${req.get('host')}${req.originalUrl}`;

    const request = new Request(url, {
      method: req.method
    });

    const response = await filby.fetchProjections(request, {
      basePath: '/api'
    });

    res.status(response.status);

    response.headers.forEach((value, name) => {
      res.set(name, value);
    });

    res.send(Buffer.from(await response.arrayBuffer()));
  } catch (err) {
    next(err);
  }
});
```

#### OpenAPI documentation

Filby generates `/openapi.json` from your projection definitions, so you do not need to maintain a separate API schema.

For each projection, the document describes its path, declared filters, paging parameters and response structure. For a projection with a root entity, the response structure includes its selected fields, nests and lookups. You can use OpenAPI tooling to generate clients, validate requests and provide interactive documentation.

Set `options.info` to customise the document's title, version and description. The example application uses the generated document to serve Swagger UI.

See [OpenAPI document](#openapi-document) for details of the generated contents.

### Serving administrative routes over HTTP

`filby.fetchProjections` serves the data that clients read. `filby.fetchAdmin(request, options)` serves the routes an administrative tool needs. They describe the model your migrations declared: how each projection is built, what each entity holds, which values each enum has and which event each hook fires on. A tool can use them to show the model without reading the migration files. They list each projection's change sets with the migration file that added each one. When the [configuration](#configuration) says where a migrations directory can be read on the web, each file comes with its address, so a tool can link a change set to its file in source control. They serve each entity's records, so that someone can check the data a migration loaded, as described in [Reading an entity's data](#reading-an-entitys-data). They also report the delivery status of each hook, as described under [Delivery status](#delivery-status).

The handler accepts a standard Request, returns a standard Response and takes the same `basePath` and `info` options as `fetchProjections`. Mount it under a path of its own:

```js
app.all('/admin/*', (c) =>
  filby.fetchAdmin(c.req.raw, { basePath: '/admin' })
);
```

`GET /admin/projections/Parks%20(Detailed)/v1` then returns the declaration of the `Parks (Detailed)` projection from [Nests](#nests):

```json
{
  "name": "Parks (Detailed)",
  "version": 1,
  "description": "Parks with their seasons",
  "root": { "name": "Park", "version": 1 },
  "dependencies": [{ "name": "Park", "version": 1 }, { "name": "Park Season", "version": 1 }],
  "fields": null,
  "order": [],
  "parameters": [],
  "paging": null,
  "nests": [
    {
      "name": "seasons",
      "lookup": false,
      "entity": { "name": "Park Season", "version": 1 },
      "on": [{ "field": "park_code", "parentField": "code" }],
      "fields": null,
      "order": [{ "field": "customer_type", "direction": "ASC", "nulls": null }],
      "nests": [],
      "since": null
    }
  ]
}
```

The handler describes your whole model to anyone who can reach it, including fields that projections leave out of their documents, the SQL of each entity check and every value of each enum. It serves every record of every entity, whether or not a projection publishes it. It also shows the name, description and event of each hook, and its delivery history. Applications typically mount it behind whatever protects their other administrative routes, rather than beside the public API. See [Administrative routes](#administrative-routes) for the routes and the full response shapes.

#### Reading an entity's data

Checking data through a projection is indirect. A projection can leave out some of an entity's fields and rename others. It also does not say which change set gave a record its value. Three routes therefore serve an entity's records as the migrations loaded them. Each is beneath the entity's own path, such as `/admin/entities/Park/v1`.

- `/change-sets` lists the change sets that changed the entity, oldest first. Each entry counts the records that the change set set and deleted.
- `/aggregate?fby_change_set_id=<id>` returns every record of the entity as it stands at that change set.
- `/delta?fby_change_set_id=<id>` returns what that change set changed. Each entry is a record it set or deleted, beside the record as it stood before.

Suppose the correction in [Correcting and re-issuing data](#correcting-and-re-issuing-data) became change set 9. `GET /admin/entities/Park/v1/delta?fby_change_set_id=9` then shows that it renamed one park:

```json
[
  {
    "action": "SET",
    "record": { "code": "PV", "name": "Primrose Valley Holiday Park", "region": "Yorkshire" },
    "previous": { "code": "PV", "name": "Primrose Valley", "region": "Yorkshire" }
  }
]
```

Each key field of the entity is a query parameter that narrows all three routes to the records with that value. `GET /admin/entities/Park/v1/change-sets?code=PV` lists only the change sets that set or deleted Primrose Valley, which is the history of that one park. The aggregate and the delta are paged, and `fby_format=csv` returns either as CSV.

These routes are for checking data. Clients read projections, and the routes cannot stand in for one:

- They do not redirect to the current change set, so every request for records needs a change set id.
- They filter on key fields only.
- Their responses must be revalidated on every request.
- Nothing tells a client when an entity changes, because an entity has no change log and no hooks.

To give clients an entity's records, declare a projection with the entity as its `root`. See [Entity data](#entity-data) for the parameters and the full response shapes.

### Deploying

Run Filby inside your application as a cluster of two or more instances, so that the API stays available while one instance restarts. Each instance calls `init()` at startup, which applies any migrations that have not yet been applied before the instance serves requests.

Deploy new migrations with a rolling deployment, replacing the instances one at a time. The first new instance applies the migrations, and the remaining instances find nothing left to apply. Instances that are still running continue to serve HTTP requests while the migrations are applied, and serve the new data and definitions once they have been applied, because Filby reads projection and enum definitions from the database for each request. Hook handlers are different. Your application subscribes to hooks when it starts, so only an instance running the new code can handle a hook that a migration adds. Replacing every instance ensures that each one has the current handlers.

Several instances can start at the same time. `init()` holds a database lock while it applies migrations, so one instance applies them while the others wait, and the waiting instances continue once it has finished. Notification delivery pauses across all instances while migrations are applied, as described under [Migrations](#migrations).

Each hook notification is delivered to one instance per attempt, so a handler runs once in the cluster rather than once per instance. During a rolling deployment, a notification for a new hook may be claimed by an instance that started before the hook was added and has no subscriber for it. That attempt fails and is retried, as described under [Delivery and retries](#delivery-and-retries), and a later attempt is normally claimed by a new instance.

#### Applying migrations separately

You can also apply migrations without deploying, with the [`filby migrate`](#apply-migrations) command:

```bash
npx filby migrate --config filby.json
```

A migration that needs no new handler code, such as one that adds a change set or a projection, can be applied this way, for example from a CI step. The running instances serve the change without restarting, and the next deployment finds nothing left to apply. A migration that adds a hook, or otherwise needs new handler code, should still go out with a rolling deployment of that code. Applied on its own, it would leave the running instances without a handler, and its notifications would fail and be retried until they ran out of attempts or the handler was released.

A rolling deployment for every migration is simpler, because every change takes the same route, but a migration that only loads data waits for a deployment that replaces every instance. Applying such migrations with `filby migrate` makes them take effect sooner, at the cost of choosing a route for each change. Rolling deployment remains the recommended approach.

If you apply every migration with `filby migrate`, the instances can call `init({ migrate: false })`. This prepares the instance in the same way as `init()`, but checks that every migration has been applied instead of applying any. It does not take the migration lock, so starting an instance does not pause notification delivery, and the instances can connect as a database user without permission to change the schema. Run `filby migrate` before each deployment that includes migrations. An instance whose migrations have not been applied fails at startup with an error that names the first one.

### Distributing projections as modules

An application can install a projection as an npm module instead of requesting it over HTTP. The module contains the projection's change log and the documents at every change set, including change sets that have not yet taken effect. An application deployed in November with a change set that takes effect on 1 January starts using the new data on 1 January without being redeployed. Modules suit reference data that is small enough to ship with an application. Read larger projections through the API.

Two tools build a module. `filby export` applies your migrations to a database and writes one projection's change sets and documents to a [bundle](#projection-bundle) file. [filby-pack](https://github.com/acuminous/filby-pack) turns the bundle into an npm package, which you then publish with `npm publish`. Neither needs a running application, so they usually run in the CI pipeline of the repository that holds your migrations, against an empty database. A tool that already runs Filby can call [`filby.export(projection)`](#reading-data) instead. It returns the same bundle as an object rather than writing it to a file. Change set ids are assigned in the order the migrations add change sets, and a migration that fails gives up the ids it took when it is rolled back. A module built from the same migrations as your production database therefore uses the same ids, even if a migration failed and was corrected along the way.

A database created before 1.0.0 may not use the same ids as a module built from its migrations. Earlier versions lost an id each time a migration that added a change set failed, so every later change set has a higher id than a new database would give it. The ids can also differ if the upgrade from 0.14.0 re-issued change sets that were out of order. The upgrade gives the re-issued change sets ids after all the existing ones, whereas a new database re-issues each one when the change set that puts it out of order is added. To check a database, compare the change set ids in the `changeSets` of an exported [bundle](#projection-bundle) with the database's change log.

`filby export` reads the Filby [configuration](#configuration) from a JSON file. In CI, it points Filby at a Postgres service container and the repository's migrations:

```json
{
  "database": {
    "host": "localhost",
    "user": "filby",
    "password": "filby",
    "database": "filby"
  },
  "migrations": ["migrations"]
}
```

filby-pack is released separately from Filby, so you choose when to take changes to the modules it generates. Its README explains how packages are versioned and what a module exports.

## Upgrading from 0.14.0 to 1.0.0

Most of the upgrade happens automatically. The first time `init()` runs with 1.0.0, Filby applies its own migrations, which convert the tables and data created by 0.14.0. A few things can stop those migrations or need changing by hand, so work through the steps below in order. The [CHANGELOG](CHANGELOG.md) lists every change in the release.

### Before you upgrade

1. Check your runtime. Filby 1.0.0 needs Node.js 22.15 or later and PostgreSQL 15 or later. 0.14.0 did not state a minimum PostgreSQL version, so check yours if it is older.
2. Back up the database, so that you can return to 0.14.0 if you need to.
3. Check for change sets that contain more than one frame for the same key, as described below.
4. Find any of your own SQL that will need changing, as described in [Your own SQL](#your-own-sql). Make the changes when you deploy 1.0.0, not before.

#### More than one frame for the same key

A change set may now contain only one frame for each key of an entity. 0.14.0 allowed several, and the frame with the highest id won. If an existing change set breaks the new rule, the upgrade stops before converting the entity tables, `init()` rejects, and the error names the first duplicate:

```
Entity 'VAT Rate v1' has more than one frame with key (type=standard) in change set '2021 VAT Rates'
```

To list every duplicate for an entity, run a query like this one against your 0.14.0 database, replacing `vat_rate_v1` with the entity's table and `type` with its key fields:

```sql
SELECT cs.id AS change_set_id, cs.description, x.type, COUNT(*) AS frames, MAX(x.fby_frame_id) AS winning_frame_id
FROM vat_rate_v1 x
INNER JOIN fby_data_frame f ON f.id = x.fby_frame_id
INNER JOIN fby_change_set cs ON cs.id = f.change_set_id
GROUP BY cs.id, cs.description, x.type
HAVING COUNT(*) > 1
ORDER BY cs.id;
```

The frame in `winning_frame_id` is the one 0.14.0 served, so keep it and delete the others for that key and change set. Delete each frame's row from the entity table first, then its row from `fby_data_frame`. Filby does not delete data for you. If `init()` has already stopped on a duplicate, fix the data and call `init()` again, and the upgrade continues from the step that failed.

### What happens when init() runs

The first `init()` with 1.0.0 applies Filby's own migrations to the existing database. They record your entity definitions in new metadata tables, recreate the aggregate functions, relabel existing `POST` frames as `SET`, and recreate each entity check so that it applies only to `SET` frames, keeping its name and expression. Your reference data is not otherwise changed.

The migrations also put change sets back in effective date order. 0.14.0 assigned ids in the order change sets were added, so a change set added with an earlier effective date than an existing one, for example to backfill data, could have a higher id. The upgrade re-issues each change set that is out of order as a new change set with the same description, effective date and data. The change log gains the re-issued change sets, the originals drop out of it, and `ADD_CHANGE_SET` notifications are scheduled for the re-issued ones. Anything that reads the original ids still gets the original data. See [Correcting and re-issuing data](#correcting-and-re-issuing-data).

Filby no longer uses the pgcrypto extension. The upgrade leaves it installed, so drop it if nothing else in the database needs it.

Each `BIGINT`, `INT8`, `NUMERIC` and `DECIMAL` field now records whether its values are served as strings or as numbers, as described in [ADD_ENTITY](#add_entity). The upgrade records `string` for every existing field of these types and for every array of one. Their values are therefore returned as strings, as they were in 0.14.0, apart from the elements of a `NUMERIC[]` array, which [Application code](#application-code) describes.

Error messages now quote fields and enums as they were written in your migrations. Fields and enums created by 0.14.0 are the exception. 0.14.0 did not record how they were written, so messages about them use their lower case names.

### Your own SQL

The `POST` action is now called `SET`. YAML, JSON and CSV migrations that say `POST` keep working, but SQL that uses the literal `'POST'` fails, because the database value has been renamed. Change it to `'SET'` in your functions and views.

Entity tables gain two columns, `fby_change_set_id` and `fby_action`, which hold the change set and action of each row's frame. SQL that inserts rows into an entity table directly must supply both. `fby_notify_add_change_set` now takes the change set id as its first argument, so update any SQL that calls it.

Change set ids no longer come from a sequence, so `fby_change_set.id` has no default and SQL that inserts a change set without an id fails. Take the id from `fby_next_change_set_id()`, which issues the next id from the same counter that Filby uses:

```sql
INSERT INTO fby_change_set (id, effective, description)
VALUES (fby_next_change_set_id(), '2025-04-01T00:00:00Z', '2025 Prices');
```

None of this works on 0.14.0, because the `SET` value, the new columns and `fby_next_change_set_id` do not exist until the upgrade. Instead, recreate the affected functions and views in a new SQL migration that you deploy with 1.0.0. Filby applies its own migrations before yours, so your migration runs after the upgrade, during the same `init()`. SQL migrations that have already been applied do not need changing for the upgrade, but they may stop a new database from being created. See [Creating new databases from your migrations](#creating-new-databases-from-your-migrations).

Filby records the migration file of a change set only when `ADD_CHANGE_SET` adds it. A change set inserted with SQL therefore has a `migration` of `null` in its projection's [change sets](#projection-change-sets).

### Application code

Some of Filby's API behaves differently in 1.0.0. Check your application for the following:

| Change | What to do |
| ------ | ---------- |
| A `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` listener receives `{ error, notification }` instead of the notification with an `err` property. The `ErrorNotification` type is removed. The event is named `'HOOK_MAX_ATTEMPTS_EXHAUSTED'` instead of `'HOOK_ATTEMPTS_EXHAUSTED'`. | Read `error` and `notification` from the payload. Subscribe with the `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` constant rather than the event name. |
| `Filby.NOTIFICATION_ERROR` is emitted after every failed delivery attempt, and when polling or a database connection fails. | Expect more of these events. Check for `notification` to tell delivery failures from polling and connection failures. See [Monitoring failures](#monitoring-failures). |
| A notification for a hook with no subscriber counts as a failed attempt and is retried. In 0.14.0 it was discarded. | Subscribe to every hook you declare, or drop the hooks you no longer use. |
| `getChangeLog` returns change sets in id order, oldest first. | Remove any sorting you added to work around the previous order. |
| `getAggregates` rejects when the change set does not exist, instead of returning an empty array. | Handle the rejection. |
| `withTransaction` runs its callback in a transaction, which is rolled back if the callback throws. In 0.14.0 each statement was committed as it ran. | Check any code that relied on earlier statements being kept after a later one failed. |
| Deleting a change set with SQL also deletes its rows from the entity tables. | Delete a superseded change set and its re-issue in the same statement. See [Correcting and re-issuing data](#correcting-and-re-issuing-data). |
| In TypeScript, `getProjection`, `getChangeSet` and `getCurrentChangeSet` can return `undefined`. | Handle the `undefined` case. |
| Filby is published as `@filby/framework` instead of `filby`. It is an ES module, and the package exports only itself, so files inside it, such as `filby/lib/helpers.js`, can no longer be loaded. | Replace the `filby` dependency with `@filby/framework`, and import Filby from `@filby/framework`. A CommonJS application can still `require('@filby/framework')`, with the TypeScript settings described in [Getting started](#getting-started). |
| `DATE` and `TIMESTAMP WITHOUT TIME ZONE` values are strings, such as `2026-07-01` and `2026-07-01T10:00:00`, instead of `Date` objects in the process time zone. Over HTTP, a date that was served as `2026-07-01T00:00:00.000Z` under `TZ=UTC` is now served as `2026-07-01`. | Read these values as strings, or set `localDateTypes` to `'pg'` to keep node-pg's conversion. See [Configuration](#configuration). |
| `getAggregates` returns the elements of a `NUMERIC[]` or `DECIMAL[]` field as strings, as it returns a single `NUMERIC` value. In 0.14.0 the elements were numbers, which could not hold every digit. | Read the elements as strings. |

### Creating new databases from your migrations

Upgrading an existing database does not run your old migration files again, but creating a new one does, for example for local development or tests. 1.0.0 checks migrations more strictly than 0.14.0, so a file that was applied without complaint may now fail:

- A change set with more than one frame for the same key fails. Remove the extra frames from the file, as you did in the database.
- An `ADD_HOOK` with a `projection` must use the `ADD_CHANGE_SET` or `COMMENCE_CHANGE_SET` event. In 0.14.0, a projection on an `ADD_PROJECTION` or `DROP_PROJECTION` hook was ignored, so remove it.
- A SQL migration that inserts `'POST'` frames, inserts a change set without an id, or inserts rows into an entity table without `fby_change_set_id` and `fby_action`, fails. Change it as described in [Your own SQL](#your-own-sql).
- A `DROP_ENTITY` must include `operation: DROP_ENTITY`, like every other operation.
- An `ADD_ENTITY` check with an empty name fails validation. 0.14.0 accepted it and created a constraint called `chk_`, so give the check a name. An empty expression also fails validation, but it failed in 0.14.0 too, so no applied file contains one.
- An `ADD_ENTITY` field of type `BIGINT`, `INT8`, `NUMERIC` or `DECIMAL`, or an array of one, must declare `json`, as described in [ADD_ENTITY](#add_entity). Add `json: string`, which is what the upgrade records for the existing database.

Filby does not compare your migration files with the versions it has already applied, so you can correct old files without affecting existing databases.

A new database may also hold slightly different values from one loaded by 0.14.0. CSV cells and inline YAML and JSON values are now passed to PostgreSQL as written, so `007` stays `007` in a `TEXT` column and `1.50` stays `1.50` in a `NUMERIC` column, and a YAML field with no value is stored as `NULL` rather than an empty string.

### Checking the upgrade

After the first `init()`:

1. Read the change log of each projection. Re-issued change sets have `reissuedFrom` set to the id of the change set they replace.
2. Call `filby.getNotificationStatus()` once notifications have started. A rising exhausted or overdue count, or `Filby.NOTIFICATION_ERROR` events reporting `No subscribers for hook`, point to a hook that needs a subscriber. See [Health checks](#health-checks).
3. Request a projection at a change set id your clients already use, and confirm the documents are the ones they expect.

## Reference

### Configuration

| Key | Type | Default | Notes |
| --- | ---- | ------- | ----- |
| `database` | object | | Passed through to node-pg's `Pool`, so any `PoolConfig` key works, and node-pg reads `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE` from the environment for anything not given. A `types` entry is wrapped so Filby can add its own parsers |
| `localDateTypes` | `'string'` or `'pg'` | `'string'` | How `DATE`, `TIMESTAMP WITHOUT TIME ZONE` and their arrays are returned, as described below |
| `migrations` | list of paths or `{ path, url }` | `['migrations']` | Each path is relative to the working directory. `url` is the web address of the directory, as described below |
| `notifications.interval` | duration | `1m` | How often Filby polls for notifications |
| `notifications.initialDelay` | duration | `10s` | The delay before the first poll after `startNotifications` |
| `notifications.maxAttempts` | integer | `10` | Attempts before a notification is exhausted. Must be at least 1 |
| `notifications.maxRescheduleDelay` | duration | `1h` | The longest delay before a retry |
| `notifications.handlerTimeout` | duration | `30s` | How long a handler may run before its signal is aborted and the attempt fails |
| `notifications.listen` | boolean | `false` | Whether to hold a connection that listens for scheduled notifications and polls at once |

Durations such as `30s`, `5m` and `1h` use [parse-duration](https://www.npmjs.com/package/parse-duration) syntax, and a negative or unparseable value is rejected. `initialDelay` and `maxRescheduleDelay` may be zero, so the first poll happens as soon as notifications start and a failed notification is retried on the next poll. `interval` and `handlerTimeout` must be greater than zero, because a zero interval polls the database continuously and a zero handler timeout aborts every handler as soon as it starts. The config is validated when Filby is constructed, and an unknown key, an unsupported `localDateTypes`, a migrations `url` that is not an `http` or `https` address or a bad duration is rejected. Every schema problem is reported in one error, one per line, and the durations are checked once the schema passes, again all together.

```js
const filby = new Filby({
  database: { user: 'filby', database: 'filby', password: 'filby' },
  migrations: ['path/to/schema/migrations', 'path/to/data/migrations'],
  notifications: {
    interval: '5s',
    initialDelay: '1s',
    maxAttempts: 20,
    maxRescheduleDelay: '30s',
    handlerTimeout: '10s',
    listen: true,
  },
});
```

An entry in `migrations` is a path, or `{ path, url }`. `url` says where the directory's files can be read on the web, which is usually a folder on a source control website. It must be an `http` or `https` address. The [administrative routes](#projection-change-sets) then return the address of the migration file that added each change set. That address is `url`, a slash and the URL-encoded file name. [Filby UI](#user-interfaces) links each change set to it. Filby works the address out for each request and stores nothing about it, so each instance links to wherever its own configuration says. A deployment can therefore put the commit it was built from in the address. The link then shows the file as it was in that build, rather than as it is on a branch today.

```js
const filby = new Filby({
  database: { user: 'filby', database: 'filby', password: 'filby' },
  migrations: [
    { path: 'migrations', url: `https://github.com/acme/refdata/blob/${process.env.COMMIT}/migrations` },
  ],
});
```

PostgreSQL stores a `DATE` or a `TIMESTAMP WITHOUT TIME ZONE` without a time zone, so by default Filby returns these values as strings rather than converting them into JavaScript dates. A `DATE` is returned as PostgreSQL writes it, such as `2026-07-01`. A `TIMESTAMP WITHOUT TIME ZONE` is returned in ISO 8601 form without an offset, such as `2026-07-01T10:00:00`. Arrays of either type are arrays of these strings, and values such as `infinity` or a date with a `BC` suffix are returned as PostgreSQL writes them. This applies to every query Filby runs, including `getDocuments`, `getAggregates`, custom SQL projections and `withTransaction`, so the values your application reads and serves do not depend on the time zone of the process. The strings follow PostgreSQL's `DateStyle` setting, and Filby expects its default ISO output. Types with a time zone, such as `TIMESTAMP WITH TIME ZONE`, are still returned as `Date` objects, because they identify an instant whatever the process time zone.

A value without a time zone cannot be turned into an instant, because nothing says which zone its wall-clock time belongs to. If your application needs an instant, store the field as `TIMESTAMP WITH TIME ZONE`.

Set `localDateTypes` to `'pg'` to stop Filby registering its parsers for these types. node-pg's own parsers then apply, which return `Date` objects in the process time zone and `Infinity` for `infinity`, unless you register your own in `database.types`. The OpenAPI document still describes the strings Filby returns by default, so it may not match what you serve. For example, on a Node.js version that provides `Temporal`, you can read dates and local timestamps as Temporal values:

```js
import { TypeOverrides } from 'pg';

const types = new TypeOverrides();
types.setTypeParser(1082, (text) => Temporal.PlainDate.from(text));
types.setTypeParser(1114, (text) => Temporal.PlainDateTime.from(text));
const filby = new Filby({ ...config, localDateTypes: 'pg', database: { ...config.database, types } });
```

The array types, `DATE[]` and `TIMESTAMP[]`, have their own parsers, with type ids 1182 and 1115, so register those too if your fields use them.

### DSL

A migration is a YAML or JSON list of operations, each with an `operation` and the keys below. The list must have at least one entry. 

#### ADD_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | Canonicalised for the type name and `fby_enum` |
| `values` | list of strings, at least one | yes | Kept as written, in order |
| `description` | string | no | Accepted but not stored |

The enum must not already exist.

#### ALTER_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | |
| `add` | list of strings, at least one | yes | Appended after the existing values, in order |
| `description` | string | no | Accepted but not stored |

Each added value records `since`, the id the next change set will take. See [Adding enum values](#adding-enum-values).

The enum must exist, and must not already have the value. A change set that uses an added value must be in a later migration file.

#### DROP_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | |
| `description` | string | no | Accepted but not stored |

The enum must exist, and no column may still use the type.

#### ADD_ENTITY

| Key | Type | Required | Default | Notes |
| --- | ---- | -------- | ------- | ----- |
| `name` | string | yes | | |
| `version` | integer | no | 1 | |
| `description` | string | no | | Stored in `fby_entity` |
| `fields` | map of name to type, or to `{ type, nullable, json }`; or list of `{ name, type, nullable, json }`; at least one | yes | | `nullable` defaults to `true`; key fields are never nullable; each other field declared `nullable: false` becomes a check constraint named `not_null_<field>`, applied to `SET` frames only; `json` is `string` or `number` |
| `key` | list of field names, at least one | one of `key`, `identified_by` | | |
| `identified_by` | list of field names, at least one | one of `key`, `identified_by` | | Equivalent to `key` |
| `checks` | map of name to expression, at least one | no | | Each becomes a check constraint named `chk_<name>`, applied to `SET` frames only |

The key fields must be fields of the entity, no field name may begin with `fby_`, each field type must be a valid PostgreSQL type, and the entity version must not already exist. Field names are compared after canonicalisation. Two fields must not share a canonical name, so an entity cannot declare both `Type` and `type`. The `fby_` rule also applies to canonical names, so `FBY Action` is reserved as well as `fby_action`.

A field whose type is `BIGINT`, `INT8`, `NUMERIC` or `DECIMAL`, with or without a precision and in any case, or an array of one, must declare `json`, so it cannot be written as a name and a type alone. A field of any other type must not declare it. `json: number` on a `NUMERIC` or `DECIMAL` field needs the type to declare a precision of 15 or less. `json: number` on a `BIGINT` or `INT8` field becomes a check constraint named `json_number_<field>`, which keeps each value, or each element of an array, between -9007199254740991 and 9007199254740991. Unlike the other check constraints, it applies to `DELETE` frames too. See [ADD_ENTITY](#add_entity) in the guide.

#### ALTER_ENTITY

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | |
| `version` | integer | yes | |
| `add` | fields in the same forms as the `fields` of `ADD_ENTITY`, at least one | yes | Appended after the existing fields, in order; `nullable` defaults to `true` |
| `description` | string | no | Accepted but not stored |

Adds a column to the entity's table for each field and recreates the entity's aggregate function. The generated function of each projection whose root is the entity and does not declare `fields` is recreated too. Each added field records `since`, the id the next change set will take. See [Adding fields](#adding-fields).

The entity must exist. The field names, types and `json` follow the rules of `ADD_ENTITY`, and the names must not share a canonical name with an existing field. A field declared `nullable: false` becomes a check constraint named `not_null_<field>`, and is accepted only while the entity has no data frames. A field must not share its canonical name with a nest or lookup of a projection level that carries every field of the entity.

#### DROP_ENTITY

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | |
| `version` | integer | yes | |
| `description` | string | no | Accepted but not stored |

Drops the metadata, the table and the aggregate function. The entity must exist, no projection may depend on it, and no change set may hold frames for it.

#### ADD_PROJECTION

| Key | Type | Required | Default | Notes |
| --- | ---- | -------- | ------- | ----- |
| `name` | string | yes | | Kept as written |
| `version` | integer | no | 1 | |
| `description` | string | no | | Served by `GET /projections` and the OpenAPI document |
| `root` | `Entity@n` | one of `root`, `dependencies` | | Must name the version with `@n` |
| `dependencies` | list of `{ entity, version }`, at least one | one of `root`, `dependencies` | | For a projection whose function you write |
| `fields` | list of field names or `{ field, as }`, at least one | no | every field | Root only |
| `parameters` | map of name to `{ field, match }`, at least one | no | | Root only; `match` defaults to `equals` |
| `order` | list of `{ field, direction, nulls }`, at least one | no | the key | Root only; `direction` `ASC` or `DESC`, default `ASC`; `nulls` `FIRST` or `LAST` |
| `paging` | `{ page_size, page_max }`, both integers of at least 1 | no | | Both required |
| `nest` | map of name to nest | no | | Root only |
| `lookup` | map of name to lookup | no | | Root only |

A parameter's `match` is one of `equals`, `prefix`, `in`, `contains`, `range`, `gt`, `gte`, `lt` and `lte`, and its `field` must be a field of the root or a path. A path such as `Beach Routes.Beach.Surfaces` names a nest or lookup at each level, starting from the root, and ends with a field of the last one. A lookup can only be the last name in a path. Only `in` and `contains` can be used with an array field, and `contains` can only be used with an array field. `prefix` can only be used with a text field, such as `TEXT` or `VARCHAR`, and not with an enum field. The canonical parameter names `change_set_id`, `page_offset` and `page_size` are reserved, and so is any canonical name that begins with `fby_`. A `range` parameter cannot be named `fby`, because its query parameters would be `fby_from` and `fby_to`.

A nest has these keys. A lookup has `entity`, `on` and `fields` only, and its `fields` must name at least one field.

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `entity` | `Entity@n` | yes | Must name the version with `@n` |
| `on` | map of child field to parent field, at least one | yes | Each pair must have the same type. A lookup's `on` must cover the whole key of its entity |
| `fields` | list of field names or `{ field, as }` | no | May be empty on a nest |
| `order` | list of `{ field, direction, nulls }`, at least one | no | The child's key is appended |
| `nest` | map of name to nest | no | To any depth |
| `lookup` | map of name to lookup | no | |

A projection must specify either `root` or `dependencies`, not both, and the keys that need a root cannot be used without one. The projection name and version must not have been used before, including by a projection that has since been dropped. Every entity it names must exist. Every field named by a parameter, an order, a `fields` list or an `on` map must be a field of the entity it applies to, and the two fields in each `on` pair must have the same type, ignoring any length or precision. A parameter may not use a reserved name. The `page_size` in `paging` may equal `page_max` but must not be greater. A nest or lookup name may not repeat a field of its parent entity, may not begin with `fby_`, may not contain a dot, and may not be used twice at one level. A lookup must join on the whole key of its entity. A `fields` entry `{ field, as }` carries `field` under the name `as`. Each property a `fields` list produces must not repeat another property or a nest or lookup name at its level, and must not begin with `fby_`. At the root, it must not take the name of a field that a nest or lookup joins on.

#### ALTER_PROJECTION

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | |
| `version` | integer | yes | |
| `add` | map with at least one of `fields`, `nest`, `lookup` and `parameters` | yes | |
| `description` | string | no | Accepted but not stored |

`fields` and `parameters` take the same forms as in `ADD_PROJECTION`. Under `nest` and `lookup`, an entry with `entity` adds a nest or lookup with the keys of `ADD_PROJECTION`. An entry without `entity` names an existing nest, which takes `fields`, `nest` and `lookup`, or an existing lookup, which takes `fields` only. Its `fields` must name at least one field.

Records the additions after the existing ones and recreates the projection's generated function. Each added field, nest and lookup records `since`, the id the next change set will take. A new nest or lookup adds its entity to the projection's dependencies. See [Adding to projections](#adding-to-projections).

The projection must exist, must not have been dropped and must have a root. `fields` can be added only to a level that declares `fields`. A nest or lookup without `entity` must exist, and one with `entity` must not. An added property, nest or lookup must not repeat a property or a nest or lookup name at its level, and an added parameter must not share its canonical name with an existing one. Otherwise the rules of `ADD_PROJECTION` apply.

#### DROP_PROJECTION

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | |
| `version` | integer | yes | |
| `description` | string | no | Accepted but not stored |

Deletes the projection's definition, the hooks that name it, its notifications and its generated function, and schedules `DROP_PROJECTION` notifications. Filby keeps the projection's name, version and description, and `ADD_PROJECTION` rejects that name and version from then on. The projection must exist and must not already have been dropped.

#### ADD_HOOK

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | Unique; kept as written; the name to `subscribe` to |
| `event` | `ADD_PROJECTION`, `DROP_PROJECTION`, `ADD_CHANGE_SET` or `COMMENCE_CHANGE_SET` | yes | |
| `projection` | `Projection@n`, or a name with `version` | no | Only with `ADD_CHANGE_SET` or `COMMENCE_CHANGE_SET`; otherwise the hook is general |
| `version` | integer | with a `projection` that has no `@n` | |
| `description` | string | no | Stored in `fby_hook` |

The hook must not already exist, and a projection it names must exist.

#### DROP_HOOK

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `name` | string | yes | |
| `description` | string | no | Accepted but not stored |

Deletes the hook and its notifications. The hook must exist.

#### ADD_CHANGE_SET

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `description` | string | yes | |
| `effective` | date (`2024-10-01`) or date-time with offset (`2024-10-01T00:00:00Z`) | yes | A date needs `timezone` |
| `timezone` | string | with a date | An IANA name such as `Europe/London` |
| `changes` | list of frames, at least one | one of `changes`, `frames` | |
| `frames` | list of frames, at least one | one of `changes`, `frames` | Equivalent to `changes` |

Each frame has these keys.

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| `entity` | `Entity@n`, or a name with `version` | yes | |
| `version` | integer | with an `entity` that has no `@n` | |
| `action` | `SET` or `DELETE`, in any case | without `source`, or with a `source` that has no `fby_action` column | |
| `data` | list of objects, at least one | one of `data`, `source` | Keys are field names; a map or list value is stored as JSON |
| `source` | path | one of `data`, `source` | A CSV file relative to the migration file, with a header row of field names. A `.tsv` extension, in any case, means tab-separated |

A change set must specify either `changes` or `frames`, not both, and a calendar effective date needs a `timezone`. Each CSV file must parse. A frame's action is given either on the frame or in an `fby_action` column with every cell filled, but not both. Every entity and field the change set names must exist, and it may hold only one frame per key for each entity. When Postgres rejects a row, the error names the file and the row, as `/0/changes/1/data/2` for inline data or `./csv/parks/park.csv:18` for a CSV row numbered as a spreadsheet shows it, with the header as row 1 and blank rows counted, and keeps Postgres's SQLSTATE.

#### Equivalent forms

The forms in each row mean the same thing, all of them are permanent, and they can be mixed freely.

| Form | Equivalent form |
| ---- | --------------- |
| `fields`, or `add` in `ALTER_ENTITY`, as a map of name to type, or to `type`, `nullable` and `json` | The same key as a list of `name`, `type` and optionally `nullable` and `json` |
| `key` | `identified_by` |
| `changes` | `frames` |
| `action: SET` | `action: POST` |
| `entity: Park@1` in a frame or a dependency | `entity: Park` with `version: 1` |
| `projection: Parks@1` in a hook | `projection: Parks` with `version: 1` |

### API

Methods that read the database return promises and run in their own transactions.

#### Lifecycle

| Method | Behaviour |
| ------ | --------- |
| `new Filby(config)` | Validates the configuration and creates the connection pool. See [Configuration](#configuration). |
| `filby.init(options?)` | Connects to the database and applies Filby's migrations, followed by your application's migrations. Pass `{ migrate: false }` to check that the migrations have been applied without applying them. |
| `filby.startNotifications()` | Starts notification polling and, if `notifications.listen` is enabled, database listening. Does nothing if polling has already started. |
| `filby.stopNotifications()` | Signals active handlers to stop, stops listening and polling, and waits for the current delivery attempt to be recorded. |
| `filby.stop()` | Stops notifications and closes the connection pool. |

During `init()`, Filby holds the advisory lock identified by `Filby.MIGRATION_LOCK_KEY`. This pauses notification delivery across all instances. Handlers that are already running are not waited for, but their results are recorded only after the migrations have been applied.

`init()` rejects if a migration fails or the checksum of one of Filby's own migrations has changed.

`init({ migrate: false })` does not take the lock and does not apply migrations. It rejects with an error naming the first outstanding migration if any of Filby's migrations, or any migration in your configured directories, has not been applied. Migrations recorded in the database without a matching file are ignored. See [Applying migrations separately](#applying-migrations-separately).

#### Notification handlers

| Method | Behaviour |
| ------ | --------- |
| `filby.subscribe(name, handler)` | Registers a handler for a named hook or a notification monitoring event. |
| `filby.unsubscribe(name, handler?)` | Removes the specified handler. Omit `handler` to remove every handler registered for that name. |
| `filby.unsubscribeAll(name?)` | Removes all handlers from all hooks and events. Given a name, removes only the handlers registered for that name, as `unsubscribe(name)` does. |

Hook handlers receive two arguments:

```js
filby.subscribe('hook-name', async (notification, { signal }) => {
  // Handle the notification, using signal to respond to cancellation.
});
```

Monitoring listeners receive an object containing `error` and, for delivery failures, `notification`:

```js
filby.subscribe(
  Filby.NOTIFICATION_ERROR,
  ({ error, notification }) => {
    // Report the error.
  }
);
```

The monitoring events are `Filby.NOTIFICATION_ERROR` and `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED`.

See [Hooks and notifications](#hooks-and-notifications) for delivery, cancellation and retry behaviour.

#### Notification status

Call `filby.getNotificationStatus()` to inspect polling activity and notification counts.

| Field | Meaning |
| ----- | ------- |
| `started` | Whether notification polling has started. |
| `poller` | `idle` between polls, `running` during a poll, briefly `stopped` during shutdown, or `undefined` when polling is not active. |
| `lastSuccessfulPollAt` | When the last successful poll completed. |
| `failuresSinceLastSuccess` | The number of failed polls since the last successful one. |
| `lastError` | The most recent recorded error, as `{ at, message }`. |
| `pending` | Notifications that have not yet been delivered. |
| `claimed` | Notifications that have been claimed by the poller but not yet completed. |
| `overdue` | Undelivered notifications whose scheduled time has passed and that will still be retried. |
| `exhausted` | Notifications that have reached `maxAttempts` and will not be retried. |

The polling history fields `lastSuccessfulPollAt`, `failuresSinceLastSuccess` and `lastError` are held in memory. They survive `stopNotifications()` but reset when the application restarts. A successful poll resets the failure count to zero but retains `lastError`.

The overdue and exhausted counts do not overlap. Once a notification has reached `maxAttempts` it is counted as exhausted and not as overdue, even after its scheduled time has passed. A notification whose handlers are running is counted as claimed, and not as pending, overdue or exhausted. The method rejects if the counts cannot be read from the database.

#### Projections and change sets

| Method | Behaviour |
| ------ | --------- |
| `filby.getProjections()` | Returns the live projections as `{ id, name, version, key }`, ordered by name then version. Dropped projections are left out. |
| `filby.getProjection(name, version)` | Returns the matching projection, or `undefined` if it does not exist. |
| `filby.getChangeLog(projection, { since })` | Returns change sets affecting the projection, in ascending id order. Superseded change sets are omitted. Only ids greater than `since` are returned; `since` defaults to 0. |
| `filby.getCurrentChangeSet(projection)` | Returns the live change set with the latest effective date that is not after the database's current time, or `undefined` if none exists. |
| `filby.getChangeSet(id)` | Returns a change set by id, including a superseded one, or `undefined` if it does not exist. |

Pass the projection object returned by `getProjection()` or `getProjections()` to methods that accept a `projection`.

##### Reading the change log

Each entry returned by `getChangeLog()` contains:

| Field | Meaning |
| ----- | ------- |
| `id` | The change set id. |
| `effective` | When the change set takes effect. |
| `description` | The change set's description. |
| `lastModified` | When the change set was last modified. |
| `entityTag` | The change set's entity tag. |
| `reissuedFrom` | The original change set id, when this is a re-issued change set. |

Remember the last change set id you successfully processed and pass it as `since` to resume from that point:

```js
async function catchUp(projection, lastChangeSetId) {
  const changeSets = await filby.getChangeLog(projection, {
    since: lastChangeSetId
  });

  for (const changeSet of changeSets) {
    await mirror(projection, changeSet);
    lastChangeSetId = changeSet.id;
  }

  return lastChangeSetId;
}
```

#### Reading data

| Method | Behaviour |
| ------ | --------- |
| `filby.getAggregates(changeSetId, entityName, entityVersion)` | Returns the entity's aggregate rows at the specified change set. Fields added by `ALTER_ENTITY` are left out at ids below their `since`. Rejects if the entity version or change set does not exist. |
| `filby.getDocuments(projection, changeSetId, { parameters, pageOffset, pageSize })` | Returns `{ documents, total }` for the projection at the specified change set. |
| `filby.export(projection)` | Returns the projection's [bundle](#projection-bundle), the object that [`filby export`](#export-a-projection) writes to a file. `DATE` and `TIMESTAMP WITHOUT TIME ZONE` values are always strings, whatever `localDateTypes` is set to. Rejects if the projection has been dropped. |

##### Reading projection documents

Use `getDocuments()` to read the same document structure defined by a projection:

- Nests appear as arrays.
- Lookups appear as objects, or `null` when no matching record exists at the change set.
- Nested documents include their own nests and lookups.

Pass filters in `parameters`. Use parameter names without the SQL function's `p_` prefix, such as `code`, `berths_from`, `berths_to` or `heating`.

Values must have the types expected by the projection. Supply an array for an `in` parameter. Omitted parameters do not filter the results; unknown parameters cause the method to reject.

Use `pageOffset` and `pageSize` to request a page. `pageOffset` is the number of root records to skip, and `pageSize` is the number to return. Where the projection declares `paging`, `pageSize` defaults to its `page_size` and is reduced to its `page_max` if it is larger. Without `paging`, there is no default and no maximum, so `pageOffset` on its own skips that many root records and returns the rest. `total` always counts all matching root records, regardless of the requested page.

```js
async function getParks(changeSetId, code) {
  const projection = await filby.getProjection('Parks', 1);

  if (!projection) {
    throw new Error('Projection Parks@1 does not exist');
  }

  const { documents, total } = await filby.getDocuments(
    projection,
    changeSetId,
    {
      parameters: { code },
      pageOffset: 0,
      pageSize: 50
    }
  );

  return { parks: documents, total };
}
```

A level that carries every field of its entity leaves out the fields that `ALTER_ENTITY` added at a later change set id, as described in [Adding fields](#adding-fields). Documents also leave out the fields, nests and lookups that `ALTER_PROJECTION` added at a later change set id, as described in [Adding to projections](#adding-to-projections).

Values use node-pg's type conversions at every level, with two exceptions. The date types are returned as described under [Configuration](#configuration). A field that declares [`json`](#add_entity) is a string or a number as declared, and an array of one holds strings or numbers in the same way. For example, a `TIMESTAMP WITH TIME ZONE` is a `Date` object, a `DATE` is a string such as `2026-07-01`, an enum array is an array of strings, and a `NUMERIC(5,2)` field with `json: number` is a number such as `20`. `getAggregates` returns its values in the same way.

For a projection declared with `dependencies` instead of a root entity, `getDocuments()` calls its custom SQL function and returns the rows without reshaping them. `pageOffset`, `pageSize` and `total` count those rows and follow the same paging rules. These projections have no parameters, so any key in `parameters` causes the method to reject. It also rejects if the SQL function does not exist.

#### Serving HTTP requests

Use `filby.fetchProjections(request, options)` to serve projection discovery, change logs, documents and the generated OpenAPI document.

See [Serving over HTTP](#serving-over-http) for routes, options and framework integration, and [HTTP](#http) for status codes and response headers.

Use `filby.fetchAdmin(request, options)` to serve the model your migrations declared, each entity's records and the delivery status of each hook. See [Serving administrative routes over HTTP](#serving-administrative-routes-over-http) for how to mount it, and [Administrative routes](#administrative-routes) for its routes and responses.

#### Running SQL in a transaction

Use `filby.withTransaction(callback)` when you need to run SQL directly. The callback receives a [node-pg](https://node-postgres.com/) client. Filby commits the transaction when the callback resolves and rolls it back if the callback rejects.

For example, to count the parks in each region at a change set, using the `Park` entity's aggregate function:

```js
async function countParksByRegion(changeSetId) {
  return filby.withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT region, COUNT(*) AS parks FROM get_park_v1_aggregate($1) GROUP BY region ORDER BY region',
      [changeSetId]
    );

    return rows;
  });
}
```
### HTTP

`filby.fetchProjections(request, { basePath, info })` handles `GET` and `HEAD` requests on the routes below. Paths are relative to `basePath`.

See [Serving over HTTP](#serving-over-http) for framework integration and usage examples.

#### Routes

| Route | Successful response |
| ----- | ------------------- |
| `/projections` | `200` with the projection list. |
| `/changelog?projection=<name>&version=<n>` | `200` with the projection's change log. |
| `/projections/<name>/v<n>` | `307` redirect to the current change set. |
| `/projections/<name>/v<n>?fby_change_set_id=<id>` | `200` with the projection's documents. |
| `/openapi.json` | `200` with the generated OpenAPI document. |

A `HEAD` request on any route receives the same status and headers as a `GET`, including `304` and error responses, but no body.

URL-encode projection names in paths. A name that cannot be URL-decoded produces a `400` response.

#### Change logs

`GET /changelog` accepts:

| Parameter | Required | Validation |
| --------- | -------- | ---------- |
| `projection` | Yes | Must identify an existing projection together with `version`. |
| `version` | Yes | Must be an integer. |
| `since` | No | Must be an integer when supplied. |

Missing required parameters or invalid integers produce a `400` response. An unknown projection produces a `404`, and a dropped projection produces a `410`.

#### Projection data

Without `fby_change_set_id`, Filby redirects to the projection's current change set. The response is `307`, with the destination in `Location`. All other query parameters are preserved.

An unknown projection, or one with no current change set, produces a `404`. A dropped projection produces a `410`.

With `fby_change_set_id`, Filby returns the documents at that change set. Requests can include the projection's declared filters, `fby_page`, `fby_page_size` and `fby_format`. [Paging](#paging) describes how `fby_page` and `fby_page_size` combine with the projection's `paging`. `fby_format` is `json`, which is the default, or `csv`, as described in [CSV feeds](#csv-feeds).

The following produce a `400` response:

- `fby_change_set_id` is not an integer or does not identify an existing change set.
- A parameter is not declared or recognised. This includes any other parameter that begins with `fby_`.
- A parameter is repeated without being configured as an `in` match.
- A supplied value cannot be converted to the expected PostgreSQL type.
- `fby_page` or `fby_page_size` is not a positive integer.
- `fby_format` is neither `json` nor `csv`.
- `fby_format` is `csv` and the projection has nests, including a nest that `ALTER_PROJECTION` added after the requested change set.

An unknown projection produces a `404`, and a dropped projection produces a `410`.

On this route, the HTTP handler's own query parameters begin with `fby_`, so `ADD_PROJECTION` and `ALTER_PROJECTION` reject a parameter whose name begins with that prefix.

##### Custom SQL projections

For a projection declared with `dependencies`, Filby calls `get_<name>_v<n>(changeSetId)` and returns its rows without reshaping them.

These projections accept only `fby_change_set_id`, `fby_page`, `fby_page_size` and `fby_format`. Their pages count rows and follow the rules in [Paging](#paging).

If the projection's SQL function does not exist, Filby returns a `500`.

#### Error responses

Expected errors have a JSON body:

```json
{
  "error": "<message>"
}
```

Unmatched paths return `404`. A method other than `GET` or `HEAD` on a recognised route returns `405` with `Allow: GET, HEAD`.

PostgreSQL data errors, identified by SQLSTATE class 22, return `400` with PostgreSQL's error message. Other unexpected errors are thrown to the host application rather than converted into an HTTP response.

Every error response includes `Cache-Control: no-cache`, so a cache does not keep serving an error after its cause has gone. A projection or change set that did not exist may be added later.

#### Response headers

| Header | Sent on | Value |
| ------ | ------- | ----- |
| `Content-Type` | Every response with a body, and `HEAD` responses to the same requests | `text/csv; charset=utf-8` on a projection served as CSV. `application/json` on every other response, including errors. |
| `ETag` | Projection responses, non-empty change logs and their `304` responses | The change set's entity tag, or the latest change log entry's entity tag, in double quotes, for example `"6a8f467b146c4695a674"`. |
| `Last-Modified` | Projection responses, non-empty change logs and their `304` responses | The corresponding change set's `lastModified`, formatted as an RFC 1123 date. |
| `Cache-Control` | Every response | `max-age=31536000, immutable` on projection responses and their `304` responses. `no-cache` on every other response: redirects, change logs and their `304` responses, the projection list, the OpenAPI document and errors. |
| `X-Total-Count` | Projection responses | The total number of matching records, regardless of the requested page. |
| `Link` | Paged projection responses | Links to the next and previous pages, where available. |
| `Location` | Redirect responses | The path and query with `fby_change_set_id` set to the current change set. |
| `Allow` | `405` responses | `GET, HEAD` |

A projection's `ETag` identifies the change set rather than being calculated from the response body. It is shared across pages, filter combinations and formats at that change set; the request URL distinguishes those responses.

HTTP requires an entity tag to be a quoted string, so the `ETag` header wraps the tag in double quotes. The `entityTag` field returned by `getChangeLog()`, `getChangeSet()` and the change log route is the same tag without the quotes, so remove the quotes from the header before comparing the two.

A `GET` or `HEAD` request for a projection or change log may send an `If-None-Match` header to revalidate a stored response. When any tag in the header matches the response's `ETag`, or the header is `*`, Filby replies `304 Not Modified` with no body. The `304` carries the `ETag`, `Last-Modified` and `Cache-Control` headers the full response would have sent, but not `Content-Type`, `X-Total-Count` or `Link`. Filby compares tags weakly, so `W/"6a8f467b146c4695a674"` matches `"6a8f467b146c4695a674"`. Responses without an `ETag`, such as redirects, empty change logs and errors, ignore `If-None-Match`.

Pagination links use `<url>; rel="next"` and `<url>; rel="prev"`, preserving all other query parameters.

### OpenAPI document

`GET /openapi.json` returns an [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0) document generated from your projection definitions. It describes the API routes, filters, paging controls, response schemas and headers. It does not say how a projection is built, such as which field a parameter filters, how it matches, or which fields join a nest to its parent. A tool that needs those details can read the projection's declaration from [`filby.fetchAdmin`](#serving-administrative-routes-over-http), as described in [Projection declarations](#projection-declarations).

Every projection's path lists `fby_page` and `fby_page_size` as optional integers of at least 1. Where the projection declares `paging`, `fby_page_size` also has its `page_size` as the `default` and its `page_max` as the `maximum`.

Every projection's path also lists `fby_format`. Its `enum` holds the formats the projection can be served in, which are `json` and `csv`, or `json` alone for a projection with nests. The `200` response has a `text/csv` entry beside `application/json` only where `csv` is in the `enum`.

#### Configuration

- `options.info` sets the document's `title`, `version` and optional `description`. It defaults to `{ title: 'Filby', version: '1.0.0' }`.
- A non-empty `options.basePath` is included as the document's server URL.

#### Response schemas

For projections with a root entity, Filby generates response schemas from the selected fields, nests and lookups. The schemas include enum values and field nullability. Non-nullable fields are required, nests are arrays, and lookups are objects that may be `null`.

A field that [`ALTER_ENTITY`](#adding-fields) added, at a level that carries every field of its entity, has an `x-filby-since` property holding the field's `since`. It is never required, because documents at earlier change set ids leave it out. OpenAPI and JSON Schema have no keyword for when a property was introduced, so Filby uses an OpenAPI specification extension. A field, nest or lookup that [`ALTER_PROJECTION`](#adding-to-projections) added has `x-filby-since` holding its `since` in the same way, and is not required either. Parameters never have `x-filby-since`, because a parameter that `ALTER_PROJECTION` added works at every change set id. Fields declared by `ADD_ENTITY` and everything declared by `ADD_PROJECTION` have no `x-filby-since`, so a document with no alterations is plain OpenAPI. Ajv in strict mode rejects unknown keywords, so register the extension with `ajv.addKeyword('x-filby-since')` before compiling the response schemas.

For custom SQL projections declared with `dependencies`, the schema describes each response record as an object without listing its properties, because Filby cannot infer the function's output structure.

#### JSON types

Schemas describe the values returned over HTTP, which may differ from their PostgreSQL types:

| PostgreSQL type | JSON representation |
| --------------- | ------------------- |
| `BIGINT`, `INT8` | Strings for a field that declares `json: string`, and integers for a field that declares `json: number`. |
| `NUMERIC`, `DECIMAL` | Strings for a field that declares `json: string`, and numbers for a field that declares `json: number`. |
| `DATE` | Strings with the `date` format, such as `2026-07-01`. |
| `TIMESTAMP WITHOUT TIME ZONE` | Strings with no format, such as `2026-07-01T10:00:00`, because the `date-time` format requires an offset. |
| `TIMESTAMP WITH TIME ZONE` | Strings with the `date-time` format. |
| `JSON`, `JSONB` and unrecognised types | Unconstrained values. |

Array fields use the corresponding element schema. Nullable fields also allow `null`.

The `DATE` and `TIMESTAMP WITHOUT TIME ZONE` schemas describe the strings Filby returns by default, even when `localDateTypes` is `'pg'`. A value such as `infinity` is served as written, so it does not match the `date` format.

### Administrative routes

`filby.fetchAdmin(request, { basePath, info })` handles `GET` and `HEAD` requests on the routes below. Paths are relative to `basePath`. `info` sets the title, version and description of the OpenAPI document, with the same default as the [OpenAPI document](#openapi-document) that `fetchProjections` serves.

| Route | Successful response |
| ----- | ------------------- |
| `/projections` | `200` with the projections that have not been dropped, ordered by name then version. Each is `{ name, version, description, root }`, where `root` is the root entity as `{ name, version }`, or `null` for a custom SQL projection. |
| `/projections/<name>/v<n>` | `200` with the projection's declaration. |
| `/projections/<name>/v<n>/change-sets` | `200` with the projection's change sets, each with the migration file that added it. |
| `/entities` | `200` with the entities, ordered by name then version. Each is `{ name, version, description }`. |
| `/entities/<name>/v<n>` | `200` with the entity's declaration. |
| `/entities/<name>/v<n>/change-sets` | `200` with the change sets that hold a frame for the entity, each with the number of records it set and deleted. |
| `/entities/<name>/v<n>/aggregate?fby_change_set_id=<id>` | `200` with the entity's records as they stand at the change set. |
| `/entities/<name>/v<n>/delta?fby_change_set_id=<id>` | `200` with what the change set changed in the entity. |
| `/enums` | `200` with every enum, ordered by name. |
| `/enums/<name>` | `200` with the enum's declaration. `<name>` is the enum's canonical name, such as `customer_type`. |
| `/hooks` | `200` with every hook declaration, ordered by name. |
| `/hooks/<name>` | `200` with the hook's declaration. |
| `/hooks/<name>/status` | `200` with the delivery status of the hook. |
| `/status` | `200` with the delivery status of every hook and the notification figures for all hooks together, as `{ hooks, notifications }`. |
| `/openapi.json` | `200` with an OpenAPI 3.1 document describing these routes and their response schemas. |

A migration can change the model or add a change set at any time, so every successful response from a declaration route or a change sets route carries `Cache-Control: no-cache`, as does the OpenAPI document. The aggregate and delta routes send it too, because they are for checking data and their responses are not meant to be kept. The delivery status changes with every delivery attempt, so every successful response from `/status` and `/hooks/<name>/status` carries `Cache-Control: no-store`, which tells browsers and caches not to keep a copy.

An unknown projection produces a `404`. A dropped projection produces a `410`, because dropping a projection removes its declaration. `HEAD` requests, `405` responses, names that cannot be URL-decoded and errors behave as they do for [`fetchProjections`](#error-responses). An error therefore carries `Cache-Control: no-cache` on every route, including the status routes.

#### Projection declarations

A projection declaration mirrors its `ADD_PROJECTION` operation and any `ALTER_PROJECTION` operations. Entity and projection names appear as declared, such as `Park Season`. Field, nest, lookup and parameter names appear in their canonical form, such as `customer_type`, because documents, query strings and SQL use that form.

| Property | Value |
| -------- | ----- |
| `name`, `version` | The projection's name and version. |
| `description` | The declared description, or `null`. |
| `root` | The root entity as `{ name, version }`, or `null` for a custom SQL projection. |
| `dependencies` | Every entity the projection reads, as `{ name, version }`, ordered by name then version. For a projection with a root, this is the root and every nested or looked-up entity. For a custom SQL projection, it is the declared `dependencies`. |
| `fields` | `null` when the projection does not declare `fields`. Otherwise the selection in declared order, followed by any entries that `ALTER_PROJECTION` added, with each entry as `{ field, as, since }`. `as` is the property name in documents, and equals `field` when the field has no alias. A field selected twice appears twice. `since` is the first change set id whose documents carry an entry that `ALTER_PROJECTION` added, as described in [Adding to projections](#adding-to-projections), and `null` for an entry declared by `ADD_PROJECTION`. |
| `order` | The declared order, with each entry as `{ field, direction, nulls }`. `direction` is `ASC` or `DESC`, and `nulls` is `FIRST`, `LAST` or `null` when the order does not specify it. |
| `parameters` | The declared parameters, followed by any that `ALTER_PROJECTION` added, with each entry as `{ name, field, match, property, since }`. |
| `paging` | `{ pageSize, pageMax }`, or `null` when the projection does not declare `paging`. |
| `nests` | The nests in declared order, followed by the lookups in declared order, and then any that `ALTER_PROJECTION` added. |

A custom SQL projection has a `null` root and `fields`, and empty `order`, `parameters` and `nests`. Its `dependencies` and `paging` are the only structure it declares.

A parameter's `field` is the path of the field it filters, such as `seasons.customer_type`. `property` is the path of property names that leads to that value in a document, including any `as` alias, such as `["seasons", "customer_type"]`. When documents leave the field out but carry it through a lookup that joins on it, `property` leads to the lookup's field instead, because the join makes the two values equal. Otherwise, a field that documents leave out has a `property` of `null`. A `range` parameter appears once, although its query string uses `_from` and `_to`. A parameter that `ALTER_PROJECTION` added has the `since` of that alteration, and works at every change set id. A parameter declared by `ADD_PROJECTION` has a `since` of `null`.

Each entry in `nests` describes a nest or lookup:

| Property | Value |
| -------- | ----- |
| `name` | The nest or lookup name, which is also its property name in documents. |
| `lookup` | `true` for a lookup and `false` for a nest. |
| `entity` | The entity it reads, as `{ name, version }`. |
| `on` | The join, with each pair as `{ field, parentField }`. `field` belongs to this entity and `parentField` to its parent. |
| `fields` | As for the projection. When it is `null`, documents omit the join fields, as described in [Selecting fields](#selecting-fields). |
| `order` | As for the projection. Always empty for a lookup. |
| `nests` | The nests and lookups beneath it. Always empty for a lookup. |
| `since` | The first change set id whose documents carry a nest or lookup that `ALTER_PROJECTION` added, and `null` for one declared by `ADD_PROJECTION`. The fields, nests and lookups inside an added nest or lookup arrive with it, so their own `since` is `null`. |

#### Projection change sets

`/projections/<name>/v<n>/change-sets` returns the projection's change log for an administrative tool. It lists the change sets that [`/changelog`](#change-logs) returns for the projection, in the same order, and adds `migration` to each. The route takes no query parameters, so it always returns the whole change log. Suppose the [configuration](#configuration) gives the `migrations` directory a `url` of `https://github.com/acme/refdata/blob/main/migrations`. For the change set that `0002.parks.yaml` adds in [Loading data](#loading-data), the entry is:

```json
{
  "id": 1,
  "effective": "2024-09-30T23:00:00.000Z",
  "description": "Parks",
  "lastModified": "2024-09-02T09:14:51.120Z",
  "entityTag": "6a8f467b146c4695a674",
  "migration": {
    "name": "0002.parks.yaml",
    "url": "https://github.com/acme/refdata/blob/main/migrations/0002.parks.yaml"
  }
}
```

| Property | Value |
| -------- | ----- |
| `id`, `effective`, `description`, `lastModified`, `entityTag` | As described under [Reading the change log](#reading-the-change-log). Times are ISO 8601 strings in UTC. |
| `reissuedFrom` | The original change set id. Only a re-issued change set has this property. |
| `migration` | The migration file that added the change set, as `{ name, url }`, or `null` when Filby does not know it. |

`name` is the name of the YAML or JSON file whose `ADD_CHANGE_SET` operation added the change set, without its directory. A re-issued change set keeps the file name of the change set it re-issues, because that file still holds its data.

`url` is the web address of the file. A tool can link a change set to it, and in source control the file's history records who wrote the change and who approved it. The address is the `url` that the [configuration](#configuration) gives the file's directory, followed by a slash and the URL-encoded file name. Filby stores only the file name with a change set. It looks the name up among the files it found in the configured directories when `init()` ran, and works the address out for each request. Changing a directory's `url` therefore changes the address of every file in it, including the files of change sets that were applied long ago. `url` is `null` in three cases:

- The file's directory is configured as a path alone.
- None of the configured directories held the file when `init()` ran. This includes a file that another instance applied after this one started.
- More than one configured directory holds a file of that name. Filby cannot tell which of them added the change set, so it gives no address rather than one that may be wrong.

`migration` is `null` for a change set that a SQL migration inserts itself, and for every change set that was in the database before it was upgraded from 0.14.0. Only this route and the [entity change sets](#entity-change-sets) route return `migration`. `/changelog` and `getChangeLog()` leave it out, because the change log is public and a file name is an internal detail.

#### Entity declarations

An entity declaration describes its `ADD_ENTITY` operation and any `ALTER_ENTITY` operations, with the entity and projection names as declared and the field names in canonical form. `GET /entities/Park%20Season/v1`, for the entity in [ADD_ENUM](#add_enum), with the `Parks (Detailed)` projection from [Nests](#nests) declared, returns:

```json
{
  "name": "Park Season",
  "version": 1,
  "description": null,
  "fields": [
    { "name": "park_code", "type": "TEXT", "json": null, "key": true, "nullable": false, "since": null },
    { "name": "customer_type", "type": "customer_type", "json": null, "key": true, "nullable": false, "since": null },
    { "name": "current_season_start", "type": "DATE", "json": null, "key": false, "nullable": false, "since": null },
    { "name": "current_season_end", "type": "DATE", "json": null, "key": false, "nullable": false, "since": null },
    { "name": "next_season_start", "type": "DATE", "json": null, "key": false, "nullable": true, "since": null },
    { "name": "next_season_end", "type": "DATE", "json": null, "key": false, "nullable": true, "since": null }
  ],
  "checks": [],
  "projections": [{ "name": "Parks (Detailed)", "version": 1 }]
}
```

| Property | Value |
| -------- | ----- |
| `name`, `version` | The entity's name and version. |
| `description` | The declared description, or `null`. |
| `fields` | The fields in declared order, followed by any fields that `ALTER_ENTITY` added, with each entry as `{ name, type, json, key, nullable, since }`. `type` is the PostgreSQL type as written, such as `NUMERIC(5,2)`. For an enum, it is the enum's canonical name, such as `customer_type`, followed by `[]` for an array. `json` is `string` or `number` for a field that declares how it is served, as described in [ADD_ENTITY](#add_entity), and `null` for a field of any other type. `key` is `true` for the fields in `key`, and `nullable` is `false` for key fields and for fields declared `nullable: false`. `since` is the first change set id whose documents carry a field that `ALTER_ENTITY` added, as described in [Adding fields](#adding-fields), and `null` for a field declared by `ADD_ENTITY`. |
| `checks` | The declared checks, ordered by name, with each entry as `{ name, expression }`. `expression` is the SQL as written in the migration. Fields declared `nullable: false` are described by `nullable`, not by a check. |
| `projections` | The projections that read the entity and have not been dropped, as `{ name, version }`, ordered by name then version. A projection listed here prevents [`DROP_ENTITY`](#drop_entity). |

An unknown entity produces a `404`. A dropped entity also produces a `404`, because `DROP_ENTITY` removes its declaration and its name and version can be declared again.

#### Entity data

Three routes beneath an entity's declaration serve its records. They are for checking data, as described in [Reading an entity's data](#reading-an-entitys-data). `fetchProjections` does not serve them, and its OpenAPI document does not list them.

| Route | Query parameters |
| ----- | ---------------- |
| `/entities/<name>/v<n>/change-sets` | The entity's key fields. |
| `/entities/<name>/v<n>/aggregate` | `fby_change_set_id`, which is required, the entity's key fields, `fby_page`, `fby_page_size` and `fby_format`. |
| `/entities/<name>/v<n>/delta` | The same as `aggregate`. |

Each key field of the entity is a query parameter under its canonical name, such as `park_code`. A route keeps only the records whose key field equals the value. The value is compared as the field's PostgreSQL type, so `2025-03-01T01:00:00+01:00` matches a `TIMESTAMP WITH TIME ZONE` of midnight UTC on that day. An entity with several key fields accepts any of them, and a record must match every one that is given.

The following produce a `400` response:

- A parameter that is neither a key field of the entity nor one the route accepts. Fields outside the key cannot be filtered on, and `change-sets` accepts none of the `fby_` parameters.
- A key field that is repeated.
- A value that cannot be converted to the key field's PostgreSQL type.
- On `aggregate` and `delta`, a `fby_change_set_id` that is missing, is not an integer or does not identify an existing change set.
- On `aggregate` and `delta`, a `fby_page` or `fby_page_size` that is not a positive integer, or a `fby_format` that is neither `json` nor `csv`.

An unknown or dropped entity produces a `404`.

##### Entity change sets

`/entities/<name>/v<n>/change-sets` lists the change sets that hold a frame for the entity, oldest first. Superseded change sets are left out, as they are from a change log. Each entry has the properties of a [projection change set](#projection-change-sets), including `migration`, and two counts. For the change set that `0002.parks.yaml` adds in [Loading data](#loading-data), with the same directory `url` as the example there, the entry for the `Park` entity is:

```json
{
  "id": 1,
  "effective": "2024-09-30T23:00:00.000Z",
  "description": "Parks",
  "lastModified": "2024-09-02T09:14:51.120Z",
  "entityTag": "6a8f467b146c4695a674",
  "migration": {
    "name": "0002.parks.yaml",
    "url": "https://github.com/acme/refdata/blob/main/migrations/0002.parks.yaml"
  },
  "set": 2,
  "deleted": 1
}
```

| Property | Value |
| -------- | ----- |
| `set` | The number of the entity's records that the change set set. |
| `deleted` | The number of the entity's records that the change set deleted. |

With a key filter, the route lists only the change sets that hold a frame for a matching record, and counts only those frames. `/entities/Park/v1/change-sets?code=HF` returns the entry above with a `set` of 0 and a `deleted` of 1. The route is not paged, so it returns every entry in one response.

##### Entity aggregates

`/entities/<name>/v<n>/aggregate?fby_change_set_id=<id>` returns the entity's records as they stand at the change set, as a JSON array ordered by key. They are the records that [`getAggregates`](#reading-data) returns for the entity and change set. Each record has its fields under their canonical names, in declared order. A field that `ALTER_ENTITY` added is left out at change set ids below its `since`. A superseded change set is accepted, as `getAggregates` accepts it.

##### Entity deltas

`/entities/<name>/v<n>/delta?fby_change_set_id=<id>` returns one entry for each frame the change set holds for the entity, ordered by key. A change set that holds no frame for the entity returns an empty array.

| Property | Value |
| -------- | ----- |
| `action` | `SET` or `DELETE`. |
| `record` | What the frame holds, which is every field for a `SET` and the key fields alone for a `DELETE`. |
| `previous` | The record as it stood before the change set, or `null` when it did not exist. |

`previous` comes from the aggregate at the live change set with the next lower id, whether or not that change set holds a frame for the entity. It is `null` for a record that the aggregate does not hold, including one that an earlier change set deleted. When no live change set has a lower id, every `previous` is `null`. A record set again with the values it already had is still listed, with `previous` equal to `record`, so that a redundant change is visible.

The delta of a superseded change set is served, but its `previous` values can change. They are taken from the change sets that are live now, which may not be the ones the change set followed when it was added. The change set that re-issued it has the same frames, so read that delta instead.

`record` has the fields the entity has at the requested change set, and `previous` has the fields it had at the earlier one. At the first change set to carry a field that `ALTER_ENTITY` added, `record` therefore has the field and `previous` does not.

##### Paging and CSV

`aggregate` and `delta` are paged with `fby_page` and `fby_page_size`. Page numbers start at 1. The page size defaults to 100, and a value above 1000 is reduced to 1000. Both routes send `X-Total-Count`, which counts the records or entries that match the key filters, and `Link`, in the form described under [Response headers](#response-headers).

`fby_format=csv` returns either route as CSV, with `Content-Type: text/csv; charset=utf-8` and the same headers and paging as JSON. Values are written as they are for a projection, as described in [CSV feeds](#csv-feeds). The first row names the entity's fields at the change set, and a page with no rows still has it. The delta as CSV has an `fby_action` column first and leaves out the previous values, which is the form of a CSV file that a change set [loads](#loading-data). A `DELETE` row has empty cells for the fields outside the key.

#### Enum declarations

An enum declaration is `{ name, declaredName, values }`. Suppose the `ALTER_ENUM` in [Adding enum values](#adding-enum-values) added `Staff` to the `Customer Type` enum in [ADD_ENUM](#add_enum) when the next change set id was 15. The declaration is then:

```json
{
  "name": "customer_type",
  "declaredName": "Customer Type",
  "values": [
    { "value": "Guest", "since": null },
    { "value": "Owner", "since": null },
    { "value": "Staff", "since": 15 }
  ]
}
```

`name` is the enum's canonical name. An entity field that uses the enum has this name as its type, followed by `[]` for an array. `declaredName` is the name as written in `ADD_ENUM`. A tool can show it to people in place of the canonical name. An enum that was in the database before it was upgraded from 0.14.0 has its canonical name in both properties, because 0.14.0 did not record how enums were written.

`values` lists the values in declared order, followed by any values that `ALTER_ENUM` added, with each entry as `{ value, since }`. PostgreSQL sorts enum values in this order, so a projection ordered by `customer_type` lists `Guest` before `Owner`.

`value` is the value as written. `since` is the next change set id at the time `ALTER_ENUM` added the value, and `null` for a value declared by `ADD_ENUM`. It records when the value became available. Unlike the `since` of a field, it changes nothing about documents.

`/enums/<name>` matches only the canonical name. `/enums/customer_type` returns the declaration above, while `/enums/Customer%20Type` produces a `404`, as does an enum that does not exist or was removed by `DROP_ENUM`. Enums are not versioned, so their paths have no `/v<n>` segment.

#### Hook declarations

A hook declaration describes its `ADD_HOOK` operation. The name appears exactly as declared, because it is the name an application passes to `subscribe`. Names often contain `/`, so URL-encode the whole name in the path. For the first hook in [Defining hooks](#defining-hooks), `GET /hooks/sns%2Fcommence-change-set%2Fparks-v1` returns:

```json
{
  "name": "sns/commence-change-set/parks-v1",
  "description": null,
  "event": "COMMENCE_CHANGE_SET",
  "projection": { "name": "Parks", "version": 1 }
}
```

| Property | Value |
| -------- | ----- |
| `name` | The hook name. |
| `description` | The declared description, or `null`. |
| `event` | `ADD_PROJECTION`, `DROP_PROJECTION`, `ADD_CHANGE_SET` or `COMMENCE_CHANGE_SET`. |
| `projection` | The projection the hook is restricted to, as `{ name, version }`, or `null` for a hook that covers every projection. |

An unknown hook produces a `404`. `DROP_HOOK` deletes the hook, and `DROP_PROJECTION` deletes the hooks restricted to the projection, so `/hooks` leaves them out afterwards and `/hooks/<name>` responds with `404`. Applications subscribe to hooks in their own code, so a declaration cannot say whether any instance handles the hook.

#### Status

`/status` returns `{ hooks, notifications }`. `hooks` lists the delivery status of every hook, ordered by name. `notifications` holds the notification figures for all hooks together, and is described after the hook properties below. `/hooks/<name>/status` returns the delivery status of one hook, which is the same as its entry in `hooks`. URL-encode the hook name in the path, as you would for its declaration. A hook that does not exist, including one removed by `DROP_HOOK` or `DROP_PROJECTION`, produces a `404`.

Each hook has these properties. Times are ISO 8601 strings in UTC.

| Property | Value |
| -------- | ----- |
| `name` | The hook's name, as declared. |
| `event` | The event the hook fires on. |
| `projection` | The projection the hook is limited to, as `{ name, version }`, or `null` for a hook that covers every projection. |
| `subscribers` | The number of handlers subscribed to the hook on the instance that answered the request. |
| `maxAttempts` | The attempts a notification gets before it is exhausted, which is `notifications.maxAttempts` on the instance that answered the request. |
| `deliveries` | One entry for each projection that has a notification for the hook, ordered by projection name then version. Empty when the hook has no notifications. |

Each entry in `deliveries` has:

| Property | Value |
| -------- | ----- |
| `projection` | The projection, as `{ name, version }`. |
| `lastDelivered` | When the last successful delivery attempt started, or `null` if no delivery has succeeded. Filby keeps only the latest success, so earlier deliveries are not listed. |
| `pending` | The notifications that have not yet been delivered, ordered by `scheduledFor`. Empty when there are none. |

Each entry in `pending` has:

| Property | Value |
| -------- | ----- |
| `status` | `PENDING` while the notification waits for an attempt, or `CLAIMED` while an instance's handlers are running. |
| `scheduledFor` | When the notification is due. After a failed attempt, this is when it will be retried. |
| `attempts` | The attempts made so far, including one in progress. |
| `lastAttempted` | When the last attempt started, or `null` before the first. |
| `exhausted` | `true` when a `PENDING` notification has reached `notifications.maxAttempts` and will not be retried. This is the rule `getNotificationStatus()` uses for its `exhausted` count, so a `CLAIMED` notification is never exhausted. |

`notifications` holds the figures that `filby.getNotificationStatus()` returns, with the meanings given under [Notification status](#notification-status). They are split by where they come from:

| Property | Value |
| -------- | ----- |
| `counts` | `{ pending, claimed, overdue, exhausted }`. The counts are read from the database and cover every hook together, so they are the same whichever instance answers. |
| `instance` | `{ started, poller, lastSuccessfulPollAt, failuresSinceLastSuccess, lastError }`. These describe polling on the instance that answered the request, which holds them in memory. |

`poller`, `lastSuccessfulPollAt` and `lastError` are `null` where `getNotificationStatus()` leaves them undefined. `lastSuccessfulPollAt` and the `at` of `lastError` are ISO 8601 strings in UTC, like the other times. `lastError` is the error from the instance's most recent failed poll. A poll fails when Filby cannot read or record notifications in the database, so `lastError` is never an error that a handler threw.

`counts.pending` counts the notifications whose `status` is `PENDING`, including the overdue and exhausted ones. A hook's `pending` list also holds its `CLAIMED` notifications, which `counts.claimed` counts.

`/status` does not decide whether the application is healthy. It responds with `200` whatever the figures are, and leaves the judgement to the caller. [Health checks](#health-checks) describes a route that makes that judgement.

### Command line

Use Filby's command line tool to check migration files without a database, to apply migrations, and to export projections for distribution as npm modules.

`validate` and `preview` accept one or more directories, and use `migrations` if you omit them. Neither command validates SQL migration files. `migrate` applies migrations as described in [Applying migrations separately](#applying-migrations-separately). `export` writes the bundles described in [Distributing projections as modules](#distributing-projections-as-modules).

#### Validate migrations

Use `validate` to check migration files before applying them:

```bash
npx filby validate migrations
```

The command checks every file and reports any problems to stderr. It exits with code 0 if all checks pass, or 1 if any fail, making it suitable for CI.

#### Preview SQL

Use `preview` to inspect the SQL your migrations will produce:

```bash
npx filby preview migrations
```

It performs the same checks as `validate`, then writes the SQL to stdout:

- Directories are processed in the order supplied.
- Within each directory, migrations are written in level order.
- Each migration is preceded by a `-- <file>` comment.
- SQL migration files are copied verbatim.

Use the output to inspect a change before applying it or to review a SQL diff.

If any migration fails validation, the command reports the errors to stderr, writes no SQL and exits with code 1.

#### Apply migrations

Use `migrate` to apply outstanding migrations to a database without starting your application:

```bash
npx filby migrate --config filby.json
```

| Option | Value |
| ------ | ----- |
| `--config` | A JSON file holding a Filby [configuration](#configuration). |

The option is required. The command applies Filby's migrations and then yours, as `filby.init()` does, and exits with code 0. It does not start notifications. If the option is missing, the configuration cannot be read or a migration fails, the command reports the problem to stderr and exits with code 1.

#### Export a projection

Use `export` to apply your migrations and write one projection's [bundle](#projection-bundle):

```bash
npx filby export --config filby.json --projection 'Parks@1' --out parks-v1.json
```

| Option | Value |
| ------ | ----- |
| `--config` | A JSON file holding a Filby [configuration](#configuration). |
| `--projection` | The projection, as `<name>@<version>`. |
| `--out` | The bundle file to write. Missing directories are created. |

All three options are required. The command applies any outstanding migrations to the configured database, as `filby.init()` does, so use a database it is allowed to change, such as a service container in CI. It does not start notifications. The bundle always holds `DATE` and `TIMESTAMP WITHOUT TIME ZONE` values as the strings described under [Configuration](#configuration), even when the configuration sets `localDateTypes` to `'pg'`, so its contents depend only on the data and not on where it was exported. [`filby.export(projection)`](#reading-data) returns the same bundle in process, and holds these values as strings whatever `localDateTypes` is set to.

A projection declared with `dependencies` is exported in the same way, using the rows its SQL function returns. Filby cannot describe those rows, so the bundle's schema describes each row as an object without listing its properties, and their dates remain strings in the module.

If an option is missing, the configuration cannot be read or the projection does not exist, the command reports the problem to stderr and exits with code 1.

### Projection bundle

A bundle is a JSON file holding one projection's change log and the documents at every change set. [filby-pack](https://github.com/acuminous/filby-pack) reads it to build an npm module. Other tools can read it too, for example to build a package for another language.

Bundles have their own format version, independent of Filby's version. This section describes format 1. Its JSON Schema is published at https://acuminous.github.io/filby/lib/export/bundle-schema.json.

| Key | Contents |
| --- | -------- |
| `format` | The bundle format version, `1`. |
| `filby` | The version of Filby that wrote the bundle. |
| `name` | The projection's name. |
| `version` | The projection's version. |
| `description` | The projection's description, or `null`. |
| `schema` | The JSON Schema of one document, as given in the [OpenAPI document](#openapi-document). |
| `changeSets` | The change log, as returned by `getChangeLog`. |
| `documents` | An object keyed by change set id. Each value is the array of every document at that change set, as `GET /projections/<name>/v<n>` returns them with no parameters. |

Values are represented as described under [JSON types](#json-types). Timestamps with a time zone are ISO 8601 strings, and the schema marks them with `"format": "date-time"` so that a reader can convert them back into dates. The schema marks a `DATE` with `"format": "date"` and gives a `TIMESTAMP WITHOUT TIME ZONE` no format. Neither identifies an instant, so a reader should keep them as strings, or convert them into a calendar date or local date and time type rather than a JavaScript `Date`.

### Database objects

Filby creates and manages:

- Internal tables prefixed `fby_`, holding definitions, change history and notification state.
- A data table and aggregate function for each entity version.
- A query function for each projection declared with a `root`. A custom SQL projection's function is written by its author.

Entity tables are named `<entity>_v<n>`, and projection functions are named `get_<projection>_v<n>`.

The migration runner uses `migrations` and `migrations_lock` for its bookkeeping. Manage Filby's definitions and data through migrations and the API.

### Migrations

Filby applies its own migrations first, followed by your YAML, JSON and SQL migrations. By default, migrations across all configured directories share one numbering sequence and run in level order. Levels must be unique across those directories; duplicates cause `filby.init()` to fail. 

### Schema and search path

Filby uses the connection's PostgreSQL search path to locate and create database objects. With the default search path, objects are created in the role's own schema if it exists, otherwise in `public`.

To use a different schema, create it and grant the Filby role `USAGE` and `CREATE` permissions. Then set the search path either on the role:

```sql
ALTER ROLE filby SET search_path = reference_data;
```

or in Filby's connection configuration:

```js
const filby = new Filby({
  database: {
    user: 'filby',
    options: '-c search_path=reference_data',
  },
});
```

The configuration applies to every connection Filby opens, including those used for migrations.

Qualify references to types and functions in other schemas, such as `public`. Other connections, including your application's own pool, must use the same search path or schema-qualified names.

## Example application

The [holiday park example](https://github.com/acuminous/filby/tree/main/examples/holiday-park) demonstrates CSV imports, scheduled changes, projections, webhook notifications and a schema that changes after it is in use, in a [Hono](https://hono.dev/) application.

### Running the example

Docker is required for the PostgreSQL container.

```bash
git clone https://github.com/acuminous/filby.git
cd filby
npm install
npm run example
```

The API is served under `/api`. Open [Swagger UI](http://localhost:3000/documentation) to try requests, or access the generated OpenAPI document at `/api/openapi.json`. The declarations and the delivery status of each hook are served under `/admin`, without the protection a real application would put in front of them. The `/health` endpoint reports notification status.

### Exploring the data

[Filby UI](https://github.com/acuminous/filby/tree/main/ui) is the best way to explore the example application's data. With the application running, start it in another terminal:

```bash
npm run example:ui
```

This builds the UI from the repository and serves it at http://localhost:4000, where the menu lists the application as Example. The settings it starts with are in [`examples/holiday-park/filby-ui.json`](https://github.com/acuminous/filby/blob/main/examples/holiday-park/filby-ui.json). Use it to browse projections, inspect their change logs and view the data at different change sets.

See the [example migrations](https://github.com/acuminous/filby/tree/main/examples/migrations) for the schema and scheduled changes, and the [CSV files](https://github.com/acuminous/filby/tree/main/examples/migrations/csv) for the data they load.

### Example queries

All requests below use `GET`, with `http://localhost:3000/api` as the base URL.

Omit `fby_change_set_id` to receive a `307` redirect to the current change set, preserving your filters. Supply an id to read a fixed version, including future data. Use the projection's change log to find the id for a particular date.

| Example | Request |
| ------- | ------- |
| Current details for Devon Cliffs | `/projections/Parks%20(Detailed)/v1?code=DC` |
| Current summary for Devon Cliffs | `/projections/Parks%20(Minimal)/v1?code=DC` |
| Catalogue change history | `/changelog?projection=Catalogue&version=1` |
| Catalogue on 1 June 2025 | `/projections/Catalogue/v1?fby_change_set_id=2&code=VIC` |
| VAT rates in August 2026 | `/projections/VAT%20Rates/v1?fby_change_set_id=7` |
| The same VAT rates as CSV | `/projections/VAT%20Rates/v1?fby_change_set_id=7&fby_format=csv` |
| Preview the 2027 catalogue and prices | `/projections/Catalogue/v1?fby_change_set_id=10&code=VIC` |
| A park after its rename | `/projections/Parks%20(Detailed)/v1?fby_change_set_id=6&code=RI` |
| A park after its deletion | `/projections/Parks%20(Minimal)/v1?fby_change_set_id=8&code=GA` |
| Parks with the opening date that was added in place | `/projections/Parks%20(Minimal)/v1?fby_change_set_id=11` |
| Parks opened since 1960 | `/projections/Parks%20(Detailed)/v1?fby_change_set_id=11&opened_since=1960-01-01` |
| A season for each year, from version 2 | `/projections/Parks%20(Detailed)/v2?fby_change_set_id=12&code=DC` |

The deletion example returns an empty array. Query an earlier change set to retrieve the park before it was removed.

The last three examples read the two migrations that change the schema, both of which take effect in 2027. [`0012.park-opening-dates.yaml`](https://github.com/acuminous/filby/blob/main/examples/migrations/0012.park-opening-dates.yaml) adds an opening date to version 1 of `Park` with `ALTER_ENTITY`. It also adds each model's berths and bedrooms, and the `opened_since` parameter, to version 1 of `Parks (Detailed)` with `ALTER_PROJECTION`. Documents carry the additions from change set 11, and the same requests at change set 10 leave them out, as described in [Adding fields](#adding-fields). [`0013.seasons-by-year.yaml`](https://github.com/acuminous/filby/blob/main/examples/migrations/0013.seasons-by-year.yaml) replaces the current and next season of `Park Season` with a season for each year. That changes the entity's key, so it declares version 2 of `Park Season`, and version 2 of `Parks (Detailed)` to serve it, as described in [New versions](#new-versions). Version 1 of each is still served, with the seasons it always had.
