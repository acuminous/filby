# Upgrade a Filby 0.14.0 project to 1.0.0

Filby 1.0.0 moves to the `@filby/framework` package. It upgrades the database schema the first time the application calls `init()`.

Filby 1.0.0 requires Node.js 22.15 or later and PostgreSQL 15 or later.

## 1. Take a copy and a reference response

1. Back up the 0.14.0 database and restore it to a separate database, the copy.
2. Create an empty database on the same server.
3. Request a projection from the 0.14.0 service and save the response. Note the projection name, version and change set id.

## 2. Update the application

1. Replace the package.

   ```bash
   npm uninstall filby
   npm install @filby/framework@^1.0.0
   ```

2. Change imports to `import { Filby } from '@filby/framework'`.
3. Apply each row of [Application changes](#application-changes) that affects your code.

## 3. Update the migration files

1. Run the validator.

   ```bash
   npx filby validate migrations
   ```

2. Fix any problems it reports and run it again. It reports one problem per file, so repeat until it exits with code 0.

   | Message | Fix |
   | ------- | --- |
   | must specify 'json' as 'string' or 'number' | Add `json: string` to the field. The upgrade records the same setting for the existing database. See [ADD_ENTITY](../framework/REFERENCE.md#add_entity). |
   | must have required property 'operation' | Add `operation: DROP_ENTITY` to the entry. |
   | checks must NOT have an empty property name | Give the check a name. |
   | event must be equal to one of the allowed values 'ADD_CHANGE_SET' or 'COMMENCE_CHANGE_SET' | Remove `projection` from the `ADD_PROJECTION` or `DROP_PROJECTION` hook. Version 0.14.0 ignored it. |
   | ENOENT: no such file or directory, naming a CSV file | Give `source` as a path from the migration file's directory. Version 0.14.0 read it from the directory the application was started in. |

3. If you have SQL migrations, change them as described in [SQL migrations](#sql-migrations). The validator does not check them.

## 4. Upgrade the copy

1. Point the application at the copy and set its notification handlers to test destinations.
2. Start the application. `init()` applies migrations by default, unless your code passes `migrate: false`.
3. Request the projection, version and change set id you saved in step 1. The response should match, apart from the date and numeric formats listed in [Application changes](#application-changes).
4. List the hooks. Check that the application subscribes to each one, or drop it.

   ```sql
   SELECT DISTINCT name FROM fby_hook ORDER BY name;
   ```

## 5. Build an empty database from the migration files

1. Point the application at the empty database and start it.
2. If a migration fails, fix the file and start the application again.

   | Failure | Fix |
   | ------- | --- |
   | More than one frame with the same key in a change set | Remove the extra frames from the file. Keep the values the copy holds. |
   | references a non existent field 'action' | Remove `action` from the frame. Its CSV file has an `action` column, and version 0.14.0 took each row's action from that column and ignored the frame's. |
   | A SQL migration fails | Change it as described in [SQL migrations](#sql-migrations). |

3. Compare the data in the two databases.

   1. List the aggregate function of each entity.
   2. Call each function at the latest change set in both databases, and save the records.
   3. Compare the two sets of records.

   This script does so with `psql` and `diff`. It prints nothing when the data matches.

   ```bash
   #!/bin/sh
   COPY=postgres://user:password@localhost:5432/refdata_copy
   EMPTY=postgres://user:password@localhost:5432/refdata_empty

   psql "$COPY" -At -c "SELECT 'get_' || table_name || '_aggregate' FROM fby_entity ORDER BY 1" > aggregates.txt

   dump() {
     while read -r aggregate; do
       echo "-- $aggregate"
       psql "$1" -At -c "SELECT t::TEXT FROM $aggregate((SELECT max(id) FROM fby_change_set)) t ORDER BY 1" < /dev/null
     done < aggregates.txt
   }

   dump "$COPY" > copy.txt
   dump "$EMPTY" > empty.txt
   diff copy.txt empty.txt
   ```

4. Where a value differs, change it in the migration file to the value in `copy.txt`. Version 0.14.0 converted some values as it loaded them. Version 1.0.0 passes values from CSV and inline YAML and JSON to PostgreSQL as written. For example, `007` keeps its leading zeroes in a `TEXT` column, `1.50` keeps its decimal places in a `NUMERIC` column, and a YAML field with no value becomes `NULL`.

Do not replace production with a newly built database. Its change set ids, `ETag` and `Last-Modified` headers differ from the ones clients hold.

## 6. Upgrade production

1. Back up the production database.
2. Stop every instance of the 0.14.0 application.
3. Deploy the updated application.
4. Repeat check 3 from step 4. The upgrade sends `ADD_CHANGE_SET` notifications for each re-issued change set to your real handlers.

To roll back, restore the backup and redeploy the 0.14.0 application.

## Application changes

| Change | What to do |
| ------ | ---------- |
| Filby no longer accepts permissions on migration directories. | Replace each entry in migrations with its path as a string. To link to the files in source control, supply an object containing only path and url. See [Migration links](../framework/REFERENCE.md#migration-links). |
| Filby rejects unknown settings at the top level and in notifications. | Check the names against [Configuration](../framework/REFERENCE.md#configuration). Keep application-specific settings outside the object you pass to Filby. |
| Filby checks notification intervals, delays and attempt limits at startup. | Use a positive duration for interval. Both initialDelay and maxRescheduleDelay can be zero. Set maxAttempts to an integer of at least 1 or omit it for the default of 10. |
| Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED replaces the old event name HOOK_ATTEMPTS_EXHAUSTED. Its payload changes from a notification with an err property to { error, notification }. | Subscribe using the Filby constant and read both properties from the payload. Remove references to the discontinued ErrorNotification type. |
| Filby.NOTIFICATION_ERROR now fires after every failed delivery attempt, and on polling or database connection errors. | Check whether the payload contains a notification to distinguish delivery failures from the other errors. See [Monitoring failures](../framework/README.md#monitoring-failures). |
| A notification for a hook with no subscriber counts as a failed attempt and is retried. In 0.14.0 it was discarded. | Subscribe to every hook you declare, or drop the hooks you no longer use. |
| getChangeLog returns change sets in id order, oldest first. | Remove any sorting you added to work around the previous order. |
| getAggregates rejects when the change set does not exist, instead of returning an empty array. | Handle the rejection. |
| withTransaction runs its callback in a transaction, which is rolled back if the callback throws. In 0.14.0 each statement was committed as it ran. | Check any code that relied on earlier statements being kept after a later one failed. |
| Deleting a change set with SQL also deletes its rows from the entity tables. | Delete a superseded change set and its re-issue in the same statement. See [Correcting and re-issuing data](../framework/README.md#correcting-and-re-issuing-data). |
| In TypeScript, getProjection, getChangeSet and getCurrentChangeSet can return undefined. | Handle the undefined case. |
| The scoped package exports only its public entry point. | Replace imports of internal files such as filby/lib/helpers.js. CommonJS can use require('@filby/framework'). See the [TypeScript settings](../framework/REFERENCE.md#javascript-api). |
| DATE and TIMESTAMP WITHOUT TIME ZONE now return strings. For example, under TZ=UTC the HTTP representation of a date changes from 2026-07-01T00:00:00.000Z to 2026-07-01. | Read dates and local timestamps as strings, or set localDateTypes to 'pg' for node-pg’s previous conversion. See [Configuration](../framework/REFERENCE.md#configuration). |
| getAggregates returns the elements of a NUMERIC\[\] or DECIMAL\[\] field as strings, as it returns a single NUMERIC value. In 0.14.0 the elements were numbers, which could not hold every digit. | Read the elements as strings. |

For example, replace `migrations: [{ path: 'migrations', permissions: ['ALL'] }]` with `migrations: ['migrations']`. An object containing only `path` is invalid. If you use an object, its `url` must be the HTTP or HTTPS address of the directory. If you relied on `permissions` to restrict which operations a directory could contain, review those migrations before running them.

The 0.14.0 TypeScript definitions used `notification` and `delay`, and the README misspelt `initialDelay` as `intialDelay`. Use `notifications.initialDelay` for the delay before the first poll, for example `notifications: { initialDelay: '5s' }`. See the [framework changelog](../framework/CHANGELOG.md#upgrading-from-0140-to-100) for the full list of changes.

## SQL migrations

| SQL that | Change |
| -------- | ------ |
| Reads or writes the frame action 'POST' | Use 'SET'. YAML, JSON and CSV migrations still accept `POST`. |
| Inserts into an entity table | Supply the two new columns, `fby_change_set_id` and `fby_action`. |
| Calls `fby_notify_add_change_set` | Pass the change set id as the first argument. |
| Inserts a change set | Supply the id from `fby_next_change_set_id()`. The `id` column no longer has a sequence default. |

```sql
INSERT INTO fby_change_set (id, effective, description)
VALUES (fby_next_change_set_id(), '2025-04-01T00:00:00Z', '2025 Prices');
```

Make each change in two places.

1. Edit the original SQL migration, so that it runs on an empty database in step 5.
2. Add a new SQL migration that replaces any function or view the original created, so that the copy and production receive the change. Filby upgrades its own schema before running the new migration, so the new columns, action and id function are available to it.

Filby records the migration file of a change set only when `ADD_CHANGE_SET` adds it. A change set inserted with SQL has a `migration` of `null` in its projection's [change sets](../framework/REFERENCE.md#projection-change-sets).

## Database changes

The first `init()` makes these changes to a 0.14.0 database.

- It records your entity definitions in metadata tables and recreates their aggregate functions.
- It renames `POST` frames to `SET`.
- It deletes superseded frames. In 0.14.0 a change set could write several frames for the same key, and the frame with the highest id supplied the record's values. The upgrade keeps that frame and deletes the others, so no aggregate changes. Version 1.0.0 requires one frame per key in each change set.
- It rebuilds each entity check with its original name and expression. The checks now apply only to `SET` frames.
- It sets `json: string` on existing `BIGINT`, `INT8`, `NUMERIC` and `DECIMAL` fields, including arrays.
- It re-issues out-of-order change sets. In 0.14.0, a backdated change set could have a higher id than a change set that took effect later. Each re-issue has a new id and the original description, effective date and frames. The change log lists the new ids, and Filby schedules `ADD_CHANGE_SET` notifications for them. Clients can still read the original snapshots by id. See [Correcting and re-issuing data](../framework/README.md#correcting-and-re-issuing-data).
- It leaves the pgcrypto extension installed, although Filby no longer uses it. Drop the extension if nothing else in the database needs it.

Error messages for definitions created by 0.14.0 use lower-case field and enum names, because that version did not store the original spelling. Definitions added afterwards use the spelling from the migration.
