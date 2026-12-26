import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

type Found = { login: string; commits: number; exposed: number };
type Addresses = { confirmNoreply(options: { repository: string; token: string; logins: string[]; fetch: typeof fetch }): Promise<Found[]> };
type Made = { sha: string; by: string; email: string; stamped?: boolean };

const { confirmNoreply } = (await import(new URL('../../scripts/addresses.js', import.meta.url).href)) as Addresses;
const repository = 'example/recordings';
const logins = ['ada-example', 'ben-example'];
const noreply = { ada: '1001+ada-example@users.noreply.github.com', ben: '1002+ben-example@users.noreply.github.com' };

function commitOf({ sha, by, email, stamped = true }: Made) {
  return { sha, author: { login: by }, committer: { login: stamped ? 'web-flow' : by }, commit: { author: { name: by, email } } };
}

function standIn(held: { branches?: Record<string, Made[]>; pulls?: Record<number, Made[]>; refuses?: string }) {
  const asked: string[] = [];
  const answer: typeof fetch = async (input, init) => {
    const { pathname, searchParams } = new URL(String(input));
    asked.push(`${init?.method ?? 'GET'} ${pathname}`);
    const path = pathname.replace(`/repos/${repository}`, '');
    const [, number] = path.match(/^\/pulls\/(\d+)\/commits$/) ?? [];
    if (held.refuses === path) return Response.json({ message: 'Not Found' }, { status: 404 });
    if (path === '/commits') return Response.json((held.branches?.[searchParams.get('sha') ?? ''] ?? []).filter(({ by }) => by === searchParams.get('author')).map(commitOf));
    if (path === '/pulls') return Response.json(Object.keys(held.pulls ?? {}).map((each) => ({ number: Number(each) })));
    if (number !== undefined) return Response.json((held.pulls?.[Number(number)] ?? []).map(commitOf));
    return Response.json({ message: 'Not Found' }, { status: 404 });
  };
  return { asked, fetch: answer };
}

function confirm(github: ReturnType<typeof standIn>) {
  return confirmNoreply({ repository, token: 'a-token', logins, fetch: github.fetch });
}

describe('The check of the addresses on the commits of the recordings repository', () => {
  it('passes when every commit that GitHub made for each account carries a noreply address, on a branch or in a pull request', async () => {
    const github = standIn({
      branches: { development: [{ sha: 'a1', by: 'ada-example', email: noreply.ada }], staging: [{ sha: 'a1', by: 'ada-example', email: noreply.ada }] },
      pulls: { 7: [{ sha: 'b1', by: 'ben-example', email: noreply.ben }] },
    });
    assert.deepEqual(await confirm(github), [
      { login: 'ada-example', commits: 1, exposed: 0 },
      { login: 'ben-example', commits: 1, exposed: 0 },
    ]);
  });

  it('only reads', async () => {
    const github = standIn({ branches: { development: [{ sha: 'a1', by: 'ada-example', email: noreply.ada }] }, pulls: { 7: [{ sha: 'b1', by: 'ben-example', email: noreply.ben }] } });
    await confirm(github);
    assert.deepEqual([...new Set(github.asked.map((each) => each.split(' ')[0]))], ['GET']);
  });

  it('stops when a commit that GitHub made for an account carries another address, and does not repeat the address', async () => {
    const github = standIn({
      branches: { development: [{ sha: 'a1', by: 'ada-example', email: noreply.ada }] },
      pulls: { 7: [{ sha: 'b1', by: 'ben-example', email: noreply.ben }], 8: [{ sha: 'b2', by: 'ben-example', email: 'ben@personal.example' }] },
    });
    await assert.rejects(confirm(github), (error: Error) => {
      assert.match(error.message, /^1 of the commits that GitHub made for ben-example in example\/recordings carry an email address that is not a GitHub noreply address\. Nothing was changed\./);
      assert.doesNotMatch(error.message, /personal/);
      return true;
    });
  });

  it('stops when an older commit carries another address although a newer one does not', async () => {
    const github = standIn({
      branches: {
        development: [
          { sha: 'a2', by: 'ada-example', email: noreply.ada },
          { sha: 'a1', by: 'ada-example', email: 'ada@personal.example' },
          { sha: 'b1', by: 'ben-example', email: noreply.ben },
        ],
      },
    });
    await assert.rejects(confirm(github), /^Error: 1 of the commits that GitHub made for ada-example /);
  });

  it('stops when the repository holds no commit that GitHub made for an account', async () => {
    const github = standIn({ branches: { development: [{ sha: 'a1', by: 'ada-example', email: noreply.ada }] } });
    await assert.rejects(confirm(github), /^Error: example\/recordings holds no commit that GitHub made for ben-example, so nothing shows which email address a commit by that account would carry\. Nothing was changed\./);
  });

  it('does not take a commit whose author was given by the script as a sign of what GitHub would write', async () => {
    const github = standIn({
      branches: { development: [{ sha: 'a1', by: 'ada-example', email: noreply.ada }] },
      pulls: { 7: [{ sha: 'b1', by: 'ben-example', email: noreply.ben, stamped: false }] },
    });
    await assert.rejects(confirm(github), /holds no commit that GitHub made for ben-example/);
  });

  it('counts a commit once when it is on both branches and in a pull request', async () => {
    const shared = [
      { sha: 'a1', by: 'ada-example', email: noreply.ada },
      { sha: 'b1', by: 'ben-example', email: noreply.ben },
    ];
    const github = standIn({ branches: { development: shared, staging: shared }, pulls: { 7: shared } });
    assert.deepEqual(
      (await confirm(github)).map(({ commits }) => commits),
      [1, 1],
    );
  });

  it('stops when GitHub does not answer a read', async () => {
    const github = standIn({ branches: { development: [{ sha: 'a1', by: 'ada-example', email: noreply.ada }] }, refuses: '/pulls' });
    await assert.rejects(confirm(github), /^Error: GitHub answered 404 to \/pulls\?/);
  });
});
