# Changelog

## 1.0.0

The first release of Filby UI as `@filby/ui`. It works with any application that mounts the `fetchProjections` handler of `@filby/framework` 1.0.0 or later.

- The menu lists the named servers the UI was given. Each opens to show its Projections, Entities, Enums and Hooks with a count beside each. A red warning triangle takes the place of the Hooks count while a hook on that server is failing or has given up.
- Each of the four kinds has an index page, which is a table. A projection or entity with several versions has one row, showing its latest version. The hooks table lists the hooks that have given up or are failing first, and points to the server's error logs.
- A search box above every page finds projections, entities, enums, hooks, entity fields and enum values by name, on the server on screen.
- Every address now starts with the server, such as `/production/projections/Parks/v1`. The UI reads `/config.json` for the servers, and each server's `fetchProjections` and `fetchAdmin` handlers under `/servers/<id>/api` and `/servers/<id>/admin`.
- The documents screen no longer offers filters or underlines the column a lookup joins on. Both came from extensions in the OpenAPI document that Filby no longer emits.
