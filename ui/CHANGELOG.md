# Changelog

## 1.1.0

Filby UI now lets you review changes, promote them between environments and check what each server is running. Managing releases requires a source control driver and Filby Framework 1.1.0 or later. You can still explore data and monitor hooks with Framework 1.0.0 and no driver.

### Breaking changes when upgrading from 1.0.0

- The launcher now accepts only [JSON configuration files](README.md#running-the-supplied-server) with `--config`. Convert existing JavaScript modules to JSON. Use [`createUi()`](README.md#embedding) if you need to compute settings in code, pass a Filby instance directly or set `dist`.
- The launcher and `createUi()` now reject unknown settings, including extra properties on servers and guided tours. Paths and header values must be strings. A non-empty `basePath` must start with a slash. Validation errors now identify each invalid setting by its path. Update any scripts that match the old messages (#526).
- Filby UI now blocks cross-origin framing. If you display it in an iframe, serve it from the same origin as the parent page or replace the iframe with a link.

### Configuration

- Use the bundled [JSON schema](schema.json) for validation and completion in your editor.
- Set `HOST` to restrict the supplied server to a particular address. By default it listens on all network interfaces. Set `PORT` to a number from 0 to 65535, with 0 for an available port.
- Requests to Filby servers configured by URL now [time out after 30 seconds](REFERENCE.md#request-timeout) by default. Set `requestTimeout` to a duration from `1s` to `5m`. Filby UI retries GET and HEAD requests once after a connection failure or an HTTP 5xx response.
- Set `FILBY_UI_<ID>_AUTHORIZATION` to override a server’s `Authorization` header without putting credentials in the configuration file. The launcher can load environment variables with `--env <file>`. Variables already set in the environment take precedence (#541).
- [Sessions](REFERENCE.md#sessions) now end after 20 minutes of inactivity by default. Configure a shared store to keep sessions across restarts and let any instance sign out idle users (#567).
- Group servers by service using the optional `environment` setting. For example, adding `Production` to Park DB changes its ID from `park-db` to `park-db-production`. Update any bookmarks and credential variable names that use the old ID.

### Releases

- Use `source` to connect a service to its repository through a driver such as `@filby/github-driver`. Set `upstream` to define how changes move between [environments](README.md#environments). Each user signs in to source control and acts with their own permissions (#499).
- Review drafts in the first environment and propose releases to subsequent environments. Selecting a change includes every earlier change still available to the destination. The confirmation dialogue lists the full proposal, including changes on other pages (#509, #498).
- Approve, merge, withdraw or reject proposals. Each released change shows who proposed, approved and merged the release (#536).
- Filby UI checks [deployment status](REFERENCE.md#deployment-status) against applied migrations and running package versions. It flags partial deployments and warns if a change is available for release before the upstream server has deployed it (#519, #520).
- Changes marked only *Other*, such as edits to existing migrations, stay *Merged* and do not count as pending.
- If any instance reports no package version, *Releases* shows a warning in place of deployment status. You can still manage releases.
- Filby UI warns if the driver reports that the latest release was merged without a merge commit. Squashing or rebasing a release can make its changes available again (#544).

### Monitoring and navigation

- Hook status now refreshes every minute across all servers while the tab is visible. If the check fails, *Refresh* turns red and the previous status stays on screen. Set `hooks.refreshInterval` to `0s` for manual refresh.
- On servers with a driver, Filby UI refreshes projections, entities, enums and hooks when it detects a change to the applied migrations. The `releases` settings control refresh, retries and page size independently.
- Use the up and down arrow keys to select a search result and Enter to open it.
- Hooks and Releases show relative times by default. Set `timeFormat` to `precise` to show dates and times.
- You can now change the page size even when all results fit on one page.
- You can now close the sign-in banner. Choose *Sign in* at the foot of the menu to reopen it.
- The Tour button has moved from the foot of the menu to the top bar.
- A [tour step](REFERENCE.md#guided-tours) can now open a page on another environment and can wait for the reader to sign in as a named user. The holiday park tour now covers Releases.

## 1.0.0

The first release of Filby UI as `@filby/ui`. It works with any application that mounts the `fetchProjections` and `fetchAdmin` handlers of `@filby/framework` 1.0.0 or later.

- `createUi(options)` returns a handler that accepts a standard Request and returns a standard Response, so the UI can be mounted in any web framework and served beside a Filby application. `options.basePath` names the path it is mounted under.
- The UI reads a list of named servers in place of one target. A server is given as a `url`, with optional `apiPath`, `adminPath` and `headers`, or as a `filby` instance whose handlers are called directly. The browser is told each server's name and id, and never its headers. It is also told the API address of a server given as a `url`, so the requests the UI shows are at the server's own address. A `filby` instance has no address, so its requests are shown as a path alone.
- The handler serves each server's `fetchProjections` under `/servers/<id>/api` and its `fetchAdmin` under `/servers/<id>/admin`, in place of the single `/api` proxy. It passes `HEAD` and `If-None-Match` on, and returns a `304` as it is.
- `npx @filby/ui --config <file>` starts the UI for the servers that a file lists. The file holds the options for `createUi`, as JSON or as the default export of a JavaScript module. `PORT` sets the port the UI listens on, which is 4000 by default.
- The menu lists the named servers the UI was given. Each opens to show its Projections, Entities, Enums and Hooks with a count beside each. A warning triangle takes the place of the Hooks count while a hook on that server is overdue, failing, in error or has failed. It is orange when no hook is worse than overdue, and red otherwise.
- Each of the four kinds has an index page, which is a table. A projection or entity with several versions has one row, showing its latest version. The hooks table shows when each hook's next notification is scheduled, its last attempt and a status of OK, Pending, Running, Overdue, Failing, Error or Failed. It lists the hooks that need attention first, says when the server last polled and points to the server's logs (#459).
- A search box above every page finds projections, entities, enums, hooks, entity fields and enum values by name, on the server on screen.
- An entity has a page of its own, with Timeline and Design tabs. Design lists the projections that read the entity, its fields and its checks. An entity with several versions has a switcher beside the title. Rows on the Entities index and search results for entities open the page, and search results for fields open its Design tab.
- Every address in the browser now starts with the server, such as `/production/projections/Parks/v1`.
- A projection has a page with Timeline, Design and Hooks tabs, in place of the change sets screen. A switcher beside the title moves between the projection's versions.
- The Timeline tab shows when each change set was applied and the migration file that added it. The "as of" box, the "not yet live" label, the entity tag and the JSON view are gone from it.
- The Design tab shows the projection's declared parameters and its structure as a tree of the root, nests and lookups. Each field has its type, and is marked when it is part of the key, can be null, was renamed or was added later. Each entity's name opens the entity's Design tab.
- The Hooks tab lists the hooks that cover the projection, with the status of their deliveries to it. A warning triangle takes the place of the tab's count while one of them is overdue, failing, in error or has failed, in the same colours.
- A migration file's name links to the address that the application gives for it. An application gives one when its Filby configuration says where its migrations directory can be read. A file with no address is named in plain text.
- An enum has a page of its own, which lists its values in declared order, the change set id at which `ALTER_ENUM` added a value, and the entity fields that use the enum. A hook has a page of its own, which shows its event, what it covers and the status of its deliveries to each projection it covers. Rows on the Enums and Hooks indexes and search results for enums, enum values and hooks open the pages.
- The Enums index shows each enum's declared name beside its type name, and search finds an enum by either name.
- The type of an enum field opens the enum's page, on an entity's page and on the Design tab of a projection. A hook's name opens the hook's page on the Hooks tab of a projection.
- A `BIGINT` or `NUMERIC` field says whether its values are served as strings or as numbers. An entity's Design tab says so in a JSON column, and the Design tab of a projection says so after the field's type.
- The documents page is rebuilt. A picker shows the change set on screen, with an up arrow to the next newer change set and a down arrow to the next older. Selecting it lists the projection's change sets to jump to one.
- Filters on the documents page are pills. Each is one of the projection's declared parameters, with its match in words. A parameter that filters an enum field offers the enum's values, an `in` parameter takes several values and a `range` parameter takes two bounds.
- The documents table shows the number of rows in each nest. A row with nested rows opens in place, and each nest appears beneath it as a table whose rows open in the same way. The buttons that opened every nest of a column are gone.
- A switch on the documents page offers Table and JSON, and CSV for a projection without nests. JSON and CSV show the response under its request URL. A button beside the request copies the URL, and two buttons on the response download it and copy it (#463).
- The address of the documents page holds the filters, the page, the page size, the view as `fby_view` and the open rows as `fby_open`. `?view=json` is no longer read, and the browser's local storage no longer keeps the view or the open nests.
- The documents page reads the projection's declaration and no longer reads the OpenAPI document. It no longer underlines the column a lookup joins on, and the JSON view is no longer coloured.
- The documents table names every field of a lookup by its path, such as `model.name` or `model.manufacturer.name`. A row with no fields of its own no longer drops the lookup's name. A nest beneath a lookup is a count named by its path, such as `model.accessories`, and opens with the row (#468).
- An entity's page opens on its Timeline tab, which lists the change sets that set or deleted a record of the entity. Each says how many records it set and deleted, when it was applied and the migration file that added it.
- A change set on an entity's timeline opens the entity's data at it, with the picker of the documents page and a line that says when the change set took effect, when it was applied and its file. It opens on the aggregate, which is every record as it stands at the change set, and a switch shows the delta, which is what the change set changed.
- In the delta, a record the change set changed has a second row with the old value of each field that changed, and an arrow from each to the value that replaced it. A record set again with the values it already had has a bracket in place of each arrow. A new record has one row, and a deleted record is crossed out.
- A filter on the fields of an entity's key narrows its timeline, its delta and its aggregate to the matching records, and stays in the address when moving between them.
- The aggregate on the entity data page has Table, JSON and CSV views, as the documents page does. Its JSON and CSV can be downloaded and copied. The delta cannot, and the page shows no request (#461, #463).
- The trail above an entity's page ends with its name and version, as a projection's does. The Root column of the Projections index links each root entity to its page, and an enum's Used by list opens an entity's Design tab.
- A server entry can carry a `tour`, a list of steps that each open a page, highlight one part of it and describe it. The UI offers the tour the first time a browser opens that server, and a Tour button at the foot of the menu starts it again. A server without a tour shows neither. The holiday park example has a tour of its own data (#466).
