# Filby UI

A read-only web UI for any application that mounts the `filby.fetchProjections` and `filby.fetchAdmin` HTTP handlers of [Filby](../framework/README.md), `@filby/framework` 1.0.0 or later. It shows each application's projections, entities, enums and hooks, and how the migrations declared them. A projection has a timeline of its change sets, and each change set opens the documents at it. An entity has a timeline too, and each change set opens the records it changed and the records as they then stood. People can see the timeline of their reference data rather than be told about it. The UI also shows whether each hook's notifications are being delivered. It reads nothing but the routes those two handlers serve, and it never writes anything.

## Usage

Filby UI shows one or more of these applications, which it calls servers. The browser never talks to a server itself. It asks the UI's own handler, which passes each request on. The servers therefore need no CORS configuration, and their credentials never reach the browser. The handler tells the browser a server's address only so that the UI can show a request as a client would send it.

### One application

The launcher, `npx @filby/ui`, serves the UI for the servers listed in a file. Write your application's name and address in a file such as `filby-ui.json`:

```json
{
  "servers": [{ "name": "Example", "url": "http://localhost:3000" }]
}
```

Then start the launcher with that file:

```bash
npx @filby/ui --config filby-ui.json
```

This starts a small local server on port 4000 that serves the UI for the application. Open http://localhost:4000. The file above points at Filby's example application, which mounts `filby.fetchProjections` under `/api` and `filby.fetchAdmin` under `/admin` on port 3000. The menu lists it as Example.

The file holds the options for `createUi`, which [Beside a Filby application](#beside-a-filby-application) describes. Each server needs a `name` and a `url`. The table of server properties there lists the rest, such as `apiPath` for an application that mounts `filby.fetchProjections` somewhere other than `/api`.

`--config` is required, and a relative path is resolved from the working directory. When the option is missing, the file cannot be read or `createUi` rejects its options, the launcher prints the problem and its usage. It then exits with a failure and serves nothing. The `PORT` environment variable sets the port the UI listens on, which is 4000 by default.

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

The UI knows each server by an id, which appears in the UI's addresses. The id is the name in lower case, with each run of characters other than `a` to `z` and `0` to `9` replaced by a hyphen. A hyphen at either end is removed, so `Staging (EU)` becomes `staging-eu`. `createUi` throws an error naming both servers when two names give the same id. It also throws when a name leaves the id empty.

The UI shows a request at the server's own address, which is the address a client calls. The handler therefore tells the browser two addresses for each server given as a `url`. The API address is the `url` followed by `apiPath`, and the admin address is the `url` followed by `adminPath`. A server given as a `filby` instance has no address, so its requests are shown as a path alone, such as `/projections/Parks/v1?fby_change_set_id=8`. The path of a request for a projection's documents is relative to wherever the application mounts `filby.fetchProjections`. The path of a request for an entity's records is relative to wherever it mounts `filby.fetchAdmin`. A server's `headers` are never sent to the browser.

The timeline of a projection or an entity names the migration file that added each change set, and so does the page of an entity's data. The file name links to the file's web address when the application gives one, and is plain text otherwise. An application gives these addresses when its Filby configuration sets a `url` for its migrations directory, as [Configuration](https://github.com/acuminous/filby/tree/main/framework#configuration) in Filby's README describes. With a `url` of `https://github.com/acme/refdata/blob/main/migrations`, `0002.parks.yaml` links to `https://github.com/acme/refdata/blob/main/migrations/0002.parks.yaml`. The UI has no option of its own for these addresses, so each server's files link to wherever that application's Filby configuration says.

The handler answers `GET` and `HEAD` requests and refuses any other method with a `405`. It has no sign-in of its own, which is the position Filby takes for its own handlers. Anyone who can open the UI can read every server in its list, so protect the path it is mounted under.

### Several servers

The launcher's file can list several servers, such as Production and Staging. It can also be a JavaScript module whose default export is the options:

```js
export default {
  servers: [
    {
      name: 'Production',
      url: 'https://filby.example.com',
      headers: { Authorization: `Bearer ${process.env.PRODUCTION_TOKEN}` },
    },
    {
      name: 'Staging',
      url: 'https://filby.staging.example.com',
      apiPath: '/reference',
    },
  ],
};
```

Then name the module with `--config`:

```bash
npx @filby/ui --config filby-ui.config.mjs
```

A module can read tokens from the environment, as the Production server does above, so no secret has to be written in the file. The launcher reads a file whose name ends in `.json` as JSON, and loads any other file as a module.

## Screens

Every screen has the same frame. A menu on the left lists the servers, a search box sits above the page, and a trail above the title reads server, then kind, then the thing on screen. Dates are formatted in the browser's locale and time zone, with the UTC value on hover, and the foot of the menu names the time zone.

The menu, the index pages, search and the Hooks tab of a projection read a server's declarations and the delivery status of its hooks once, and keep them while the page is open. Reload the page to see a migration that has been applied since, or a change in a hook's delivery status.

**Menu.** The menu lists each server by the name it was configured with, and never shows a server's address. A server opens to show Projections, Entities, Enums and Hooks, each with a count. A projection or entity with several versions counts once. While any hook on a server is overdue, failing, in error or has failed, a warning triangle takes the place of that server's Hooks count. It has the colour of the worst hook in the hooks table, so it is orange when no hook is worse than overdue and red otherwise. The server on screen starts open, and the others open when you select them.

**Index pages.** Each of the four kinds has an index page, which is a table of the things of that kind on the server in the address. Opening the UI at `/` shows the first server's projections.

| Index | Columns |
|-------|---------|
| Projections | Name and version, description, root entity and number of change sets |
| Entities | Name and version, key fields, number of fields and the projections that read it |
| Enums | Declared name, type name, the first four values and the number of entity fields that use it |
| Hooks | Name, event, the projection it is restricted to or `*`, when its next attempt is scheduled, its last attempt and its status |

The projections and entities tables list the latest version of each. A row whose projection or entity has older versions also says how many versions there are, and its other columns describe the latest. When anything in the table has an older version, a Latest versions only checkbox appears above it. Clearing the checkbox gives every version a row of its own, newest first under each name, and each row describes and opens that version. A projection served by custom SQL has no root entity, so its row says "Custom SQL". An entity that no projection reads shows "None" in its last column.

An enum has two names. Its declared name is the name written in `ADD_ENUM`, such as `Customer Type`. Its type name is the canonical name that entity fields use as their type, such as `customer_type`. Filby 0.14.0 did not record declared names, so an enum that was in a database before it was upgraded shows its type name in both columns. The last column counts the fields whose type is the enum or an array of it, in the latest version of each entity.

A projection's or entity's row opens the page of the version it shows, and an enum's row opens the enum's page. In the projections table, a root entity's name opens the page of that entity at the version the projection reads. In the hooks table, the hook's name opens the hook's page.

Each table shows 25 rows to a page. A table with more has the page size, the range on screen and arrows to the previous and next pages beneath it, on the right. The checkbox, the page and the page size are kept in the address, as in `/production/entities?fby_versions=all&fby_page=2`, so a link or the Back button returns to the same rows.

In the hooks table, Projections names the projection a hook is restricted to, or shows `*` for a hook that covers every projection. Status describes the hook's worst waiting notification, and Scheduled is when that notification is next due:

| Status | Meaning | Mark |
|--------|---------|------|
| OK | No notification is waiting | |
| Pending | A notification is waiting and has not failed | |
| Running | A notification is being delivered and has not failed before | |
| Overdue | A notification that has not failed is more than two minutes late | Orange |
| Failing (3/10) | A notification has failed and will be tried again. The figures are its attempts and the maximum the server allows | Red |
| Error | A notification that has not failed was due when the server's last poll failed | Red |
| Failed (10/10) | A notification has used all of its attempts | Red |

A marked row has a warning triangle and a tint in that colour. Marked rows come first, in the order Failed, Error, Failing and Overdue, and the other hooks follow in name order. For a failing hook, Scheduled is its next attempt. A failed hook will not be tried again, so its Scheduled is empty. "Missing handler" beneath a Failing or Failed status means that no handler is subscribed to the hook on the instance that answered, which is often why it fails. Last attempt is the most recent time the hook ran for any projection, whether the attempt succeeded or failed, and is empty for a hook that has never run. When a hook has several notifications that are equally bad, Scheduled and Status describe the one that is due first. Overdue is judged against your computer's clock at the moment the page read the status, so a clock that is wrong by a minute or two can mark a hook that is on time. Filby polls once a minute unless the application sets `notifications.interval`, so a healthy server delivers well inside the two minutes. A server that polls less often than every two minutes reads Overdue between polls.

A line under the table says when the server last polled for notifications, as in "Last polled 30 Nov 2026 at 09:29:52". This describes the instance that answered, and is left out when that instance has not polled. While a hook is Failed, Failing or in Error, the line also points to that server's logs.

**Search.** The search box finds projections, entities, enums, hooks, entity fields and enum values whose names contain the text you type, on the server on screen. It needs at least two characters and ignores case. An enum is found by its declared name or its type name. Its result shows the declared name, with the type name beside it when the two differ. A field's result names its entity and the projections that read that entity. An enum value's result names its enum. A projection's result opens its page. An entity's result opens the page of its latest version, and a field's result opens the Design tab of its entity. The results for an enum and for an enum value open the enum's page, and a hook's result opens the hook's page. Press `/` to move to the search box, Enter to open the first result and Escape to clear it.

**Projection.** A projection's page has its name as the title and its description beneath. When the projection has several versions, a switcher beside the title moves between them and stays on the same tab. The page has three tabs, Timeline, Design and Hooks, and opens on Timeline. Each tab has its own address, such as `/production/projections/Parks/v1/design`. Escape goes back to the projections.

Timeline is the projection's change log, newest first, and the tab shows the number of change sets. Each change set has its effective date, id and description. The change set currently in force is marked as live. A change set that takes effect in the future has a dashed dot and muted text. Under each description is when the change set was applied, which is its last modified time, and the name of the migration file that added it. The file name is a link when the application gives an address for the file, as described under [Beside a Filby application](#beside-a-filby-application). A change set whose file Filby does not know shows no file. Select a change set to see the documents at it.

When a backdated change set is added, Filby re-issues every change set effective after it under a new id and drops the originals from the change log. A re-issue says which change set it re-issues and links to the documents at that id, which Filby still serves as originally published.

Design shows how the projection is declared, in three parts. Request is the URL that returns the projection's documents at the live change set, with a button to copy it. The URL is at the server's own address, such as `https://filby.example.com/api/projections/Parks/v1?fby_change_set_id=8`, which is the address a client calls. A server given as a `filby` instance has no address, so Request shows the path alone, such as `/projections/Parks/v1?fby_change_set_id=8`. Until a change set is in force, the URL has no change set id. Filters is a table of the projection's declared parameters, with the match each one uses and the field it filters. A field inside a nest or lookup is given as a path, such as `beach_routes.beach.surfaces`. Filby's own `fby_` parameters are not listed, and a projection that declares no parameters has no Filters table. Structure draws the projection as a tree, with the root on the left and each nest and lookup to the right of its parent. Each box is one level of a document.

| In a box | Meaning |
|----------|---------|
| Heading | For the root, its entity and version. For a nest or lookup, its property name, whether it is a nest or a lookup, the entity it reads and its join, one pair of fields to a line |
| Fields | Each field the level carries, with its type. A level that carries none says "no fields of its own" |
| string or number | How the values of a `BIGINT` or `NUMERIC` field are served, shown after its type. [ADD_ENTITY](https://github.com/acuminous/filby/tree/main/framework#add_entity) describes the choice |
| `KEY` | The field is part of the entity's key |
| nullable | The field can be null |
| `← name` | The entity's name for a field that the projection carries under another name |
| since #12 | Documents carry the field, nest or lookup from change set 12 onwards, because `ALTER_ENTITY` or `ALTER_PROJECTION` added it later |
| Foot | The order, with the direction of each field and where its nulls sort, the default and maximum page size for the root, and the number of checks the entity has |

A level that declares no fields carries every field of its entity, apart from the fields a nest or lookup joins on, and its box lists them. A projection served by custom SQL has no tree, so Design shows its request and the entities it depends on. An entity's name opens the Design tab of that entity at the version the projection reads, which lists its checks. An order that does not say where nulls sort shows where PostgreSQL puts them, which is last when ascending and first when descending. The type of a field that is an enum, or an array of one, opens the enum's page.

Hooks lists the hooks that cover the projection. These are the hooks restricted to this version of the projection and the hooks that cover every projection. The table has the columns, marks and order of the hooks index, and the same line beneath it. A hook's name opens the hook's page. Projections says "This projection" or `*`. Scheduled, Last attempt and Status describe the deliveries to this projection only, so a hook that is failing for another projection is not marked here. The tab shows the number of hooks. While any of them is marked, a warning triangle in the colour of the worst mark takes the number's place.

**Documents.** The documents page shows a projection's documents at one change set. Everything that decides what is on screen is in the page's address, so a link to the page restores the same view. When the projection has several versions, a switcher beside the title opens the timeline of another version. Escape goes back to the projection's timeline.

A picker above the documents shows the change set on screen, with its id, description and effective date, and "live" when it is the change set in force. Two arrows come before it. The up arrow moves to the next newer change set and the down arrow to the next older, as on the timeline. Each arrow is disabled at its end of the change log. Selecting the picker lists the projection's change sets, newest first, to jump to one. Moving to another change set keeps the filters, the view and the page size, and goes back to the first page. It keeps the open rows only when the first page was already on screen.

Filters are pills beneath the picker. The Filter button lists the parameters the projection declares, each with its match in words. A parameter whose name differs from the field it filters also shows that field, which is a path such as `beach_routes.beach.surfaces` when the field is inside a nest or lookup. Choosing a parameter asks for its value, and applying it adds a pill that shows the parameter, the match and the value. Select a pill to change its value, or its cross to remove it.

| Match | In words | Value |
|-------|----------|-------|
| `equals` | is | One value |
| `prefix` | starts with | One value |
| `in` | is any of | Several values |
| `contains` | contains | One value |
| `range` | between | A from and a to. When one is left out, the pill reads "is at least" or "is at most" |
| `gt` | is more than | One value |
| `gte` | is at least | One value |
| `lt` | is less than | One value |
| `lte` | is at most | One value |

A parameter that filters an enum field offers the enum's values to choose from, and any other parameter takes text. Only declared parameters are offered, because Filby rejects any other. A projection that declares none has no Filter button, which is always the case for a projection served by custom SQL. A filter on a field inside a nest chooses which documents are returned and leaves their nested rows alone, as [Filtering by nested fields](../framework/README.md#filtering-by-nested-fields) describes.

The table has a column for each field of the root, then a column for each nest that holds the number of rows in it. A lookup's fields are columns named `<lookup>.<field>`, and each shows `null` where the lookup found no record. When a row has no fields of its own and a single lookup, the lookup's fields use their own names. A row that has nested rows starts with an arrow. Selecting the row opens it in place, and each nest appears beneath it as a table of the same kind under the nest's name. A row in that table opens in the same way, to any depth. Nulls are muted. The columns are the fields, nests and lookups that documents carry at the change set on screen, so one that `ALTER_ENTITY` or `ALTER_PROJECTION` added is missing at earlier change sets. A projection served by custom SQL declares no structure, so its columns are the properties of its rows.

A switch offers the views the projection has, which are Table and JSON, and CSV when the projection has no nests. JSON and CSV show the response under its request URL, with buttons to copy the response and to download it as a file. As on the Design tab, the URL is at the server's own address, or is the path alone. JSON is indented for reading, and CSV is shown exactly as Filby returns it. The table offers no download. Share copies the address of the view on screen.

Beneath the documents, on the right, are the page size, the range on screen out of the number of matching documents, and arrows to the previous and next pages. When every matching document fits on one page, only their number is shown. The page size starts at the projection's default and is limited to its maximum. A projection that declares no paging shows every document.

The address is the page's path followed by a query string, such as `/production/projections/Parks/v1/change-sets/8?region=Wales&fby_view=json`.

| In the query string | Meaning |
|---------------------|---------|
| A declared parameter | A filter, written as Filby takes it. An `in` parameter is repeated for each value, and a `range` parameter uses `<name>_from` and `<name>_to` |
| `fby_page`, `fby_page_size` | The page and the page size |
| `fby_view` | `json` or `csv`. Without it, the view is the table |
| `fby_open` | An open row, repeated for each one. `0` is the first document, and `0.models.2` is the third row of the `models` nest of the first document |

`fby_view` and `fby_open` belong to the UI and are not sent to Filby. The change set comes from the path and the format from the view, so `fby_change_set_id` and `fby_format` in the query string are ignored. Anything else is sent to Filby, so an address with a parameter the projection does not declare shows Filby's error. Rows are named by position, so changing a filter, the page or the page size closes the open rows.

Opening a superseded id, for example from an old link, says that the change set was re-issued, links to the re-issue and shows the documents as originally published. The change log names only the latest link in a chain of re-issues, so an older id is reported as not in the change log. In both cases the picker shows the id alone and its arrows are disabled.

**Entity.** An entity's page has its name as the title and its description beneath. When the entity has several versions, a switcher beside the title moves between them and stays on the same tab. The page has two tabs, Timeline and Design, and opens on Timeline. Each tab has its own address, such as `/production/entities/Park%20Season/v2/design`. Escape goes back to the entities.

Timeline lists the change sets that set or deleted a record of the entity, newest first, and the tab shows how many there are. It is drawn as a projection's timeline is. Under each description is the number of records the change set set, the number it deleted when it deleted any, when it was applied and its migration file. The change set marked as live is the latest of these that is in force. Select a change set to see the entity's data at it. A re-issue links to the data at the id it re-issues.

The Filter button above the timeline lists the fields of the entity's key. Choosing a field asks for a value, which is typed and matched exactly. Applying it adds a pill, as on the documents page. The timeline then lists only the change sets that set or deleted a matching record, and counts only those records. The number of change sets listed is shown beside the filters, and the number on the tab does not change. An entity whose key has several fields takes a filter on each. The filters are part of the address, as in `/production/entities/Park%20Season/v2?park_code=DC`, and stay with you when you open a change set or move between the tabs.

Design shows how the migrations declared this version of the entity. Used by lists the projections that read it. A projection with several versions is listed once for each version that reads it, and each entry opens the projection at that version. An entity that no projection reads says "None", and that clients cannot fetch its data or be told when it changes until a projection reads it. Fields is a table of each field's name and type. It marks the fields of the key and the fields that can be null. For a field that `ALTER_ENTITY` added, it names the first change set whose documents carry the field. A `BIGINT` or `NUMERIC` field, or an array of one, declares whether its values are served as strings or as numbers, as [ADD_ENTITY](https://github.com/acuminous/filby/tree/main/framework#add_entity) describes. When the entity has such a field, the table has a JSON column. It reads `string` or `number` for each such field and is empty for the others. The type of an enum field is the enum's type name, followed by `[]` for an array, and opens the enum's page. Checks lists each check's name with its SQL in full, and is left out when the entity has none. A check starts a new line at each `OR` outside brackets, or at each `AND` when it has no such `OR`. A check that was written on several lines keeps them. The page reads each declaration once, as the index pages do, so reload it to see a migration that has been applied since. It reads the change sets each time it opens.

**Entity data.** The entity data page shows an entity's records at one change set, as the migrations loaded them. Everything that decides what is on screen is in the page's address, so a link to the page restores the same view. When the entity has several versions, a switcher beside the title opens the timeline of another version. Escape goes back to the entity's timeline.

The picker is the one on the documents page, and it steps through the change sets that touched the entity. Under it, one line says when the change set took effect, when it was applied and the migration file that added it. Moving to another change set keeps the filters, the table and the page size, and goes back to the first page.

A switch chooses one of two tables, Delta and Aggregate, and the page opens on Delta. Both have a column for each field the entity has at the change set, with the fields of the key marked. A field that `ALTER_ENTITY` added is therefore missing at earlier change sets. Aggregate has a row for every record as it stands at the change set. Delta has the records the change set set or deleted, and shows what happened to each by the rows it draws.

| The change set | Delta shows |
|----------------|-------------|
| Added a record | One row |
| Changed a record | Two rows. The second holds the old value of each field that changed, in grey, with an arrow that turns up to the value that replaced it. The other fields are empty |
| Set a record again with the values it already had | Two rows. The second repeats the value of each field outside the key, with a bracket in place of the arrow |
| Deleted a record | One row, crossed out, holding the record as it was |

A field has no old value at the first change set to carry it, so the delta takes its old value as null. When every field of an entity is part of the key, a record set again repeats every field on its second row.

The key filters work as they do on the timeline, and narrow both tables to the matching records. With a filter, the picker still steps through every change set that touched the entity, and the delta is empty at one that did not touch a matching record. Beside the filters, the delta shows how many records the change set set and how many it deleted. Beneath the table, on the right, are the page size, the range on screen and arrows to the previous and next pages, as on the documents page. When everything fits on one page, the aggregate shows only how many records there are and the delta shows nothing there. The page size starts at 100 and is limited to 1000.

Between the filters and the table is the request that returns the records on screen, with a button to copy its URL. The URL is at the server's admin address, such as `https://filby.example.com/admin/entities/Park%20Season/v2/delta?fby_change_set_id=6&park_code=DC`. Its path ends in `delta` or `aggregate` to match the table. Its query string holds the change set and the filters, and the page and the page size when the page's address has them. Fetching the URL returns the same page of records as JSON. A server given as a `filby` instance has no address, so the request is the path alone, such as `/entities/Park%20Season/v2/delta?fby_change_set_id=6&park_code=DC`.

Download saves the page of records on screen as a file, with the filters applied. The delta is saved as CSV, in the form of a CSV file that a change set loads, so it has an `fby_action` column and no old values. The aggregate is saved as CSV or JSON.

The address is the page's path followed by a query string, such as `/production/entities/Park%20Season/v2/change-sets/6?park_code=DC&fby_view=aggregate`.

| In the query string | Meaning |
|---------------------|---------|
| A field of the key | A filter on that field |
| `fby_page`, `fby_page_size` | The page and the page size |
| `fby_view` | `aggregate`. Without it, the table is the delta |

`fby_view` belongs to the UI and is not sent to Filby. The change set comes from the path and the format from Download, so `fby_change_set_id`, `fby_format` and any other `fby_` parameter in the query string are ignored. Every other parameter is sent to Filby, so an address with a field outside the key shows Filby's error.

Opening a superseded id, for example from a re-issue on the timeline, says that the change set was re-issued and links to the re-issue. Filby still serves the delta of a superseded change set, but its old values may no longer be the ones the change set replaced, so read the re-issue instead. A change set that did not touch the entity has an empty delta, and its aggregate is the entity's records as they stood then. In both cases the picker shows the id alone and the line beneath it is left out.

**Enum.** An enum's page has its declared name as the title, with its type name beside it. An enum whose two names are the same shows the name once. The address holds the type name, as in `/production/enums/customer_type`. Values lists the enum's values in declared order, numbered. PostgreSQL sorts the values in this order. For a value that `ALTER_ENUM` added, Since names the change set id that was next when the value was added. Used by lists the entity fields whose type is the enum or an array of it, with the entity and its version beside each field. The entity opens its Design tab. These are the fields the Enums index counts, so they belong to the latest version of each entity. An enum that no field uses has an empty table. The page reads the enum's declaration each time it opens, and takes the fields from the entity declarations that the index pages keep. Escape goes back to the enums.

**Hook.** A hook's page has the hook's name as its title, with its description beneath when it has one. Under the title is the hook's event. Deliveries has a row for each projection the hook covers. A hook restricted to a projection has one row. A hook that covers every projection has a row for each version of each projection on the server, and a projection it has never notified shows "OK" with no times. The table has the Scheduled, Last attempt and Status columns, the marks and the order of the hooks index, and the same line beneath it. Each projection opens its page. A delivery to a projection that is no longer on the server also has a row, with the projection's name as plain text. A hook for `DROP_PROJECTION` has such rows, because it reports projections that have been dropped. Hook names often contain `/`, so the address holds the name URL-encoded as one segment, as in `/production/hooks/httpbin%2Fadd-change-set%2F*`. The page reads the hook's declaration and the server's delivery status each time it opens, and takes the projections from the list that the index pages keep. It can therefore show a newer status than the menu and the hooks index, which keep theirs until the page is reloaded. Escape goes back to the hooks.

## Development

Run these from the repository root:

```
npm ci
npm run dev --workspace ui
npm test --workspace ui
npm run build --workspace ui
npm run lint
```

`npm run dev` starts Vite with hot reloading. Vite has a `--config` option of its own, so the dev server reads the launcher's file from the `FILBY_UI_CONFIG` environment variable instead. npm runs the script in the `ui` folder, so a relative path is resolved from there, as in `FILBY_UI_CONFIG=../examples/holiday-park/filby-ui.json npm run dev --workspace ui`. Without the variable, the dev server has no servers and the UI says "No servers". Vite serves the UI at the root, so a `basePath` in the file is ignored.

`npm run build` type checks the source and writes the bundle to `dist/`, which is not committed. `npm test` builds it first, because one test starts the real server. `npm start --workspace ui -- --config <file>` serves the last build, and it too resolves a relative path from the `ui` folder. Publishing builds the bundle again through the `prepack` script. `npm run example:ui` builds the UI and serves it for the [example application](../examples/holiday-park) that `npm run example` starts. It passes `examples/holiday-park/filby-ui.json` to the launcher. Set `PORT` to serve it on another port, as in `PORT=4001 npm run example:ui`. `npm run lint` runs Biome over the whole repository, and a pre-commit hook runs it on staged files.

The UI is Preact with [Tailwind](https://tailwindcss.com) and [daisyUI](https://daisyui.com) for the components, themed in `src/styles.css` for light and dark colour schemes, which also limits Tailwind to the classes used in `src/` and `index.html`, with IBM Plex Sans and IBM Plex Mono bundled so that nothing is fetched from the network.

## Licence

[ISC](LICENSE.txt)
