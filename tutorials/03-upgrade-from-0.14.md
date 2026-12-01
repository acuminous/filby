# Upgrade a Filby 0.14.0 project to 1.0.0

Filby 1.0.0 moves to the `@filby/framework` package and updates the database schema when the application calls `init()`. Check the existing data, update your application and verify both the upgrade and a fresh install before deploying. See the [framework changelog](../framework/CHANGELOG.md) for the full list of changes.

## 1. Prepare the database

Filby 1.0.0 requires Node.js 22.15 or later and PostgreSQL 15 or later.

1. Back up the 0.14.0 database and restore it to a separate database. Use the copy to check for duplicate frames and test the upgrade.
2. Save a response from the 0.14.0 service, along with the projection name, version and change set id. You’ll request the same snapshot after upgrading.

### More than one frame for the same key

In 0.14.0, a change set could write several frames for the same entity key. The frame with the highest id supplied the record’s values. Version 1.0.0 requires one frame per key in each change set. If `init()` finds a duplicate, it stops and reports the entity, key and change set.

```
Entity 'VAT Rate v1' has more than one frame with key (type=standard) in change set '2021 VAT Rates'
```

Run this query against the restored database to find duplicates. Replace `vat_rate_v1` with the table for the entity you’re checking and `type` with its key fields.

```sql
SELECT cs.id AS change_set_id, cs.description, x.type, COUNT(*) AS frames, MAX(x.fby_frame_id) AS frame_id_to_keep
FROM vat_rate_v1 x
INNER JOIN fby_data_frame f ON f.id = x.fby_frame_id
INNER JOIN fby_change_set cs ON cs.id = f.change_set_id
GROUP BY cs.id, cs.description, x.type
HAVING COUNT(*) > 1
ORDER BY cs.id;
```

For each duplicate key in a change set, keep the frame identified by `frame_id_to_keep`. For each other frame, delete its row from the entity table first, then its row from `fby_data_frame`. If `init()` already stopped on a duplicate, run it again after correcting the data. It resumes at the failed migration.

## 2. Adapt your SQL

Replace the literal `'POST'` with `'SET'` in SQL functions and views that read or write frame actions. Existing YAML, JSON and CSV migrations still accept `POST`.

If your SQL inserts directly into an entity table, supply the two new columns, `fby_change_set_id` and `fby_action`. If it calls `fby_notify_add_change_set`, pass the change set id as the first argument.

When inserting a change set directly, obtain the id from `fby_next_change_set_id()`. This uses Filby’s counter. The `id` column no longer has a sequence default.

```sql
INSERT INTO fby_change_set (id, effective, description)
VALUES (fby_next_change_set_id(), '2025-04-01T00:00:00Z', '2025 Prices');
```

Put updates to existing functions and views in a new SQL migration. Filby upgrades its own schema before running that migration, so the new columns, action and id function are available. Also test the original SQL files by [replaying the migrations on an empty database](#6-replay-the-migrations-on-an-empty-database).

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

Point the updated application at the restored database and configure its notification handlers to use test destinations. Start the application with migrations enabled.

The first `init()` records your entity definitions in metadata tables and recreates their aggregate functions. It renames `POST` frames to `SET` and rebuilds each entity check with its original name and expression. The checks now apply only to `SET` frames.

In 0.14.0, a backdated change set could have a higher id than a change set that took effect later. The upgrade re-issues out-of-order change sets with new ids and their original descriptions, effective dates and frames. The change log lists the re-issued ids, and Filby schedules `ADD_CHANGE_SET` notifications for them. Clients can still read the original snapshots by id. See [Correcting and re-issuing data](../framework/README.md#correcting-and-re-issuing-data).

Filby no longer uses the pgcrypto extension. The upgrade leaves it installed, so drop it if nothing else in the database needs it.

The upgrade sets `json: string` on existing `BIGINT`, `INT8`, `NUMERIC` and `DECIMAL` fields, including arrays. For clients reading `NUMERIC[]`, the array elements now arrive as strings. See the [application changes](#3-update-the-application) and [field declaration](../framework/README.md#add_entity).

New error messages use the spelling from the migration for fields and enums. For definitions created by 0.14.0, messages use lower-case names because that version did not store the original spelling.

## 5. Verify the upgraded database

1. After `init()` completes, request the projection version and change set id you recorded before the upgrade. Compare the response with the original, taking the date and numeric format changes in step 3 into account.
2. Read the change log of each projection. Re-issued change sets have `reissuedFrom` set to the id of the change set they replace.
3. Once notifications start, call `filby.getNotificationStatus()`. Investigate rising overdue or exhausted counts. If `Filby.NOTIFICATION_ERROR` reports `No subscribers for hook`, check that the application subscribes to that hook. See [Health checks](../framework/README.md#health-checks).

## 6. Replay the migrations on an empty database

Start the updated application against an empty database using the same migration files. Filby runs every migration, including the ones it skipped against the restored database because they had already been applied.

Check older migrations for the following.

- A change set with more than one frame for the same key fails. Remove the extra frames from the file, as you did in the database.
- An `ADD_HOOK` with a `projection` must use the `ADD_CHANGE_SET` or `COMMENCE_CHANGE_SET` event. In 0.14.0, a projection on an `ADD_PROJECTION` or `DROP_PROJECTION` hook was ignored, so remove it.
- A SQL migration that inserts `'POST'` frames, inserts a change set without an id, or inserts rows into an entity table without `fby_change_set_id` and `fby_action`, fails. Change it as described in [Adapt your SQL](#2-adapt-your-sql).
- A `DROP_ENTITY` must include `operation: DROP_ENTITY`, like every other operation.
- Give every `ADD_ENTITY` check a name and an expression. Version 0.14.0 accepted an empty name and created a constraint called `chk_`.
- An `ADD_ENTITY` field of type `BIGINT`, `INT8`, `NUMERIC` or `DECIMAL`, or an array of one, must declare `json`, as described in [ADD_ENTITY](../framework/README.md#add_entity). Add `json: string`, which is what the upgrade records for the existing database.

Edits to old migration files take effect on a fresh install. Use a new migration for any changes an existing database needs.

Check values that Filby 0.14.0 may have converted when loading the data. In 1.0.0, Filby passes values from CSV and inline YAML and JSON to PostgreSQL as written. For example, `007` keeps its leading zeroes in a `TEXT` column, `1.50` keeps its decimal places in a `NUMERIC` column, and a YAML field with no value becomes `NULL`.
