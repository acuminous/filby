# Filby Framework reference

This reference accompanies the [Filby Framework guide](https://github.com/acuminous/filby/blob/main/framework/README.md), which introduces the concepts and shows how they fit together.

## Contents

- [Configuration](#configuration)
  - [Migration links](#migration-links)
  - [Date types](#date-types)
- [DSL](#dsl)
  - [ADD_ENUM](#add_enum)
  - [ALTER_ENUM](#alter_enum)
  - [DROP_ENUM](#drop_enum)
  - [ADD_ENTITY](#add_entity)
  - [ALTER_ENTITY](#alter_entity)
  - [DROP_ENTITY](#drop_entity)
  - [ADD_PROJECTION](#add_projection)
  - [ALTER_PROJECTION](#alter_projection)
  - [DROP_PROJECTION](#drop_projection)
  - [ADD_HOOK](#add_hook)
  - [DROP_HOOK](#drop_hook)
  - [ADD_CHANGE_SET](#add_change_set)
- [JavaScript API](#javascript-api)
  - [Lifecycle](#lifecycle)
  - [Notification handlers](#notification-handlers)
  - [Notification status](#notification-status)
  - [Projections and change sets](#projections-and-change-sets)
  - [Reading data](#reading-data)
  - [Serving HTTP requests](#serving-http-requests)
  - [Running SQL in a transaction](#running-sql-in-a-transaction)
- [HTTP API](#http-api)
  - [Routes](#routes)
  - [Change logs](#change-logs)
  - [Change set in force](#change-set-in-force)
  - [Projection data](#projection-data)
  - [Error responses](#error-responses)
  - [Response headers](#response-headers)
- [OpenAPI document](#openapi-document)
  - [Configuration](#configuration-1)
  - [Response schemas](#response-schemas)
  - [JSON types](#json-types)
- [Administrative routes](#administrative-routes)
  - [Projection declarations](#projection-declarations)
  - [Projection change sets](#projection-change-sets)
  - [Entity declarations](#entity-declarations)
  - [Entity data](#entity-data)
  - [Enum declarations](#enum-declarations)
  - [Hook declarations](#hook-declarations)
  - [Status](#status)
  - [Applied migrations](#applied-migrations)
  - [Instances](#instances)
- [Command line](#command-line)
  - [Validate migrations](#validate-migrations)
  - [Preview SQL](#preview-sql)
  - [Apply migrations](#apply-migrations)
  - [Export a projection](#export-a-projection)
- [Projection bundle](#projection-bundle)
- [Database objects](#database-objects)
- [Migrations](#migrations)
- [Schema and search path](#schema-and-search-path)

## Configuration

Pass these settings to `new Filby(config)` or put them in the JSON file you give the CLI with `--config`. Write durations as strings such as `30s`, `5m` or `1h` using [parse-duration](https://www.npmjs.com/package/parse-duration) syntax.

| Key | Type | Default | Notes |
| --- | ---- | ------- | ----- |
| database | object | node-pg defaults | Connection options for node-pg's pool. Settings you omit can come from PGHOST, PGPORT, PGUSER, PGPASSWORD and PGDATABASE |
| localDateTypes | 'string' or 'pg' | 'string' | How Filby reads [dates and local timestamps](#date-types) |
| migrations | list of paths or { path, url } entries | \['migrations'\] | Migration directories, relative to the working directory |
| version | string | version in package.json | The version the instance records for the [list of running instances](#instances). The default is read from the package.json in the working directory. Without that file or its version, the instance records no version |
| notifications.interval | duration | 1m | How often Filby polls for notifications |
| notifications.initialDelay | duration | 10s | Delay before the first poll after startNotifications. Use 0s to poll immediately |
| notifications.maxAttempts | integer | 10 | Maximum delivery attempts per notification |
| notifications.maxRescheduleDelay | duration | 1h | Maximum retry delay. Use 0s to make failed deliveries eligible for immediate retry |
| notifications.handlerTimeout | duration | 30s | Time allowed for a delivery attempt |
| notifications.listen | boolean | false | Poll when Filby schedules a notification, in addition to regular polling |

### Migration links

To link to migration files from Filby UI, set the directory's `url` to its HTTP or HTTPS address in source control. Include the deployed commit in the URL to link to the exact files used by that build.

```js
const filby = new Filby({
  database: { host: 'localhost', database: 'filby' },
  migrations: [
    { path: 'migrations', url: `https://github.com/acme/refdata/blob/${process.env.COMMIT}/migrations` },
  ],
  notifications: { interval: '5s', listen: true },
});
```

### Date types

Filby returns `DATE` and `TIMESTAMP WITHOUT TIME ZONE` as strings, such as `2026-07-01` and `2026-07-01T10:00:00`. This preserves the calendar date or local time regardless of the process time zone. Arrays of these types also contain strings. Filby returns `TIMESTAMP WITH TIME ZONE` as a JavaScript `Date`.

Set `localDateTypes: 'pg'` to get JavaScript `Date` objects for dates and local timestamps. Node-pg's default parsers interpret these values in the process time zone. With the same setting, you can supply custom parsers through `database.types`. The OpenAPI document describes the default string formats.

## DSL

A migration is a YAML or JSON list of operations, each with an `operation` and the keys below. The list must have at least one entry. 

### ADD_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | Canonicalised for the PostgreSQL type name |
| values | list of strings, at least one | yes | Kept as written, in order |
| description | string | no | Accepted but not stored |

The enum must not already exist.

### ALTER_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| add | list of strings, at least one | yes | Appended after the existing values, in order |
| description | string | no | Accepted but not stored |

Each added value records `since`, the id the next change set will take. See [Enum declarations](#enum-declarations) for how it is reported.

The enum must exist, and must not already have the value. A change set that uses an added value must be in a later migration file.

### DROP_ENUM

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| description | string | no | Accepted but not stored |

The enum must exist, and no column may still use the type.

### ADD_ENTITY

| Key | Type | Required | Default | Notes |
| --- | ---- | -------- | ------- | ----- |
| name | string | yes | | |
| version | integer | no | 1 | |
| description | string | no | | |
| fields | map of name to type, or to { type, nullable, json }; or list of { name, type, nullable, json }; at least one | yes | | Key fields are required. Other fields are nullable by default. Checks for nullable: false apply to SET frames. json is string or number |
| key | list of field names, at least one | yes | | |
| checks | map of name to expression, at least one | no | | PostgreSQL check constraints for SET frames |

The key fields must be fields of the entity, no field name may begin with `fby_`, each field type must be a valid PostgreSQL type, and the entity version must not already exist. Field names are compared after canonicalisation. Two fields must not share a canonical name, so an entity cannot declare both `Type` and `type`. The `fby_` rule also applies to canonical names, so `FBY Action` is reserved as well as `fby_action`.

Declare `json` for `BIGINT`, `INT8`, `NUMERIC` and `DECIMAL`, including arrays of those types. This rule applies regardless of case or precision. Other field types omit `json`.

For `json: number`, `NUMERIC` and `DECIMAL` require a declared precision of at most 15. `BIGINT` and `INT8` values and array elements must be between -9007199254740991 and 9007199254740991, including in `DELETE` frames. See [Entities](https://github.com/acuminous/filby/blob/main/framework/README.md#entities) for examples.

### ALTER_ENTITY

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| add | fields in the same forms as the fields of ADD\_ENTITY, at least one | yes | Appended after the existing fields, in order; nullable defaults to true |
| description | string | no | Accepted but not stored |

Each added field records `since`, the id the next change set will take. Generated projections that include every field at the affected level pick up the new field from that id. Custom SQL projections select their own fields. See [Adding fields](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-fields).

The entity must exist. The field names, types and `json` follow the rules of `ADD_ENTITY`, and the names must not share a canonical name with an existing field. A field may declare `nullable: false` only while the entity has no data frames. A field must not share its canonical name with a nest or lookup of a projection level that carries every field of the entity.

To populate the field, add a change set in the same migration after `ALTER_ENTITY`, or in a later migration. To backfill historical values, use change sets with the original effective dates. See [Correcting and re-issuing data](https://github.com/acuminous/filby/blob/main/framework/README.md#correcting-and-re-issuing-data).

### DROP_ENTITY

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| description | string | no | Accepted but not stored |

Drop an entity version only after removing any projections that depend on it. The entity must have no data frames.

### ADD_PROJECTION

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

A parameter’s `field` names a root field or a path such as `Beach Routes.Beach.Surfaces`. Follow nests and lookups from the root, then name the field to test. Supported matches are `equals`, `prefix`, `in`, `contains`, `range`, `gt`, `gte`, `lt` and `lte`. Array fields accept only `in` and `contains`. `contains` requires an array. `prefix` requires a text field such as `TEXT` or `VARCHAR` and excludes enums.

Filby reserves canonical parameter names that begin with `fby_`. A range parameter also cannot be named `fby` because its bounds would use that prefix.

A nest has these keys. A lookup has the same keys except `order`. Its `fields` must name at least one field unless it declares a nest or lookup.

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| entity | Entity@n | yes | Must name the version with @n |
| on | map of child field to parent field, at least one | yes | Each pair must have the same type. A lookup's on must cover the whole key of its entity |
| fields | list of field names or { field, as } | no | May be empty on a nest, or on a lookup that declares a nest or lookup |
| order | list of { field, direction, nulls }, at least one | no | The child's key is appended |
| nest | map of name to nest | no | To any depth |
| lookup | map of name to lookup | no | |

Choose exactly one of `root` and `dependencies`. Use the root-only options above for a generated projection. A projection name and version can be used only once, even after the projection is dropped.

- Reference existing entities and fields in `parameters`, `order`, `fields` and `on`. Join fields must have matching types, ignoring length and precision. A lookup must join on its entity’s entire key.
- Set `page_size` no higher than `page_max`.
- Give each nest or lookup a unique name at its level. Avoid names that match a parent field, contain a dot or start with `fby_`. Filby rejects them.
- Use `{ field, as }` to give an output property an alias. Property names must be unique among fields, nests and lookups at their level and must not start with `fby_`. At the root, an alias must also differ from the name of any field used to join a nest or lookup.

### ALTER_PROJECTION

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| add | map with at least one of fields, nest, lookup and parameters | yes | |
| description | string | no | Accepted but not stored |

`fields` and `parameters` take the same forms as in `ADD_PROJECTION`. Under `nest` and `lookup`, an entry with `entity` adds a nest or lookup with the keys of `ADD_PROJECTION`. An entry without `entity` names an existing nest or lookup, which takes `fields`, `nest` and `lookup`. Its `fields` must name at least one field.

Each added field, nest and lookup records `since`, the id the next change set will take. A new nest or lookup adds its entity to the projection's dependencies, so earlier change sets for that entity also appear in the projection's change log. Added parameters are available when querying any change set. See [Adding to projections](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-to-projections).

The projection must exist, must not have been dropped and must have a root. `fields` can be added only to a level that declares `fields`. A nest or lookup without `entity` must exist, and one with `entity` must not. An added property, nest or lookup must not repeat a property or a nest or lookup name at its level, and an added parameter must not share its canonical name with an existing one. Otherwise the rules of `ADD_PROJECTION` apply.

### DROP_PROJECTION

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| version | integer | yes | |
| description | string | no | Accepted but not stored |

Dropping a projection removes its notifications and any hooks scoped to it. Filby also schedules notifications for `DROP_PROJECTION` hooks. The dropped projection's name and version stay reserved.

### ADD_HOOK

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | Unique; kept as written; the name to subscribe to |
| event | ADD\_PROJECTION, DROP\_PROJECTION, ADD\_CHANGE\_SET or COMMENCE\_CHANGE\_SET | yes | |
| projection | Projection@n, or a name with version | no | Only with ADD\_CHANGE\_SET or COMMENCE\_CHANGE\_SET; otherwise the hook is general |
| version | integer | with a projection that has no @n | |
| description | string | no | |

The hook must not already exist, and a projection it names must exist.

When you add a `COMMENCE_CHANGE_SET` hook or a projection it covers, Filby also schedules notifications for existing, live change sets that take effect in the future.

### DROP_HOOK

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| name | string | yes | |
| description | string | no | Accepted but not stored |

Deletes the hook and its notifications. The hook must exist.

### ADD_CHANGE_SET

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| description | string | yes | |
| effective | date (2024-10-01) or date-time with offset (2024-10-01T00:00:00Z) | yes | A date needs timezone |
| timezone | string | with a date | An IANA name such as Europe/London |
| changes | list of entries, at least one | yes | |

Each entry under `changes` has these keys.

| Key | Type | Required | Notes |
| --- | ---- | -------- | ----- |
| entity | Entity@n, or a name with version | yes | |
| version | integer | with an entity that has no @n | |
| action | SET or DELETE, in any case | without source, or with a source that has no fby\_action column | If the source has an fby\_action column, omit action here and fill in that column on every row |
| data | list of objects, at least one | one of data, source | Keys are field names; a map or list value is stored as JSON |
| source | path | one of data, source | A CSV file relative to the migration file, with a header row of field names. A .tsv extension, in any case, means tab-separated |

A change set can hold only one frame per key for each entity.

Filby rejects a value in `data` or in a `source` file that PostgreSQL would alter to fit the precision or length its field declares, such as `1.505` for a `NUMERIC(7,2)` field. It also rejects a value with no time zone or offset for a `TIMESTAMP WITH TIME ZONE`, `TIME WITH TIME ZONE`, `TSTZRANGE` or `TSTZMULTIRANGE` field, or an array of one, because PostgreSQL would read it in the time zone of the database session. Values that do not depend on a zone, such as `infinity`, pass. In both cases the error gives the migration file, the row, the entity, the field and the value.

<a id="api"></a>

## JavaScript API

The framework is an ES module. CommonJS applications can load it with `require('@filby/framework')`. A TypeScript project that compiles to CommonJS needs `module` set to `commonjs`, or to `nodenext` with TypeScript 5.8 or later.

Methods that read the database return promises and run in their own transactions.

[Lifecycle](#lifecycle) · [Notification handlers](#notification-handlers) · [Notification status](#notification-status) · [Projections and change sets](#projections-and-change-sets) · [Reading data](#reading-data) · [Serving HTTP requests](#serving-http-requests) · [Running SQL in a transaction](#running-sql-in-a-transaction)

### Lifecycle

#### `new Filby`

Validates the configuration and creates the connection pool. See [Configuration](#configuration).

```js
const filby = new Filby(config);
```

#### `filby.init`

Connects to the database and applies Filby's migrations, followed by your application's migrations. It rejects if a migration fails or the checksum of one of Filby's own migrations has changed. It then records the instance among the [running instances](#instances).

```js
await filby.init();
```

Pass `{ migrate: false }` to check that Filby's migrations and those in your configured directories have already been applied. It rejects with the name of the first outstanding migration. Migrations recorded in the database without a matching file are ignored. See [Deploying](https://github.com/acuminous/filby/blob/main/framework/README.md#deploying).

#### `filby.startNotifications`

Starts notification polling and, if `notifications.listen` is enabled, database listening. Does nothing if polling has already started.

```js
await filby.startNotifications();
```

#### `filby.stopNotifications`

Signals active handlers to stop, stops listening and polling, and waits for the current delivery attempt to be recorded.

```js
await filby.stopNotifications();
```

#### `filby.stop`

Stops notifications, removes the instance from the [running instances](#instances) and closes the connection pool.

```js
await filby.stop();
```

### Notification handlers

#### `filby.subscribe`

Registers a handler for a named hook or a monitoring event. Hook handlers receive the notification and a context containing its cancellation signal.

```js
filby.subscribe('hook-name', async (notification, { signal }) => {
  // Handle the notification, using signal to respond to cancellation.
});
```

If any handler fails, a retry invokes all handlers for the hook. Give handlers separate hooks if they need independent retries. Use [`getChangeLog`](#filbygetchangelog) or [`getCurrentChangeSet`](#filbygetcurrentchangeset) if a handler needs change set details.

| Monitoring event | When it fires |
| ---------------- | ------------- |
| Filby.NOTIFICATION\_ERROR | After a failed delivery attempt, or when polling or the database listening connection fails. |
| Filby.HOOK\_MAX\_ATTEMPTS\_EXHAUSTED | After the final permitted delivery attempt fails. |
| Filby.STALE\_INSTANCE\_REAPED | After this instance removes the record of an instance that went three minutes without refreshing it. |

Listeners for the two notification events receive `error` and, for delivery failures, `notification`. For a delivery failure, `error` is the value the handler threw or rejected with. When Filby reports a failed final attempt, it emits both events.

```js
filby.subscribe(
  Filby.NOTIFICATION_ERROR,
  ({ error, notification }) => {
    // Report the error.
  }
);
```

A `Filby.STALE_INSTANCE_REAPED` listener receives `instance`, the removed record as `{ id, version, started, refreshed }`. These are the properties that [`/instances`](#instances) lists, with `started` and `refreshed` as `Date` objects. The event is emitted once for each record, on the instance that removed it. It means that the record went three minutes without a refresh and was removed. It does not mean that the instance stopped. An instance that only lost its connection to the database is recorded again at its next refresh.

```js
filby.subscribe(
  Filby.STALE_INSTANCE_REAPED,
  ({ instance }) => {
    // Report the instance that stopped refreshing its record.
  }
);
```

Use [Notification status](#notification-status) to track overdue or exhausted notifications after a process exits during delivery. See [Hooks and notifications](https://github.com/acuminous/filby/blob/main/framework/README.md#hooks-and-notifications) for the setup example.

#### `filby.unsubscribe`

Removes the specified handler. Omit `handler` to remove every handler registered for `name`.

```js
filby.unsubscribe(name, handler);
```

#### `filby.unsubscribeAll`

Removes all handlers from all hooks and monitoring events. Pass a `name` to remove just the handlers registered for that name.

```js
filby.unsubscribeAll();
```

### Notification status

#### `filby.getNotificationStatus`

Returns polling activity and notification counts.

```js
const status = await filby.getNotificationStatus();
```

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

Each instance tracks its own polling history. It survives `stopNotifications()` and resets when the application restarts. A successful poll resets the failure count to zero and retains `lastError`.

Exhausted and overdue notifications are counted separately. Notifications in progress count only as claimed.

### Projections and change sets

Pass the projection object returned by `getProjection()` or `getProjections()` to methods that accept a `projection`.

#### `filby.getProjections`

Returns the live projections as `{ id, name, version, key }`, ordered by name then version.

```js
const projections = await filby.getProjections();
```

#### `filby.getProjection`

Returns the projection with the given name and version, or `undefined` if it does not exist.

```js
const projection = await filby.getProjection(name, version);
```

#### `filby.getChangeLog`

Returns change sets affecting the projection in ascending id order, including scheduled changes. Superseded change sets are omitted. Only ids greater than `since` are returned. `since` defaults to `0`.

```js
const changeSets = await filby.getChangeLog(projection, { since });
```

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

This example mirrors snapshots by change set id. Pass the last id you successfully processed as `since` to resume from that point. Use [`getCurrentChangeSet()`](#filbygetcurrentchangeset) to decide which snapshot is in force.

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

#### `filby.getCurrentChangeSet`

Returns the live change set with the latest effective date up to the database's current time, or `undefined` if none is in force.

```js
const changeSet = await filby.getCurrentChangeSet(projection);
```

#### `filby.getChangeSetInForce`

Returns the live change set in force at a time, or `undefined` if none is in force. With `projection`, it is the projection's change set with the latest effective date up to that time. Without `projection`, it is the newest change set in force across all projections. Use its id to read [several projections that are consistent with one another](#change-set-in-force).

`at` is a `Date`, or an ISO 8601 string with a time zone offset such as `2026-07-01T09:30:00+01:00`. It defaults to the database's current time. It may be in the future, as described under [Change set in force](#change-set-in-force).

```js
const changeSet = await filby.getChangeSetInForce({ projection, at });
```

#### `filby.getChangeSet`

Returns a change set by id, including a superseded one, or `undefined` if it does not exist.

```js
const changeSet = await filby.getChangeSet(changeSetId);
```

### Reading data

#### `filby.getAggregates`

Returns the entity's aggregate rows at the specified change set. Fields added by `ALTER_ENTITY` appear from their `since` id onwards. It rejects if the entity version or change set does not exist.

```js
const rows = await filby.getAggregates(changeSetId, entityName, entityVersion);
```

#### `filby.getDocuments`

Returns the documents for a projection at a specific change set and the total number of matches before paging. Use the optional third argument to filter or page the results.

```js
const { documents, total } = await filby.getDocuments(
  projection,
  changeSetId,
  { parameters, pageOffset, pageSize }
);
```

##### Reading projection documents

Use `getDocuments()` to read the same document structure defined by a projection:

- Nests appear as arrays.
- Lookups appear as objects, or `null` when no matching record exists at the change set.
- Nested documents include their own nests and lookups.

Pass the filters you want to apply in `parameters` using the names declared by the projection, such as `code` or `berths_from`. Use the expected value type, and supply an array for an `in` parameter. Unknown parameter names cause the method to reject.

Use `pageOffset` and `pageSize` to request a page. `pageOffset` is the number of root records to skip, and `pageSize` is the number to return. Where the projection declares `paging`, `pageSize` defaults to its `page_size` and is reduced to its `page_max` if it is larger. Without `paging`, there is no default and no maximum, so `pageOffset` on its own skips that many root records and returns the rest.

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

A level that carries every field of its entity leaves out the fields that `ALTER_ENTITY` added at a later change set id, as described in [Adding fields](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-fields). Documents also leave out the fields, nests and lookups that `ALTER_PROJECTION` added at a later change set id, as described in [Adding to projections](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-to-projections).

Values use node-pg's type conversions at every level, with two exceptions. The date types are returned as described under [Configuration](#configuration). A field that declares [`json`](#add_entity) is a string or a number as declared, and an array of one holds strings or numbers in the same way. For example, a `TIMESTAMP WITH TIME ZONE` is a `Date` object, a `DATE` is a string such as `2026-07-01`, an enum array is an array of strings, and a `NUMERIC(5,2)` field with `json: number` is a number such as `20`. `getAggregates` returns its values in the same way.

For a projection declared with `dependencies` instead of a root entity, `getDocuments()` calls its custom SQL function and returns the rows without reshaping them. `pageOffset`, `pageSize` and `total` count those rows and follow the same paging rules. These projections have no parameters, so any key in `parameters` causes the method to reject. It also rejects if the SQL function does not exist.

#### `filby.export`

Returns the projection's [bundle](#projection-bundle), the object that [filby export](#export-a-projection) writes to a file. `DATE` and `TIMESTAMP WITHOUT TIME ZONE` values are always strings, whatever `localDateTypes` is set to. It rejects if the projection has been dropped.

```js
const bundle = await filby.export(projection);
```

### Serving HTTP requests

#### `filby.fetchProjections`

Serves projection discovery, change logs, the change set in force, documents and the generated OpenAPI document. Pass a standard `Request` to get a `Response`. See [Serving over HTTP](https://github.com/acuminous/filby/blob/main/framework/README.md#serving-over-http) for mounting and [HTTP API](#http-api) for status codes and headers.

```js
const response = await filby.fetchProjections(request, { basePath: '/api' });
```

#### `filby.fetchAdmin`

Serves the model your migrations declared, each entity's records, the delivery status of each hook, the migrations applied to the database and the running instances. Pass a standard `Request` to get a `Response`. See [Admin API](https://github.com/acuminous/filby/blob/main/framework/README.md#admin-api) for mounting and [Administrative routes](#administrative-routes) for its routes and responses.

```js
const response = await filby.fetchAdmin(request, { basePath: '/admin' });
```

### Running SQL in a transaction

#### `filby.withTransaction`

Runs SQL directly using a [node-pg](https://node-postgres.com/) client passed to the callback. Filby commits the transaction when the callback resolves and rolls it back if the callback rejects. This example uses the `Park` entity's aggregate function to count parks in each region at a change set.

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

<a id="http"></a>

## HTTP API

`filby.fetchProjections(request, { basePath, info })` handles `GET` and `HEAD` requests on the routes below. Paths are relative to `basePath`. See [Serving over HTTP](https://github.com/acuminous/filby/blob/main/framework/README.md#serving-over-http) for framework integration and usage examples.

<a id="routes-1"></a>

### Routes

| Route | Successful response |
| ----- | ------------------- |
| /projections | 200 with the projection list. |
| /changelog?projection=&lt;name&gt;&amp;version=&lt;n&gt; | 200 with the projection's change log. |
| /changeset?projection=&lt;name&gt;&amp;version=&lt;n&gt;&amp;at=&lt;timestamp&gt; | 200 with the change set in force at that time. |
| /projections/&lt;name&gt;/v&lt;n&gt; | 307 redirect to the current change set. |
| /projections/&lt;name&gt;/v&lt;n&gt;?fby\_at=&lt;timestamp&gt; | 307 redirect to the change set in force at that time. |
| /projections/&lt;name&gt;/v&lt;n&gt;?fby\_change\_set\_id=&lt;id&gt; | 200 with the projection's documents. |
| /openapi.json | 200 with the generated OpenAPI document. |

A `HEAD` request on any route receives the same status and headers as a `GET`, including `304` and error responses, but no body.

URL-encode projection names in paths. A name that cannot be URL-decoded produces a `400` response.

### Change logs

`GET /changelog` accepts:

| Parameter | Required | Validation |
| --------- | -------- | ---------- |
| projection | Yes | Must identify an existing projection together with version. |
| version | Yes | Must be an integer. |
| since | No | Must be an integer when supplied. |

Missing required parameters or invalid integers produce a `400` response. An unknown projection produces a `404`, and a dropped projection produces a `410`.

### Change set in force

`GET /changeset` returns the change set in force at a point in time. The response is one object with the fields of a [change log entry](#reading-the-change-log). The route accepts:

| Parameter | Required | Validation |
| --------- | -------- | ---------- |
| projection | No | Must identify an existing projection together with version. |
| version | With projection | Must be an integer. |
| at | No | Must be an ISO 8601 timestamp with a time zone offset. |

With `projection` and `version`, the response is the projection's live change set with the latest effective date up to the time. Without them, it is the newest live change set in force at that time, whichever projections it affects. A change set whose effective date equals the time is in force.

Without `at`, the time is the database's current time, which is also what the [projection redirect](#projection-data) uses. With `at`, write the time as `2026-07-01T09:30:00Z` or with an offset such as `2026-07-01T09:30:00+01:00`. In a query string, write the `+` of an offset as `%2B`, because a plain `+` is read as a space.

`at` may be in the future. The response is then the change set that will be in force given the change sets scheduled now, so it changes if another change set is scheduled before that time.

A change set id identifies a snapshot of every projection, including projections the change set does not affect. To read several projections that are consistent with one another, request `/changeset` without `projection`, then pass the id to each [projection](#projection-data). Each projection returns the documents that its own change set in force at that time would return.

The following produce a `400` response:

- `projection` is sent without `version`, or `version` without `projection`.
- `version` is not an integer.
- `at` is not an ISO 8601 timestamp with a time zone offset.

An unknown projection produces a `404`, and a dropped projection produces a `410`. The route also responds with `404` when no change set is in force at the time, for example before the first effective date.

The response is sent with `Cache-Control: no-cache`, like a change log. The answer for a time in the past can still change. A change set added later with an earlier effective date takes effect from that date, and Filby [re-issues](https://github.com/acuminous/filby/blob/main/framework/README.md#correcting-and-re-issuing-data) the later change sets with new ids.

### Projection data

Without `fby_change_set_id`, Filby redirects to the projection's current change set. Add `fby_at` to be redirected to the change set in force at that time instead. `fby_at` takes the same values as `at` on [`/changeset`](#change-set-in-force). The response is `307`, with the destination in `Location`. The destination leaves out `fby_at` and preserves all other query parameters. An unknown projection, or one with no change set in force at the time, produces a `404`. A dropped projection produces a `410`.

With `fby_change_set_id`, Filby returns the documents at that change set. Requests can include the projection's declared filters, `fby_page`, `fby_page_size` and `fby_format`. [Paging](https://github.com/acuminous/filby/blob/main/framework/README.md#paging) describes how `fby_page` and `fby_page_size` combine with the projection's `paging`. `fby_format` is `json`, which is the default, or `csv`, as described in [CSV feeds](https://github.com/acuminous/filby/blob/main/framework/README.md#csv-feeds).

The following produce a `400` response:

- `fby_change_set_id` is not an integer or does not identify an existing change set.
- `fby_at` is not an ISO 8601 timestamp with a time zone offset, or is sent with `fby_change_set_id`.
- A parameter is not declared or recognised. This includes any other parameter that begins with `fby_`.
- A parameter is repeated without being configured as an `in` match.
- A supplied value cannot be converted to the expected PostgreSQL type.
- `fby_page` or `fby_page_size` is not a positive integer.
- `fby_format` is neither `json` nor `csv`.
- `fby_format` is `csv` and the projection has nests, including a nest that `ALTER_PROJECTION` added after the requested change set.

An unknown projection produces a `404`, and a dropped projection produces a `410`.

On this route, the HTTP handler's own query parameters begin with `fby_`, so `ADD_PROJECTION` and `ALTER_PROJECTION` reject a parameter whose name begins with that prefix.

#### CSV responses

CSV column headers follow the projection's field order and name each lookup field by its path, such as `<lookup>.<field>` or `<lookup>.<lookup>.<field>`. Generated projections include the header row even when no documents match. Custom SQL projections take their column names from the first row and return an empty body when no rows match.

| Value | CSV representation |
| ----- | ------------------ |
| null | An empty cell. A missing lookup leaves all of its cells empty, including those of the lookups beneath it. |
| Array or object | JSON text, such as \["Sandy","Shingle"\]. |
| Other values | As represented in the [JSON response](#json-types). |

CSV uses [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) quoting and CRLF line endings. Text starting with `=`, `+`, `-` or `@` is served as stored, so spreadsheets may interpret it as a formula.

#### Custom SQL projections

For a projection declared with `dependencies`, Filby calls `get_<name>_v<n>(changeSetId)` and returns its rows without reshaping them. These projections accept only `fby_change_set_id`, `fby_page`, `fby_page_size` and `fby_format`. Their pages count rows and follow the rules in [Paging](https://github.com/acuminous/filby/blob/main/framework/README.md#paging). If the projection's SQL function does not exist, Filby returns a `500`.

### Error responses

Expected errors have a JSON body:

```json
{
  "error": "<message>"
}
```

Unmatched paths return `404`. A method other than `GET` or `HEAD` on a recognised route returns `405` with `Allow: GET, HEAD`.

PostgreSQL data errors, identified by SQLSTATE class 22, return `400` with PostgreSQL's error message. Other unexpected errors are thrown to the host application rather than converted into an HTTP response.

Every error response includes `Cache-Control: no-cache`, so a cache does not keep serving an error after its cause has gone. A projection or change set that did not exist may be added later.

### Response headers

| Header | Sent on | Value |
| ------ | ------- | ----- |
| Content-Type | Every response with a body, and HEAD responses to the same requests | text/csv; charset=utf-8 on a projection served as CSV. application/json on every other response, including errors. |
| ETag | Projection responses, non-empty change logs, the change set in force and their 304 responses | The change set's entity tag, or the latest change log entry's entity tag, in double quotes, for example "6a8f467b146c4695a674". |
| Last-Modified | Projection responses, non-empty change logs, the change set in force and their 304 responses | The corresponding change set's lastModified, formatted as an RFC 1123 date. |
| Cache-Control | Every response | max-age=31536000, immutable on projection responses and their 304 responses. no-cache on every other response: redirects, change logs, the change set in force and their 304 responses, the projection list, the OpenAPI document and errors. |
| X-Total-Count | Projection responses | The total number of matching records, regardless of the requested page. |
| Link | Paged projection responses | Links to the next and previous pages, where available. |
| Location | Redirect responses | The path and query with fby\_change\_set\_id set to the current change set, or to the change set in force at fby\_at. |
| Allow | 405 responses | GET, HEAD |

A projection's `ETag` identifies the change set rather than being calculated from the response body. It is shared across pages, filter combinations and formats at that change set; the request URL distinguishes those responses.

HTTP requires an entity tag to be a quoted string, so the `ETag` header wraps the tag in double quotes. The `entityTag` field returned by `getChangeLog()`, `getChangeSet()`, the change log route and the `/changeset` route is the same tag without the quotes, so remove the quotes from the header before comparing the two.

A `GET` or `HEAD` request for a projection, a change log or the change set in force may send an `If-None-Match` header to revalidate a stored response. When any tag in the header matches the response's `ETag`, or the header is `*`, Filby replies `304 Not Modified` with no body. The `304` carries the `ETag`, `Last-Modified` and `Cache-Control` headers the full response would have sent, but not `Content-Type`, `X-Total-Count` or `Link`. Filby compares tags weakly, so `W/"6a8f467b146c4695a674"` matches `"6a8f467b146c4695a674"`. Responses without an `ETag`, such as redirects, empty change logs and errors, ignore `If-None-Match`.

Pagination links use `<url>; rel="next"` and `<url>; rel="prev"`, preserving all other query parameters.

## OpenAPI document

`GET /openapi.json` generates an [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0) description of the projection API, including routes, filters, paging, response schemas and headers. To inspect how a filter matches or which fields join a nest to its parent, read the [projection declaration](#projection-declarations) through [`filby.fetchAdmin`](https://github.com/acuminous/filby/blob/main/framework/README.md#admin-api).

Every projection's path lists `fby_change_set_id` and `fby_at`, the two ways to choose a change set. It also lists `fby_page` and `fby_page_size` as optional integers of at least 1. Where the projection declares `paging`, `fby_page_size` also has its `page_size` as the `default` and its `page_max` as the `maximum`.

Every projection's path also lists `fby_format`. Its `enum` holds the formats the projection can be served in, which are `json` and `csv`, or `json` alone for a projection with nests. The `200` response has a `text/csv` entry beside `application/json` only where `csv` is in the `enum`.

### Configuration

- `options.info` sets the document's `title`, `version` and optional `description`. It defaults to `{ title: 'Filby', version: '1.0.0' }`.
- A non-empty `options.basePath` is included as the document's server URL.

### Response schemas

For projections with a root entity, Filby generates response schemas from the selected fields, nests and lookups. The schemas include enum values and field nullability. Non-nullable fields are required, nests are arrays, and lookups are objects that may be `null`.

Filby uses the `x-filby-since` extension to identify the first change set whose documents include an added property. Earlier documents omit that property, so OpenAPI marks it optional. This applies to fields added by [`ALTER_ENTITY`](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-fields) at levels that include every field, and to fields, nests and lookups added by [`ALTER_PROJECTION`](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-to-projections).

Original declarations omit the extension. Parameters also omit it because they can filter documents at every change set. When compiling these schemas with Ajv in strict mode, register the extension with `ajv.addKeyword('x-filby-since')`.

For custom SQL projections declared with `dependencies`, the schema describes each response record as an object without listing its properties, because Filby cannot infer the function's output structure.

### JSON types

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

## Administrative routes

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
| /migrations | 200 with the migrations applied to the database, most recently applied first, each with the time it was applied. |
| /instances | 200 with the running instances of the application, in the order they started, each with the version it is running. |
| /openapi.json | 200 with an OpenAPI 3.1 document describing these routes and their response schemas. |

Declaration, change set, aggregate, delta, applied migration, instance and OpenAPI responses use `Cache-Control: no-cache` so clients revalidate them before reuse. Delivery status can change on each attempt. Both `/status` and `/hooks/<name>/status` use `Cache-Control: no-store` on success.

An unknown projection produces a `404`. A dropped projection produces a `410`, because dropping a projection removes its declaration. `HEAD` requests, `405` responses, names that cannot be URL-decoded and errors behave as they do for [`fetchProjections`](#error-responses). An error therefore carries `Cache-Control: no-cache` on every route, including the status routes.

### Projection declarations

A projection declaration mirrors its `ADD_PROJECTION` operation and any `ALTER_PROJECTION` operations. Entity and projection names appear as declared, such as `Park Season`. Field, nest, lookup and parameter names appear in their canonical form, such as `customer_type`, because documents, query strings and SQL use that form.

| Property | Value |
| -------- | ----- |
| name, version | The projection's name and version. |
| description | The declared description, or null. |
| root | The root entity as { name, version }, or null for a custom SQL projection. |
| dependencies | Every entity the projection reads, as { name, version }, ordered by name then version. For a projection with a root, this is the root and every nested or looked-up entity. For a custom SQL projection, it is the declared dependencies. |
| fields | null when the projection does not declare fields. Otherwise the selection in declared order, followed by any entries that ALTER\_PROJECTION added, with each entry as { field, as, since }. as is the property name in documents, and equals field when the field has no alias. A field selected twice appears twice. since is the first change set id whose documents carry an entry that ALTER\_PROJECTION added, as described in [Adding to projections](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-to-projections), and null for an entry declared by ADD\_PROJECTION. |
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
| fields | As for the projection. When it is null, documents omit the join fields, as described in [Selecting fields](https://github.com/acuminous/filby/blob/main/framework/README.md#selecting-fields). |
| order | As for the projection. Always empty for a lookup. |
| nests | The nests and lookups beneath it. |
| since | The first change set id whose documents carry a nest or lookup that ALTER\_PROJECTION added, and null for one declared by ADD\_PROJECTION. The fields, nests and lookups inside an added nest or lookup arrive with it, so their own since is null. |

### Projection change sets

`/projections/<name>/v<n>/change-sets` returns the projection's change log for an administrative tool. It lists the change sets that [`/changelog`](#change-logs) returns for the projection, in the same order, and adds `migration` to each. The route takes no query parameters, so it always returns the whole change log. Suppose the [configuration](#configuration) gives the `migrations` directory a `url` of `https://github.com/acme/refdata/blob/main/migrations`. For the change set that `0002.parks.yaml` adds in [Loading data](https://github.com/acuminous/filby/blob/main/framework/README.md#loading-data), the entry is:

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

`migration.name` is the migration's file name, without its directory. A re-issued change set keeps the original file name. `migration.url` is `null` if the instance has no [configured URL](#migration-links) for the directory, or if the file is missing or ambiguous among its migration directories.

This route and [entity change sets](#entity-change-sets) include `migration`. It is `null` for change sets inserted directly by SQL and for ones that were already in the database before an upgrade from 0.14.0.

### Entity declarations

An entity declaration describes its `ADD_ENTITY` operation and any `ALTER_ENTITY` operations, with the entity and projection names as declared and the field names in canonical form. `GET /entities/Park%20Season/v1`, for the entity in [Enums](https://github.com/acuminous/filby/blob/main/framework/README.md#enums), with the `Parks (Detailed)` projection from [Nests](https://github.com/acuminous/filby/blob/main/framework/README.md#nests) declared, returns:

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
| fields | The fields in declared order, followed by any fields that ALTER\_ENTITY added, with each entry as { name, type, json, key, nullable, since }. type is the PostgreSQL type as written, such as NUMERIC(5,2). For an enum, it is the enum's canonical name, such as customer\_type, followed by \[\] for an array. json is string or number for a field that declares how it is served, as described in [ADD_ENTITY](#add_entity), and null for a field of any other type. key is true for the fields in key, and nullable is false for key fields and for fields declared nullable: false. since is the first change set id whose documents carry a field that ALTER\_ENTITY added, as described in [Adding fields](https://github.com/acuminous/filby/blob/main/framework/README.md#adding-fields), and null for a field declared by ADD\_ENTITY. |
| checks | The declared checks, ordered by name, with each entry as { name, expression }. expression is the SQL as written in the migration. Fields declared nullable: false are described by nullable, not by a check. |
| projections | The projections that read the entity and have not been dropped, as { name, version }, ordered by name then version. A projection listed here prevents [DROP\_ENTITY](#drop_entity). |

An unknown entity produces a `404`. A dropped entity also produces a `404`, because `DROP_ENTITY` removes its declaration and its name and version can be declared again.

### Entity data

Three routes beneath an entity's declaration serve its records. They are for checking data, as described in [Reading an entity's data](https://github.com/acuminous/filby/blob/main/framework/README.md#reading-an-entitys-data). `fetchProjections` does not serve them, and its OpenAPI document does not list them.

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

#### Entity change sets

`/entities/<name>/v<n>/change-sets` lists the change sets that hold a frame for the entity, oldest first. Superseded change sets are left out, as they are from a change log. Each entry has the properties of a [projection change set](#projection-change-sets), including `migration`, and two counts. For the change set that `0002.parks.yaml` adds in [Loading data](https://github.com/acuminous/filby/blob/main/framework/README.md#loading-data), with the same directory `url` as the example there, the entry for the `Park` entity is:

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

#### Entity aggregates

`/entities/<name>/v<n>/aggregate?fby_change_set_id=<id>` returns the entity's records as they stand at the change set, as a JSON array ordered by key. They are the records that [`getAggregates`](#filbygetaggregates) returns for the entity and change set. Each record has its fields under their canonical names, in declared order. A field that `ALTER_ENTITY` added is left out at change set ids below its `since`. A superseded change set is accepted, as `getAggregates` accepts it.

#### Entity deltas

`/entities/<name>/v<n>/delta?fby_change_set_id=<id>` returns one entry for each frame the change set holds for the entity, ordered by key. A change set that holds no frame for the entity returns an empty array.

| Property | Value |
| -------- | ----- |
| action | SET or DELETE. |
| record | What the frame holds, which is every field for a SET and the key fields alone for a DELETE. |
| previous | The record as it stood before the change set, or null when it did not exist. |

`previous` comes from the aggregate at the live change set with the next lower id, whether or not that change set holds a frame for the entity. It is `null` for a record that the aggregate does not hold, including one that an earlier change set deleted. When no live change set has a lower id, every `previous` is `null`. A record set again with the values it already had is still listed, with `previous` equal to `record`, so that a redundant change is visible.

The delta of a superseded change set is served, but its `previous` values can change. They are taken from the change sets that are live now, which may not be the ones the change set followed when it was added. The change set that re-issued it has the same frames, so read that delta instead.

`record` has the fields the entity has at the requested change set, and `previous` has the fields it had at the earlier one. At the first change set to carry a field that `ALTER_ENTITY` added, `record` therefore has the field and `previous` does not.

#### Paging and CSV

`aggregate` and `delta` are paged with `fby_page` and `fby_page_size`. Page numbers start at 1. The page size defaults to 100, and a value above 1000 is reduced to 1000. Both routes send `X-Total-Count`, which counts the records or entries that match the key filters, and `Link`, in the form described under [Response headers](#response-headers).

`fby_format=csv` returns the aggregate as CSV, with `Content-Type: text/csv; charset=utf-8` and the same headers and paging as JSON. Values use the same [CSV format](#csv-responses) as a projection. The first row names the entity's fields at the change set, even on an empty page. The delta is served as JSON only.

### Enum declarations

An enum declaration is `{ name, declaredName, values }`. Suppose you use [`ALTER_ENUM`](#alter_enum) to add `Staff` to the [Customer Type enum](https://github.com/acuminous/filby/blob/main/framework/README.md#enums) when the next change set id is 15. The declaration is then:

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

### Hook declarations

A hook declaration describes its `ADD_HOOK` operation. The name appears exactly as declared, because it is the name an application passes to `subscribe`. Names often contain `/`, so URL-encode the whole name in the path. For the example in [Defining hooks](https://github.com/acuminous/filby/blob/main/framework/README.md#defining-hooks), `GET /hooks/sns%2Fcommence-change-set%2Fparks-v1` returns:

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

### Status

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

`/status` returns `200` regardless of the reported figures. Use polling status to assess the instance and track overdue and exhausted counts to assess delivery across all instances.

### Applied migrations

`/migrations` lists the migrations that have been applied to the database, most recently applied first. Use it to check which migration files a deployment has run, and when. The list covers Filby's own migrations and the migrations from every [configured directory](#configuration), including SQL migrations and others that add no change set. With the directory `url` from the example under [Projection change sets](#projection-change-sets), the entry for `0002.parks.yaml` is:

```json
{
  "namespace": "default",
  "level": 2,
  "comment": "parks",
  "applied": "2024-09-02T09:14:50.873Z",
  "file": {
    "name": "0002.parks.yaml",
    "url": "https://github.com/acme/refdata/blob/main/migrations/0002.parks.yaml"
  }
}
```

| Property | Value |
| -------- | ----- |
| namespace | The numbering sequence the migration belongs to. Filby's own migrations use filby. Yours use default, unless a .marvrc file in their directory names another namespace. |
| level | The number at the start of the migration's file name. A level is used once in a namespace. |
| comment | The description recorded with the migration, which is taken from the rest of its file name. |
| applied | When the migration run that applied the migration started, as an ISO 8601 string in UTC. |
| file | The migration file, as { name, url }, or null when the instance does not have it. |

The database records a migration by its namespace and level, without its file name. Filby finds `file` by looking for that namespace and level in the migration directories of the instance that answers the request. `file` is therefore `null` when none of those directories holds the migration, as happens when the instance runs an older build than the one that applied it. It is also `null` when two of the directories hold a file with that namespace and level. `file.name` is the file name without its directory, and `file.url` is `null` if the instance has no [configured URL](#migration-links) for the directory.

Directories that share a namespace are not told apart in the list, so give each directory a `url` when you need to know which one a file came from. Migrations that one run applies in a namespace have the same `applied` time, or times within a few milliseconds of each other. Entries with the same time are ordered by namespace, then by level with the highest first.

The route is paged with `fby_page` and `fby_page_size`, which work as they do for [entity aggregates and deltas](#paging-and-csv), with the same default and maximum page size. `X-Total-Count` counts every applied migration. A `fby_page` or `fby_page_size` that is not a positive integer produces a `400`.

### Instances

`/instances` lists the instances of the application that are running against the database, in the order they started. Use it to see which versions are live, for example to check that every instance has moved to a new build. Any instance can answer, because the list is read from the database. Two instances, one of them started by a deployment in progress, are listed as:

```json
[
  {
    "id": "0b0e4c4e-7a55-4a0e-9d55-0f3a4a2f6c1e",
    "version": "1.3.0",
    "started": "2026-12-21T08:02:11.482Z",
    "refreshed": "2026-12-24T10:15:11.611Z"
  },
  {
    "id": "5d2b7a90-3c1f-4f57-8a43-9a1de0c8b2f4",
    "version": "1.4.0",
    "started": "2026-12-24T10:14:57.120Z",
    "refreshed": "2026-12-24T10:14:57.120Z"
  }
]
```

| Property | Value |
| -------- | ----- |
| id | An identifier the instance generates each time it starts. |
| version | The [version](#configuration) the instance is running, exactly as it was configured or read from package.json, or null when the instance has none. |
| started | When `filby.init()` first recorded the instance, as an ISO 8601 string in UTC. |
| refreshed | When the instance last refreshed its record, as an ISO 8601 string in UTC. |

An instance records itself when `filby.init()` completes and refreshes the record every minute. `filby.stop()` removes the record, so a stopped instance leaves the list at once. An instance that ends without calling `filby.stop()` leaves its record behind, and the list returns every record. A record that has gone three minutes without a refresh is removed at the next refresh by any running instance, so it leaves the list within about four minutes while another instance is running. Until then it is still listed with its version, and `refreshed` shows how long ago it was last updated. The instance that removes a record emits [`Filby.STALE_INSTANCE_REAPED`](#filbysubscribe) with it. When no instance is running, nothing removes the records. All of these times are measured by the database's clock, so the clocks of the instances do not need to agree.

Filby stores and returns the version as text. It does not parse it or put the versions in order, so any scheme works. An entry carries no application name, so two different applications that share a database appear in one list.

If the database cannot be written to when `filby.init()` records the instance, `init()` still resolves, and the instance tries again each minute. It is missing from the list until an attempt succeeds. The same applies to a refresh that fails. The `filby migrate` and `filby export` commands are not listed.

## Command line

Use Filby's command line tool to check migration files without a database, to apply migrations, and to export a projection as JSON. Commands exit with code 0 on success or 1 on failure.

`validate` and `preview` accept one or more directories, and use `migrations` if you omit them. Neither command validates SQL migration files. `migrate` applies migrations as described in [Deploying](https://github.com/acuminous/filby/blob/main/framework/README.md#deploying). `export` writes the bundles described in [Exporting projections](https://github.com/acuminous/filby/blob/main/framework/README.md#exporting-projections).

### Validate migrations

Use `validate` to check migration files before applying them, including in CI.

```bash
npx filby validate migrations
```

### Preview SQL

Use `preview` to inspect the SQL your migrations will produce. It writes SQL to stdout after validation succeeds. The output follows the supplied directory order and lists migrations in level order within each directory. SQL migration files appear as written.

```bash
npx filby preview migrations
```

### Apply migrations

Use `migrate` to apply pending migrations separately from application startup. Pass a JSON [configuration](#configuration) file with `--config`. Filby applies its own migrations first, then yours, with notifications stopped.

```bash
npx filby migrate --config filby.json
```

### Export a projection

Use `export` to apply pending migrations and write one projection's [bundle](#projection-bundle). Choose a database the export job can update. Notifications stay stopped.

```bash
npx filby export --config filby.json --projection 'Parks@1' --out parks-v1.json
```

| Option | Value |
| ------ | ----- |
| --config | A JSON file holding a Filby [configuration](#configuration). |
| --projection | The projection, as &lt;name&gt;@&lt;version&gt;. |
| --out | The bundle file to write. Missing directories are created. |

Supply all three options. Both the CLI and the in-process [`filby.export(projection)`](#filbyexport) write `DATE` and `TIMESTAMP WITHOUT TIME ZONE` as [strings](#date-types), including when `localDateTypes` is `'pg'`.

A projection declared with `dependencies` is exported in the same way, using the rows its SQL function returns. Filby cannot describe those rows, so the bundle's schema describes each row as an object without listing its properties, and their dates remain strings in the bundle.

## Projection bundle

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

## Database objects

Filby creates and manages:

- Internal tables prefixed `fby_`, holding definitions, change history, notification state and the running instances.
- A data table and aggregate function for each entity version.
- A query function for each projection declared with a `root`. A custom SQL projection's function is written by its author.

Entity tables are named `<entity>_v<n>`, and projection functions are named `get_<projection>_v<n>`. The migration runner uses `migrations` and `migrations_lock` for its bookkeeping. Manage Filby's definitions and data through migrations and the API.

## Migrations

Filby applies its own migrations first, followed by your YAML, JSON and SQL migrations. By default, migrations across all configured directories share one numbering sequence and run in level order. Levels must be unique across those directories; duplicates cause `filby.init()` to fail. 

## Schema and search path

Filby uses the connection's PostgreSQL search path to locate and create database objects. With the default search path, objects are created in the role's own schema if it exists, otherwise in `public`.

To use a different schema, create it and grant the Filby role `USAGE` and `CREATE` permissions. Set the search path either on the database role or in Filby's `database.options`. This applies to every connection Filby opens, including those used for migrations. Use the same search path or schema-qualified names when accessing Filby's objects from other connections. Qualify references to types and functions in other schemas, such as `public`.

```sql
ALTER ROLE filby SET search_path = reference_data;
```

```js
const filby = new Filby({
  database: {
    user: 'filby',
    options: '-c search_path=reference_data',
  },
});
```
