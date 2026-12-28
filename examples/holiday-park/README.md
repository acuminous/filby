# Holiday park data service

This example uses Filby and Hono to serve park information, caravan catalogues, prices and VAT rates. The [holiday park tutorial](../../tutorials/03-explore-the-holiday-park.md) shows how to start PostgreSQL in Docker, run the service and explore the data in Filby UI.

## Running the service locally

The service listens on port 3000 by default. To use another port, set `PORT` when starting the service and update both server URLs in [filby-ui.json](filby-ui.json). Staging and Production share the same running service.

The three webhooks send their notifications to `https://httpbin.org/status/200` by default. To inspect the notifications yourself, set `WEBHOOK_URL` to the address of your own HTTP endpoint before starting the service.
