# Filby UI

A read-only web UI for any application that mounts the `filby.fetchProjections` and `filby.fetchAdmin` HTTP handlers of [Filby](../framework/README.md), `@filby/framework` 1.0.0 or later. It shows the projections, the change sets of each projection and the documents at any change set, so that people can see the timeline of their reference data rather than be told about it. It reads nothing but the routes those two handlers serve, and it never writes anything.

## Usage

Filby UI shows one or more of these applications, which it calls servers. The browser never talks to a server itself. It asks the UI's own handler, which passes each request on. The servers therefore need no CORS configuration, and their addresses and credentials never reach the browser.

### One application

```
FILBY_API_HOST=localhost FILBY_API_PORT=3000 npx @filby/ui
```

This starts a small local server on port 4000 that serves the UI for one application. Open http://localhost:4000. The example above points at Filby's example application, which mounts `filby.fetchProjections` under `/api` and `filby.fetchAdmin` under `/admin` on port 3000.

The launcher is configured with environment variables.

| Variable | Default | Meaning |
|----------|---------|---------|
| `FILBY_API_HOST` | required | The host of the application |
| `FILBY_API_PORT` | required | Its port |
| `FILBY_API_PROTOCOL` | `http` | `http` or `https` |
| `FILBY_API_PATH` | `/api` | The path the application mounts `filby.fetchProjections` under |
| `FILBY_ADMIN_PATH` | `/admin` | The path it mounts `filby.fetchAdmin` under |
| `FILBY_SERVER_NAME` | the host and port | The name the menu shows for the application |
| `FILBY_MIGRATIONS_URL` | none | The web address of the folder that holds the application's migration files, such as `https://github.com/acme/refdata/blob/main/migrations`. Each change set on a projection's timeline then links to its file |
| `FILBY_UI_CONFIG` | none | A configuration file that replaces the seven variables above, as described under [Several servers](#several-servers) |
| `PORT` | `4000` | The port the UI listens on |

### Beside a Filby application

`@filby/ui` exports `createUi(options)`, which returns an object with a `fetch` function. Like Filby's own handlers, `fetch` accepts a standard [Request](https://developer.mozilla.org/en-US/docs/Web/API/Request) and returns a standard [Response](https://developer.mozilla.org/en-US/docs/Web/API/Response), so it mounts in any web framework. An application that already serves Filby can therefore serve the UI from the same process, and nobody who uses the UI has to run anything:

```js
import { createUi } from '@filby/ui';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Production', filby }],
});

app.all('/api/*', (c) => filby.fetchProjections(c.req.raw, { basePath: '/api' }));
app.all('/admin/*', (c) => filby.fetchAdmin(c.req.raw, { basePath: '/admin' }));
app.all('/ui/*', (c) => ui.fetch(c.req.raw));
```

The example uses [Hono](https://hono.dev/) and serves the UI at `/ui`. A server given as a `filby` instance is read by calling its two handlers directly, with no HTTP request.

`createUi` takes these options.

| Option | Default | Meaning |
|--------|---------|---------|
| `servers` | required | The servers, in the order the menu lists them |
| `basePath` | none | The path the handler is mounted under, such as `/ui`. Leave it out when the handler is mounted at the root |

Each server has a `name` and either a `filby` instance or a `url`.

| Property | Default | Meaning |
|----------|---------|---------|
| `name` | required | The name the menu shows |
| `filby` | | A Filby instance in the same process |
| `url` | | The address of a Filby application, such as `https://filby.example.com`. Requests are passed on to it over HTTP |
| `apiPath` | `/api` | With `url`, the path the application mounts `filby.fetchProjections` under |
| `adminPath` | `/admin` | With `url`, the path it mounts `filby.fetchAdmin` under |
| `headers` | none | With `url`, headers added to every request to that server, such as a bearer token |
| `migrationsUrl` | none | The web address of the folder that holds the server's migration files, such as `https://github.com/acme/refdata/blob/main/migrations` |

The UI knows each server by an id, which appears in the UI's addresses. The id is the name in lower case, with each run of characters other than `a` to `z` and `0` to `9` replaced by a hyphen. A hyphen at either end is removed, so `Staging (EU)` becomes `staging-eu`. `createUi` throws an error naming both servers when two names give the same id. It also throws when a name leaves the id empty.

A projection's timeline names the migration file that added each change set. `migrationsUrl` says where those files can be read, which is usually a folder on a source control website. The file name then links to that address, a slash and the name, so `0002.parks.yaml` links to `https://github.com/acme/refdata/blob/main/migrations/0002.parks.yaml`. Without `migrationsUrl`, the name is plain text. Filby records a file's name without its directory. When an application keeps migrations in several directories, only the files in this folder have links that work. Unlike `url` and `headers`, this address is sent to the browser. `createUi` throws an error when it does not start with `http://` or `https://`.

The handler answers `GET` and `HEAD` requests and refuses any other method with a `405`. It has no sign-in of its own, which is the position Filby takes for its own handlers. Anyone who can open the UI can read every server in its list, so protect the path it is mounted under.

### Several servers

The launcher can also show several servers, such as Production and Staging. Write the options for `createUi` as the default export of a JavaScript or JSON module:

```js
export default {
  servers: [
    {
      name: 'Production',
      url: 'https://filby.example.com',
      headers: { Authorization: `Bearer ${process.env.PRODUCTION_TOKEN}` },
      migrationsUrl: 'https://github.com/acme/refdata/blob/main/migrations',
    },
    {
      name: 'Staging',
      url: 'https://filby.staging.example.com',
      apiPath: '/reference',
    },
  ],
};
```

Then name the file with `FILBY_UI_CONFIG`:

```
FILBY_UI_CONFIG=filby-ui.config.mjs npx @filby/ui
```

A relative path is resolved from the working directory. A JavaScript file can read tokens from the environment, as the Production server does above, so no secret has to be written in the file. `PORT` still sets the port the UI listens on, and the launcher ignores its other variables.

## Screens

Every screen has the same frame. A menu on the left lists the servers, a search box sits above the page, and a trail above the title reads server, then kind, then the thing on screen. Dates are formatted in the browser's locale and time zone, with the UTC value on hover, and the foot of the menu names the time zone.

The menu, the index pages, search and the Hooks tab of a projection read a server's declarations and the delivery status of its hooks once, and keep them while the page is open. Reload the page to see a migration that has been applied since, or a change in a hook's delivery status.

**Menu.** The menu lists each server by the name it was configured with, and never shows a server's address. A server opens to show Projections, Entities, Enums and Hooks, each with a count. A projection or entity with several versions counts once. While any hook on a server is failing or has given up, a red warning triangle takes the place of that server's Hooks count. The server on screen starts open, and the others open when you select them.

**Index pages.** Each of the four kinds has an index page, which is a table of the things of that kind on the server in the address. Opening the UI at `/` shows the first server's projections.

| Index | Columns |
|-------|---------|
| Projections | Name with its latest version, description, root entity and number of change sets |
| Entities | Name with its latest version, key fields, number of fields and the projections that read it |
| Enums | Name, the first four values and the number of entity fields that use it |
| Hooks | Name, event, the projection it covers or "Every projection", last success and status |

A projection or entity with several versions has one row, which shows the latest version and how many versions there are. The other columns describe that latest version. A projection served by custom SQL has no root entity, so its row says "Custom SQL". An entity that no projection reads shows "None" in its last column. An enum's name is its canonical name, such as `customer_type`, because that is the only name Filby's routes return.

A projection's row opens its page, and an entity's row opens the page of its latest version. Enums and hooks have no pages of their own yet, so their rows are not links.

In the hooks table, a hook that has given up shows a red warning triangle and a hook that is failing shows an orange one. A hook has given up when one of its notifications has used all of its attempts. It is failing when a notification has failed at least once and will be tried again. These rows come first, given up before failing, and the other hooks follow in name order. Last success is the most recent successful delivery to any projection the hook covers. Status describes the hook's worst waiting notification: how many attempts it has had, when it was last tried and when it is next due. While any hook is failing or has given up, a line under the table points to that server's error logs.

**Search.** The search box finds projections, entities, enums, hooks, entity fields and enum values whose names contain the text you type, on the server on screen. It needs at least two characters and ignores case. A field's result names its entity and the projections that read that entity. An enum value's result names its enum. A projection's result opens its page. An entity's result opens the page of its latest version, and a field's result opens the page of its entity. Every other result opens the index page of its kind. Press `/` to move to the search box, Enter to open the first result and Escape to clear it.

**Projection.** A projection's page has its name as the title and its description beneath. When the projection has several versions, a switcher beside the title moves between them and stays on the same tab. The page has three tabs, Timeline, Design and Hooks, and opens on Timeline. Each tab has its own address, such as `/production/projections/Parks/v1/design`. Escape goes back to the projections.

Timeline is the projection's change log, newest first, and the tab shows the number of change sets. Each change set has its effective date, id and description. The change set currently in force is marked as live. A change set that takes effect in the future has a dashed dot and muted text. Under each description is when the change set was applied, which is its last modified time, and the name of the migration file that added it. The file name is a link when the server has a `migrationsUrl`, as described under [Beside a Filby application](#beside-a-filby-application). A change set whose file Filby does not know shows no file. Select a change set to see the documents at it.

When a backdated change set is added, Filby re-issues every change set effective after it under a new id and drops the originals from the change log. A re-issue says which change set it re-issues and links to the documents at that id, which Filby still serves as originally published. The change set picker on the documents screen carries the same note. Opening a superseded id, for example from an old link, says that the change set was re-issued, links to the re-issue and shows the documents as originally published. The change log names only the latest link in a chain of re-issues, so an older id is reported as not in the change log.

Design shows how the projection is declared, in three parts. Request is the URL that returns the projection's documents at the live change set, with a button to copy it and a link to the OpenAPI document of the server's projections. The URL passes through the UI's handler, because the browser is not told the server's address. Until a change set is in force, the URL has no change set id. Filters is a table of the projection's declared parameters, with the match each one uses and the field it filters. A field inside a nest or lookup is given as a path, such as `beach_routes.beach.surfaces`. Filby's own `fby_` parameters are not listed, and a projection that declares no parameters has no Filters table. Structure draws the projection as a tree, with the root on the left and each nest and lookup to the right of its parent. Each box is one level of a document.

| In a box | Meaning |
|----------|---------|
| Heading | For the root, its entity and version. For a nest or lookup, its property name, whether it is a nest or a lookup, the entity it reads and its join, one pair of fields to a line |
| Fields | Each field the level carries, with its type. A level that carries none says "no fields of its own" |
| `KEY` | The field is part of the entity's key |
| nullable | The field can be null |
| `← name` | The entity's name for a field that the projection carries under another name |
| since #12 | Documents carry the field, nest or lookup from change set 12 onwards, because `ALTER_ENTITY` or `ALTER_PROJECTION` added it later |
| Foot | The declared order, the default and maximum page size for the root, and the number of checks the entity has |

A level that declares no fields carries every field of its entity, apart from the fields a nest or lookup joins on, and its box lists them. A projection served by custom SQL has no tree, so Design shows its request and the entities it depends on. An entity's name opens the page of that entity at the version the projection reads, as does the number of checks at the foot of a box. Enum types and hook names are not links yet.

Hooks lists the hooks that cover the projection. These are the hooks restricted to this version of the projection and the hooks that cover every projection. The table has the columns, marks and order of the hooks index, and the same line pointing to the error logs. Covers says "This projection" or "Every projection". Last success and Status describe the deliveries to this projection only, so a hook that is failing for another projection is not marked here. The tab shows the number of hooks. While any of them is failing or has given up, a red warning triangle takes the number's place.

**Documents.** The documents of the projection at the change set from `GET /projections/<name>/v<n>?fby_change_set_id=<id>`, as a table whose columns come from the OpenAPI response schema, with nested arrays rendered as sub-tables under their row to any depth and nulls shown muted. The sub-tables start collapsed, showing the nest's name and row count; one opens on click, a button above the table for each nest expands or collapses every row's, and the choice is remembered per projection in the browser's local storage. A lookup, the single object a document or nested row embeds for a many-to-one relationship, is flattened into the table as columns under their own names, with a column whose name clashes with another in the row prefixed with the lookup's name, and `null` in each of its columns where there is no record. A picker in the header moves between change sets without leaving the screen. The screen offers no filters of its own. A query string in the address is passed on to Filby, so a link that carries a projection's parameters still filters the documents. Paging uses `fby_page`, `fby_page_size`, `X-Total-Count` and the `Link` header, with a page size control bounded by the projection's maximum. Escape goes back to the projection's timeline.

**JSON view.** A `UI` / `JSON` toggle in the header of the documents screen swaps the table for the response body the screen already fetched, pretty-printed and coloured, under its request URL and with a button to copy it, keeping the screen's query string and paging, reflecting the choice in the URL as `?view=json` and remembering it in the browser's local storage.

**Entity.** An entity's page shows how the migrations declared one version of the entity. Its title is the entity's name. When the entity has several versions, a switcher beside the title opens the page of another version. Used by lists the projections that read that version of the entity. A projection with several versions is listed once for each version that reads it, and each entry opens the projection at that version. An entity that no projection reads says "None", and that clients cannot fetch its data or be told when it changes until a projection reads it. Fields is a table of each field's name and type. It marks the fields of the key and the fields that can be null. For a field that `ALTER_ENTITY` added, it names the first change set whose documents carry the field. The type of an enum field is the enum's canonical name, followed by `[]` for an array. Checks lists each check's name with its SQL in full, and is left out when the entity has none. The page reads each declaration once, as the index pages do, so reload it to see a migration that has been applied since. Escape goes back to the entities.

## Development

Run these from the repository root:

```
npm ci
npm run dev --workspace ui
npm test --workspace ui
npm run build --workspace ui
npm run lint
```

`npm run dev` starts Vite with hot reloading and reads the servers named by the same environment variables as the launcher, `FILBY_UI_CONFIG` included. Vite serves the UI at the root, so a `basePath` in a configuration file is ignored. `npm run build` type checks the source and writes the bundle to `dist/`, which is not committed. `npm test` builds it first, because one test starts the real server. `npm start --workspace ui` serves the last build, and publishing builds it again through the `prepack` script. `npm run lint` runs Biome over the whole repository, and a pre-commit hook runs it on staged files.

The UI is Preact with [Tailwind](https://tailwindcss.com) and [daisyUI](https://daisyui.com) for the components, themed in `src/styles.css` for light and dark colour schemes, which also limits Tailwind to the classes used in `src/` and `index.html`, with IBM Plex Sans and IBM Plex Mono bundled so that nothing is fetched from the network.

## Licence

[ISC](LICENSE.txt)
