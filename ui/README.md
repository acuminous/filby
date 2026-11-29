# Filby UI

A read-only web UI for any application that mounts the `filby.fetchProjections` HTTP handler of [Filby](../framework/README.md), `@filby/framework` 1.0.0 or later. It shows the projections, the change sets of each projection and the documents at any change set, so that people can see the timeline of their reference data rather than be told about it. It uses nothing but the routes `filby.fetchProjections` serves, so it works against every Filby application without that application changing, and it never writes anything.

## Usage

```
FILBY_API_HOST=localhost FILBY_API_PORT=3000 npx @filby/ui
```

This starts a small local server on port 4000 that serves the UI and proxies `/api` to the target application, which sidesteps CORS. Open http://localhost:4000. The example above points at Filby's example application, which mounts `filby.fetchProjections` under `/api` on port 3000.

The target is configured with environment variables.

| Variable | Default | Meaning |
|----------|---------|---------|
| `FILBY_API_HOST` | required | The host of the application that mounts `filby.fetchProjections` |
| `FILBY_API_PORT` | required | Its port |
| `FILBY_API_PATH` | `/api` | The base path the application mounted `filby.fetchProjections` under |
| `FILBY_API_PROTOCOL` | `http` | `http` or `https` |
| `PORT` | `4000` | The port the UI listens on |

The proxy forwards `GET /api/*` to the target as given, preserving the query string, and answers anything else with 405. Redirects and paging links from the target are rewritten so they keep working when `FILBY_API_PATH` is not `/api`. There is no authentication; put the UI behind whatever already protects the API.

## Screens

Every screen has a sidebar listing the projections, with the one on screen marked, and a note of the time zone the dates are shown in. Dates are formatted in the browser's locale and time zone, with the UTC value on hover.

**Projections.** The list from `GET /projections`, with each projection's description and, from the OpenAPI document, its fields, its parameters, each labelled with its match (`equals`, `prefix`, `in`, `contains`, `range`, `gt`, `gte`, `lt` or `lte`) and the field it filters when that differs from the parameter's name, the nested arrays in its documents and its paging. Open a projection to see its change sets.

![The projections screen listing each projection with its fields, parameters, nests, lookups and paging](docs/screenshots/projections.png)

**Change sets.** The change log of a projection from `GET /changelog` as a timeline, newest first, with each change set's id, effective date, description, last modified date and entity tag. The change set currently in force is marked as live and change sets effective in the future are flagged as not yet live. An "as of" date and time, defaulting to now, resolves to the change set in force at that instant using Filby's rule (effective on or before the instant, latest effective date first, then highest id) and highlights it on the timeline. When a backdated change set is added, Filby re-issues every change set effective after it under a new id and drops the originals from the change log; a re-issue says which change set it re-issues and links to the documents at that id, which Filby still serves as originally published, and the change set picker on the documents screen carries the same note. Opening a superseded id, for example from an old link, says that the change set was re-issued, links to the re-issue and shows the documents as originally published. The change log names only the latest link in a chain of re-issues, so an older id is reported as not in the change log. Open a change set to see the documents at it. Escape goes back to the projections.

![The change sets screen showing the change log of Parks (Detailed) as a timeline with the live change set marked](docs/screenshots/change-sets.png)

**Documents.** The documents of the projection at the change set from `GET /projections/<name>/v<n>?fby_change_set_id=<id>`, as a table whose columns come from the OpenAPI response schema, with nested arrays rendered as sub-tables under their row to any depth and nulls shown muted. The sub-tables start collapsed, showing the nest's name and row count; one opens on click, a button above the table for each nest expands or collapses every row's, and the choice is remembered per projection in the browser's local storage. A lookup, the single object a document or nested row embeds for a many-to-one relationship, is flattened into the table as columns under their own names, with the column it is joined on underlined (the parent's, or the lookup's own when the projection keeps the join field there) and naming the lookup on hover, a column whose name clashes with another in the row prefixed with the lookup's name, and `null` in each of its columns where there is no record. A picker in the header moves between change sets without leaving the screen. The projection's declared parameters become filters (comma separated values for an `in` match, a from/to pair for a `range`, text for every other match), each captioned with the same label as on the projections screen, that are applied on submit and reflected in the URL, so a view can be linked to. A note under the filters names any parameter on a field inside a nest, because it selects which documents are returned and does not filter the nested rows inside them. Paging uses `fby_page`, `fby_page_size`, `X-Total-Count` and the `Link` header, with a page size control bounded by the projection's maximum. Escape goes back to the change sets.

![The documents screen showing Seashore with its amenities and beach routes expanded, each amenity flattened into its row and the beach columns heading the beach routes](docs/screenshots/documents.png)

**JSON view.** A `UI` / `JSON` toggle in the header of the change sets and documents screens swaps the screen's own view for the response body the screen already fetched, pretty-printed and coloured, under its request URL and with a button to copy it, keeping the documents screen's filters and paging, reflecting the choice in the URL as `?view=json` and remembering it per screen in the browser's local storage.

## Development

Run these from the repository root:

```
npm ci
npm run dev --workspace ui
npm test --workspace ui
npm run build --workspace ui
npm run lint
```

`npm run dev` starts Vite with hot reloading and proxies `/api` to the target named by the same environment variables as above. `npm run build` type checks the source and writes the bundle to `dist/`, which is not committed. `npm test` builds it first, because one test starts the real server. `npm start --workspace ui` serves the last build, and publishing builds it again through the `prepack` script. `npm run lint` runs Biome over the whole repository, and a pre-commit hook runs it on staged files.

The UI is Preact with [Tailwind](https://tailwindcss.com) and [daisyUI](https://daisyui.com) for the components, themed in `src/styles.css` for light and dark colour schemes, which also limits Tailwind to the classes used in `src/` and `index.html`, with IBM Plex Sans and IBM Plex Mono bundled so that nothing is fetched from the network.

## Licence

[ISC](LICENSE.txt)
