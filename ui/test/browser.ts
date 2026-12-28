import { vi } from 'vitest';

import type { createUi } from '../lib/index.js';
import { polling } from './fixtures';

export type Sent = { method: string; path: string; body: unknown };

const ORIGIN = location.origin;

export function emptyFilby() {
  const answer = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  return {
    fetchProjections: async () => answer([]),
    fetchAdmin: async (request: Request) => answer(new URL(request.url).pathname.endsWith('/status') ? { hooks: [], notifications: { instance: polling() } } : []),
  };
}

export function browse(ui: ReturnType<typeof createUi>) {
  const cookies = new Map<string, string>();
  const sent: Sent[] = [];
  const set = new WeakMap<Response, string>();
  const Plain = Response;
  vi.stubGlobal(
    'Response',
    class extends Plain {
      constructor(body?: BodyInit | null, init?: ResponseInit) {
        super(body, init);
        const cookie = (init?.headers as Record<string, string> | undefined)?.['Set-Cookie'];
        if (cookie) set.set(this, cookie);
      }
    },
  );
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), ORIGIN);
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? init.body : '';
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const headers = new Map(Object.entries({ ...(init.headers as Record<string, string>), ...(cookie && { Cookie: cookie }), ...(method === 'POST' && { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin' }) }).map(([name, value]) => [name.toLowerCase(), value]));
    sent.push({ method, path: `${url.pathname}${url.search}`, body: body ? JSON.parse(body) : undefined });
    const response = await ui.fetch({ url: url.href, method, headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null }, text: async () => body, body: body ? stream(body) : null } as unknown as Request);
    keep(cookies, set.get(response));
    return response;
  });
  return { cookies, sent, posted: () => sent.filter(({ method }) => method === 'POST') };
}

function stream(body: string) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    },
  });
}

function keep(cookies: Map<string, string>, header: string | undefined) {
  if (!header) return;
  const [pair = '', ...attributes] = header.split('; ');
  const [name = '', ...value] = pair.split('=');
  if (!attributes.includes('HttpOnly')) throw new Error(`The cookie ${name} can be read by scripts`);
  if (attributes.includes('Max-Age=0')) cookies.delete(name);
  else cookies.set(name, value.join('='));
}
