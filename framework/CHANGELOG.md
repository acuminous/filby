# Changelog

## 1.1.0

You can now read several projections at the same point in time, check which migrations a database has applied and see which versions of your service are running.

### Upgrading from 1.0.2

This release adds migration `030.create-fby-instance.sql`. By default, `filby.init()` applies it at startup. If you use `filby.init({ migrate: false })`, [apply the migration](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#apply-migrations) before starting the service. If the service runs under a separate database role, it needs permission to read, insert, update and delete rows in `fby_instance` for instance reporting.

### Reading data at a point in time

- [`GET /changeset`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#change-set-in-force) on the projection API returns the latest change set in force across the service. Use its ID to read a consistent snapshot across several projections, or supply `projection` and `version` to query one projection. The optional `at` parameter accepts a past or future ISO 8601 timestamp with a time zone offset and defaults to the database’s current time. Clients must revalidate cached responses because a backdated change can alter the result (#537).
- A projection request with `fby_at` redirects to the change set in force at that time. Supplying both `fby_at` and `fby_change_set_id` returns HTTP 400 (#537).
- In JavaScript, call `filby.getChangeSetInForce()` for the current change set across the service. Pass `{ projection, at }` to specify a projection, a time or both. The method accepts a `Date` or an ISO 8601 timestamp. If no change set is in force, it resolves to `undefined` and the HTTP route returns 404. `filby.getCurrentChangeSet(projection)` is unchanged (#537).

### Monitoring deployments

- [`GET /migrations`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#applied-migrations) on the admin API lists applied migrations, newest first, including Filby’s own migrations and those that add no change set. Each entry identifies the migration by namespace and level and records when it ran. Filby includes the filename when the responding instance finds a unique match and a link when the directory also has a configured URL. Use `fby_page` and `fby_page_size` to page through the results (#490).
- [`GET /instances`](https://github.com/acuminous/filby/blob/main/framework/REFERENCE.md#instances) lists each instance’s ID, application version, start time and last refresh. Set `version` explicitly or let Filby read it from `package.json` in the working directory. If neither supplies a version, the route reports `null` (#518).
- Each instance refreshes its record every minute and removes it on `stop()`. If a record goes more than three minutes without a refresh, another instance can remove it and emit `Filby.STALE_INSTANCE_REAPED` with the removed record in `{ instance }`. An instance that temporarily lost its database connection can reappear on its next refresh. The `InstanceRecord` and `StaleInstanceReaped` types describe the event data (#518).

## 1.0.2

- Applying a change set fails when PostgreSQL would alter a value to fit its field, instead of storing a different value from the one written. Previously `1.505` was stored as `1.51` in a `NUMERIC(7,2)` field, fractional seconds were rounded in fields such as `TIMESTAMPTZ(0)` and `TIME(0)`, and trailing spaces beyond the length of a `VARCHAR(n)` field were removed. The error names the migration, the entity, the field and the value. A migration that has already been applied is not run again, so stored data does not change. A migration that has not been applied and relies on rounding now fails until the rounded value is written out (#485).
- Applying a change set fails when a value for a field with a time zone has no zone or offset, instead of storing an instant that depends on the time zone of the database session. Previously `2027-07-01 13:30:00` in a `TIMESTAMP WITH TIME ZONE` field was stored as 13:30 UTC on one server and 12:30 UTC on a server set to `Europe/London`. The check covers `TIMESTAMP WITH TIME ZONE`, `TIME WITH TIME ZONE`, `TSTZRANGE` and `TSTZMULTIRANGE` fields and their arrays. Write `Z`, an offset such as `+01:00`, or a zone name such as `Europe/London`. Values such as `infinity` still pass. A migration that has not been applied and holds a value with no zone now fails until a zone is added (#502).
- This release adds a Filby migration. A service that starts with `init({ migrate: false })` rejects until the migration has been applied.

## 1.0.1

- The reference half of the README moves to `REFERENCE.md`, which the package now includes. npm shows about 65,000 characters of a README, so the page for 1.0.0 stopped part-way through the JavaScript API (#483).

## 1.0.0

### Upgrading from 0.14.0 to 1.0.0

This release contains breaking changes. Filby converts a 0.14.0 database the first time `init()` runs, but some data, SQL and application code may need changing first. Follow [Upgrading from 0.14.0 to 1.0.0](README.md#upgrading-from-0140-to-100) in the README.

### Changed

- Filby requires Node.js 22.15 or later and PostgreSQL 15 or later.
- Filby is published as `@filby/framework` instead of `filby` (#384).
- Filby no longer supports per-directory `permissions`. Replace each `{ path, permissions }` entry in `migrations` with the path as a string or an object containing exactly `path` and `url`. Filby also rejects unknown settings at the top level and in `notifications`. See [Application changes](https://github.com/acuminous/filby/blob/main/tutorials/01-upgrade-from-0.14.md#application-changes) for examples.
- Filby is an ES module. A CommonJS application can still `require('@filby/framework')`. The package exports only itself, so files inside it, such as `filby/lib/helpers.js`, can no longer be loaded. A TypeScript project that compiles to CommonJS must set `module` to `commonjs`, or to `nodenext` with TypeScript 5.8 or later (#46).
- The `POST` frame action is renamed to `SET`. YAML, JSON and CSV migrations may still say `POST`, but SQL must use `'SET'` (#77).
- A CSV `source` is read from the directory of its migration file, instead of the directory the application was started in, so migrations load from any working directory (#11).
- A frame with an `action` applies it to every row of its CSV source, and reads a column named `action` as a field. Previously the column supplied each row's action and the frame's was ignored. A frame without an `action` still takes each row's action from an `action` column that comes first (#103).
- A change set may contain only one frame for each key of an entity (#6).
- Adding a change set with an earlier effective date than existing ones re-issues the later change sets with new ids, so ids always follow effective dates. The originals keep their data but leave the change log. Change sets are re-issued once per migration file, rather than after each change set (#4, #99, #357).
- Change set ids come from a counter instead of a sequence, so a failed migration leaves no gap and every database built from the same migrations gives its change sets the same ids. `fby_change_set.id` no longer has a default, so SQL that inserts a change set must take its id from `fby_next_change_set_id()` (#242).
- Aggregates take each record from the change set with the latest effective date, rather than from the most recently added frame (#3).
- Deleting a change set with SQL also deletes its rows from the entity tables (#6, #25).
- Entity checks apply only to `SET` frames, so they no longer block deletes. SQL that inserts rows into an entity table must supply the new `fby_change_set_id` and `fby_action` columns (#6, #225).
- Filby records the names of each entity's table and aggregate function in the new `fby_entity.table_name` and `fby_entity.aggregate_function` columns. It records the name of each projection's function in the new `fby_projection.function_name` column. The upgrade fills the columns in for existing entities and projections. SQL that inserts an entity or a projection must supply them, as Filby builds them and before PostgreSQL truncates them to 63 bytes (#365).
- `getChangeLog` returns change sets in id order, oldest first (#19).
- `getAggregates` rejects when the change set does not exist, instead of returning an empty array (#49).
- `DATE` and `TIMESTAMP WITHOUT TIME ZONE` values and their arrays are returned as strings, such as `2026-07-01` and `2026-07-01T10:00:00`, instead of `Date` objects in the process time zone, so they no longer depend on `TZ`. This changes the values returned by `getDocuments`, `getAggregates` and the HTTP routes, and written by `filby export`. The OpenAPI document describes a `DATE` with the `date` format and a `TIMESTAMP WITHOUT TIME ZONE` as a string with no format. The new `localDateTypes` option set to `'pg'` restores node-pg's conversion, except in `filby export` and `filby.export` (#306).
- `Filby.NOTIFICATION_ERROR` is emitted after every failed delivery attempt. The `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` payload is now `{ error, notification }`, and the `ErrorNotification` type is removed (#16). The event itself is now named `'HOOK_MAX_ATTEMPTS_EXHAUSTED'` to match its constant, instead of `'HOOK_ATTEMPTS_EXHAUSTED'` (#307).
- A notification for a hook with no subscriber counts as a failed attempt and is retried, instead of being discarded (#15).
- An `ADD_HOOK` with a `projection` must use a change set event, and `DROP_ENTITY` requires `operation` (#29).
- Notifications pause on every instance while migrations run (#101).
- Filby counts a delivery attempt when it claims a notification, then runs the handlers without holding a database connection or transaction, and records the result separately. A migration no longer waits for running handlers. A notification whose process stops during delivery is released after `notifications.handlerTimeout` plus five seconds and retried (#307).
- Filby no longer uses the pgcrypto extension, so `init()` no longer needs permission to create extensions. The upgrade leaves the extension installed (#23).
- `DROP_PROJECTION` keeps the projection's name and version, and `ADD_PROJECTION` rejects them from then on. Documents already served from a dropped projection's URLs therefore never change. The projection routes and the change log respond with `410` for a dropped projection. `getProjections`, `getProjection`, the OpenAPI document and `filby export` leave it out. `getProjections` also returns projections ordered by name then version. Projections dropped before the upgrade were not recorded, so their names and versions can still be reused (#243).
- Migration errors quote names as they were written, and explain when two names clash because they only differ in case or spacing (#185).
- Migration errors explain when an entity, projection or enum cannot be added because PostgreSQL truncates its object names to 63 bytes, which makes them the same as those of an existing definition, and name both definitions (#251).
- Errors about a missing entity or projection suggest the names that do exist (#26, #49).
- When `DROP_ENTITY` is blocked, the error names the projections that depend on the entity or the change sets that contain data for it, instead of reporting a foreign key violation on Filby's internal tables (#312).
- `ADD_PROJECTION` and `ALTER_PROJECTION` reject a parameter whose name begins with `fby_`, in any case. A projection's HTTP route keeps that prefix for Filby's own query parameters, which are `fby_change_set_id`, `fby_page`, `fby_page_size` and `fby_format`. A projection can therefore declare a parameter named `page` and still be paged over HTTP. The function Filby generates for a projection names its own arguments `p_fby_change_set_id`, `p_fby_page_offset` and `p_fby_page_size`, so a parameter may also be named `change_set_id`, `page_offset` or `page_size` (#253, #397, #469).
- `ADD_PROJECTION` and `ALTER_PROJECTION` reject a parameter with the same name as a bound of a `range` parameter, such as `rate_from` beside a range parameter named `rate` (#469).
- A change set row that PostgreSQL rejects is reported with the migration file and the row's location (#157).
- Change set data is loaded in batches, so a 20,000 row CSV loads in seconds rather than about 30 seconds (#37).
- Each batch of change set rows is inserted with one statement, so a 20,000 row CSV uses about 20 transaction ids rather than one per row. If a batch fails, its rows are inserted one at a time to report the failing row (#260).
- Change logs and aggregates are read through new indexes and tables, so their cost grows with the number of change sets rather than the number of frames (#35, #36, #38).
- An enum field type may be written as the enum was declared, such as `Amenity Category` (#190).
- A `BIGINT`, `INT8`, `NUMERIC` or `DECIMAL` field, or an array of one, must declare `json: string` or `json: number`, which decides whether its values are served as strings or as numbers. A number drops trailing zeros, so a stored `20.00` is served as `20`. `json: number` needs a `NUMERIC` or `DECIMAL` type with a precision of 15 or less, and limits a `BIGINT` to the integers a number holds exactly, so a migration that loads a value outside them fails. The choice applies to projection documents, CSV, `getDocuments`, `getAggregates`, the entity data routes and exported bundles. The OpenAPI document describes each field to match, and each field of an entity declaration reports `json`. A custom SQL projection still serves what its function returns. A database upgraded from 0.14.0 records `string` for its existing fields, so `getAggregates` now returns the elements of a `NUMERIC[]` field as strings rather than numbers. Migration files that are run again to build a new database need `json` added (#435).
- The example application is a single TypeScript Hono application, with holiday park data, in `examples/holiday-park` (#65, #175, #179, #187, #192, #200, #205, #208, #209, #211, #264, #265, #266).
- The published package contains only `index.js`, `index.d.ts`, `bin`, `lib`, `migrations`, the changelog, the README and the licence. It no longer includes the tests or the repository's tool configuration (#247).

### Added

- Projections declared in YAML, with a `root` entity, `parameters`, `order` and `paging`. Filby generates the projection's SQL function (#63).
- Parameters with `gt`, `gte`, `lt` and `lte` matches (#161), `contains` and `in` matches on array fields (#215), and paths that filter on nested or looked-up records (#216).
- `nest` and `lookup` in projections, to include related records as lists or single objects, to any depth. A lookup can declare nests and lookups of its own (#104, #163, #177, #191, #468).
- `ADD_PROJECTION` rejects a nest or lookup whose `on` map joins two fields of different types. Joining `INTEGER` to `BIGINT` would otherwise return empty nests and null lookups, and joining `TEXT` to `INTEGER` would make every request for the projection fail (#304).
- `ADD_PROJECTION` rejects `paging` whose `page_size` is greater than its `page_max`, whether the projection is declared with a root or with `dependencies`. The OpenAPI document would otherwise publish a default page size above its maximum, and requests without `fby_page_size` would be capped to `page_max` (#313, #316).
- Projections declared with `dependencies` now support `paging`. Every projection accepts `fby_page` and `fby_page_size` together or separately over HTTP. Both are optional. Each value supplied must be a positive integer or Filby returns HTTP 400. The OpenAPI document lists both parameters for every projection. `getDocuments` uses `pageOffset` and `pageSize`. The projection’s `paging` setting supplies the default and maximum page sizes. Omitting it leaves both unset (#316, #397).
- `fields` in projections, to choose which fields a document carries, and `{ field, as }` to rename them (#199, #213).
- `filby.getDocuments`, which returns a projection's documents with their nests and lookups, or the rows of a projection declared with `dependencies` (#104, #336).
- `filby.fetchProjections`, a framework-independent HTTP handler for change logs, projections and the list of projections. Its `ETag` header is the change set's `entityTag` in double quotes (#59, #180, #244).
- Change log responses send `Cache-Control: no-cache`, so caches check with Filby before reusing them. Projection and change log responses answer a matching `If-None-Match` with `304 Not Modified` (#245).
- A generated OpenAPI document at `/openapi.json`, describing each projection's route, parameters, paging and response schema (#64).
- `filby.fetchProjections` answers `HEAD` requests with the status and headers a `GET` would return, and no body. Other methods receive `405` with `Allow: GET, HEAD` (#256).
- The redirect to the current change set, the projection list and the OpenAPI document send `Cache-Control: no-cache`, so every response from `filby.fetchProjections` states its caching. Every error response from any of Filby's HTTP handlers sends it too. A browser or CDN that applied its own default could otherwise keep redirecting to an earlier change set, or keep serving an error after its cause had gone (#396).
- `fby_format=csv` on a projection's HTTP route serves its documents as CSV, so a projection can be a feed for a system that fetches a CSV file on a schedule. Only a projection without nests can be served as CSV, and each field of a lookup becomes a column named by its path, such as `<lookup>.<field>`. Filters, paging, the redirect to the current change set and the response headers work as they do for JSON. The OpenAPI document lists `fby_format` for every projection, and the `text/csv` response for those that can serve it (#404).
- `filby export`, which writes a projection's documents at every change set to a bundle (#181).
- `filby.export(projection)`, which returns the bundle that `filby export` writes, so an application can export a projection in process. Like the command, it writes `DATE` and `TIMESTAMP WITHOUT TIME ZONE` values as strings whatever `localDateTypes` is set to. The new `Bundle` type describes the result (#337).
- `filby.fetchAdmin`, an HTTP handler for administrative tools. It serves the projections the migrations declared: the root entity, dependencies, selected fields and aliases, order, parameters, paging, nests and lookups. It takes the same options as `filby.fetchProjections` and serves its own OpenAPI document. The example application mounts it at `/admin` (#341, #398).
- `filby.fetchAdmin` also serves the entities: their fields with each type, key and nullability, their checks, and the projections that read them (#342).
- `filby.fetchAdmin` also serves every enum at `/enums`, and one enum at `/enums/<name>`, as its canonical name and its values in declared order, including values added by `ALTER_ENUM` (#343).
- The enum declaration also gives `declaredName`, the enum's name as written in `ADD_ENUM`, such as `Customer Type`. A tool can show it to people in place of the canonical `name`. An enum that was in the database before the upgrade from 0.14.0 has its canonical name in both (#416).
- `filby.fetchAdmin` also serves the hooks the migrations declared, at `/hooks` and `/hooks/<name>`, with each hook's description, event and projection (#344).
- `filby.fetchAdmin` also serves the delivery status of every hook at `/status`, and of one hook at `/hooks/<name>/status`: the projections it has notified, when each last succeeded, and the notifications still pending, with their attempts and whether they are exhausted. It also reports how many handlers subscribe to the hook on the instance that answered, and the maximum attempts that instance gives a notification. Status responses are not cached (#346, #398, #459).
- `/status` also serves the figures from `filby.getNotificationStatus()` as `notifications`, so a tool can read them without a route that the application writes. `notifications.counts` holds the pending, claimed, overdue and exhausted counts, which are read from the database and are the same from every instance. `notifications.instance` holds what the instance that answered keeps in memory: whether polling has started, the poller state, the last successful poll, the failures since then and the last error. The route does not judge whether the application is healthy, so a health check stays in the application (#366).
- Each change set records the name of the migration file whose `ADD_CHANGE_SET` added it, and a re-issued change set keeps the name of the change set it re-issues. `filby.fetchAdmin` serves a projection's change sets at `/projections/<name>/v<n>/change-sets`, as the entries of `/changelog` with `migration` added to each. `migration` is `null` for a change set inserted by a SQL migration, and for every change set that was in the database before the upgrade from 0.14.0. `/changelog` and `getChangeLog` do not return it (#403).
- `filby.fetchAdmin` also serves an entity's records, so that a person or a tool can check data without going through a projection. `/entities/<name>/v<n>/change-sets` lists the change sets that hold a frame for the entity, with the number of records each one set and deleted and its migration file. `/entities/<name>/v<n>/aggregate` returns the records as they stand at a change set. `/entities/<name>/v<n>/delta` returns what a change set changed, with each record beside the record as it stood before. Each key field of the entity is a query parameter that narrows all three routes. The aggregate and the delta are paged, and the aggregate can be served as CSV. `filby.fetchProjections` does not serve these routes, because clients read projections (#411, #461).
- An entry in the `migrations` configuration may be `{ path, url }`, where `url` is the `http` or `https` address at which the directory's files can be read, such as a folder on a source control website. `filby.fetchAdmin` serves a change set's `migration` as `{ name, url }`, on a projection's change sets and on an entity's. `url` is the directory's address, a slash and the encoded file name, so a tool can link a change set to its file. It is `null` when the directory is given as a path alone, when none of the configured directories held the file as Filby started, and when more than one of them holds a file of that name. Filby works the address out for each request and records nothing about it (#437).
- `filby migrate`, which applies outstanding migrations and exits, and `init({ migrate: false })`, which starts an instance without applying migrations and rejects if any are outstanding (#236).
- `filby validate` and `filby preview`, which check migrations and show their SQL without a database (#47).
- A published JSON Schema for migration files, for editor validation and completion (#48).
- The `COMMENCE_CHANGE_SET` hook event, which fires when a projection's current change set changes. Adding the hook or a projection schedules notifications for future change sets that were loaded earlier (#55, #241).
- `notifications.listen`, which delivers notifications as soon as they are scheduled rather than at the next poll (#57).
- `notifications.handlerTimeout`, and an `AbortSignal` passed to each handler (#22).
- `filby.getNotificationStatus()`, for health checks. Its `overdue` and `exhausted` counts do not overlap, and notifications being delivered are counted as `claimed` (#58, #261, #307).
- `ALTER_ENUM`, which adds values to an existing enum (#62).
- Each value that `ALTER_ENUM` adds records `since`, the next change set id. The enum declaration gives each value as `{ value, since }`, where `since` is `null` for a value declared by `ADD_ENUM`. Unlike the `since` of a field, it only records when the value became available and changes nothing about documents (#395).
- `ALTER_ENTITY`, which adds fields to an existing entity version without a new version. Each added field records `since`, the next change set id. Documents and aggregates at earlier change set ids leave the field out, so responses already cached stay identical. Projection levels that do not declare `fields` carry the field from `since` onwards. The entity declaration gives each field's `since`, and the OpenAPI document marks an added property with `x-filby-since` and does not require it (#355).
- `ALTER_PROJECTION`, which adds fields, nests, lookups and parameters to an existing projection version without a new version. Each added field, nest and lookup records `since`, the next change set id, and documents at earlier change set ids leave it out. Added parameters work at every change set id. A new nest or lookup adds its entity to the projection's dependencies. The projection declaration gives each field entry, nest, lookup and parameter a `since`, and the OpenAPI document marks added properties with `x-filby-since` and does not require them (#356).
- `timezone` on a change set, so `effective` can be a calendar date (#102).
- `nullable: false` on entity fields, which `SET` frames must then supply, and shorter equivalent forms of the DSL (#51, #305).
- `since` on `getChangeLog`, to read only newer change sets (#56).
- Frame actions in any case, and an `action` on a CSV source frame that applies to every row (#103).
- CSV sources with a `.tsv` extension, read as tab-separated (#214).
- A CSV source gives each row's action in an `fby_action` column when its frame has no `action`. The header may be in any case, such as `FBY_ACTION`, and in any position. No field name can begin with `fby_`, so an entity with a field named `action` can be loaded from CSV (#254, #429).
- TypeScript infers the payload of a `Filby.NOTIFICATION_ERROR` or `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` listener, and a hook handler's notification, without a type argument. The new `MaxAttemptsExhausted` type describes the exhausted event's payload, whose `notification` is always present (#338).

### Fixed

- Calling `startNotifications` twice no longer starts a second poller that cannot be stopped (#21).
- `withTransaction` runs its callback in a real transaction, so two instances can no longer deliver the same notification (#13).
- A `withTransaction` callback that throws, or a rejected API call such as `getDocuments` with an unknown parameter, returns its connection to the pool instead of closing it. The connection is closed only when the rollback itself fails. A connection that the server terminates during the callback no longer raises an uncaught error (#308).
- A failed poll or a pool error is reported as `Filby.NOTIFICATION_ERROR`, instead of stopping polling or exiting the process (#14, #17).
- A handler that throws `undefined` or `null` has its attempt counted and its error recorded, so the notification backs off and is eventually exhausted. A notification whose process stops before the result is recorded also has its attempt counted, so it too is eventually exhausted. Previously both were claimed again at every poll without counting the attempt (#307).
- Due notifications are delivered in the order they fell due (#307).
- A `Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED` listener that throws no longer exits the process (#16).
- Delivering a notification for one projection no longer discards the delivery records of other projections on the same hook (#18).
- `unsubscribe(event)` without a handler removes every handler, as documented (#20).
- `stop()` may be called more than once. Later calls, including concurrent ones, return the first call's promise instead of rejecting with `Called end on pool more than once` (#309).
- An invalid or negative `notifications` duration is rejected when Filby is constructed (#134).
- A `notifications.maxAttempts` below 1 is rejected when Filby is constructed. Previously 0 meant 10 attempts and a negative value meant no notification was ever delivered (#258).
- A zero `notifications.interval` or `notifications.handlerTimeout` is rejected when Filby is constructed. Previously a zero interval polled the database continuously and a zero handler timeout aborted every handler as soon as it started. Use a small positive value such as `10ms` instead (#259).
- CSV cells are passed to PostgreSQL as written, so `007` keeps its leading zeros in a `TEXT` column. An empty cell is stored as `NULL` (#7).
- Inline YAML and JSON data values are passed to PostgreSQL as written, so `007` keeps its leading zeros in a `TEXT` column, `1.50` keeps its scale in a `NUMERIC` column and large integers keep their precision. Nested maps and lists are still stored as JSON (#240).
- A YAML field with no value is stored as `NULL` rather than an empty string, and a nested map or list is stored as JSON (#8).
- A CSV source with a single column loads (#152).
- A frame that has both `source` and `data` is rejected, instead of loading the CSV and ignoring the inline rows (#248).
- `filby.fetchProjections` accepts a `basePath` that ends with a slash, so `'/api/'` serves the same routes as `'/api'`. Previously every route responded with `404`. The OpenAPI document's server URL leaves the slash out (#257).
- A projection route reads the projection, the change set and the documents in one transaction, and holds a share lock on the projection's row until it responds. A `DROP_PROJECTION` migration that reaches the projection during a request waits for the request to finish. A request that arrives while a drop is in progress waits for the migration to finish, then responds with `410` if the drop committed. Previously a drop that committed part way through a request could make it respond with `500` (#314).
- An error in a CSV row reports the row number a spreadsheet shows for it, with the header as row 1 and blank rows counted. Previously a blank row or a cell that spans several lines made every later error report the wrong row. A CSV header that repeats a column name is now rejected (#255).
- An entity check with an empty name or an empty expression is rejected by validation. Previously an empty name created a constraint called `chk_`, and an empty expression failed in PostgreSQL with a syntax error that did not name the check (#262).
- A projection parameter with a `prefix` match on a field that is not text, such as an `INTEGER`, a timestamp or an enum, is rejected with an error that names the projection, the parameter, the field and its type. Previously the migration failed in PostgreSQL with `function starts_with(integer, integer) does not exist` (#310).
- An entity field whose name begins with `fby_`, such as `fby_action` or `FBY Action`, is rejected with an error that names the entity and the field. Filby adds its own `fby_` columns to every entity table, so previously the migration could fail in PostgreSQL with `column "fby_action" specified more than once` (#311).
- Field types such as `NUMERIC(10,2)`, `TEXT[]` and schema-qualified types are accepted (#9).
- `DROP_ENUM` and `ALTER_ENUM` find an enum by the name it was declared with (#145).
- An array of an enum is served as an array of strings (#196), including an enum added by another process after the instance started (#236).
- A custom SQL projection requested with a page past the end reports the real `X-Total-Count` and a `Link` header to the previous page, as projections declared with a root already did (#250).
- `getAggregates` works for entities whose names need quoting (#27).
- Enums, enum values, entities, projections and hooks whose names contain `%` or `\` can be used in migrations. Previously adding, altering or dropping them failed with an unrelated PostgreSQL error such as `too few parameters specified for RAISE`, even when nothing was wrong. Errors such as `Hook '100% coverage' already exists` now report the name as written (#252).
- Filby no longer changes the shared Handlebars module used by the host application (#24).
- `index.d.ts` matches the code (#31), and is now generated from the code's JSDoc, so the two cannot drift apart (#50).
- `index.d.ts` accepts notification handlers that return nothing, so a synchronous handler compiles in TypeScript, and no longer lists `disabled` as a poller state (#249).
