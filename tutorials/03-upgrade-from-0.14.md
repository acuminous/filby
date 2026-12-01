# 3. Upgrade a Filby 0.14.0 project to 1.0.0

Rehearse the upgrade on a copy of your 0.14.0 database. By the end you should be able to read a snapshot from before the upgrade and build a fresh database from the same migration files. The [framework changelog](../framework/CHANGELOG.md) lists the release changes.

## 1. Prepare the database

1. Check the runtime. Filby 1.0.0 requires Node.js 22.15 or later and PostgreSQL 15 or later.
2. Back up the 0.14.0 database and restore it to a separate database for the rehearsal. Use the restored copy for the checks and corrections below.
3. On the restored copy, check for duplicate frames using the query below.
4. Identify SQL functions, views and migrations that use the old schema. Prepare the [SQL changes](#2-adapt-your-sql) for deployment with 1.0.0.

### More than one frame for the same key

In 0.14.0, a change set could write several frames for the same entity key. The frame with the highest id supplied the record’s values. Version 1.0.0 requires one frame per key in each change set. If it finds duplicates, `init()` stops before converting the entity tables and reports the first duplicate.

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

For each duplicate key in a change set, keep the frame identified by `winning_frame_id`. For each of the other frames, delete its row from the entity table first, then its row from `fby_data_frame`. If the upgrade has already stopped on a duplicate, call `init()` again after correcting the data. It resumes at the step that failed.

## 2. Adapt your SQL

Replace the literal `'POST'` with `'SET'` in SQL functions and views that read or write frame actions. Existing YAML, JSON and CSV migrations still accept `POST`.

If your SQL inserts directly into an entity table, supply the two new columns, `fby_change_set_id` and `fby_action`. If it calls `fby_notify_add_change_set`, pass the change set id as the first argument.

When inserting a change set directly, obtain the id from `fby_next_change_set_id()`. This uses Filby’s counter. The `id` column no longer has a sequence default.

```sql
INSERT INTO fby_change_set (id, effective, description)
VALUES (fby_next_change_set_id(), '2025-04-01T00:00:00Z', '2025 Prices');
```

Deploy changes to functions and views in a new SQL migration with 1.0.0. During `init()`, Filby upgrades its own schema before running your migration, so the new columns, action and id function are available. Existing databases skip SQL migrations they have already applied. Check those files separately by [replaying them on an empty database](#6-replay-the-migrations-on-an-empty-database).

Filby records the migration file of a change set only when `ADD_CHANGE_SET` adds it. A change set inserted with SQL therefore has a `migration` of `null` in its projection's [change sets](../framework/README.md#projection-change-sets).

## 3. Update the application

Replace the old package in your application, then update imports to use `import { Filby } from '@filby/framework'`.

```bash
npm uninstall filby
npm install @filby/framework@^1.0.0
```

| Change | What to do |
| ------ | ---------- |
| Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED replaces the old event name HOOK_ATTEMPTS_EXHAUSTED. Its payload changes from a notification with an err property to { error, notification }. | Subscribe using the Filby constant and read both properties from the payload. Remove references to the discontinued ErrorNotification type. |
| Filby.NOTIFICATION_ERROR now fires after every failed delivery attempt, and on polling or database connection errors. | Check whether the payload contains a notification to distinguish delivery failures from the other errors. See [Monitoring failures](../framework/README.md#monitoring-failures). |
| A notification for a hook with no subscriber counts as a failed attempt and is retried. In 0.14.0 it was discarded. | Subscribe to every hook you declare, or drop the hooks you no longer use. |
| getChangeLog returns change sets in id order, oldest first. | Remove any sorting you added to work around the previous order. |
| getAggregates rejects when the change set does not exist, instead of returning an empty array. | Handle the rejection. |
| withTransaction runs its callback in a transaction, which is rolled back if the callback throws. In 0.14.0 each statement was committed as it ran. | Check any code that relied on earlier statements being kept after a later one failed. |
| Deleting a change set with SQL also deletes its rows from the entity tables. | Delete a superseded change set and its re-issue in the same statement. See [Correcting and re-issuing data](../framework/README.md#correcting-and-re-issuing-data). |
| In TypeScript, getProjection, getChangeSet and getCurrentChangeSet can return undefined. | Handle the undefined case. |
| The scoped package exports only its public entry point. | Replace imports of internal files such as filby/lib/helpers.js. CommonJS can use require('@filby/framework'). See the [TypeScript settings](../framework/README.md#getting-started). |
| DATE and TIMESTAMP WITHOUT TIME ZONE now return strings. For example, under TZ=UTC the HTTP representation of a date changes from 2026-07-01T00:00:00.000Z to 2026-07-01. | Read dates and local timestamps as strings, or set localDateTypes to 'pg' for node-pg’s previous conversion. See [Configuration](../framework/README.md#configuration). |
| getAggregates returns the elements of a NUMERIC\[\] or DECIMAL\[\] field as strings, as it returns a single NUMERIC value. In 0.14.0 the elements were numbers, which could not hold every digit. | Read the elements as strings. |

## 4. Start the application against the copy

Record a projection name, version, change set id and response from the 0.14.0 service. Point the updated application at the restored database and direct its notification handlers to test destinations. Start it with migrations enabled.

The first `init()` records your entity definitions in metadata tables and recreates their aggregate functions. It renames `POST` frames to `SET` and rebuilds each entity check with its original name and expression. The checks now apply only to `SET` frames.

In 0.14.0, a backdated change set could have a higher id than a change set that took effect later. The upgrade re-issues out-of-order change sets with new ids and their original descriptions, effective dates and frames. The change log lists the re-issued ids, and Filby schedules `ADD_CHANGE_SET` notifications for them. Clients can still read the original snapshots by id. See [Correcting and re-issuing data](../framework/README.md#correcting-and-re-issuing-data).

Filby no longer uses the pgcrypto extension. The upgrade leaves it installed, so drop it if nothing else in the database needs it.

The upgrade sets `json: string` on existing `BIGINT`, `INT8`, `NUMERIC` and `DECIMAL` fields, including arrays. For clients reading `NUMERIC[]`, the array elements now arrive as strings. See the [application changes](#3-update-the-application) and [field declaration](../framework/README.md#add_entity).

New error messages use the spelling from the migration for fields and enums. For definitions created by 0.14.0, messages use lower-case names because that version did not store the original spelling.

## 5. Verify the upgraded database

After the first `init()`:

1. Read the change log of each projection. Re-issued change sets have `reissuedFrom` set to the id of the change set they replace.
2. Once notifications start, call `filby.getNotificationStatus()`. Investigate rising overdue or exhausted counts. If `Filby.NOTIFICATION_ERROR` reports `No subscribers for hook`, check that the application subscribes to that hook. See [Health checks](../framework/README.md#health-checks).
3. Request the projection version and change set id you recorded before the upgrade. Compare the response with the original, allowing for the date and numeric representations listed in step 3.

## 6. Replay the migrations on an empty database

Start the updated application against a second, empty database using the same migration files. This exercises older files that the upgrade skipped because the 0.14.0 database had already applied them.

If a migration fails, check for these changes in 1.0.0.

- A change set with more than one frame for the same key fails. Remove the extra frames from the file, as you did in the database.
- An `ADD_HOOK` with a `projection` must use the `ADD_CHANGE_SET` or `COMMENCE_CHANGE_SET` event. In 0.14.0, a projection on an `ADD_PROJECTION` or `DROP_PROJECTION` hook was ignored, so remove it.
- A SQL migration that inserts `'POST'` frames, inserts a change set without an id, or inserts rows into an entity table without `fby_change_set_id` and `fby_action`, fails. Change it as described in [Adapt your SQL](#2-adapt-your-sql).
- A `DROP_ENTITY` must include `operation: DROP_ENTITY`, like every other operation.
- Give every `ADD_ENTITY` check a name and an expression. Version 0.14.0 accepted an empty name and created a constraint called `chk_`.
- An `ADD_ENTITY` field of type `BIGINT`, `INT8`, `NUMERIC` or `DECIMAL`, or an array of one, must declare `json`, as described in [ADD_ENTITY](../framework/README.md#add_entity). Add `json: string`, which is what the upgrade records for the existing database.

Filby does not compare your migration files with the versions it has already applied, so you can correct old files without affecting existing databases.

A new database may also hold slightly different values from one loaded by 0.14.0. CSV cells and inline YAML and JSON values are now passed to PostgreSQL as written, so `007` stays `007` in a `TEXT` column and `1.50` stays `1.50` in a `NUMERIC` column, and a YAML field with no value is stored as `NULL` rather than an empty string.
