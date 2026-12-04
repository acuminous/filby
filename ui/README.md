[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=ui&style=flat-square)](https://codecov.io/gh/acuminous/filby)
[![Node version](https://img.shields.io/node/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![Licence](https://img.shields.io/npm/l/@filby/ui.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)

# Filby UI

Explore the projections a Filby service publishes. Projections are views of the data that applications can request. Inspect the fields and related records each projection returns, compare it across change sets and preview scheduled updates. Copy the API request, or copy and download the response as JSON or, for projections without nested lists, CSV.

[![Part of the Parks (Detailed) Design tab showing Park v1, its fields and the branches for amenities and beach routes](https://raw.githubusercontent.com/acuminous/filby/main/docs/images/parks-detailed-design-preview.jpg)](https://github.com/acuminous/filby/blob/main/docs/images/parks-detailed-design.jpg)

*The Parks (Detailed) Design tab shows how the projection brings park records, amenities and beach routes together. Select the image to see the full design.*

## Contents

- [Prerequisites](#prerequisites)
- [Launching](#launching)
- [Configuration](#configuration)
- [Embedding](#embedding)
- [Tutorial](#tutorial)
- [Development](#development)
- [License](#license)

## Prerequisites

- Node.js 22.15 or later
- Docker with Compose to run the holiday park example

## Launching

Launch Filby UI from the root of a Filby repository checkout using the configuration supplied with the holiday park example.

```bash
npx @filby/ui --config examples/holiday-park/filby-ui.json
```

The UI needs a running Filby service to display data. The supplied configuration connects to the holiday park service on port 3000. Start that service in a second terminal from the repository root.

```bash
npm ci
npm run example:holiday-park
```

Once the service is running, open the UI at [localhost:4000](http://localhost:4000).

## Configuration

To connect to your own service, use an application running Filby Framework 1.0 or later with its [projection API](https://github.com/acuminous/filby/tree/main/framework#serving-over-http) and [administrative API](https://github.com/acuminous/filby/tree/main/framework#serving-administrative-routes-over-http) mounted. Save a `filby-ui.json` with its name and URL.

```json
{
  "servers": [{ "name": "Reference data", "url": "http://localhost:3000" }]
}
```

```bash
npx @filby/ui --config filby-ui.json
```

The launcher resolves the configuration path from the working directory. Set `PORT` to change the UI’s listening port from 4000.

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

## Embedding

Filby UI’s `createUi()` returns a Fetch API handler you can mount in an existing web application. This lets you serve the UI alongside your own routes and apply your application’s authentication and authorisation to the UI.

Install `@filby/ui`. This example mounts the UI at `/ui` in a Hono application with an initialised Filby instance.

```js
import { createUi } from '@filby/ui';

const ui = createUi({
  basePath: '/ui',
  servers: [{ name: 'Reference data', filby }],
});

app.all('/ui/*', (c) => ui.fetch(c.req.raw));
```

Open `/ui` on the application. With a Filby instance, the UI reads data in process. To connect to a service running elsewhere, use its URL in the server entry.

## Tutorial

Inspect projections, compare change sets, trace data to its migration and check hook notifications in the [holiday park tutorial](https://github.com/acuminous/filby/blob/main/tutorials/02-explore-the-holiday-park.md).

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
