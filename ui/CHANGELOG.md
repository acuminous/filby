# Changelog

## 1.0.0

The first release of Filby UI as `@filby/ui`. It works with any application that mounts the `fetchProjections` and `fetchAdmin` handlers of `@filby/framework` 1.0.0 or later.

- `createUi(options)` returns a handler that accepts a standard Request and returns a standard Response, so the UI can be mounted in any web framework and served beside a Filby application. `options.basePath` names the path it is mounted under.
- The UI reads a list of named servers in place of one target. A server is given as a `url`, with optional `apiPath`, `adminPath` and `headers`, or as a `filby` instance whose handlers are called directly. The browser is told each server's name and id, and never its address or headers.
- The handler serves each server's `fetchProjections` under `/servers/<id>/api` and its `fetchAdmin` under `/servers/<id>/admin`, in place of the single `/api` proxy. It passes `HEAD` and `If-None-Match` on, and returns a `304` as it is.
- `npx @filby/ui` gains `FILBY_ADMIN_PATH`, `FILBY_SERVER_NAME` and `FILBY_UI_CONFIG`. `FILBY_UI_CONFIG` names a JavaScript or JSON module that holds the options for several servers.
- The menu lists the named servers the UI was given. Each opens to show its Projections, Entities, Enums and Hooks with a count beside each. A red warning triangle takes the place of the Hooks count while a hook on that server is failing or has given up.
- Each of the four kinds has an index page, which is a table. A projection or entity with several versions has one row, showing its latest version. The hooks table lists the hooks that have given up or are failing first, and points to the server's error logs.
- A search box above every page finds projections, entities, enums, hooks, entity fields and enum values by name, on the server on screen.
- An entity has a page of its own, with Timeline and Design tabs. Design lists the projections that read the entity, its fields and its checks. An entity with several versions has a switcher beside the title. Rows on the Entities index and search results for entities open the page, and search results for fields open its Design tab.
- Every address in the browser now starts with the server, such as `/production/projections/Parks/v1`.
- A projection has a page with Timeline, Design and Hooks tabs, in place of the change sets screen. A switcher beside the title moves between the projection's versions.
- The Timeline tab shows when each change set was applied and the migration file that added it. The "as of" box, the "not yet live" label, the entity tag and the JSON view are gone from it.
- The Design tab shows the URL that returns the projection's documents at the live change set, its declared parameters and its structure as a tree of the root, nests and lookups. Each field has its type, and is marked when it is part of the key, can be null, was renamed or was added later. Each entity's name opens the entity's Design tab.
- The Hooks tab lists the hooks that cover the projection, with the status of their deliveries to it. A red warning triangle takes the place of the tab's count while one of them is failing or has given up.
- A server may have a `migrationsUrl`, which `npx @filby/ui` reads from `FILBY_MIGRATIONS_URL`. The timeline then links each migration file to that address, a slash and the file name. The browser is told this address.
- An enum has a page of its own, which lists its values in declared order, the change set id at which `ALTER_ENUM` added a value, and the entity fields that use the enum. A hook has a page of its own, which shows its event, what it covers and the status of its deliveries to each projection it covers. Rows on the Enums and Hooks indexes and search results for enums, enum values and hooks open the pages.
- The Enums index shows each enum's declared name beside its type name, and search finds an enum by either name.
- The type of an enum field opens the enum's page, on an entity's page and on the Design tab of a projection. A hook's name opens the hook's page on the Hooks tab of a projection.
- The documents page is rebuilt. A picker shows the change set on screen, with an up arrow to the next newer change set and a down arrow to the next older. Selecting it lists the projection's change sets to jump to one.
- Filters on the documents page are pills. Each is one of the projection's declared parameters, with its match in words. A parameter that filters an enum field offers the enum's values, an `in` parameter takes several values and a `range` parameter takes two bounds.
- The documents table shows the number of rows in each nest. A row with nested rows opens in place, and each nest appears beneath it as a table whose rows open in the same way. The buttons that opened every nest of a column are gone.
- A switch on the documents page offers Table and JSON, and CSV for a projection without nests. JSON and CSV show the response under its request URL, with Copy and Download. Share copies the address of the view on screen.
- The address of the documents page holds the filters, the page, the page size, the view as `fby_view` and the open rows as `fby_open`. `?view=json` is no longer read, and the browser's local storage no longer keeps the view or the open nests.
- The documents page reads the projection's declaration and no longer reads the OpenAPI document. It no longer underlines the column a lookup joins on, and the JSON view is no longer coloured.
- An entity's page opens on its Timeline tab, which lists the change sets that set or deleted a record of the entity. Each says how many records it set and deleted, when it was applied and the migration file that added it.
- A change set on an entity's timeline opens the entity's data at it, with the picker of the documents page and a line that says when the change set took effect, when it was applied and its file. A switch shows the delta, which is what the change set changed, or the aggregate, which is every record as it stands at the change set.
- In the delta, a record the change set changed has a second row with the old value of each field that changed, and an arrow from each to the value that replaced it. A record set again with the values it already had has a bracket in place of each arrow. A new record has one row, and a deleted record is crossed out.
- A filter on the fields of an entity's key narrows its timeline, its delta and its aggregate to the matching records, and stays in the address when moving between them.
- Download on the entity data page saves the delta as CSV and the aggregate as CSV or JSON.
- The trail above an entity's page ends with its name and version, as a projection's does. The Root column of the Projections index links each root entity to its page, and an enum's Used by list opens an entity's Design tab.
