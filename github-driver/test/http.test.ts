import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { after, describe, it } from 'node:test';
import { createFetch, twice } from '../src/http.js';

const SLOW = /GitHub did not answer a request to \/slow within 0\.1s/;

describe('The requests that the driver makes', () => {
  const servers: Server[] = [];
  const fetch = createFetch(100);

  async function serving(answer: (response: ServerResponse) => void): Promise<string> {
    const server = createServer((_, response) => answer(response));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    return `http://localhost:${(server.address() as AddressInfo).port}`;
  }

  async function elapsed(work: () => Promise<unknown>): Promise<number> {
    const start = Date.now();
    await assert.rejects(work());
    return Date.now() - start;
  }

  after(() => {
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  });

  it('are given up after the timeout when the server accepts them and never answers', async () => {
    const origin = await serving(() => {});
    await assert.rejects(fetch(`${origin}/slow`), SLOW);
  });

  it('are given up after the timeout when the server stops part way through its answer', async () => {
    const origin = await serving((response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.write('{"login":');
    });
    await assert.rejects(fetch(`${origin}/slow`), SLOW);
  });

  it('are given up no later than the timeout when the connection is never accepted', async () => {
    assert.ok((await elapsed(() => fetch('http://192.0.2.1/slow'))) < 2000);
  });

  it('give the answer of a server that answers in time, with or without a body', async () => {
    const origin = await serving((response) => {
      response.writeHead(200, { 'Content-Type': 'application/json', ETag: '"a"' });
      response.end('{"login":"ada"}');
    });
    const answered = await fetch(`${origin}/user`);
    assert.deepEqual([answered.status, answered.headers.get('etag'), await answered.json()], [200, '"a"', { login: 'ada' }]);
    const unchanged = await fetch(await serving((response) => response.writeHead(304).end()));
    assert.deepEqual([unchanged.status, await unchanged.text()], [304, '']);
  });

  it('are made once more when asked to be and the server fails or drops the connection, and never after a timeout', async () => {
    const answers: ((response: ServerResponse) => void)[] = [];
    let asked = 0;
    const origin = await serving((response) => {
      asked += 1;
      (answers.shift() ?? ((last) => last.writeHead(200, { 'Content-Type': 'application/json' }).end('{"login":"ada"}')))(response);
    });
    const failing = (response: ServerResponse) => response.writeHead(502, { 'Content-Type': 'application/json' }).end('{"message":"Bad Gateway"}');
    const dropping = (response: ServerResponse) => response.destroy();
    const again = twice(fetch);

    answers.push(failing);
    assert.deepEqual([(await again(`${origin}/user`)).status, asked], [200, 2]);
    answers.push(dropping);
    assert.deepEqual([(await again(`${origin}/user`)).status, asked], [200, 4]);
    answers.push(failing, failing);
    assert.deepEqual([(await again(`${origin}/user`)).status, asked], [502, 6]);
    answers.push(dropping, dropping);
    await assert.rejects(again(`${origin}/user`), (error: Error) => !/did not answer/.test(error.message));
    assert.equal(asked, 8);
    answers.push(() => {});
    await assert.rejects(again(`${origin}/slow`), SLOW);
    assert.equal(asked, 9);
    answers.push(failing);
    assert.deepEqual([(await fetch(`${origin}/user`)).status, asked], [502, 10]);
  });

  it('fail as they did before when the server cannot be connected to', async () => {
    const origin = await serving(() => {});
    servers.at(-1)?.close();
    await assert.rejects(fetch(`${origin}/user`), (error: Error) => !/did not answer/.test(error.message));
  });
});
