export type Addresses = {
  site: string;
  rest: string;
  graphql: string;
  deviceCode: string;
  token: string;
  noreply: string;
};

export const DEFAULT_HOST = 'github.com';

function apiOf(host: string): Pick<Addresses, 'rest' | 'graphql'> {
  if (host === DEFAULT_HOST || host.endsWith('.ghe.com')) return { rest: `https://api.${host}`, graphql: `https://api.${host}/graphql` };
  return { rest: `https://${host}/api/v3`, graphql: `https://${host}/api/graphql` };
}

export function addressesFor(host: string): Addresses {
  const site = `https://${host}`;
  return { site, ...apiOf(host), deviceCode: `${site}/login/device/code`, token: `${site}/login/oauth/access_token`, noreply: `users.noreply.${host.replace(/:\d+$/, '')}` };
}
