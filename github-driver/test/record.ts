import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { missingExtras, unmetNeeds } from '@filby/driver-interface';
import { createRecordedFixture, tapeFile } from './recorded-fixture.js';
import { recovery } from './recovery.js';
import { createWorld, steps } from './ruled.js';
import { recorded } from './split.js';
import type { Live, Person } from './tape.js';

type Tokens = { accessToken(file: string, clientId?: string, margin?: number): Promise<string> };
type Addresses = { confirmNoreply(options: { repository: string; token: string; logins: string[]; fetch: typeof fetch }): Promise<unknown> };

const RUN = 2 * 60 * 60;

const usage = 'Usage: FILBY_GITHUB_USER_ONE=<token file> FILBY_GITHUB_USER_TWO=<token file> npm run record -- <owner/name> [--again] [--ruled] [case number ...]';
const [repository, ...rest] = process.argv.slice(2);
const again = rest.includes('--again');
const ruled = rest.includes('--ruled');
const only = rest.filter((each) => /^\d+$/.test(each)).map(Number);
const files: Record<Person, string | undefined> = { one: process.env.FILBY_GITHUB_USER_ONE, two: process.env.FILBY_GITHUB_USER_TWO };

if (!repository || !/^[\w.-]+\/[\w.-]+$/.test(repository) || !files.one || !files.two) {
  console.error(usage);
  process.exit(1);
}

const { accessToken } = (await import(new URL('../../scripts/tokens.js', import.meta.url).href)) as Tokens;
const { confirmNoreply } = (await import(new URL('../../scripts/addresses.js', import.meta.url).href)) as Addresses;
const fetched = globalThis.fetch;

async function who(token: string): Promise<{ login: string; id: number; name: string | null }> {
  const response = await fetched('https://api.github.com/user', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'filby-github-driver' } });
  if (response.status !== 200) throw new Error(`GitHub answered ${response.status} when asked who a token belongs to`);
  return (await response.json()) as { login: string; id: number; name: string | null };
}

const tokens = { one: await accessToken(files.one.replace(/^~/, homedir()), undefined, RUN), two: await accessToken(files.two.replace(/^~/, homedir()), undefined, RUN) };
const people = { one: await who(tokens.one), two: await who(tokens.two) };
if (people.one.id === people.two.id) throw new Error('The two token files belong to the same user, and the cases need two');
try {
  await confirmNoreply({ repository, token: tokens.one, logins: [people.one.login, people.two.login], fetch: fetched });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
const [owner = '', name = ''] = repository.split('/');
const forbidden = [owner, name, process.env.FILBY_GITHUB_CLIENT_ID ?? '', ...Object.values(people).flatMap(({ login, id, name: called }) => [login, String(id), called ?? ''])];
const live: Live = { repository, run: Date.now().toString(36), tokens, people, fetch: fetched, forbidden };
const fixture = createRecordedFixture(live);
const failed: string[] = [];

if (ruled) {
  const world = createWorld(live);
  try {
    for (const { name: step, run } of steps) {
      await run(world);
      console.log(`recorded: ${step}`);
    }
    await world.finish();
  } catch (error) {
    await world.finish(false);
    console.error(`FAILED\n${error instanceof Error ? error.stack : error}`);
    process.exit(1);
  }
}

for (const { index, each } of ruled ? [] : [...recorded, ...recovery]) {
  const number = index + 1;
  if (only.length > 0 ? !only.includes(number) : !again && existsSync(tapeFile(index))) continue;
  await fixture.use(index, each);
  try {
    const [missing] = missingExtras(each, fixture);
    if (missing) throw new Error(`Needs ${missing} in the fixture`);
    const [unmet] = await unmetNeeds(each, fixture);
    if (unmet) throw new Error(`Needs ${unmet.access} on the ${unmet.server} server`);
    await each.run(fixture);
    await fixture.finish();
    console.log(`recorded ${number}: ${each.name}`);
  } catch (error) {
    await fixture.finish(false);
    failed.push(`${number}: ${each.name}`);
    console.error(`FAILED ${number}: ${each.name}\n${error instanceof Error ? error.stack : error}`);
  }
}

if (failed.length > 0) {
  console.error(`${failed.length} cases were not recorded:\n${failed.join('\n')}`);
  process.exit(1);
}
