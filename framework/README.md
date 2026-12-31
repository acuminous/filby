[![NPM version](https://img.shields.io/npm/v/@filby/framework.svg?style=flat-square)](https://www.npmjs.com/package/@filby/framework)
[![Node.js CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/node-js-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/node-js-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=framework&style=flat-square)](https://app.codecov.io/gh/acuminous/filby?flags%5B0%5D=framework)
[![Node version](https://img.shields.io/node/v/@filby/framework.svg?style=flat-square)](https://www.npmjs.com/package/@filby/framework)
[![TypeScript definitions](https://img.shields.io/npm/types/@filby/framework.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/framework/index.d.ts)
[![Licence](https://img.shields.io/npm/l/@filby/framework.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/framework/LICENSE.txt)

# Filby Framework

Use `@filby/framework` to give your applications a shared source of reference data, such as prices, tax rates and product catalogues. Schedule changes in advance, preview what’s due to go live and retrieve the values that applied on a given date. Applications can pin a snapshot by change set id to keep using the same values while new data takes effect.

Filby loads version-controlled migrations into PostgreSQL and serves versioned views of the data as JSON or CSV from your Node.js application. Hooks let you notify downstream systems when changes are loaded or take effect.

## Contents

- [Overview](#overview)
- [Installation](#installation)
- [Tutorials](#tutorials)
- [Guide](#guide)
  - [Concepts](#concepts)
  - [Entities](#entities)
  - [Enums](#enums)
  - [Loading data](#loading-data)
  - [Projections](#projections)
  - [Hooks and notifications](#hooks-and-notifications)
  - [Evolving the schema](#evolving-the-schema)
  - [Serving over HTTP](#serving-over-http)
    - [Projection API](#projection-api)
    - [Admin API](#admin-api)
    - [Framework integration](#framework-integration)
  - [Deploying](#deploying)
  - [Exporting projections](#exporting-projections)
  - [Correcting and re-issuing data](#correcting-and-re-issuing-data)
- [Reference](#reference)
- [Upgrading from 0.14.0 to 1.0.0](#upgrading-from-0140-to-100)

## Overview

<pre>
                         Change
                      Notification                             Webhook
                      ┌─────────┐   ┌──────────────────────────────────────────────────────────┐
                      │         │   │                                                          │
                      │         ▼   │                                                          ▼
┌────────┐      ┌───────────┬──────────┐ GET /api/changelog?projection=$p&version=$v      ┌──────────┐
│        │      │           │          │◀─────────────────────────────────────────────────│          │
│        │      │           │          │                                                  │          │
│   DB   │◀────▶│   Filby   │ Web App  │                                                  │  Client  │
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

Filby works a bit like source control for reference data. Whereas a Git commit groups changes to source code and has a hash, a Filby change set groups changes to reference data and has an id and an effective date. Requesting a projection by change set id returns the same snapshot each time, much like checking out a Git commit by its hash.

To use Filby:

1. Define the schema and projections in migration files. YAML is recommended. JSON and SQL are also supported.
2. Add your reference data in change sets, each with an explicit effective date.
3. Create a simple web application which uses Filby’s API to apply the migrations on startup and serves projections using Filby’s HTTP handler.
4. Other applications (clients) can request the projections in force at a particular time by fetching the projection’s change log, and requesting the projection using the correct change set id.

You can also configure Filby to notify applications when a change set is loaded or takes effect.

## Installation

Filby requires Node.js 22.15 or later and PostgreSQL 15 or later. Install the package in your application, then follow the [VAT rates tutorial](https://github.com/acuminous/filby/blob/main/tutorials/02-build-a-vat-rates-service.md) for a working setup.

```bash
npm install @filby/framework
```

## Tutorials

The quickest way to learn how to use Filby in practice is to step through the tutorials.

- [Build a VAT rates service](https://github.com/acuminous/filby/blob/main/tutorials/02-build-a-vat-rates-service.md) walks through the setup above, from an empty project to looking up the rate that applied on a specific date.
- [Explore the holiday park service](https://github.com/acuminous/filby/blob/main/tutorials/03-explore-the-holiday-park.md) shows how to use Filby UI to inspect projections, compare snapshots and check notifications.

## Guide

### Concepts

Filby relies heavily on the following key concepts:

| Concept          | Explanation |
| ---------------- | ----------- |
| **Entity**       | A type of reference data, such as a park, a VAT rate or a caravan model. An entity has a name, a version, data fields and one or more key fields that uniquely identify a record. Fields can use any PostgreSQL type, including enums declared in Filby’s DSL. Optional checks become PostgreSQL check constraints. You can add fields to an existing version. Other changes to the entity’s shape require a new version. |
| **Data frame**   | Records what happened to an entity record. A SET frame supplies the record’s values. A DELETE frame records its removal. Filby keeps earlier frames, so the sequence of frames gives you the record’s history. |
| **Change set**   | Groups data frames that take effect together on a specified date. A change set can include frames for several entities. |
| **Aggregate**    | The records of an entity as they stood at a given change set, assembled from their frames. Deleted records are omitted. Filby creates an aggregate function for each entity version, which projections use to read the data. |
| **Projection**   | A versioned view of one or more aggregates that clients can request. Most projections declare a root entity and can nest related records, select fields at each level, and specify parameters, ordering and paging. You can add fields, nests, lookups and parameters to an existing version. Other changes require a new version. You can write a projection as a SQL function when you need logic beyond what the DSL supports. In either case, Filby tracks which entities the projection depends on so it can notify clients when its data changes. |
| **Hook**         | Defines an event your application wants to respond to, such as a projection being added or dropped, or a change set being added or taking effect. |
| **Notification** | A message Filby raises when a hook’s event occurs. Filby delivers it to the handler your application registered and retries failed deliveries. |

The concepts relate like this:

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

### Entities

Declare an entity with `ADD_ENTITY`. Give it a name, a set of fields and a key. For example, a park’s code identifies the park even if its name changes. For a composite key, list all the fields that together identify one record. The version defaults to 1. You can also supply a description and named checks.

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
    park_code_len: (LENGTH(code) = 2) # canonical field name
```

Fields use PostgreSQL types, including `TEXT`, `DATE`, `NUMERIC(5,2)`, `TIMESTAMP WITH TIME ZONE` and arrays such as `TEXT[]`. A field can use the shorthand form `Code: TEXT`, or specify its type and other properties explicitly, as shown for `Name`.

Key fields are required. Other fields allow nulls unless you declare `nullable: false`. For a `SET`, Filby rejects an omitted or null required field, including an empty CSV cell, and reports the file and row. OpenAPI marks the field as required. A `DELETE` needs only the key.

node-pg returns `BIGINT` (`INT8`) and `NUMERIC` (`DECIMAL`) as strings to preserve precision. In Filby, set `json: number` alongside the field’s `type` when the values can safely be represented as JavaScript numbers, such as a VAT percentage. Use `json: string` to preserve large integers or decimal scale. In the example below, the stored VAT rate `20.00` becomes the JSON number `20`. The stored list price `24995.00` becomes the JSON string `"24995.00"`, preserving the trailing zeros.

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

The [DSL reference](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#add_entity) gives the precision and range limits for `json: number`, including arrays. The `json` setting applies to generated projections, entity data and exports, and is reflected in OpenAPI. A [custom SQL projection](#custom-sql) serves the values its function returns.

Write checks as parenthesised SQL expressions using canonical field names, such as `code`. The example requires a two-character code. Checks apply to `SET` frames.

Entity and field names can use Title Case with spaces. Filby canonicalises these names, so a field declared as `Park Code` appears as `park_code` in served documents. See [Names and dependencies](#names-and-dependencies).

To add fields to an existing entity, use `ALTER_ENTITY`. Any other change to its shape needs a new version. See [Evolving the schema](#evolving-the-schema).

### Enums

An enum defines a set of permitted values for a field. Declare it with `ADD_ENUM`, providing a `name` and a list of `values`. Declare the enum before an entity that uses it, then use its declared name as the field type.

```yaml
- operation: ADD_ENUM
  name: Customer Type
  values: # listed order is the sort order
    - Guest
    - Owner

- operation: ADD_ENTITY
  name: Park Season
  fields:
    Park Code: TEXT
    Customer Type: Customer Type # the enum declared above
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

Here, each park season is identified by the combination of `Park Code` and `Customer Type`. The customer type must be either `Guest` or `Owner`, and the values retain that spelling and case. Sorting by customer type puts `Guest` before `Owner` because that is the order in the enum declaration. To use an enum as an array type, add `[]` to its declared name, for example `Customer Type[]`.

To add values to an existing enum, use `ALTER_ENUM`. See [Evolving the schema](#evolving-the-schema).

### Loading data

Use `ADD_CHANGE_SET` to group the records that take effect together. Give the change set a description and an effective date. For each entity version, `SET` supplies the record’s values from that date and `DELETE` removes it by key. Filby calls each record written in this way a frame. The records in force at a given change set form the entity’s aggregate.

Use `Name@version` to refer to a specific version of an entity or projection. For example, `Park@1` refers to version 1 of the `Park` entity, and `Parks@1` refers to version 1 of the `Parks` projection.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0002.parks.yaml
- operation: ADD_CHANGE_SET
  description: Parks
  effective: 2024-10-01
  timezone: Europe/London # local midnight needs a date and timezone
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
        - Code: HF # a DELETE needs only the key
```

To load a file, set `source` to its path relative to the migration. Use the entity’s field names as column headings. For one action across the whole file, set `action` in the migration and omit the action column. For mixed actions, omit `action` from the migration and fill in `fby_action` on every row. Filby reserves the `fby_` prefix. Files with a `.tsv` extension use tabs as separators, regardless of the extension’s case.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0003.catalogue-2025.yaml
- operation: ADD_CHANGE_SET
  description: 2025 catalogue and price list
  effective: 2025-01-01T00:00:00Z # exact instant, so no timezone
  changes:
    - entity: Price@1
      action: SET # one action for the whole file
      source: ./csv/catalogue-2025/price.csv
    - entity: Park@1 # without an action, each row sets fby_action
      source: ./csv/catalogue-2025/park.csv
```

```csv
Model Code,Year,List Price
RIO,2025,24995.00
AVO,2025,29995.00
```

```csv
fby_action,Code,Name,Region
SET,KP,Kiln Park,Wales
SET,RP,Rockley Park,South West
DELETE,TP,,
```

For a change that takes effect at local midnight, supply a calendar date and an IANA `timezone`, as in the parks example. For an exact instant, supply a timestamp with an offset, such as `2025-01-01T00:00:00Z`. The offset determines the instant even if you also supply a time zone. To [preview a change](https://github.com/acuminous/filby/blob/main/tutorials/02-build-a-vat-rates-service.md#8-look-up-the-rates-for-a-sale), give it a future effective date and request its id.

An empty field or CSV cell becomes `NULL`. Filby passes nested YAML or JSON maps and lists to PostgreSQL as JSON. It passes other values as written, so the column type determines how PostgreSQL stores them. For example, `007` keeps its leading zeros in `TEXT` and `1.50` keeps its scale in `NUMERIC`.

PostgreSQL alters a value that has more precision than its field declares. It would store `1.505` as `1.51` in a `NUMERIC(7,2)` field, and `10:00:00.6` as `10:00:01` in a `TIME(0)` field. Filby rejects such a value, so that the value served is the one a reviewer read in the migration. Write the rounded value instead. A value that fits is accepted however it is written, so `1.5` and `1.50` both pass for a `NUMERIC(7,2)` field.

A value for a `TIMESTAMP WITH TIME ZONE` or `TIME WITH TIME ZONE` field must say which zone it is in. PostgreSQL reads `2027-07-01 13:30:00` in the time zone of the database session, so the same migration would store a different instant on a server set to `Europe/London` from one set to `UTC`. Filby rejects a value with no zone or offset. End it with `Z`, an offset such as `+01:00`, or a zone name such as `Europe/London`. `TIME WITH TIME ZONE` takes `Z` or an offset. Values that do not depend on a zone, such as `infinity`, are accepted.

Include at most one frame per key for each entity in a change set. If a value fails a cast or a check, PostgreSQL rolls back the whole migration.

### Projections

A projection defines the view of the data a consumer reads. It can select fields, combine related entities, and control filtering, sorting and paging. The simplest projection names a root entity and returns one document per record of that entity at the requested change set. By default, documents contain all of the entity’s fields and are sorted by its key.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0004.define-projections.yaml
- operation: ADD_PROJECTION
  name: Parks
  description: Parks alone, for a list or a picker
  root: Park@1
```

```json
[
  { "code": "DC", "name": "Devon Cliffs", "region": "South West" },
  { "code": "PV", "name": "Primrose Valley", "region": "Yorkshire" }
]
```

#### Filtering, sorting and paging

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
      field: Code # match defaults to equals
    name:
      field: Name
      match: prefix # values beginning with the supplied text
    region:
      field: Region
      match: in # any of the supplied values
  order:
    - field: Name # ascending by default; ties sort by key
  paging:
    page_size: 10
    page_max: 50
```

Each parameter names a field and a matching rule. The field usually belongs to the root entity, but it can also belong to a nested or looked-up entity, as described in [Filtering by nested fields](#filtering-by-nested-fields). An array field accepts only `in` and `contains`, and an empty or null array never matches.

| Match | Behaviour |
| ----- | --------- |
| equals | Matches the supplied value exactly. This is the default. |
| prefix | Matches values beginning with the supplied text. Applies only to a text field. |
| in | Matches any of the supplied values. On an array field, matches arrays that share at least one value with the supplied values. |
| contains | Matches arrays that include the supplied value. Applies only to an array field. |
| range | Matches values between optional, inclusive lower and upper bounds. |
| gt | Matches values greater than the supplied value. |
| gte | Matches values greater than or equal to the supplied value. |
| lt | Matches values less than the supplied value. |
| lte | Matches values less than or equal to the supplied value. |

Filby reserves the prefix `fby_` for its HTTP parameters and for the arguments it gives its projection functions. The migration checks names after canonicalisation, so it also rejects `FBY Page`.

`order` lists the fields to sort by. Each is ascending by default, or can use `DESC` for descending order. `nulls` can specify `FIRST` or `LAST`. Records with equal sort values are ordered by the entity’s key. When no order is declared, the key determines the entire order.

`paging.page_size` sets the default page size, and `paging.page_max` sets the maximum. Without `paging`, consumers can still request pages. There is no default page size and no maximum, so a request that does not ask for a page returns every matching record. See [Filtering and paging](#filtering-and-paging) for the corresponding HTTP parameters and response headers.

#### Lookups

A lookup embeds a single related record as an object. Use one where each record refers to at most one other, as a model refers to its manufacturer. It specifies the `entity` to look up and an `on` map from fields of that entity to fields of the current record. Here, the manufacturer’s `Code` matches the model’s `Manufacturer Code`.

```yaml
- operation: ADD_PROJECTION
  name: Models
  root: Model@1
  lookup:
    Manufacturer:
      entity: Manufacturer@1
      on:
        Code: Manufacturer Code
```

Each model contains its manufacturer, or `null` if no manufacturer matches at the requested change set. By default, the manufacturer’s join fields are omitted because their values are already present on the model.

```json
[
  {
    "code": "VER",
    "manufacturer_code": "VIC",
    "name": "Victory Vermont",
    "berths": 6,
    "manufacturer": {
      "name": "Victory"
    }
  }
]
```

The `on` map must include every key field of the looked-up entity, so that at most one record can match. The two fields in each pair must have the same type, although their lengths or precisions may differ. For example, a `VARCHAR(10)` field can join to a `VARCHAR(20)` field. An `INTEGER` field cannot join to a `BIGINT` field, and a `TEXT` field cannot join to a `VARCHAR` field. Filby rejects a projection that breaks either rule when its migration is applied.

A lookup can declare lookups and [nests](#nests) of its own. Here, each park model looks up its model, and the model looks up its manufacturer.

```yaml
- operation: ADD_PROJECTION
  name: Park Models
  root: Park Model@1
  lookup:
    Model:
      entity: Model@1
      on:
        Code: Model Code
      fields:
        - Name
      lookup:
        Manufacturer:
          entity: Manufacturer@1
          on:
            Code: Manufacturer Code
```

```json
[
  {
    "park_code": "GA",
    "model_code": "VER",
    "model": {
      "name": "Victory Vermont",
      "manufacturer": {
        "name": "Victory"
      }
    }
  }
]
```

If no model matches, `model` is `null` and Filby does not look for its manufacturer. If the model matches but its manufacturer does not, `model.manufacturer` is `null`.

#### Nests

A nest embeds related records under each parent document as a list. Use one where a record can have several related records, as a park has several seasons. It specifies:

- `entity`: the child entity and version.
- `on`: a map from fields on the child to fields on the parent. As with a lookup, the two fields in each pair must have the same type.
- `order`: an optional sort order, which defaults to the child’s key.

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  description: Parks with their seasons
  root: Park@1
  nest:
    Seasons:
      entity: Park Season@1
      on:
        Park Code: Code # the season's Park Code matches the park's Code
      order:
        - field: Customer Type
```

Each park contains its matching seasons, or an empty `seasons` list if it has none. By default, the child’s join fields are omitted because their values are already present on the parent.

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

A nest can also contain lookups. For example, parks and amenities have a many-to-many relationship. A `Park Amenity` entity links them using a park code and an amenity code. Nest the links under each park, then look up the amenity each link refers to:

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
            Code: Amenity Code # the amenity's Code matches the link's Amenity Code
```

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

#### Filtering by nested fields

To filter parks by the surface of a nearby beach, declare a parameter that follows the joins to the beach. Use the nest and lookup names from the projection, separated by dots, followed by the field name. Here `beach_surface` follows `Beach Routes` to `Beach` and tests its `Surfaces` field.

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  root: Park@1
  parameters:
    beach_surface:
      field: Beach Routes.Beach.Surfaces # nest.lookup.field
      match: contains # arrays that include the supplied value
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

`?beach_surface=Sandy` returns a park if at least one of its routes leads to a sandy beach. A matching park still includes all its routes. A park without any routes cannot match.

Each parameter is tested against one nested record at a time, so a `range` parameter matches only when a single route falls within both bounds. Different parameters are tested independently. `?beach_surface=Sandy&route_access=Step%20Free` returns the parks that have a route to a sandy beach and a step-free route, even when they are different routes.

Any match type can be used at the end of a path, including `contains` and `in` on an array field. A path can pass through any number of nests and lookups before the field. The field does not need to appear in the documents. The OpenAPI document gives the parameter the type of the field at the end of the path. The projection’s [declaration](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#projection-declarations) says which field the parameter filters and whether documents carry it.

#### Selecting fields

Use `fields` to choose which fields appear in a document and their order. It can be specified on the root, a nest or a lookup. Without `fields`, a document includes every field of its entity, except fields used to join it to its parent. With `fields`, it includes exactly the listed fields. A join field is included only if explicitly listed. Parameters and sorting can still use fields that are omitted from the output.

A nest may use `fields: []` to omit all of its own fields while retaining its nests or lookups. A lookup that declares nests or lookups may do the same. The root, and a lookup without nests or lookups, must select at least one field. Here, each park amenity link contributes only its `amenity` lookup:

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
      fields: [] # omit the link's own fields, keep its lookup
      lookup:
        Amenity:
          entity: Amenity@1
          on:
            Code: Amenity Code
          fields:
            - Code # a join field appears only if listed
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

To rename a field in the output, specify `{ field, as }`. The alias applies only to this projection. Migrations and CSV files still use the entity’s field name. To expose a field under two names, list it twice.

```yaml
- operation: ADD_PROJECTION
  name: Parks (Detailed)
  version: 2
  root: Park@1
  fields:
    - Code
    - field: Code
      as: Park Code # aliases the Code field as Park Code
    - Name
```

```json
{
  "code": "DC",
  "park_code": "DC",
  "name": "Devon Cliffs"
}
```

Parameters, `order` and `on` still use the entity’s field names, not the aliases. Each property of a document must have a different name. An alias must not repeat another property or a nest or lookup name at the same level. It must not begin with `fby_`. At the root, it must not take the name of a field that a nest or lookup joins on.

#### Names and dependencies

A nest or lookup name must not duplicate a field of its parent entity, or another nest or lookup name at the same level. Names beginning with `fby_` are reserved for Filby. A name cannot contain a dot, because dots separate the names in a parameter’s path.

Choose shorter names if a migration reports a collision due to PostgreSQL’s 63-byte identifier limit.

The root, nested and looked-up entities are all dependencies of the projection. A change set affecting any of them appears in the projection’s change log and notifies its hooks.

#### Custom SQL

For a shape the DSL cannot express, declare the projection’s `dependencies` instead of a `root`, then implement its query function in a SQL migration. Name the function `get_<projection>_v<version>` and give it a change set id parameter. Filby uses the declared dependencies to track relevant change sets, and both `filby.fetchProjections` and `getDocuments()` serve the projection by calling the function.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0007.define-price-list.yaml
# filby:skip-validation
- operation: ADD_PROJECTION
  name: Price List
  dependencies: # replaces root; you write get_price_list_v1
    - entity: Model@1
    - entity: Price@1
    - entity: VAT Rate@1
  paging:
    page_size: 50
    page_max: 500
```

This function reads models, prices and VAT rates at the same change set. The model stores its VAT code as an enum, while the VAT Rate entity uses `TEXT`. The join converts the enum to text for the comparison.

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
    ON r.code = m.vat_code::text
  ORDER BY m.manufacturer_code, m.name, p.year
$$ LANGUAGE sql STABLE;
```

`parameters`, `order`, `fields`, `nest` and `lookup` require a root entity and cannot be combined with `dependencies`. `paging` works as it does for a projection with a root, with each page counting the rows the function returns. Filby pages those rows in the order the function returns them, so pages are stable only if the function orders its rows, as `get_price_list_v1` does.

Filby cannot tell which entity field a column of the function came from, so the `json` that a field declares does not apply here. Each value is served as node-pg converts its PostgreSQL type, which makes `list_price` and `vat_rate` strings. To serve a number, cast the column in the function to a type that node-pg reads as one, such as `DOUBLE PRECISION`.

### Hooks and notifications

Use hooks to run application code when reference data changes. For example, notify other services when a new price list takes effect so they can refresh their copies.

#### Defining hooks

Declare a hook in a migration with `ADD_HOOK` and give it a name and an event.

| Event | When it fires |
| ----- | ------------- |
| ADD\_PROJECTION | A projection is added. |
| DROP\_PROJECTION | A projection is dropped. |
| ADD\_CHANGE\_SET | A change set affecting a projection is loaded. |
| COMMENCE\_CHANGE\_SET | A projection’s current change set changes. |

The example subscribes to changes taking effect for `Parks@1`. Omit `projection` to receive notifications for all projections. See [ADD_HOOK](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#add_hook) for details.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0009.define-hooks.yaml
- operation: ADD_HOOK
  name: sns/commence-change-set/parks-v1
  event: COMMENCE_CHANGE_SET
  projection: Parks@1
```

#### Handling notifications

Register a handler with the name from the migration before calling `filby.startNotifications()`. This example forwards the notification to SNS. Pass the supplied `signal` to work that can be cancelled on timeout or shutdown.

```js
filby.subscribe(
  'sns/commence-change-set/parks-v1',
  async (notification, { signal }) => {
    await publishToSns(notification, { signal });
  }
);

await filby.startNotifications();
```

#### Delivery and retries

Filby retries failed deliveries with increasing delays up to a configurable limit. Make handlers idempotent, as they can receive the same notification more than once. A newer `ADD_CHANGE_SET` notification for the same hook and projection can replace a pending retry.

Enable `notifications.listen` to pick up newly scheduled notifications sooner. See [Configuration](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#configuration) for polling, timeouts and retry limits.

#### Monitoring failures

Use `filby.getNotificationStatus()` to check polling and track overdue or exhausted notifications. The [administrative status routes](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#status) show each hook’s pending notifications and last successful delivery per projection.

Subscribe to `Filby.NOTIFICATION_ERROR` to report failures and `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` to report deliveries that run out of retries. See [Notification handlers](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#notification-handlers) for event payloads.

### Evolving the schema

Add fields to an existing version when clients can accept extra properties. Publish a new projection version if clients rely on a fixed response shape.

#### Adding fields

Use [ALTER_ENTITY](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#alter_entity) to add fields to an existing entity version. Here, `Park@1` gains an opening date.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0012.park-opened.yaml
- operation: ALTER_ENTITY
  name: Park
  version: 1
  add:
    Opened: DATE
```

The field is available from the next change set id, recorded as its `since` value. Existing park records have a null opening date until you supply one. To populate the field, load a change set with a `SET` containing the full record for each park you update.

#### Adding to projections

A projection level that includes every entity field picks up the new field automatically. For a level that lists its fields, use [ALTER_PROJECTION](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#alter_projection) to add it to the selection.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0013.parks-detailed-opened.yaml
- operation: ALTER_PROJECTION
  name: Parks (Detailed)
  version: 1
  add:
    fields:
      - Opened
```

You can also add nests, lookups and filter parameters. Fields, nests and lookups appear only in snapshots at or after the change set id recorded as `since`.

#### New versions

Use [ADD_ENTITY](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#add_entity) with a new version to remove, rename or retype a field, or change a key or check. Load data for that entity version and use [ADD_PROJECTION](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#add_projection) to expose it through a new projection version.

For an API change alone, the new projection can use the same entity version. For example, use a [field alias](#selecting-fields) to rename a property in the response. Keep the old projection version available while clients migrate.

#### Adding enum values

Use [ALTER_ENUM](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#alter_enum) to append values to an enum. Put any change set that uses a new value in a later migration file.

#### Removing unused definitions

Once clients have moved off a projection version, retire it with [DROP_PROJECTION](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#drop_projection). Its name and version stay reserved because clients may have cached its responses. Use [DROP_HOOK](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#drop_hook), [DROP_ENTITY](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#drop_entity) or [DROP_ENUM](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#drop_enum) for other unused definitions.

### Serving over HTTP

Filby’s HTTP handlers accept a standard [Request](https://developer.mozilla.org/en-US/docs/Web/API/Request) and return a standard [Response](https://developer.mozilla.org/en-US/docs/Web/API/Response). Set `basePath` to the path where you mount each handler.

<a id="mounting-the-api"></a>

#### Projection API

Use `filby.fetchProjections(request, options)` to serve projections, change logs, the change set in force and the generated OpenAPI document. The [framework examples](#framework-integration) mount the projection API at `/api`.

A client chooses a change set in one of three ways. Each suits a different need.

| Need | Request |
| ---- | ------- |
| The data in force now, or at a given time | The projection without fby\_change\_set\_id. Follow the redirect to the change set in force. Add fby\_at to choose a time other than now. |
| The change set id before reading any data | /changeset, which returns the change set in force now or at the time in its at parameter. |
| Every change set, including scheduled ones | /changelog, for example to mirror each snapshot or to list what is scheduled. |

The redirect and `/changeset` use the database’s clock and Filby’s rule for what is in force, so every client receives the same answer. Request `/changeset` without a projection when a client reads several projections that must agree with one another, such as prices and the VAT rates that apply to them. The id it returns is a consistent snapshot of every projection, so pass it to each one as `fby_change_set_id`. Keep the id to reproduce the result later.

A time in the future returns what is scheduled to be in force then, which changes if another change set is scheduled first. URL-encode projection names in the path, for example `VAT%20Rates`. See [HTTP API](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#http-api) for routes, status codes and headers.

<a id="serving-administrative-routes-over-http"></a>

#### Admin API

Use `filby.fetchAdmin(request, options)` to connect Filby UI or inspect declarations, [migration links](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#migration-links), entity records, [hook delivery status](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#status), the [migrations applied to the database](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#applied-migrations) and the [version each instance is running](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#instances). Mount it under its own path and protect it with your application’s admin access controls. It exposes the original entity records, including fields that projections may omit. See [Administrative routes](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#administrative-routes) for the response formats.

##### Reading an entity’s data

The [entity routes](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#entity-data) show the original records, their change history or what a single change set changed. Suppose the correction in [Correcting and re-issuing data](#correcting-and-re-issuing-data) became change set 9. `GET /admin/entities/Park/v1/delta?fby_change_set_id=9` shows the park name before and after the correction.

```json
[
  {
    "action": "SET",
    "record": { "code": "PV", "name": "Primrose Valley Holiday Park", "region": "Yorkshire" },
    "previous": { "code": "PV", "name": "Primrose Valley", "region": "Yorkshire" }
  }
]
```

#### Framework integration

The examples assume your application has initialised `filby`. To mount the admin API, use `filby.fetchAdmin()` with the corresponding route and `basePath` behind your application’s [admin access controls](#admin-api).

##### Hono

[Hono](https://hono.dev/) exposes the incoming `Request` as `c.req.raw`, so you can pass it to Filby and return the response directly.

```js
app.all('/api/*', (c) =>
  filby.fetchProjections(c.req.raw, { basePath: '/api' })
);

app.all('/admin/*', (c) =>
  filby.fetchAdmin(c.req.raw, { basePath: '/admin' })
);
```

##### Express

In [Express](https://expressjs.com/), use `req.originalUrl` to keep the mount path and query string. Forward the request headers so conditional requests such as `If-None-Match` reach Filby.

```js
app.use('/api', async (req, res, next) => {
  try {
    const url =
      `${req.protocol}://${req.get('host')}${req.originalUrl}`;

    const request = new Request(url, {
      method: req.method,
      headers: req.headers
    });

    const response = await filby.fetchProjections(request, {
      basePath: '/api'
    });

    res.status(response.status);

    response.headers.forEach((value, name) => {
      res.set(name, value);
    });

    const body = response.body ? Buffer.from(await response.arrayBuffer()) : undefined;
    res.end(body);
  } catch (err) {
    next(err);
  }
});
```

##### Fastify

In [Fastify](https://fastify.dev/), build a `Request` from the incoming URL, method and headers. Send Filby’s status, headers and body through Fastify’s reply.

```js
fastify.all('/api/*', async (req, reply) => {
  const url = `${req.protocol}://${req.headers.host}${req.originalUrl}`;
  const request = new Request(url, {
    method: req.method,
    headers: req.headers
  });

  const response = await filby.fetchProjections(request, { basePath: '/api' });
  const body = response.body ? Buffer.from(await response.arrayBuffer()) : undefined;

  return reply
    .code(response.status)
    .headers(Object.fromEntries(response.headers))
    .send(body);
});
```

<a id="serving-projections-over-http"></a>

#### Filtering and paging

##### Filtering

The parameter names declared in the projection become HTTP query parameter names. For the `Parks` example above:

| Query string | Result |
| ------------ | ------ |
| ?code=DC | Parks whose code is DC. |
| ?name=Dev | Parks whose name begins with Dev. |
| ?region=Scotland&amp;region=Wales | Parks in either Scotland or Wales. |

For an `in` match, repeat the parameter for each permitted value. A parameter configured with `range` uses `_from` and `_to` suffixes. For example, a numeric range parameter named `berths` accepts `?berths_from=4&berths_to=6`. Either bound can be omitted, and both bounds are inclusive. The comparison modes `gt`, `gte`, `lt` and `lte` use the parameter name directly. For example, `?berths=4` means “greater than 4” when the parameter is configured with `gt`, or “at least 4” when configured with `gte`.

##### Paging

Use `fby_page` (starting at 1) and `fby_page_size` to page the results. For example, `?fby_page=2&fby_page_size=20` requests page 2 at 20 root documents per page. Nested rows travel with their parent documents.

| Request | Without a paging declaration | With a paging declaration |
| --- | --- | --- |
| No page size | All matching documents on page 1 | Use page\_size from the declaration |
| Explicit page size | Use the requested size | Use the requested size, capped at page\_max |
| No page number | Use page 1 | Use page 1 |

A page beyond the end returns an empty array with status 200. Responses include `X-Total-Count` for the number of matching root documents and `Link` for previous and next pages where available.

#### CSV feeds

Some systems cannot call a JSON API, but can fetch a CSV file from a fixed address on a schedule. An advertising platform that reads a product feed is one example. Add `fby_format=csv` to a projection’s URL to receive its documents as CSV. `fby_format=json` returns JSON, as does a request without `fby_format`.

Only a projection without nests can be served as CSV. A nest is a list of records under each document, which a single row cannot hold. A lookup is a single record, so its fields become columns. A nest under a lookup prevents CSV as any other nest does. Declare a projection for each feed, rooted at the entity that one row represents. Leave out `paging` too. A request without paging parameters then returns every row, where a projection with `paging` would return only its first page.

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
  lookup: # its fields become columns; a nest cannot be served as CSV
    Manufacturer:
      entity: Manufacturer@1
      on:
        Code: Manufacturer Code
      fields:
        - Name
  order:
    - field: Code
  # no paging, so a request returns every row
```

Give the other system the URL without `fby_change_set_id`. Filby answers with a `307` redirect to the current change set, and the redirect keeps `fby_format`. A system that follows redirects therefore receives the data in force each time it fetches the feed.

```http
GET /api/projections/Model%20Feed/v1?fby_format=csv
```

```csv
code,name,berths,manufacturer.name
RIO,Willerby Rio,6,Willerby
VER,Victory Vermont,6,Victory
```

See [CSV responses](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#csv-responses) for the format details.

#### Caching and response headers

A projection URL pinned to a change set id serves an immutable snapshot that caches can reuse for one year. The redirect, the change log and `/changeset` use `Cache-Control: no-cache` so clients revalidate before reuse. See [Response headers](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#response-headers) for the full caching rules.

#### Error handling

Expected errors return a JSON body with an `error` field. Unexpected errors, such as a lost database connection, are thrown for the host application to handle. See [Error responses](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#error-responses) for status codes and response headers.

#### OpenAPI documentation

Filby generates `/openapi.json` from your projection definitions, so you do not need to maintain a separate API schema. For each projection, the document describes its path, declared filters, paging parameters and response structure. For a projection with a root entity, the response structure includes its selected fields, nests and lookups. You can use OpenAPI tooling to generate clients, validate requests and provide interactive documentation.

Set `options.info` to customise the document’s title, version and description. The example application uses the generated document to serve Swagger UI. See [OpenAPI document](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#openapi-document) for details of the generated contents.

### Deploying

Multiple Filby instances can safely share a database. If several instances start together, one applies the pending migrations while the others wait. Instances can deliver different notifications in parallel, with one instance handling each delivery attempt.

By default, `filby.init()` applies pending migrations at startup. To apply them explicitly, run [`npx filby migrate --config filby.json`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#apply-migrations). Then call `filby.init({ migrate: false })` at startup to check that the migrations have been applied.

Each instance records the version it is running when `filby.init()` completes, and removes the record when `filby.stop()` completes. The admin API’s [`/instances` route](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#instances) lists the running instances with their versions. During a rolling deployment it shows which instances have moved to the new build, and the lowest version listed is one that every running instance has reached. An instance that ends without calling `filby.stop()` stays in the list for a few minutes, until another instance removes its record. Subscribe to [`Filby.STALE_INSTANCE_REAPED`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#ƒ-subscribe) to report each record removed this way.

The version defaults to the `version` in the `package.json` of the directory the application starts in. Set [`version`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#configuration) in the configuration when that file belongs to something else, as it can in a monorepo, or when a bundled build has no `package.json`. Bump the version and tag the commit in one step when you release, so that each recorded version leads back to the commit it was built from. `npm version` does both. This command raises `1.3.0` to `1.4.0` in `package.json`, commits the change and tags the commit `v1.4.0`.

```bash
npm version minor
```

Every instance that serves HTTP requests needs a read-write connection to the primary database, even if it never applies migrations. A route that reads a projection or an entity locks its row in `fby_projection` or `fby_entity` for the length of the request, so a migration cannot drop it part-way through. The lock requires the `UPDATE` privilege on those two tables and cannot be taken on a read replica. Methods such as `getDocuments()` and `getAggregates()` take no lock, so they work with `SELECT` alone and on a replica. An instance that cannot write to the database still starts, but `/instances` does not list it.

### Exporting projections

Export a projection as a [JSON bundle](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#projection-bundle) containing its name, version and document schema. The `changeSets` array holds the change log, including scheduled changes. The `documents` object maps each change set id to its documents.

In application code, [`filby.export(projection)`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#ƒ-export) returns the bundle as an object. From the command line, [`filby export`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#export-a-projection) reads your Filby configuration, applies pending migrations and writes the bundle to a file.

```bash
npx filby export --config filby.json --projection 'Parks@1' --out parks-v1.json
```

A fresh database built from the same migrations can assign different change set ids if the original database was created before Filby 1.0.0. If the ids need to match, compare the bundle’s `changeSets` with the original database’s change log.

### Correcting and re-issuing data

To correct records from their original effective date, add a change set with that date and the corrected records. When change sets share an effective date, the higher id takes precedence.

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

If a correction or backfill affects later change sets, Filby re-issues them with new ids and the same effective dates. The change log shows the new ids, and `reissuedFrom` identifies each original. Clients can still retrieve the original snapshots by id. Re-issued change sets trigger [hooks](#hooks-and-notifications) as new change sets do. Keep related backfills in one migration file so Filby re-issues each affected change set once.

Deleting a change set in SQL also deletes its data frames and can make cached snapshots stale. If the change set has been re-issued, delete the original and its re-issues in the same statement.

## Reference

The [framework reference](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md) describes each part of Filby in full.

- [Configuration](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#configuration)
- [DSL](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#dsl)
- [JavaScript API](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#javascript-api)
- [HTTP API](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#http-api)
- [OpenAPI document](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#openapi-document)
- [Administrative routes](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#administrative-routes)
- [Command line](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#command-line)
- [Projection bundle](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#projection-bundle)
- [Database objects](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#database-objects)
- [Migrations](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#migrations)
- [Schema and search path](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#schema-and-search-path)

## Upgrading from 0.14.0 to 1.0.0

Follow the [upgrade tutorial](https://github.com/acuminous/filby/blob/main/tutorials/01-upgrade-from-0.14.md) to prepare an existing database, adapt SQL and application code, and verify both an upgraded database and a clean installation.
