[![NPM version](https://img.shields.io/npm/v/@filby/framework.svg?style=flat-square)](https://www.npmjs.com/package/@filby/framework)
[![Node.js CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/node-js-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/node-js-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=framework&style=flat-square)](https://codecov.io/gh/acuminous/filby)
[![Node version](https://img.shields.io/node/v/@filby/framework.svg?style=flat-square)](https://www.npmjs.com/package/@filby/framework)
[![Licence](https://img.shields.io/npm/l/@filby/framework.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/framework/LICENSE.txt)

# Filby Framework

Use `@filby/framework` to build a Node.js service for reference data that changes over time. You describe the data in migration files. Filby loads it into PostgreSQL. Clients can request the values in force today, retrieve an earlier snapshot or preview a scheduled change.

## Contents

- [Overview](#overview)
- [Tutorials](#tutorials)
- [Guide](#guide)
  - [Concepts](#concepts)
  - [Entities](#entities)
  - [Enums](#enums)
  - [Loading data](#loading-data)
  - [Projections](#projections)
  - [Hooks and notifications](#hooks-and-notifications)
  - [Correcting and re-issuing data](#correcting-and-re-issuing-data)
  - [Evolving the schema](#evolving-the-schema)
  - [Serving over HTTP](#serving-over-http)
  - [Serving administrative routes over HTTP](#serving-administrative-routes-over-http)
  - [Deploying](#deploying)
  - [Shipping a projection with an application](#shipping-a-projection-with-an-application)
- [Reference](#reference)
  - [Configuration](#configuration)
  - [DSL](#dsl)
  - [API](#api)
  - [HTTP](#http)
  - [OpenAPI document](#openapi-document)
  - [Administrative routes](#administrative-routes)
  - [Command line](#command-line)
  - [Projection bundle](#projection-bundle)
  - [Database objects](#database-objects)
  - [Migrations](#migrations-1)
  - [Schema and search path](#schema-and-search-path)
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
3. Create a simple web application which uses Filby's API to apply the migrations on startup and serves projections using Filby's HTTP handler.
4. Other applications (clients) can request the projections in force at a particular time by fetching the projection’s change log, and requesting the projection using the correct change set id.

You can also configure Filby to notify applications when a change set is loaded or takes effect.

## Tutorials

The quickest way to learn how to use Filby in practice is to step through the tutorials.

- [Build a VAT rates service](https://github.com/acuminous/filby/blob/main/tutorials/01-build-a-vat-rates-service.md) walks through the setup above, from an empty project to looking up the rate that applied on a specific date.
- [Explore the holiday park service](https://github.com/acuminous/filby/blob/main/tutorials/02-explore-the-holiday-park.md) shows how to use Filby UI to inspect projections, compare snapshots and check notifications.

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
| **Notification** | A message Filby raises when a hook’s event occurs. Filby delivers it to the handler your application registered and retries failed deliveries. This lets downstream applications keep their copies o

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

For `BIGINT`, `INT8`, `NUMERIC` and `DECIMAL`, choose how clients receive the value. A JSON number works well for a percentage such as 20. Use a string when every digit or trailing zero matters, as it might for a price or an identifier. Set `json` alongside the field’s `type`.

```yaml
- operation: ADD_ENTITY
  name: VAT Rate
  fields:
    Code: TEXT
    Rate:
      type: NUMERIC(5,2)
      json: number # 20.00 is served as 20
  key:
    - Code

- operation: ADD_ENTITY
  name: Price
  fields:
    Model Code: TEXT
    Year: INTEGER
    List Price:
      type: NUMERIC(10,2)
      json: string # 24995.00 is served as "24995.00"
  key:
    - Model Code
    - Year
```

A rate stored as `20.00` is served as `20`, and a list price stored as `24995.00` is served as `"24995.00"`. Use `json: string` to preserve scale or large integers. The [DSL reference](#add_entity) gives the precision and range limits for `json: number`, including arrays. This choice applies to projections, entity data and exports, and is reflected in OpenAPI. A [custom SQL projection](#custom-sql) serves the values its function returns.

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

Here, each park season is identified by the combination of `Park Code` and `Customer Type`. The customer type must be either `Guest` or `Owner`. Enum values retain their spelling and case, and their listed order determines their sort order. Values outside the declared list are rejected. An enum can also be used as an array type by adding `[]` to its declared name, for example `Customer Type[]`.

To add values to an existing enum, use `ALTER_ENUM`. See [Evolving the schema](#evolving-the-schema).

### Loading data

Use `ADD_CHANGE_SET` to group the records that take effect together. Give the change set a description and an effective date. For each entity version, `SET` supplies the record’s values from that date and `DELETE` removes it by key. Filby calls each record written in this way a frame. The records in force at a given change set form the entity’s aggregate.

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

```
Model Code,Year,List Price
RIO,2025,24995.00
AVO,2025,29995.00
```

```
fby_action,Code,Name,Region
SET,KP,Kiln Park,Wales
SET,RP,Rockley Park,South West
DELETE,TP,,
```

For a change that takes effect at local midnight, supply a calendar date and an IANA `timezone`, as in the parks example. For an exact instant, supply a timestamp with an offset, such as `2025-01-01T00:00:00Z`. The offset determines the instant even if you also supply a time zone. To [preview a change](https://github.com/acuminous/filby/blob/main/tutorials/01-build-a-vat-rates-service.md#8-look-up-the-rates-for-a-sale), give it a future effective date and request its id.

An empty field or CSV cell becomes `NULL`. Filby passes nested YAML or JSON maps and lists to PostgreSQL as JSON. It passes other values as written, so the column type determines how PostgreSQL stores them. For example, `007` keeps its leading zeros in `TEXT` and `1.50` keeps its scale in `NUMERIC`.

Include at most one frame per key for each entity in a change set. If a value fails a cast or a check, PostgreSQL rolls back the whole migration.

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

Filby reserves the parameter names `change_set_id`, `page_offset` and `page_size` for its projection functions, and the prefix `fby_` for its HTTP parameters. The migration checks names after canonicalisation, so it also rejects `Page Size` and `FBY Page`.

`order` lists the fields to sort by. Each is ascending by default, or can use `DESC` for descending order. `nulls` can specify `FIRST` or `LAST`. Records with equal sort values are ordered by the entity's key. When no order is declared, the key determines the entire order.

`paging.page_size` sets the default page size, and `paging.page_max` sets the maximum. Without `paging`, consumers can still request pages. There is no default page size and no maximum, so a request that does not ask for a page returns every matching record. See [Serving projections over HTTP](#serving-projections-over-http) for the corresponding query parameters and response headers.

##### Lookups

A lookup embeds a single related record as an object. Use one where each record refers to at most one other, as a model refers to its manufacturer. It specifies the `entity` to look up and an `on` map from fields of that entity to fields of the current record. Here, the manufacturer's `Code` matches the model's `Manufacturer Code`.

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

Each model contains its manufacturer, or `null` if no manufacturer matches at the requested change set. By default, the manufacturer's join fields are omitted because their values are already present on the model.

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

The `on` map must include every key field of the looked-up entity, so that at most one record can match. The two fields in each pair must have the same type, although their lengths or precisions may differ. For example, a `VARCHAR(10)` field can join to a `VARCHAR(20)` field. An `INTEGER` field cannot join to a `BIGINT` field, and a `TEXT` field cannot join to a `VARCHAR` field. Filby rejects a projection that breaks either rule when its migration is applied. A lookup cannot contain nests or lookups of its own.

##### Nests

A nest embeds related records under each parent document as a list. Use one where a record can have several related records, as a park has several seasons. It specifies:

- `entity`: the child entity and version.
- `on`: a map from fields on the child to fields on the parent. As with a lookup, the two fields in each pair must have the same type.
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
        Park Code: Code # the season's Park Code matches the park's Code
      order:
        - field: Customer Type
```

Each park contains its matching seasons, or an empty `seasons` list if it has none. By default, the child's join fields are omitted because their values are already present on the parent.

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

##### Filtering by nested fields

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

Any match type can be used at the end of a path, including `contains` and `in` on an array field. A lookup cannot contain nests or lookups, so it can only be the last name before the field. The field does not need to appear in the documents. The OpenAPI document gives the parameter the type of the field at the end of the path. The projection's [declaration](#projection-declarations) says which field the parameter filters and whether documents carry it.

##### Selecting fields

Use `fields` to choose which fields appear in a document and their order. It can be specified on the root, a nest or a lookup. Without `fields`, a document includes every field of its entity, except fields used to join it to its parent. With `fields`, it includes exactly the listed fields. A join field is included only if explicitly listed. Parameters and sorting can still use fields that are omitted from the output.

A nest may use `fields: []` to omit all of its own fields while retaining its nests or lookups. The root and a lookup must select at least one field. Here, each park amenity link contributes only its `amenity` lookup:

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

Parameters, `order` and `on` still use the entity's field names, not the aliases. Each property of a document must have a different name. An alias must not repeat another property or a nest or lookup name at the same level. It must not begin with `fby_`. At the root, it must not take the name of a field that a nest or lookup joins on.

##### Names and dependencies

A nest or lookup name must not duplicate a field of its parent entity, or another nest or lookup name at the same level. Names beginning with `fby_` are reserved for Filby. A name cannot contain a dot, because dots separate the names in a parameter's path.

PostgreSQL limits object names to 63 bytes. Filby’s generated names include prefixes, version numbers and, for some constraints, key fields. For example, `Park@1` produces the table `park_v1`, the constraint `uniq_park_v1_fby_change_set_id_code` and the function `get_park_v1_aggregate`. The projection `Parks@1` produces `get_parks_v1`. An enum uses its canonical name. If truncation makes two names identical, even across versions, the migration fails and identifies both definitions.

The root, nested and looked-up entities are all dependencies of the projection. A change set affecting any of them appears in the projection's change log and notifies its hooks.

##### Custom SQL

For a shape the DSL cannot express, declare the projection's `dependencies` instead of a `root`, then implement its query function in a SQL migration. Name the function `get_<projection>_v<version>` and give it a change set id parameter. Filby uses the declared dependencies to track relevant change sets, and both `filby.fetchProjections` and `getDocuments()` serve the projection by calling the function.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0007.define-price-list.yaml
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

### Hooks and notifications

Use hooks to run application code when projections are added or removed, new data is loaded, or a different change set becomes current.

#### Defining hooks

Declare a hook with `ADD_HOOK`, giving it a name and one of these events:

| Event | When it fires |
| ----- | ------------- |
| ADD\_PROJECTION | A projection is added. |
| DROP\_PROJECTION | A projection is dropped. |
| ADD\_CHANGE\_SET | A change set affecting a projection is added, regardless of its effective date. |
| COMMENCE\_CHANGE\_SET | A projection's current change set changes. |

For `ADD_CHANGE_SET` and `COMMENCE_CHANGE_SET`, set `projection` to restrict the hook to one projection, or omit it to receive notifications for every projection. `ADD_PROJECTION` and `DROP_PROJECTION` hooks always cover all projections.

A `COMMENCE_CHANGE_SET` hook also fires for change sets that were loaded before the hook, or before the projection it covers. When either is added, Filby schedules a notification for each live change set with a future effective date. Change sets that are already in effect are not notified.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0009.define-hooks.yaml
- operation: ADD_HOOK
  name: sns/commence-change-set/parks-v1 # the name handlers subscribe to
  event: COMMENCE_CHANGE_SET
  projection: Parks@1

- operation: ADD_HOOK
  name: data-lake/add-change-set/*
  event: ADD_CHANGE_SET # without a projection, fires for every projection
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

After `notifications.initialDelay`, Filby polls at `notifications.interval` and processes notifications in due-time order. In a cluster, the database lets one instance claim each delivery attempt.

Filby counts the attempt when it claims the notification and records the outcome when the handlers finish. If a newer change set arrives for the same projection during an `ADD_CHANGE_SET` delivery, Filby delivers the newer notification next. It skips the retry if the older delivery fails. Each change set taking effect has its own `COMMENCE_CHANGE_SET` notification, so two instances can deliver different commencements for the same hook and projection concurrently.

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
| Filby.NOTIFICATION\_ERROR | After a failed delivery attempt is recorded, or when polling or a database connection fails. |
| Filby.HOOK\_MAX\_ATTEMPTS\_EXHAUSTED | After the final permitted delivery attempt fails. |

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

Use the application’s `/health` route to decide what a load balancer should consider healthy. Administrative tools can read the underlying figures from Filby’s [`/status` route](#delivery-status), regardless of where the application exposes its health check. The two routes can have different access controls.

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

`subscribers` and `maxAttempts` describe the instance that answered the request. Zero subscribers means that instance has no handler for the hook. During a rolling deployment, another instance may have one. The database supplies the delivery history, so every instance sees the same attempts.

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

You can load a price list for January and then discover that a correction was due in December. Clients who have already fetched the January list by id must still be able to reproduce it. Filby gives the corrected January snapshot a new id. This is called re-issuing a change set.

At the end of a migration file, Filby re-issues each affected, non-superseded change set with a later effective date. The new change set keeps the original description, effective date and frames. Its `reissuedFrom` field identifies the original. When Filby builds the aggregate, it includes frames up to both the requested id and the requested effective date. That lets the new id include the December correction while the old id still returns the original January data.

`getChangeLog` and `getCurrentChangeSet` use the re-issued change set. Clients can still read the original with `getChangeSet` and `getAggregates`. Filby schedules `ADD_CHANGE_SET` and `COMMENCE_CHANGE_SET` notifications for a re-issue as it would for a new change set.

Put a backfill in one migration file, so that each later change set is re-issued once however many change sets the backfill contains. Spread over several files, the later change sets are re-issued once for each file.

To correct a value from its original effective date, add a change set with that date and the corrected records. When two change sets have the same date, the higher id takes precedence. Clients following the current change set see the correction when it applies. A client using the original id can still read the original data. Only change sets with later effective dates need re-issuing. The same rule applies when a migration contains both a correction and a backfill.

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0010.correct-parks.yaml
- operation: ADD_CHANGE_SET
  description: Parks (corrected)
  effective: 2024-10-01 # same date as the original, so the higher id wins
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

Use `ALTER_ENTITY` to [add fields](#adding-fields) to an existing entity version, and `ALTER_PROJECTION` to [add fields, nests, lookups or parameters](#adding-to-projections) to a projection. Clients that ignore additional properties can continue to use that version. Publish a [new entity version](#new-versions) to remove, rename or retype a field, or change a key or check.

#### Adding fields

Use `ALTER_ENTITY` to add fields to an existing entity version. Suppose `Park` version 1 already holds data and needs an opening date:

```yaml
# yaml-language-server: $schema=https://acuminous.github.io/filby/lib/schema.json
# migrations/0012.park-opened.yaml
- operation: ALTER_ENTITY
  name: Park
  version: 1
  add:
    Opened: DATE # nullable; existing records are not backfilled
```

`add` takes fields in the same forms as the `fields` of `ADD_ENTITY`, and appends them after the existing fields in the order listed. Nothing else about the entity can change.

Suppose the next change set id is 12 when you add `Opened`. A park at id 11 has no `opened` property. At id 12 it has `"opened": null` until a change set supplies an opening date. Filby records 12 as the field’s `since` value. This applies to `getDocuments`, `getAggregates`, `filby.export` and the HTTP routes. Existing responses retain their `ETag` and `Last-Modified` headers. Databases built from the same migrations assign the same ids.

`since` includes the change set it names. The `since` parameter of the change log works the other way, returning only the change sets after the one it names.

Each level of a projection, whether the root, a nest or a lookup, is judged separately:

| The level declares fields | Result |
| --------------------------- | ------ |
| No | The level carries the added field from since onwards. A nest still leaves out the fields it joins on. |
| Yes | The level is unchanged. To show the field, add it with ALTER\_PROJECTION, as described in [Adding to projections](#adding-to-projections), or publish a new projection version that lists it. |

Neither case needs a new projection or hook version, and the alteration raises no notifications, because the documents at existing change set ids do not change. The field first appears in the next change set, which notifies hooks as usual. A custom SQL projection is not changed, so its function must select the field itself.

An added field is nullable, and Filby does not fill existing records with a default value, because that would change data outside a change set. `nullable: false` is accepted only while the entity has no data, because existing frames have no value for the field. An added field must not have the canonical name of an existing field, or of a nest or lookup of a projection level that carries every field of the entity.

To populate the field, write a `SET` with the whole record. A value applies until the next frame for that key. If an old frame predates the alteration, its value for the new field is null.

To backfill the field throughout a record’s history, copy each historical row into a new change set with the original effective date and the added value. At each date the newer id takes precedence. These backfills can follow `ALTER_ENTITY` in the same migration because their ids are at least `since`. See [Correcting and re-issuing data](#correcting-and-re-issuing-data) for what happens to later change sets.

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
      Amenities: # without an entity, refers to the existing nest
        lookup:
          Amenity:
            fields:
              - Category
    parameters:
      opened_since:
        field: Opened
        match: gte # greater than or equal to the supplied value
```

`add` lists only the additions:

| In add | Effect |
| -------- | ------ |
| fields | Appended to the root's fields, in the same forms as in ADD\_PROJECTION, including { field, as }. Refused when the root does not declare fields, because it already carries every field. |
| nest and lookup | A name without entity refers to an existing nest or lookup at that level. An existing nest takes fields, nest and lookup, and an existing lookup takes fields. Its fields are refused when it does not declare fields. A name with entity adds a new nest or lookup after the existing ones, with the same keys and rules as in ADD\_PROJECTION. |
| parameters | Appended after the existing parameters, with the same rules as in ADD\_PROJECTION. |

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

To make any other change to an entity's structure, create a new version alongside the existing one. Publish a new projection version to expose it, so existing clients can continue using the old version until they are ready to move. To rename a field without a new entity version, publish a new projection version that carries the field under an alias. See [Selecting fields](#selecting-fields).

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
  root: Park@2 # references always name the version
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
    - Staff # usable only from a later migration file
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

- operation: DROP_PROJECTION # its name and version cannot be reused
  name: Parks
  version: 1

- operation: DROP_ENTITY # fails while a projection or change set uses it
  name: Park
  version: 1

- operation: DROP_ENUM # fails while a field uses it
  name: Customer Type
```

### Serving over HTTP

Use `filby.fetchProjections(request, options)` to serve projections, change logs and API documentation over HTTP. It accepts a standard [Request](https://developer.mozilla.org/en-US/docs/Web/API/Request) and returns a standard [Response](https://developer.mozilla.org/en-US/docs/Web/API/Response), with no dependency on a particular web framework.

#### Mounting the API

Mount the handler at a path such as `/api` and pass that path as `options.basePath`. See the [HTTP reference](#http) for routes, status codes and headers. URL-encode projection names such as `VAT%20Rates`. To follow the current data, allow the redirect to the active change set. To reproduce a previous result, include the change set id explicitly.

#### Filtering and paging

[Filtering](#filtering) shows how to pass the projection's parameters in the query string. [Paging](#paging) covers the built-in paging parameters and their defaults.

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
| null | An empty cell. A lookup that finds no record leaves all of its cells empty. |
| An array or an object, such as an enum array or a JSONB object | JSON text, such as \["Sandy","Shingle"\]. |
| Anything else | The value as it appears in a JSON document. A TIMESTAMP WITH TIME ZONE is therefore ISO 8601 in UTC, such as 2026-07-01T10:00:00.000Z. A field declared with json: number is written as the number, so a stored 20.00 is written as 20. |

A cell that contains a comma, a double quote or a line break is quoted as [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) requires. Filby does not otherwise escape a cell, so a system that reads the feed receives the value that is stored. A text value that begins with `=`, `+`, `-` or `@` is therefore written unchanged, and a spreadsheet may read it as a formula.

Every line ends with a carriage return and a line feed. The response has `Content-Type: text/csv; charset=utf-8`, and otherwise the same headers as the JSON response. Filters, `fby_page` and `fby_page_size` work as they do for JSON.

A request for CSV from a projection with nests receives a `400`, and so does a `fby_format` other than `json` or `csv`. Errors are JSON whichever format was requested.

A [custom SQL](#custom-sql) projection can also be served as CSV, which suits a feed that needs a query the DSL cannot express. Filby does not know the function's columns in advance, so it takes them from the first row. A response with no rows therefore has an empty body, with no header row.

#### Caching and response headers

Data requested at a specific change set id never changes. Projection responses include:

| Header | Purpose |
| ------ | ------- |
| Cache-Control: max-age=31536000, immutable | Allows the response to remain fresh in a cache for one year without revalidation. |
| ETag | Identifies the response using the change set's entity tag, in double quotes. |
| Last-Modified | Provides the modification date from the change set. |
| X-Total-Count | Gives the total number of matching root records. |
| Link | Links to the next and previous pages, where available. |

A change log gains an entry whenever a change set is added, so change log responses include `Cache-Control: no-cache`. A browser or CDN may store the change log, but must check with Filby before using it again. A non-empty change log also includes `ETag` and `Last-Modified` headers based on its latest entry.

Clients and caches can revalidate a response that has an `ETag` by sending its value in an `If-None-Match` request header. If the tag still matches, Filby replies `304 Not Modified` with no body, so the client keeps using its stored copy. Otherwise Filby sends the full response with its new `ETag`.

Redirects, the projection list, the OpenAPI document and errors use `Cache-Control: no-cache` and have no `ETag`, so Filby sends a fresh response on each request. This matters particularly for the current-data URL. As soon as a price change takes effect, the next request must redirect to the new change set.

#### Error handling

Expected errors return a JSON body in the form:

```json
{ "error": "..." }
```

See [HTTP](#http) for the status codes and response headers. Unexpected errors, such as a lost database connection, are thrown. Handle these in your host application to log the failure and return an appropriate `500` response.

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

Filby generates `/openapi.json` from your projection definitions, so you do not need to maintain a separate API schema. For each projection, the document describes its path, declared filters, paging parameters and response structure. For a projection with a root entity, the response structure includes its selected fields, nests and lookups. You can use OpenAPI tooling to generate clients, validate requests and provide interactive documentation.

Set `options.info` to customise the document's title, version and description. The example application uses the generated document to serve Swagger UI. See [OpenAPI document](#openapi-document) for details of the generated contents.

### Serving administrative routes over HTTP

Use `filby.fetchAdmin(request, options)` to inspect the model and the data behind a projection. Its routes expose entity, enum, projection and hook declarations, the migration behind each change set, [entity records](#reading-an-entitys-data) and [hook delivery status](#delivery-status). Configure a [migration directory URL](#configuration) to link a change set to its file in source control.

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

Protect this handler with the same access controls as your other administrative routes. It exposes every entity record, including fields omitted from public projections, as well as SQL checks, enum values and hook delivery history. See [Administrative routes](#administrative-routes) for the response formats.

#### Reading an entity's data

Use the entity routes to inspect the records a migration actually wrote. A projection may omit or rename fields. These routes show the original fields and let you trace a change to a particular record. All three sit under the entity’s path, such as `/admin/entities/Park/v1`.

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

Each key field of the entity is a query parameter that narrows all three routes to the records with that value. `GET /admin/entities/Park/v1/change-sets?code=PV` lists only the change sets that set or deleted Primrose Valley, which is the history of that one park. The aggregate and the delta are paged, and `fby_format=csv` returns the aggregate as CSV.

These routes are for checking data. Clients read projections, and the routes cannot stand in for one:

- They do not redirect to the current change set, so every request for records needs a change set id.
- They filter on key fields only.
- Their responses must be revalidated on every request.
- Nothing tells a client when an entity changes, because an entity has no change log and no hooks.

To give clients an entity's records, declare a projection with the entity as its `root`. See [Entity data](#entity-data) for the parameters and the full response shapes.

### Deploying

If the API must stay available during restarts, run two or more application instances. Each calls `init()` to apply pending migrations before it starts serving requests.

In a rolling deployment, the first new instance applies the migrations. The running instances continue serving requests and pick up the new data and definitions once the migrations complete. Filby reads those definitions from the database on each request. Hook handlers run in application code, so replace every instance when you deploy a new handler.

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

### Shipping a projection with an application

If a projection is small enough to ship with an application, you can export it as a JSON file. The file contains the change log and the documents at each change set, including scheduled changes. An application can use the effective dates to choose a change set, then read its documents from the file.

Run [`filby export`](#export-a-projection) to apply your migrations and write the [bundle](#projection-bundle). To export from a running service, [`filby.export(projection)`](#reading-data) returns the same bundle as an object.

Change set ids follow the order of the migrations. Rolling back a failed migration also rolls back its id allocation. A fresh database built from the same migrations as a database created with 1.0 therefore produces matching ids.

A database created before 1.0.0 may not use the same ids as a fresh database built from its migrations. Earlier versions lost an id each time a migration that added a change set failed, so every later change set has a higher id than a new database would give it. The ids can also differ if the upgrade from 0.14.0 re-issued change sets that were out of order. The upgrade gives the re-issued change sets ids after all the existing ones, whereas a new database re-issues each one when the change set that puts it out of order is added. To check a database, compare the change set ids in the `changeSets` of an exported [bundle](#projection-bundle) with the database's change log.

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

## Reference

### Configuration

| Key | Type | Default | Notes |
| --- | ---- | ------- | ----- |
| database | object | | Passed through to node-pg's Pool, so any PoolConfig key works, and node-pg reads PGHOST, PGPORT, PGUSER, PGPASSWORD and PGDATABASE from the environment for anything not given. A types entry is wrapped so Filby can add its own parsers |
| localDateTypes | 'string' or 'pg' | 'string' | How DATE, TIMESTAMP WITHOUT TIME ZONE and their arrays are returned, as described below |
| migrations | list of paths or { path, url } | \['migrations'\] | Each path is relative to the working directory. url is the web address of the directory, as described below |
| notifications.interval | duration | 1m | How often Filby polls for notifications |
| notifications.initialDelay | duration | 10s | The delay before the first poll after startNotifications |
| notifications.maxAttempts | integer | 10 | Attempts before a notification is exhausted. Must be at least 1 |
| notifications.maxRescheduleDelay | duration | 1h | The longest delay before a retry |
| notifications.handlerTimeout | duration | 30s | How long a handler may run before its signal is aborted and the attempt fails |
| notifications.listen | boolean | false | Whether to hold a connection that listens for scheduled notifications and polls at once |

Write durations in [parse-duration](https://www.npmjs.com/package/parse-duration) syntax, such as `30s`, `5m` or `1h`. Set `initialDelay` to zero to poll as soon as notifications start, or `maxRescheduleDelay` to zero to retry at the next poll. Both `interval` and `handlerTimeout` must be positive. All four settings reject negative or unparseable values.

The `Filby` constructor checks the configuration schema first, including unknown keys, `localDateTypes` and migration URLs. It reports all schema errors together, one per line. Once the schema passes, it checks all durations together.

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

For each migration directory, supply a path or `{ path, url }`. Set `url` to the directory’s HTTP or HTTPS address in source control. The [administrative routes](#projection-change-sets) append the URL-encoded file name so [Filby UI](https://github.com/acuminous/filby/tree/main/ui) can link directly to the migration. Each instance builds the link from its own configuration. Include the deployed commit in the URL to open the exact file used by that build.

```js
const filby = new Filby({
  database: { user: 'filby', database: 'filby', password: 'filby' },
  migrations: [
    { path: 'migrations', url: `https://github.com/acme/refdata/blob/${process.env.COMMIT}/migrations` },
  ],
});
```

By default, Filby returns `DATE` and `TIMESTAMP WITHOUT TIME ZONE` as strings, for example `2026-07-01` and `2026-07-01T10:00:00`. This preserves the calendar date or local time regardless of the process time zone. Arrays contain the same strings. Special values such as `infinity` and dates with a `BC` suffix retain their PostgreSQL spelling. Filby expects PostgreSQL’s default ISO `DateStyle`.

This applies to every query, including custom SQL and `withTransaction`. For a value that identifies an instant, use `TIMESTAMP WITH TIME ZONE`. Filby returns it as a JavaScript `Date`.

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
| name | string | yes | Canonicalised for the type name and fby\_enum |
| values | list of strings, at least one | yes | Kept as written, in order |
| description | string | no | Accepted but not stored |

The enum must not already exist.

#### ALTER_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| add | list of strings, at least one | yes | Appended after the existing values, in order |
| description | string | no | Accepted but not stored |

Each added value records `since`, the id the next change set will take. See [Adding enum values](#adding-enum-values).

The enum must exist, and must not already have the value. A change set that uses an added value must be in a later migration file.

#### DROP_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| description | string | no | Accepted but not stored |

The enum must exist, and no column may still use the type.

#### ADD_ENTITY

| Key | Type | Required | Default | Notes |
| --- | ---- | -------- | ------- | ----- |
| name | string | yes | | |
| version | integer | no | 1 | |
| description | string | no | | Stored in fby\_entity |
| fields | map of name to type, or to { type, nullable, json }; or list of { name, type, nullable, json }; at least one | yes | | nullable defaults to true; key fields are never nullable; each other field declared nullable: false becomes a check constraint named not\_null\_&lt;field&gt;, applied to SET frames only; json is string or number |
| key | list of field names, at least one | one of key, identified\_by | | |
| identified\_by | list of field names, at least one | one of key, identified\_by | | Equivalent to key |
| checks | map of name to expression, at least one | no | | Each becomes a check constraint named chk\_&lt;name&gt;, applied to SET frames only |

The key fields must be fields of the entity, no field name may begin with `fby_`, each field type must be a valid PostgreSQL type, and the entity version must not already exist. Field names are compared after canonicalisation. Two fields must not share a canonical name, so an entity cannot declare both `Type` and `type`. The `fby_` rule also applies to canonical names, so `FBY Action` is reserved as well as `fby_action`.

Declare `json` for `BIGINT`, `INT8`, `NUMERIC` and `DECIMAL`, including arrays of those types. This rule applies regardless of case or precision. Other field types omit `json`.

For `json: number`, `NUMERIC` and `DECIMAL` require a declared precision of at most 15. For `BIGINT` and `INT8`, the `json_number_<field>` check constrains each value or array element to the range -9007199254740991 to 9007199254740991, including in `DELETE` frames. See [Entities](#entities) for examples.

#### ALTER_ENTITY

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| add | fields in the same forms as the fields of ADD\_ENTITY, at least one | yes | Appended after the existing fields, in order; nullable defaults to true |
| description | string | no | Accepted but not stored |

Adds a column to the entity's table for each field and recreates the entity's aggregate function. The generated function of each projection whose root is the entity and does not declare `fields` is recreated too. Each added field records `since`, the id the next change set will take. See [Adding fields](#adding-fields).

The entity must exist. The field names, types and `json` follow the rules of `ADD_ENTITY`, and the names must not share a canonical name with an existing field. A field declared `nullable: false` becomes a check constraint named `not_null_<field>`, and is accepted only while the entity has no data frames. A field must not share its canonical name with a nest or lookup of a projection level that carries every field of the entity.

#### DROP_ENTITY

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| description | string | no | Accepted but not stored |

Drops the metadata, the table and the aggregate function. The entity must exist, no projection may depend on it, and no change set may hold frames for it.

#### ADD_PROJECTION

| Key | Type | Required | Default | Notes |
| --- | ---- | -------- | ------- | ----- |
| name | string | yes | | Kept as written |
| version | integer | no | 1 | |
| description | string | no | | Served by GET /projections and the OpenAPI document |
| root | Entity@n | one of root, dependencies | | Must name the version with @n |
| dependencies | list of { entity, version }, at least one | one of root, dependencies | | For a projection whose function you write |
| fields | list of field names or { field, as }, at least one | no | every field | Root only |
| parameters | map of name to { field, match }, at least one | no | | Root only; match defaults to equals |
| order | list of { field, direction, nulls }, at least one | no | the key | Root only; direction ASC or DESC, default ASC; nulls FIRST or LAST |
| paging | { page\_size, page\_max }, both integers of at least 1 | no | | Both required |
| nest | map of name to nest | no | | Root only |
| lookup | map of name to lookup | no | | Root only |

A parameter’s `field` names a root field or a path such as `Beach Routes.Beach.Surfaces`. Follow nests from the root, optionally through a final lookup, then name the field to test. Supported matches are `equals`, `prefix`, `in`, `contains`, `range`, `gt`, `gte`, `lt` and `lte`. Array fields accept only `in` and `contains`. `contains` requires an array. `prefix` requires a text field such as `TEXT` or `VARCHAR` and excludes enums.

Filby reserves the canonical parameter names `change_set_id`, `page_offset`, `page_size` and the prefix `fby_`. A range parameter also cannot be named `fby` because its bounds would use that prefix.

A nest has these keys. A lookup has `entity`, `on` and `fields` only, and its `fields` must name at least one field.

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| entity | Entity@n | yes | Must name the version with @n |
| on | map of child field to parent field, at least one | yes | Each pair must have the same type. A lookup's on must cover the whole key of its entity |
| fields | list of field names or { field, as } | no | May be empty on a nest |
| order | list of { field, direction, nulls }, at least one | no | The child's key is appended |
| nest | map of name to nest | no | To any depth |
| lookup | map of name to lookup | no | |

Choose exactly one of `root` and `dependencies`. Use the root-only options above for a generated projection. A projection name and version can be used only once, even after the projection is dropped.

- Reference existing entities and fields in `parameters`, `order`, `fields` and `on`. Join fields must have matching types, ignoring length and precision. A lookup must join on its entity’s entire key.
- Set `page_size` no higher than `page_max`.
- Give each nest or lookup a unique name at its level. Avoid names that match a parent field, contain a dot or start with `fby_`. Filby rejects them.
- Use `{ field, as }` to give an output property an alias. Property names must be unique among fields, nests and lookups at their level and must not start with `fby_`. At the root, an alias must also differ from the name of any field used to join a nest or lookup.

#### ALTER_PROJECTION

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| add | map with at least one of fields, nest, lookup and parameters | yes | |
| description | string | no | Accepted but not stored |

`fields` and `parameters` take the same forms as in `ADD_PROJECTION`. Under `nest` and `lookup`, an entry with `entity` adds a nest or lookup with the keys of `ADD_PROJECTION`. An entry without `entity` names an existing nest, which takes `fields`, `nest` and `lookup`, or an existing lookup, which takes `fields` only. Its `fields` must name at least one field.

Records the additions after the existing ones and recreates the projection's generated function. Each added field, nest and lookup records `since`, the id the next change set will take. A new nest or lookup adds its entity to the projection's dependencies. See [Adding to projections](#adding-to-projections).

The projection must exist, must not have been dropped and must have a root. `fields` can be added only to a level that declares `fields`. A nest or lookup without `entity` must exist, and one with `entity` must not. An added property, nest or lookup must not repeat a property or a nest or lookup name at its level, and an added parameter must not share its canonical name with an existing one. Otherwise the rules of `ADD_PROJECTION` apply.

#### DROP_PROJECTION

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| description | string | no | Accepted but not stored |

Deletes the projection's definition, the hooks that name it, its notifications and its generated function, and schedules `DROP_PROJECTION` notifications. Filby keeps the projection's name, version and description, and `ADD_PROJECTION` rejects that name and version from then on. The projection must exist and must not already have been dropped.

#### ADD_HOOK

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | Unique; kept as written; the name to subscribe to |
| event | ADD\_PROJECTION, DROP\_PROJECTION, ADD\_CHANGE\_SET or COMMENCE\_CHANGE\_SET | yes | |
| projection | Projection@n, or a name with version | no | Only with ADD\_CHANGE\_SET or COMMENCE\_CHANGE\_SET; otherwise the hook is general |
| version | integer | with a projection that has no @n | |
| description | string | no | Stored in fby\_hook |

The hook must not already exist, and a projection it names must exist.

#### DROP_HOOK

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| description | string | no | Accepted but not stored |

Deletes the hook and its notifications. The hook must exist.

#### ADD_CHANGE_SET

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| description | string | yes | |
| effective | date (2024-10-01) or date-time with offset (2024-10-01T00:00:00Z) | yes | A date needs timezone |
| timezone | string | with a date | An IANA name such as Europe/London |
| changes | list of frames, at least one | one of changes, frames | |
| frames | list of frames, at least one | one of changes, frames | Equivalent to changes |

Each frame has these keys.

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| entity | Entity@n, or a name with version | yes | |
| version | integer | with an entity that has no @n | |
| action | SET or DELETE, in any case | without source, or with a source that has no fby\_action column | |
| data | list of objects, at least one | one of data, source | Keys are field names; a map or list value is stored as JSON |
| source | path | one of data, source | A CSV file relative to the migration file, with a header row of field names. A .tsv extension, in any case, means tab-separated |

A change set must specify either `changes` or `frames`, not both, and a calendar effective date needs a `timezone`. Each CSV file must parse. A frame's action is given either on the frame or in an `fby_action` column with every cell filled, but not both. Every entity and field the change set names must exist, and it may hold only one frame per key for each entity. When Postgres rejects a row, the error names the file and the row, as `/0/changes/1/data/2` for inline data or `./csv/parks/park.csv:18` for a CSV row numbered as a spreadsheet shows it, with the header as row 1 and blank rows counted, and keeps Postgres's SQLSTATE.

#### Equivalent forms

The forms in each row mean the same thing, all of them are permanent, and they can be mixed freely.

| Form | Equivalent form |
| ---- | --------------- |
| fields, or add in ALTER\_ENTITY, as a map of name to type, or to type, nullable and json | The same key as a list of name, type and optionally nullable and json |
| key | identified\_by |
| changes | frames |
| action: SET | action: POST |
| entity: Park@1 in a frame or a dependency | entity: Park with version: 1 |
| projection: Parks@1 in a hook | projection: Parks with version: 1 |

### API

The framework is an ES module. CommonJS applications can load it with `require('@filby/framework')`. A TypeScript project that compiles to CommonJS needs `module` set to `commonjs`, or to `nodenext` with TypeScript 5.8 or later.

Methods that read the database return promises and run in their own transactions.

#### Lifecycle

| Method | Behaviour |
| ------ | --------- |
| new Filby(config) | Validates the configuration and creates the connection pool. See [Configuration](#configuration). |
| filby.init(options?) | Connects to the database and applies Filby's migrations, followed by your application's migrations. Pass { migrate: false } to check that the migrations have been applied without applying them. |
| filby.startNotifications() | Starts notification polling and, if notifications.listen is enabled, database listening. Does nothing if polling has already started. |
| filby.stopNotifications() | Signals active handlers to stop, stops listening and polling, and waits for the current delivery attempt to be recorded. |
| filby.stop() | Stops notifications and closes the connection pool. |

During `init()`, Filby holds the advisory lock identified by `Filby.MIGRATION_LOCK_KEY`. This pauses notification delivery across all instances. Handlers that are already running are not waited for, but their results are recorded only after the migrations have been applied. `init()` rejects if a migration fails or the checksum of one of Filby's own migrations has changed.

`init({ migrate: false })` does not take the lock and does not apply migrations. It rejects with an error naming the first outstanding migration if any of Filby's migrations, or any migration in your configured directories, has not been applied. Migrations recorded in the database without a matching file are ignored. See [Applying migrations separately](#applying-migrations-separately).

#### Notification handlers

| Method | Behaviour |
| ------ | --------- |
| filby.subscribe(name, handler) | Registers a handler for a named hook or a notification monitoring event. |
| filby.unsubscribe(name, handler?) | Removes the specified handler. Omit handler to remove every handler registered for that name. |
| filby.unsubscribeAll(name?) | Removes all handlers from all hooks and events. Given a name, removes only the handlers registered for that name, as unsubscribe(name) does. |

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

The monitoring events are `Filby.NOTIFICATION_ERROR` and `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED`. See [Hooks and notifications](#hooks-and-notifications) for delivery, cancellation and retry behaviour.

#### Notification status

Call `filby.getNotificationStatus()` to inspect polling activity and notification counts.

| Field | Meaning |
| ----- | ------- |
| started | Whether notification polling has started. |
| poller | idle between polls, running during a poll, briefly stopped during shutdown, or undefined when polling is not active. |
| lastSuccessfulPollAt | When the last successful poll completed. |
| failuresSinceLastSuccess | The number of failed polls since the last successful one. |
| lastError | The most recent recorded error, as { at, message }. |
| pending | Notifications that have not yet been delivered. |
| claimed | Notifications that have been claimed by the poller but not yet completed. |
| overdue | Undelivered notifications whose scheduled time has passed and that will still be retried. |
| exhausted | Notifications that have reached maxAttempts and will not be retried. |

The polling history fields `lastSuccessfulPollAt`, `failuresSinceLastSuccess` and `lastError` are held in memory. They survive `stopNotifications()` but reset when the application restarts. A successful poll resets the failure count to zero but retains `lastError`.

The overdue and exhausted counts do not overlap. Once a notification has reached `maxAttempts` it is counted as exhausted and not as overdue, even after its scheduled time has passed. A notification whose handlers are running is counted as claimed, and not as pending, overdue or exhausted. The method rejects if the counts cannot be read from the database.

#### Projections and change sets

| Method | Behaviour |
| ------ | --------- |
| filby.getProjections() | Returns the live projections as { id, name, version, key }, ordered by name then version. Dropped projections are left out. |
| filby.getProjection(name, version) | Returns the matching projection, or undefined if it does not exist. |
| filby.getChangeLog(projection, { since }) | Returns change sets affecting the projection, in ascending id order. Superseded change sets are omitted. Only ids greater than since are returned; since defaults to 0. |
| filby.getCurrentChangeSet(projection) | Returns the live change set with the latest effective date that is not after the database's current time, or undefined if none exists. |
| filby.getChangeSet(id) | Returns a change set by id, including a superseded one, or undefined if it does not exist. |

Pass the projection object returned by `getProjection()` or `getProjections()` to methods that accept a `projection`.

##### Reading the change log

Each entry returned by `getChangeLog()` contains:

| Field | Meaning |
| ----- | ------- |
| id | The change set id. |
| effective | When the change set takes effect. |
| description | The change set's description. |
| lastModified | When the change set was last modified. |
| entityTag | The change set's entity tag. |
| reissuedFrom | The original change set id, when this is a re-issued change set. |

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
| filby.getAggregates(changeSetId, entityName, entityVersion) | Returns the entity's aggregate rows at the specified change set. Fields added by ALTER\_ENTITY are left out at ids below their since. Rejects if the entity version or change set does not exist. |
| filby.getDocuments(projection, changeSetId, { parameters, pageOffset, pageSize }) | Returns { documents, total } for the projection at the specified change set. |
| filby.export(projection) | Returns the projection's [bundle](#projection-bundle), the object that [filby export](#export-a-projection) writes to a file. DATE and TIMESTAMP WITHOUT TIME ZONE values are always strings, whatever localDateTypes is set to. Rejects if the projection has been dropped. |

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

Use `filby.fetchProjections(request, options)` to serve projection discovery, change logs, documents and the generated OpenAPI document. See [Serving over HTTP](#serving-over-http) for routes, options and framework integration, and [HTTP](#http) for status codes and response headers.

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

`filby.fetchProjections(request, { basePath, info })` handles `GET` and `HEAD` requests on the routes below. Paths are relative to `basePath`. See [Serving over HTTP](#serving-over-http) for framework integration and usage examples.

<a id="routes-1"></a>

#### Routes

| Route | Successful response |
| ----- | ------------------- |
| /projections | 200 with the projection list. |
| /changelog?projection=&lt;name&gt;&amp;version=&lt;n&gt; | 200 with the projection's change log. |
| /projections/&lt;name&gt;/v&lt;n&gt; | 307 redirect to the current change set. |
| /projections/&lt;name&gt;/v&lt;n&gt;?fby\_change\_set\_id=&lt;id&gt; | 200 with the projection's documents. |
| /openapi.json | 200 with the generated OpenAPI document. |

A `HEAD` request on any route receives the same status and headers as a `GET`, including `304` and error responses, but no body.

URL-encode projection names in paths. A name that cannot be URL-decoded produces a `400` response.

#### Change logs

`GET /changelog` accepts:

| Parameter | Required | Validation |
| --------- | -------- | ---------- |
| projection | Yes | Must identify an existing projection together with version. |
| version | Yes | Must be an integer. |
| since | No | Must be an integer when supplied. |

Missing required parameters or invalid integers produce a `400` response. An unknown projection produces a `404`, and a dropped projection produces a `410`.

#### Projection data

Without `fby_change_set_id`, Filby redirects to the projection's current change set. The response is `307`, with the destination in `Location`. All other query parameters are preserved. An unknown projection, or one with no current change set, produces a `404`. A dropped projection produces a `410`.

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

For a projection declared with `dependencies`, Filby calls `get_<name>_v<n>(changeSetId)` and returns its rows without reshaping them. These projections accept only `fby_change_set_id`, `fby_page`, `fby_page_size` and `fby_format`. Their pages count rows and follow the rules in [Paging](#paging). If the projection's SQL function does not exist, Filby returns a `500`.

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
| Content-Type | Every response with a body, and HEAD responses to the same requests | text/csv; charset=utf-8 on a projection served as CSV. application/json on every other response, including errors. |
| ETag | Projection responses, non-empty change logs and their 304 responses | The change set's entity tag, or the latest change log entry's entity tag, in double quotes, for example "6a8f467b146c4695a674". |
| Last-Modified | Projection responses, non-empty change logs and their 304 responses | The corresponding change set's lastModified, formatted as an RFC 1123 date. |
| Cache-Control | Every response | max-age=31536000, immutable on projection responses and their 304 responses. no-cache on every other response: redirects, change logs and their 304 responses, the projection list, the OpenAPI document and errors. |
| X-Total-Count | Projection responses | The total number of matching records, regardless of the requested page. |
| Link | Paged projection responses | Links to the next and previous pages, where available. |
| Location | Redirect responses | The path and query with fby\_change\_set\_id set to the current change set. |
| Allow | 405 responses | GET, HEAD |

A projection's `ETag` identifies the change set rather than being calculated from the response body. It is shared across pages, filter combinations and formats at that change set; the request URL distinguishes those responses.

HTTP requires an entity tag to be a quoted string, so the `ETag` header wraps the tag in double quotes. The `entityTag` field returned by `getChangeLog()`, `getChangeSet()` and the change log route is the same tag without the quotes, so remove the quotes from the header before comparing the two.

A `GET` or `HEAD` request for a projection or change log may send an `If-None-Match` header to revalidate a stored response. When any tag in the header matches the response's `ETag`, or the header is `*`, Filby replies `304 Not Modified` with no body. The `304` carries the `ETag`, `Last-Modified` and `Cache-Control` headers the full response would have sent, but not `Content-Type`, `X-Total-Count` or `Link`. Filby compares tags weakly, so `W/"6a8f467b146c4695a674"` matches `"6a8f467b146c4695a674"`. Responses without an `ETag`, such as redirects, empty change logs and errors, ignore `If-None-Match`.

Pagination links use `<url>; rel="next"` and `<url>; rel="prev"`, preserving all other query parameters.

### OpenAPI document

`GET /openapi.json` generates an [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0) description of the projection API, including routes, filters, paging, response schemas and headers. To inspect how a filter matches or which fields join a nest to its parent, read the [projection declaration](#projection-declarations) through [`filby.fetchAdmin`](#serving-administrative-routes-over-http).

Every projection's path lists `fby_page` and `fby_page_size` as optional integers of at least 1. Where the projection declares `paging`, `fby_page_size` also has its `page_size` as the `default` and its `page_max` as the `maximum`.

Every projection's path also lists `fby_format`. Its `enum` holds the formats the projection can be served in, which are `json` and `csv`, or `json` alone for a projection with nests. The `200` response has a `text/csv` entry beside `application/json` only where `csv` is in the `enum`.

#### Configuration

- `options.info` sets the document's `title`, `version` and optional `description`. It defaults to `{ title: 'Filby', version: '1.0.0' }`.
- A non-empty `options.basePath` is included as the document's server URL.

#### Response schemas

For projections with a root entity, Filby generates response schemas from the selected fields, nests and lookups. The schemas include enum values and field nullability. Non-nullable fields are required, nests are arrays, and lookups are objects that may be `null`.

Filby uses the `x-filby-since` extension to identify the first change set whose documents include an added property. Earlier documents omit that property, so OpenAPI marks it optional. This applies to fields added by [`ALTER_ENTITY`](#adding-fields) at levels that include every field, and to fields, nests and lookups added by [`ALTER_PROJECTION`](#adding-to-projections).

Original declarations omit the extension. Parameters also omit it because they can filter documents at every change set. When compiling these schemas with Ajv in strict mode, register the extension with `ajv.addKeyword('x-filby-since')`.

For custom SQL projections declared with `dependencies`, the schema describes each response record as an object without listing its properties, because Filby cannot infer the function's output structure.

#### JSON types

Schemas describe the values returned over HTTP, which may differ from their PostgreSQL types:

| PostgreSQL type | JSON representation |
| --------------- | ------------------- |
| BIGINT, INT8 | Strings for a field that declares json: string, and integers for a field that declares json: number. |
| NUMERIC, DECIMAL | Strings for a field that declares json: string, and numbers for a field that declares json: number. |
| DATE | Strings with the date format, such as 2026-07-01. |
| TIMESTAMP WITHOUT TIME ZONE | Strings with no format, such as 2026-07-01T10:00:00, because the date-time format requires an offset. |
| TIMESTAMP WITH TIME ZONE | Strings with the date-time format. |
| JSON, JSONB and unrecognised types | Unconstrained values. |

Array fields use the corresponding element schema. Nullable fields also allow `null`.

The `DATE` and `TIMESTAMP WITHOUT TIME ZONE` schemas describe the strings Filby returns by default, even when `localDateTypes` is `'pg'`. A value such as `infinity` is served as written, so it does not match the `date` format.

### Administrative routes

`filby.fetchAdmin(request, { basePath, info })` handles `GET` and `HEAD` requests on the routes below. Paths are relative to `basePath`. `info` sets the title, version and description of the OpenAPI document, with the same default as the [OpenAPI document](#openapi-document) that `fetchProjections` serves.

| Route | Successful response |
| ----- | ------------------- |
| /projections | 200 with the projections that have not been dropped, ordered by name then version. Each is { name, version, description, root }, where root is the root entity as { name, version }, or null for a custom SQL projection. |
| /projections/&lt;name&gt;/v&lt;n&gt; | 200 with the projection's declaration. |
| /projections/&lt;name&gt;/v&lt;n&gt;/change-sets | 200 with the projection's change sets, each with the migration file that added it. |
| /entities | 200 with the entities, ordered by name then version. Each is { name, version, description }. |
| /entities/&lt;name&gt;/v&lt;n&gt; | 200 with the entity's declaration. |
| /entities/&lt;name&gt;/v&lt;n&gt;/change-sets | 200 with the change sets that hold a frame for the entity, each with the number of records it set and deleted. |
| /entities/&lt;name&gt;/v&lt;n&gt;/aggregate?fby\_change\_set\_id=&lt;id&gt; | 200 with the entity's records as they stand at the change set. |
| /entities/&lt;name&gt;/v&lt;n&gt;/delta?fby\_change\_set\_id=&lt;id&gt; | 200 with what the change set changed in the entity. |
| /enums | 200 with every enum, ordered by name. |
| /enums/&lt;name&gt; | 200 with the enum's declaration. &lt;name&gt; is the enum's canonical name, such as customer\_type. |
| /hooks | 200 with every hook declaration, ordered by name. |
| /hooks/&lt;name&gt; | 200 with the hook's declaration. |
| /hooks/&lt;name&gt;/status | 200 with the delivery status of the hook. |
| /status | 200 with the delivery status of every hook and the notification figures for all hooks together, as { hooks, notifications }. |
| /openapi.json | 200 with an OpenAPI 3.1 document describing these routes and their response schemas. |

Declaration, change set, aggregate, delta and OpenAPI responses use `Cache-Control: no-cache` so clients revalidate them before reuse. Delivery status can change on each attempt. Both `/status` and `/hooks/<name>/status` use `Cache-Control: no-store` on success.

An unknown projection produces a `404`. A dropped projection produces a `410`, because dropping a projection removes its declaration. `HEAD` requests, `405` responses, names that cannot be URL-decoded and errors behave as they do for [`fetchProjections`](#error-responses). An error therefore carries `Cache-Control: no-cache` on every route, including the status routes.

#### Projection declarations

A projection declaration mirrors its `ADD_PROJECTION` operation and any `ALTER_PROJECTION` operations. Entity and projection names appear as declared, such as `Park Season`. Field, nest, lookup and parameter names appear in their canonical form, such as `customer_type`, because documents, query strings and SQL use that form.

| Property | Value |
| -------- | ----- |
| name, version | The projection's name and version. |
| description | The declared description, or null. |
| root | The root entity as { name, version }, or null for a custom SQL projection. |
| dependencies | Every entity the projection reads, as { name, version }, ordered by name then version. For a projection with a root, this is the root and every nested or looked-up entity. For a custom SQL projection, it is the declared dependencies. |
| fields | null when the projection does not declare fields. Otherwise the selection in declared order, followed by any entries that ALTER\_PROJECTION added, with each entry as { field, as, since }. as is the property name in documents, and equals field when the field has no alias. A field selected twice appears twice. since is the first change set id whose documents carry an entry that ALTER\_PROJECTION added, as described in [Adding to projections](#adding-to-projections), and null for an entry declared by ADD\_PROJECTION. |
| order | The declared order, with each entry as { field, direction, nulls }. direction is ASC or DESC, and nulls is FIRST, LAST or null when the order does not specify it. |
| parameters | The declared parameters, followed by any that ALTER\_PROJECTION added, with each entry as { name, field, match, property, since }. |
| paging | { pageSize, pageMax }, or null when the projection does not declare paging. |
| nests | The nests in declared order, followed by the lookups in declared order, and then any that ALTER\_PROJECTION added. |

A custom SQL projection has a `null` root and `fields`, and empty `order`, `parameters` and `nests`. Its `dependencies` and `paging` are the only structure it declares.

A parameter’s `field` identifies the source field, for example `seasons.customer_type`. Its `property` gives the corresponding path in the output as an array of names, including aliases. If the document omits the field but includes the matching key through a lookup, `property` points to that key. Otherwise an omitted field has `property: null`.

A `range` appears once in the declaration even though it takes two query parameters. A parameter added by `ALTER_PROJECTION` records the alteration’s `since` id and can filter documents at every id. An original parameter has `since: null`.

Each entry in `nests` describes a nest or lookup:

| Property | Value |
| -------- | ----- |
| name | The nest or lookup name, which is also its property name in documents. |
| lookup | true for a lookup and false for a nest. |
| entity | The entity it reads, as { name, version }. |
| on | The join, with each pair as { field, parentField }. field belongs to this entity and parentField to its parent. |
| fields | As for the projection. When it is null, documents omit the join fields, as described in [Selecting fields](#selecting-fields). |
| order | As for the projection. Always empty for a lookup. |
| nests | The nests and lookups beneath it. Always empty for a lookup. |
| since | The first change set id whose documents carry a nest or lookup that ALTER\_PROJECTION added, and null for one declared by ADD\_PROJECTION. The fields, nests and lookups inside an added nest or lookup arrive with it, so their own since is null. |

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
| id, effective, description, lastModified, entityTag | As described under [Reading the change log](#reading-the-change-log). Times are ISO 8601 strings in UTC. |
| reissuedFrom | The original change set id. Only a re-issued change set has this property. |
| migration | The migration file that added the change set, as { name, url }, or null when Filby does not know it. |

`name` is the name of the YAML or JSON file whose `ADD_CHANGE_SET` operation added the change set, without its directory. A re-issued change set keeps the file name of the change set it re-issues, because that file still holds its data.

To build `url`, Filby matches the stored file name against the directories scanned by `init()`, then appends the URL-encoded file name to the directory’s [configured address](#configuration). Each request uses the current instance’s configuration, including for change sets loaded years earlier. The following cases return `url: null`.

- The file's directory is configured as a path alone.
- None of the configured directories held the file when `init()` ran. This includes a file that another instance applied after this one started.
- More than one configured directory holds a file of that name. Filby cannot tell which of them added the change set, so it gives no address rather than one that may be wrong.

`migration` is `null` for a change set that a SQL migration inserts itself, and for every change set that was in the database before it was upgraded from 0.14.0. Only this route and the [entity change sets](#entity-change-sets) route return `migration`. `/changelog` and `getChangeLog()` leave it out, because the change log is public and a file name is an internal detail.

#### Entity declarations

An entity declaration describes its `ADD_ENTITY` operation and any `ALTER_ENTITY` operations, with the entity and projection names as declared and the field names in canonical form. `GET /entities/Park%20Season/v1`, for the entity in [Enums](#enums), with the `Parks (Detailed)` projection from [Nests](#nests) declared, returns:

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
| name, version | The entity's name and version. |
| description | The declared description, or null. |
| fields | The fields in declared order, followed by any fields that ALTER\_ENTITY added, with each entry as { name, type, json, key, nullable, since }. type is the PostgreSQL type as written, such as NUMERIC(5,2). For an enum, it is the enum's canonical name, such as customer\_type, followed by \[\] for an array. json is string or number for a field that declares how it is served, as described in [ADD_ENTITY](#add_entity), and null for a field of any other type. key is true for the fields in key, and nullable is false for key fields and for fields declared nullable: false. since is the first change set id whose documents carry a field that ALTER\_ENTITY added, as described in [Adding fields](#adding-fields), and null for a field declared by ADD\_ENTITY. |
| checks | The declared checks, ordered by name, with each entry as { name, expression }. expression is the SQL as written in the migration. Fields declared nullable: false are described by nullable, not by a check. |
| projections | The projections that read the entity and have not been dropped, as { name, version }, ordered by name then version. A projection listed here prevents [DROP\_ENTITY](#drop_entity). |

An unknown entity produces a `404`. A dropped entity also produces a `404`, because `DROP_ENTITY` removes its declaration and its name and version can be declared again.

#### Entity data

Three routes beneath an entity's declaration serve its records. They are for checking data, as described in [Reading an entity's data](#reading-an-entitys-data). `fetchProjections` does not serve them, and its OpenAPI document does not list them.

| Route | Query parameters |
| ----- | ---------------- |
| /entities/&lt;name&gt;/v&lt;n&gt;/change-sets | The entity's key fields. |
| /entities/&lt;name&gt;/v&lt;n&gt;/aggregate | fby\_change\_set\_id, which is required, the entity's key fields, fby\_page, fby\_page\_size and fby\_format. |
| /entities/&lt;name&gt;/v&lt;n&gt;/delta | The same as aggregate, without fby\_format. |

Each key field of the entity is a query parameter under its canonical name, such as `park_code`. A route keeps only the records whose key field equals the value. The value is compared as the field's PostgreSQL type, so `2025-03-01T01:00:00+01:00` matches a `TIMESTAMP WITH TIME ZONE` of midnight UTC on that day. An entity with several key fields accepts any of them, and a record must match every one that is given.

The following produce a `400` response:

- A parameter that is neither a key field of the entity nor one the route accepts. Fields outside the key cannot be filtered on, `change-sets` accepts none of the `fby_` parameters, and `delta` does not accept `fby_format`.
- A key field that is repeated.
- A value that cannot be converted to the key field's PostgreSQL type.
- On `aggregate` and `delta`, a `fby_change_set_id` that is missing, is not an integer or does not identify an existing change set.
- On `aggregate` and `delta`, a `fby_page` or `fby_page_size` that is not a positive integer.
- On `aggregate`, a `fby_format` that is neither `json` nor `csv`.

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
| set | The number of the entity's records that the change set set. |
| deleted | The number of the entity's records that the change set deleted. |

With a key filter, the route lists only the change sets that hold a frame for a matching record, and counts only those frames. `/entities/Park/v1/change-sets?code=HF` returns the entry above with a `set` of 0 and a `deleted` of 1. The route is not paged, so it returns every entry in one response.

##### Entity aggregates

`/entities/<name>/v<n>/aggregate?fby_change_set_id=<id>` returns the entity's records as they stand at the change set, as a JSON array ordered by key. They are the records that [`getAggregates`](#reading-data) returns for the entity and change set. Each record has its fields under their canonical names, in declared order. A field that `ALTER_ENTITY` added is left out at change set ids below its `since`. A superseded change set is accepted, as `getAggregates` accepts it.

##### Entity deltas

`/entities/<name>/v<n>/delta?fby_change_set_id=<id>` returns one entry for each frame the change set holds for the entity, ordered by key. A change set that holds no frame for the entity returns an empty array.

| Property | Value |
| -------- | ----- |
| action | SET or DELETE. |
| record | What the frame holds, which is every field for a SET and the key fields alone for a DELETE. |
| previous | The record as it stood before the change set, or null when it did not exist. |

`previous` comes from the aggregate at the live change set with the next lower id, whether or not that change set holds a frame for the entity. It is `null` for a record that the aggregate does not hold, including one that an earlier change set deleted. When no live change set has a lower id, every `previous` is `null`. A record set again with the values it already had is still listed, with `previous` equal to `record`, so that a redundant change is visible.

The delta of a superseded change set is served, but its `previous` values can change. They are taken from the change sets that are live now, which may not be the ones the change set followed when it was added. The change set that re-issued it has the same frames, so read that delta instead.

`record` has the fields the entity has at the requested change set, and `previous` has the fields it had at the earlier one. At the first change set to carry a field that `ALTER_ENTITY` added, `record` therefore has the field and `previous` does not.

##### Paging and CSV

`aggregate` and `delta` are paged with `fby_page` and `fby_page_size`. Page numbers start at 1. The page size defaults to 100, and a value above 1000 is reduced to 1000. Both routes send `X-Total-Count`, which counts the records or entries that match the key filters, and `Link`, in the form described under [Response headers](#response-headers).

`fby_format=csv` returns the aggregate as CSV, with `Content-Type: text/csv; charset=utf-8` and the same headers and paging as JSON. Values are written as they are for a projection, as described in [CSV feeds](#csv-feeds). The first row names the entity's fields at the change set, and a page with no rows still has it. The delta is served as JSON only.

#### Enum declarations

An enum declaration is `{ name, declaredName, values }`. Suppose the `ALTER_ENUM` in [Adding enum values](#adding-enum-values) added `Staff` to the `Customer Type` enum in [Enums](#enums) when the next change set id was 15. The declaration is then:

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
| name | The hook name. |
| description | The declared description, or null. |
| event | ADD\_PROJECTION, DROP\_PROJECTION, ADD\_CHANGE\_SET or COMMENCE\_CHANGE\_SET. |
| projection | The projection the hook is restricted to, as { name, version }, or null for a hook that covers every projection. |

An unknown hook produces a `404`. `DROP_HOOK` deletes the hook, and `DROP_PROJECTION` deletes the hooks restricted to the projection, so `/hooks` leaves them out afterwards and `/hooks/<name>` responds with `404`. Applications subscribe to hooks in their own code, so a declaration cannot say whether any instance handles the hook.

#### Status

`/status` returns `{ hooks, notifications }`. `hooks` lists the delivery status of every hook, ordered by name. `notifications` holds the notification figures for all hooks together, and is described after the hook properties below. `/hooks/<name>/status` returns the delivery status of one hook, which is the same as its entry in `hooks`. URL-encode the hook name in the path, as you would for its declaration. A hook that does not exist, including one removed by `DROP_HOOK` or `DROP_PROJECTION`, produces a `404`.

Each hook has these properties. Times are ISO 8601 strings in UTC.

| Property | Value |
| -------- | ----- |
| name | The hook's name, as declared. |
| event | The event the hook fires on. |
| projection | The projection the hook is limited to, as { name, version }, or null for a hook that covers every projection. |
| subscribers | The number of handlers subscribed to the hook on the instance that answered the request. |
| maxAttempts | The attempts a notification gets before it is exhausted, which is notifications.maxAttempts on the instance that answered the request. |
| deliveries | One entry for each projection that has a notification for the hook, ordered by projection name then version. Empty when the hook has no notifications. |

Each entry in `deliveries` has:

| Property | Value |
| -------- | ----- |
| projection | The projection, as { name, version }. |
| lastDelivered | When the last successful delivery attempt started, or null if no delivery has succeeded. Filby keeps only the latest success, so earlier deliveries are not listed. |
| pending | The notifications that have not yet been delivered, ordered by scheduledFor. Empty when there are none. |

Each entry in `pending` has:

| Property | Value |
| -------- | ----- |
| status | PENDING while the notification waits for an attempt, or CLAIMED while an instance's handlers are running. |
| scheduledFor | When the notification is due. After a failed attempt, this is when it will be retried. |
| attempts | The attempts made so far, including one in progress. |
| lastAttempted | When the last attempt started, or null before the first. |
| exhausted | true when a PENDING notification has reached notifications.maxAttempts and will not be retried. This is the rule getNotificationStatus() uses for its exhausted count, so a CLAIMED notification is never exhausted. |

`notifications` holds the figures that `filby.getNotificationStatus()` returns, with the meanings given under [Notification status](#notification-status). They are split by where they come from:

| Property | Value |
| -------- | ----- |
| counts | { pending, claimed, overdue, exhausted }. The counts are read from the database and cover every hook together, so they are the same whichever instance answers. |
| instance | { started, poller, lastSuccessfulPollAt, failuresSinceLastSuccess, lastError }. These describe polling on the instance that answered the request, which holds them in memory. |

`poller`, `lastSuccessfulPollAt` and `lastError` are `null` where `getNotificationStatus()` leaves them undefined. `lastSuccessfulPollAt` and the `at` of `lastError` are ISO 8601 strings in UTC, like the other times. `lastError` is the error from the instance's most recent failed poll. A poll fails when Filby cannot read or record notifications in the database, so `lastError` is never an error that a handler threw.

`counts.pending` counts the notifications whose `status` is `PENDING`, including the overdue and exhausted ones. A hook's `pending` list also holds its `CLAIMED` notifications, which `counts.claimed` counts.

`/status` does not decide whether the application is healthy. It responds with `200` whatever the figures are, and leaves the judgement to the caller. [Health checks](#health-checks) describes a route that makes that judgement.

### Command line

Use Filby's command line tool to check migration files without a database, to apply migrations, and to export a projection as JSON.

`validate` and `preview` accept one or more directories, and use `migrations` if you omit them. Neither command validates SQL migration files. `migrate` applies migrations as described in [Applying migrations separately](#applying-migrations-separately). `export` writes the bundles described in [Shipping a projection with an application](#shipping-a-projection-with-an-application).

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

Use the output to inspect a change before applying it or to review a SQL diff. If any migration fails validation, the command reports the errors to stderr, writes no SQL and exits with code 1.

#### Apply migrations

Use `migrate` to apply outstanding migrations to a database without starting your application:

```bash
npx filby migrate --config filby.json
```

| Option | Value |
| ------ | ----- |
| --config | A JSON file holding a Filby [configuration](#configuration). |

The option is required. The command applies Filby's migrations and then yours, as `filby.init()` does, and exits with code 0. It does not start notifications. If the option is missing, the configuration cannot be read or a migration fails, the command reports the problem to stderr and exits with code 1.

#### Export a projection

Use `export` to apply your migrations and write one projection's [bundle](#projection-bundle):

```bash
npx filby export --config filby.json --projection 'Parks@1' --out parks-v1.json
```

| Option | Value |
| ------ | ----- |
| --config | A JSON file holding a Filby [configuration](#configuration). |
| --projection | The projection, as &lt;name&gt;@&lt;version&gt;. |
| --out | The bundle file to write. Missing directories are created. |

Supply all three options. The command applies pending migrations, so choose a database the export job can update, such as a CI service container. Notifications stay stopped. Both the CLI and the in-process [`filby.export(projection)`](#reading-data) write `DATE` and `TIMESTAMP WITHOUT TIME ZONE` as [strings](#configuration), including when `localDateTypes` is `'pg'`.

A projection declared with `dependencies` is exported in the same way, using the rows its SQL function returns. Filby cannot describe those rows, so the bundle's schema describes each row as an object without listing its properties, and their dates remain strings in the bundle.

If an option is missing, the configuration cannot be read or the projection does not exist, the command reports the problem to stderr and exits with code 1.

### Projection bundle

A bundle is a JSON file holding one projection's change log and the documents at every change set. Bundles have their own format version, independent of Filby's version. This section describes format 1. Its JSON Schema is published at https://acuminous.github.io/filby/lib/export/bundle-schema.json.

| Key | Contents |
| --- | -------- |
| format | The bundle format version, 1. |
| filby | The version of Filby that wrote the bundle. |
| name | The projection's name. |
| version | The projection's version. |
| description | The projection's description, or null. |
| schema | The JSON Schema of one document, as given in the [OpenAPI document](#openapi-document). |
| changeSets | The change log, as returned by getChangeLog. |
| documents | An object keyed by change set id. Each value is the array of every document at that change set, as GET /projections/&lt;name&gt;/v&lt;n&gt; returns them with no parameters. |

Values are represented as described under [JSON types](#json-types). Timestamps with a time zone are ISO 8601 strings, and the schema marks them with `"format": "date-time"` so that a reader can convert them back into dates. The schema marks a `DATE` with `"format": "date"` and gives a `TIMESTAMP WITHOUT TIME ZONE` no format. Neither identifies an instant, so a reader should keep them as strings, or convert them into a calendar date or local date and time type rather than a JavaScript `Date`.

### Database objects

Filby creates and manages:

- Internal tables prefixed `fby_`, holding definitions, change history and notification state.
- A data table and aggregate function for each entity version.
- A query function for each projection declared with a `root`. A custom SQL projection's function is written by its author.

Entity tables are named `<entity>_v<n>`, and projection functions are named `get_<projection>_v<n>`. The migration runner uses `migrations` and `migrations_lock` for its bookkeeping. Manage Filby's definitions and data through migrations and the API.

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

The configuration applies to every connection Filby opens, including those used for migrations. Qualify references to types and functions in other schemas, such as `public`. Other connections, including your application's own pool, must use the same search path or schema-qualified names.

## Upgrading from 0.14.0 to 1.0.0

Follow the [upgrade tutorial](https://github.com/acuminous/filby/blob/main/tutorials/03-upgrade-from-0.14.md) to prepare an existing database, adapt SQL and application code, and verify both an upgraded database and a clean installation.
