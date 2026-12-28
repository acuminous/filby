import { GITHUB, ORIGIN, PAGES } from '../site.js';

const pages = PAGES.map(({ path, menu, description }) => `- [${menu ?? 'Home'}](${ORIGIN}${path}): ${description}`).join('\n');

export const GET = () =>
  new Response(`# Filby

> Filby is an open source PIM (product information management system) for organisations where many systems use the same product data. It stores every version of the data in PostgreSQL and serves it over HTTP for any point in time, past or future.

## Pages

${pages}

## Source code and documentation

- [Filby on GitHub](${GITHUB}): the source code, tutorials and reference documentation.
`);
