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
- An entity has a page of its own, which lists the projections that read it, its fields and its checks. An entity with several versions has a switcher beside the title. Rows on the Entities index and search results for entities and fields open the page.
- Every address in the browser now starts with the server, such as `/production/projections/Parks/v1`.
- A projection has a page with Timeline, Design and Hooks tabs, in place of the change sets screen. A switcher beside the title moves between the projection's versions.
- The Timeline tab shows when each change set was applied and the migration file that added it. The "as of" box, the "not yet live" label, the entity tag and the JSON view are gone from it.
- The Design tab shows the URL that returns the projection's documents at the live change set, its declared parameters and its structure as a tree of the root, nests and lookups. Each field has its type, and is marked when it is part of the key, can be null, was renamed or was added later. Each entity's name opens the entity's page.
- The Hooks tab lists the hooks that cover the projection, with the status of their deliveries to it. A red warning triangle takes the place of the tab's count while one of them is failing or has given up.
- A server may have a `migrationsUrl`, which `npx @filby/ui` reads from `FILBY_MIGRATIONS_URL`. The timeline then links each migration file to that address, a slash and the file name. The browser is told this address.
- The documents screen no longer offers filters or underlines the column a lookup joins on. Both came from extensions in the OpenAPI document that Filby no longer emits.
- An enum has a page of its own, which lists its values in declared order, the change set id at which `ALTER_ENUM` added a value, and the entity fields that use the enum. A hook has a page of its own, which shows its event, what it covers and the status of its deliveries to each projection it covers. Rows on the Enums and Hooks indexes and search results for enums, enum values and hooks open the pages.
- The Enums index shows each enum's declared name beside its type name, and search finds an enum by either name.
- The type of an enum field opens the enum's page, on an entity's page and on the Design tab of a projection. A hook's name opens the hook's page on the Hooks tab of a projection.
