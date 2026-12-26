import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const MARGIN = 600;

function seconds() {
  return Math.floor(Date.now() / 1000);
}

function store(file, held) {
  const pending = `${file}.pending`;
  writeFileSync(pending, `${JSON.stringify(held, null, 2)}\n`, { mode: 0o600 });
  chmodSync(pending, 0o600);
  renameSync(pending, file);
}

export async function accessToken(file, clientId = process.env.FILBY_GITHUB_CLIENT_ID, margin = MARGIN) {
  const held = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof held.access_token !== 'string') throw new Error(`${file} holds no access_token`);
  const expires = typeof held.obtained === 'number' && typeof held.expires_in === 'number' ? held.obtained + held.expires_in : undefined;
  if (expires === undefined || seconds() < expires - margin) return held.access_token;
  if (typeof held.refresh_token !== 'string') throw new Error(`The token in ${file} has expired and the file holds no refresh_token`);
  if (!clientId) throw new Error(`The token in ${file} has expired. Set FILBY_GITHUB_CLIENT_ID to the client id of the GitHub App to renew it`);
  const obtained = seconds();
  const response = await fetch(TOKEN_URL, { method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams({ client_id: clientId, grant_type: 'refresh_token', refresh_token: held.refresh_token }) });
  const answer = await response.json();
  if (typeof answer.access_token !== 'string') throw new Error(`GitHub did not renew the token in ${file}: ${answer.error_description ?? answer.error ?? response.status}`);
  store(file, { ...held, ...answer, obtained });
  return answer.access_token;
}
