[![Node version](https://img.shields.io/node/v/@filby/ui.svg?style=flat-square)](https://www.npmjs.com/package/@filby/ui)
[![Licence](https://img.shields.io/npm/l/@filby/ui.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/ui/LICENSE.txt)

# Filby UI

Use Filby UI to see what data is live, what changed and what is due to change next. It provides read-only access to applications running [Filby Framework](https://github.com/acuminous/filby/tree/main/framework) 1.0 or later. To change a value, add a migration to the application.

| To do this | Start here |
| --- | --- |
| Browse data and share a specific view | [Explore the data](#explore-the-data) and [Links to a view](#links-to-a-view) |
| Try it with sample data | [Holiday park tutorial](https://github.com/acuminous/filby/blob/main/tutorials/02-explore-the-holiday-park.md) |
| Connect to a running service | [Run the launcher](#run-the-launcher) |
| Serve the UI from your own application | [Embed the UI](#embed-the-ui) |
| Connect multiple services or pass credentials | [Configuration](#configuration) |

## Explore the data

### Find a projection

Choose Projections under a server in the sidebar. Each row describes a view of the data an application can request. Select its name to browse its history, or select its root entity to see the records it draws on. Clear Latest versions only to include earlier versions.

![Holiday park projection catalogue showing each projection’s description, root entity and number of change sets](../docs/images/projections.jpg)

If you know a name or field, press `/` and type at least two characters. Search covers projections, entities, fields, enum types and values, and hooks on the selected server. For example, searching for Platinum finds the Grade Code enum.

### Choose a change set

Open a projection’s Timeline. The date beside each entry tells you when the data takes effect. The applied date below tells you when this service loaded the migration. Dates use the time zone shown in the sidebar. The live marker identifies the change set an application would get if it requested the projection now.

![Grades timeline showing when each annual catalogue takes effect and which one is live](../docs/images/grades-timeline.jpg)

To check what a customer saw on a particular day, open the last entry effective on or before that date. You can also open a future entry to preview the data. If Filby has re-issued a change set, the Re-issues link opens the documents as originally published. Select the migration filename to see its source if the service has a repository URL configured.

### Read and filter the documents

In Table view each row is one document. Choose Filter to see which parameters the projection accepts. For example, on Grades, select code, choose Gold and then Apply. Expand the Gold row to see which models qualified in each year and which attributes they needed. Select an active filter to edit it, or use the cross beside it to remove it.

![Gold grade expanded beneath its code filter, with the year and name of each qualifying model](../docs/images/grades-gold.jpg)

Filters select whole documents. For instance, filtering parks by beach surface returns the matching parks with all their beach routes. To compare the same results over time, use the arrows above the table to move between change sets with your filters in place.

### Copy a request or download a response

Choose JSON to see the document structure a client receives. CSV is also available for projections without nested lists. VAT Rates has three columns, so it can be downloaded as a spreadsheet-friendly CSV.

![VAT Rates as CSV, with the GET request above the response and controls to download or copy it](../docs/images/vat-rates-csv.jpg)

Copy URL gives you the projection API request with its change set id, filters and format. The controls inside the response copy or download the data. To send a colleague back to the same screen, copy the address from the browser. It includes the selected view and any expanded rows.

### Trace a field to its source

Follow the projection name in the breadcrumb and choose Design. The Filters table shows which fields can filter the result. For projections built from entities, the diagram shows where each part of a document comes from. Start with the root entity on the left. In Grades, the models nest supplies a list of records, each with a year. Its Model lookup supplies the code and name of that particular caravan model.

![Grades design showing the models and attributes nests and the lookup that supplies each model’s details](../docs/images/grades-design.jpg)

To follow a single record, open its entity and filter the timeline by key. For example, filtering Park by code RI shows when the park was first loaded and when its name changed. Open the rename and choose Delta to see the change from Richmond to Skegness. Choose Aggregate to read the complete park record at that point.

![Park delta showing the previous and new names for the park with code RI](../docs/images/park-rename.jpg)

An entity’s Design lists its fields, key, checks and the projections that use it. If a field has an enum type, follow the type name to see its permitted values in sort order. The enum’s Used by section links back to each entity field that uses it.

![Grade Code enum listing the five grades in order and the fields that use the type](../docs/images/grade-enum.jpg)

### Check a notification

Open Hooks in the sidebar to see notification delivery across the service, or choose the Hooks tab on a projection to narrow the list. Select a hook and use its Notifications table to see scheduled times and last attempts by projection.

![Notifications table for the hook subscribed to changes to Parks (Minimal)](../docs/images/hook-deliveries.jpg)

| Status | What it tells you |
| --- | --- |
| OK | No delivery is pending. |
| Pending or Running | The delivery is waiting for an attempt, or an instance has claimed it. |
| Overdue | A delivery is more than two minutes past its scheduled time. |
| Error | Polling failed while a delivery was due. |
| Failing | A delivery attempt failed and Filby will try again. |
| Failed | Filby has used all the configured attempts. |

For a delivery or polling error, check the service logs. If a failing or failed delivery shows Missing handler, the instance that answered the status request has no subscriber for that hook. Reload the page to refresh the hook summary.

### Links to a view

Copy the page address to share the selected change set, filters and view. Projection documents and entity data embed the change set id in the path:

```text
/production/projections/Parks/v1/change-sets/8?region=Wales&fby_view=json
/production/entities/Park%20Season/v2/change-sets/12?park_code=DC&fby_part=delta
```

| Query parameter | Applies to | Purpose |
| --- | --- | --- |
| Declared projection parameter | Documents | Filter using the [projection API syntax](https://github.com/acuminous/filby/tree/main/framework#filtering-and-paging). |
| Entity key field | Entity timeline and data | Filter to an exact key value. |
| fby\_page, fby\_page\_size | Paged lists and data | Select the page and its size. |
| fby\_versions=all | Projection and entity lists | Include older versions. |
| fby\_view=json or csv | Documents and entity aggregates | Show the response in the selected format. Table is the default. |
| fby\_open | Documents | Open a row. Repeat for multiple rows. 0.models.2 opens the third row in the first document's models nest. |
| fby\_part=delta | Entity data | Show what the change set wrote. Aggregate is the default. |

The UI gets the change set id from the path and the format from the view. Use the request URL shown in JSON or CSV when you need to call the underlying projection API.

## Run the launcher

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

## Embed the UI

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

The server name forms part of every link. For example, `Staging (EU)` becomes `staging-eu`. The UI converts the name to lower case, replaces runs of characters outside `a-z` and `0-9` with a hyphen, and trims hyphens from the ends. Each name must produce a unique, non-empty id. Changing that id breaks existing links.

For a remote service, the browser sends requests to the UI server, which forwards them to Filby. The UI shows the projection API address so readers can copy a request. The administrative address and any configured headers stay on the server.

Anyone who can open the UI can read every service in its menu. It accepts GET and HEAD requests and relies on your application or proxy for access control.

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

To link change sets to files in source control, configure a migration directory's `url` on the [Filby service](https://github.com/acuminous/filby/tree/main/framework#configuration). The same UI can then open the right migration in each service's repository.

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

## Licence

[ISC](LICENSE.txt)
