[![PostgreSQL Session Store CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/pg-session-store-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/pg-session-store-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=pg-session-store&style=flat-square)](https://app.codecov.io/gh/acuminous/filby?flags%5B0%5D=pg-session-store)
[![Node.js 22.15 or later](https://img.shields.io/badge/node-%3E%3D22.15-43853d?style=flat-square)](https://github.com/acuminous/filby/blob/main/pg-session-store/package.json)
[![TypeScript definitions](https://img.shields.io/badge/types-TypeScript-3178c6?style=flat-square)](https://github.com/acuminous/filby/blob/main/pg-session-store/src/index.ts)
[![ISC licence](https://img.shields.io/badge/licence-ISC-blue?style=flat-square)](https://github.com/acuminous/filby/blob/main/pg-session-store/LICENSE.txt)

# Filby PostgreSQL Session Store

Use `@filby/pg-session-store` to keep [Filby UI](https://github.com/acuminous/filby/blob/main/ui/README.md) sessions in PostgreSQL. Users stay signed in when Filby UI restarts. If you run several instances, any of them can handle the next request using the same session.

## Contents

- [Prerequisites](#prerequisites)
- [Installing](#installing)
- [Connection and table options](#connection-and-table-options)
- [What Filby stores](#what-filby-stores)
- [Embedding Filby UI](#embedding-filby-ui)
- [Licence](#licence)

## Prerequisites

- Node.js 22.15 or later.
- Filby UI 1.1.0 or later with a driver that supports shared sessions, such as the [GitHub Driver](https://github.com/acuminous/filby/blob/main/github-driver/README.md#sessions-and-sign-out).
- A PostgreSQL database accessible to every instance of Filby UI. The database user needs permission to create the session table and its indexes.

You can use a separate database for sessions or an existing one. Filby UI connects directly to PostgreSQL. It does not need access to a Filby Framework database.

## Installing

Install the package alongside Filby UI in the project containing `filby-ui.json`.

```bash
npm install @filby/pg-session-store
```

Follow the [Filby UI setup instructions](https://github.com/acuminous/filby/blob/main/ui/README.md#sessions) to configure the store, generate an encryption key and start the server. Each instance must use the same key, database, schema and table.

## Connection and table options

Each instance of Filby UI creates its own [node-postgres connection pool](https://node-postgres.com/apis/pool). To limit each pool to five connections, set `sessions.store.options` in `filby-ui.json` as shown below. In this example, the pool closes unused connections after 30 seconds and waits up to five seconds for a connection.

```json
{
  "host": "db.internal",
  "database": "filby_ui",
  "user": "filby_ui",
  "pool": {
    "max": 5,
    "idleTimeoutMillis": 30000,
    "connectionTimeoutMillis": 5000
  }
}
```

All settings are optional. For any connection details you omit, [node-postgres](https://node-postgres.com/features/connecting) uses the standard PostgreSQL environment variables and its own defaults. Use whole numbers for the pool settings. Closing an idle connection has no effect on the [session idle timeout](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#idle-timeout).

| Option | If omitted | Purpose |
| --- | --- | --- |
| host | PGHOST | Host name of the PostgreSQL server. |
| port | PGPORT | Port number from 1 to 65535. |
| database | PGDATABASE | Database containing the session table. |
| user | PGUSER | PostgreSQL user for the connection. |
| table | filby_ui_session | Name of the table in the current schema. |
| pool.max | 10 | Maximum number of connections per pool. Must be at least 1. |
| pool.idleTimeoutMillis | 10000 | How long an unused connection stays open, in milliseconds. Set to 0 to keep it open. |
| pool.connectionTimeoutMillis | 10000 | How long to wait for a connection, in milliseconds. Set to 0 to wait indefinitely. |

Set the database password in `FILBY_PG_SESSION_STORE_PASSWORD`. If you omit it, the store falls back to `PGPASSWORD`. The store rejects passwords and connection strings in `filby-ui.json`.

## What Filby stores

At startup, the supplied Filby UI server waits for the store to connect to PostgreSQL. The store creates the session table and an index on each timestamp column if they do not already exist. Several instances can prepare the same table at once. There is no separate command to run.

By default, the store uses `filby_ui_session` in the current schema. If you choose another table name, use up to 63 lower-case letters, digits and underscores. Start the name with a letter or an underscore.

| Column | PostgreSQL type | Contents |
| --- | --- | --- |
| key | TEXT PRIMARY KEY | A prefix for the driver or its activity records, followed by a hashed identifier. |
| value | TEXT NOT NULL | The original key and the contents of the record, encrypted together by Filby UI. |
| expires_at | TIMESTAMPTZ | When the record expires, if it has a fixed expiry. |
| used_at | TIMESTAMPTZ | When Filby UI last recorded activity, if applicable. |

The GitHub Driver stores pending sign-ins separately from signed-in users’ identities and tokens. Filby UI keeps a separate activity row for each session. It encrypts the session ID in this row and leaves the timestamps readable so PostgreSQL can identify records to remove.

Once a minute, each instance of Filby UI asks the store to remove expired and idle records. PostgreSQL returns each deleted row to only one instance. The instance that receives an activity row uses the session ID to ask the driver to sign the user out, even if another instance handled the sign-in.

## Embedding Filby UI

Set [`FILBY_UI_SESSION_KEY`](https://github.com/acuminous/filby/blob/main/ui/README.md#sessions) before calling `createUi()`. If you [supply `createFilbySessionStore` as the factory](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#supplying-a-session-store), it reads `FILBY_PG_SESSION_STORE_PASSWORD` automatically. To supply your own password or connection pool, call `createSessionStore(options, environment)` and pass the result as `sessions.store`.

`createSessionStore` accepts [connection and table options](#connection-and-table-options) in its first argument and rejects secrets there. It doesn’t read `FILBY_PG_SESSION_STORE_PASSWORD` itself. In this example, the application reads the variable and passes it as `environment.password`. If the password is missing, empty or contains only whitespace, the store falls back to `PGPASSWORD`. Otherwise, it uses the password exactly as supplied.

```js
import { serve } from '@hono/node-server';
import { createUi } from '@filby/ui';
import { createFilbyDriver } from '@filby/github-driver';
import { createSessionStore } from '@filby/pg-session-store';

const store = createSessionStore(
  { database: 'filby_ui', pool: { max: 5 } },
  { password: process.env.FILBY_PG_SESSION_STORE_PASSWORD },
);

const ui = createUi({
  servers: [
    {
      name: 'Park DB',
      url: 'https://production.example.com',
      source: { driver: 'github', branch: 'production' },
    },
  ],
  drivers: {
    github: {
      factory: createFilbyDriver,
      options: { repository: 'example/reference-data', clientId: 'Iv23xxxxxxxxxxxxxxxx' },
    },
  },
  sessions: { store },
});

await ui.ready();
serve({ fetch: ui.fetch, port: 4000 });
```

`createUi()` returns immediately. Call `await ui.ready()` before starting the server to check the database connection and create the session table and indexes if needed. If you omit this call, the first store operation prepares the database. If preparation fails, the next operation tries again.

To reuse an existing `pg.Pool`, call `createSessionStore({}, { pool })`. The supplied pool’s connection settings, password and limits take precedence. You can still set `table` in the first argument. On shutdown, call `await ui.close()` to stop periodic cleanup and close any pool the store created. Your application remains responsible for closing a pool it supplied.

## Licence

[ISC](https://github.com/acuminous/filby/blob/main/pg-session-store/LICENSE.txt)
