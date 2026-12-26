const API = 'https://api.github.com';
const KEPT = ['development', 'staging'];
const RECENT = 30;
const NOREPLY = /@users\.noreply\.github\.com$/i;
const STAMPER = 'web-flow';

export async function stampedCommits({ repository, token, logins, fetch = globalThis.fetch }) {
  const repo = `/repos/${repository}`;
  const commits = new Map();

  async function get(path) {
    const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'filby-github-driver' } });
    if (response.status !== 200) throw new Error(`GitHub answered ${response.status} to ${path.replace(repo, '')} when the addresses on the commits of ${repository} were read`);
    return response.json();
  }

  function keep(found) {
    for (const each of found) commits.set(each.sha, each);
  }

  for (const login of logins) for (const branch of KEPT) keep(await get(`${repo}/commits?sha=${branch}&author=${encodeURIComponent(login)}&per_page=100`));
  for (const { number } of await get(`${repo}/pulls?state=all&sort=updated&direction=desc&per_page=${RECENT}`)) keep(await get(`${repo}/pulls/${number}/commits?per_page=100`));

  return logins.map((login) => {
    const made = [...commits.values()].filter(({ author, committer }) => author?.login === login && committer?.login === STAMPER);
    return { login, commits: made.length, exposed: made.filter(({ commit }) => !NOREPLY.test(commit.author.email)).length };
  });
}

export function refusalOf(repository, { login, commits, exposed }) {
  if (exposed > 0) return `${exposed} of the commits that GitHub made for ${login} in ${repository} carry an email address that is not a GitHub noreply address. Nothing was changed. Set the account to keep its email addresses private, and make the repository afresh, because its history holds the address`;
  if (commits === 0) return `${repository} holds no commit that GitHub made for ${login}, so nothing shows which email address a commit by that account would carry. Nothing was changed. Run npm run seed while the repository is private`;
  return undefined;
}

export async function confirmNoreply(options) {
  const found = await stampedCommits(options);
  for (const each of found) {
    const refusal = refusalOf(options.repository, each);
    if (refusal) throw new Error(refusal);
  }
  return found;
}
