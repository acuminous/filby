[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=ui&style=flat-square)](https://codecov.io/gh/acuminous/filby)
[![Node version](https://img.shields.io/node/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![Licence](https://img.shields.io/npm/l/@filby/ui.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)

# Filby UI

Use Filby UI to see what data is live, what changed and what is due to change next. It provides read-only access to applications running [Filby Framework](https://github.com/acuminous/filby/tree/main/framework) 1.0 or later. To change a value, add a migration to the application.

<p align="center">
  <a href="https://github.com/acuminous/filby/blob/main/docs/images/parks-detailed-design.jpg"><img src="https://raw.githubusercontent.com/acuminous/filby/main/docs/images/parks-detailed-design.jpg" alt="The Design tab of the Parks (Detailed) projection, showing its filters and the entities it nests and looks up" width="100%"></a>
</p>

## Contents

- [Tutorial](#tutorial)
- [Launching](#launching)
- [Mounting and embedding](#mounting-and-embedding)
- [Configuration](#configuration)
- [Development](#development)
- [License](#license)

## Tutorial

Run the example service and learn to inspect projections, compare change sets, trace data to its migration and check hook notifications in the [holiday park tutorial](https://github.com/acuminous/filby/blob/main/tutorials/02-explore-the-holiday-park.md).

## Launching

You need Node.js 22.15 or later and a running Filby service with both the [projection API](https://github.com/acuminous/filby/tree/main/framework#serving-over-http) and [administrative API](https://github.com/acuminous/filby/tree/main/framework#serving-administrative-routes-over-http). The UI expects them at `/api` and `/admin` by default. The holiday park example uses those paths on port 3000.

Save the following as `filby-ui.json`, using the name and URL of your service:

```json
{
  "servers": [{ "name": "Example", "url": "http://localhost:3000" }]
}
```

```bash
npx @filby/ui --config filby-ui.json
```

Open [localhost:4000](http://localhost:4000). The launcher requires `--config` and resolves relative paths from the working directory. Set `PORT` to use another port.

## Mounting and embedding

Install `@filby/ui` and call `createUi(options)`. Pass your Filby instance if the UI runs in the same process, or the service URL if it runs elsewhere. The returned `fetch` handler accepts a standard Request and returns a Response.

For example, add the UI to a Hono application after initialising Filby:

```js
import { createUi } from '@filby/ui';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Reference data', filby }],
});

app.all('/ui/*', (c) => ui.fetch(c.req.raw));
```

Open `/ui` on the application. When given a Filby instance, the UI calls its handlers in process. Mount those handlers as HTTP routes separately if other clients need them.

## Configuration

The launcher and `createUi` use the same options.

| Option | Default | Purpose |
| --- | --- | --- |
| servers | Required | Services in menu order. Opening the UI at its root shows the first service's projections. |
| basePath | Root | Mount path of the UI itself, for example /ui. Set this to match the path your application serves. |

Each server entry takes a `name` and either `filby` or `url`.

| Property | Default | Purpose |
| --- | --- | --- |
| name | Required | Display name and source of the server id in UI links. |
| filby | | Initialised Filby instance for in-process access. |
| url | | Address of a remote Filby application. |
| apiPath | /api | For a URL entry, where the application mounts fetchProjections. |
| adminPath | /admin | For a URL entry, where the application mounts fetchAdmin. |
| headers | | For a URL entry, headers sent with every upstream request. |
| tour | | A [guided tour](#guided-tour) of the service. |

### Multiple services and credentials

The launcher reads a `.json` file as JSON and loads other files as JavaScript modules. Use a module to read credentials from the environment. For example, save this as `filby-ui.config.mjs`:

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

```bash
npx @filby/ui --config filby-ui.config.mjs
```

### Guided tour

A tour leads a newcomer through a service one step at a time. Each step opens a page of the UI, highlights one part of it and shows a title with a sentence or two of text. The reader moves with the Next and Back buttons or the arrow keys, and leaves with Escape.

Add a `tour` to a server entry to give that service a tour. The UI offers it the first time someone opens the service in their browser, and a Tour button at the foot of the menu starts it at any time. A service without a `tour` shows neither.

```json
{
  "servers": [
    {
      "name": "Example",
      "url": "http://localhost:3000",
      "tour": {
        "steps": [
          {
            "path": "/projections",
            "target": "table.index",
            "title": "Projections",
            "text": "A projection is a view of the data that an application can request."
          },
          {
            "path": "/projections/Catalogue/v1",
            "target": ".history",
            "title": "Change sets",
            "text": "Data is loaded in change sets, and each one takes effect on a date."
          }
        ]
      }
    }
  ]
}
```

| Property | Default | Purpose |
| --- | --- | --- |
| path | Required | Page to open, as the part of its address after the server id. It can carry the query string of a filter, a view or an open row. |
| target | | CSS selector of the element to highlight. Without one, the step appears in the middle of the page. |
| title | Required | Heading of the step. |
| text | Required | Body of the step, shown as plain text. |

A step waits up to five seconds for its target to appear, then shows without a highlight. Targets are selectors into the UI's own markup, which can change between releases, so check a tour after upgrading. The [holiday park example](https://github.com/acuminous/filby/blob/main/examples/holiday-park/filby-ui.json) has a full tour.

## Development

Run these from the repository root:

```bash
npm ci
npm run build --workspace ui
npm test --workspace ui
npm run lint
```

To run a Vite dev server with hot reload against the example service, first start the service with `npm run example:holiday-park`. Then run:

```bash
FILBY_UI_CONFIG=../examples/holiday-park/filby-ui.json npm run dev --workspace ui
```

The development command resolves the config from `ui/` and serves it at the root. Without a config it starts with an empty server list. To test the production launcher against the example, use `npm run example:ui` from the repository root. It builds the UI and serves it on port 4000 by default.

## License

[ISC](LICENSE.txt)
