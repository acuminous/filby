# Changelog

## 0.1.0

Not yet released. The first version of the GitHub driver, which signs users in and reads.

- `createFilbyDriver`, the factory that Filby UI calls to load the driver from a configuration file. Its options are the repository, the client id of the team's GitHub App, the migrations folders with their namespaces and the package file. Each server's `source` gives its branch.
- Signing in with a code through GitHub's device flow, which needs the app's client id and no secret. The driver keeps each user's token in memory, renews it before it expires and never refreshes one session twice at once.
- The changes on the first server's branch, read by following the first parent of each commit, with the title, comment, migrations, change types and link of each.
- Lists read a page at a time. The driver reads no further back along a branch, or through the pull requests, than the page asked for, at one request to GitHub for every 100 commits or pull requests.
- The author and the approver of a change, from the `Authored-by`, `Approved-by` and `Draft` trailers of its commit message, then from the pull request that the commit merged, then from the commit.
- The changes a later server has and the ones available to it, with who proposed, approved and merged the release that carried each.
- The open pull requests against the first server's branch as drafts, with a hint about whether the signed-in user may approve each.
- The pull requests against a later server's branch as releases that are proposed, approved, merged or withdrawn.
- `getPackageVersion`, which reads the `version` of the package file at a change's commit.
- `getOrigin`, which finds the change that added a migration.
- Conditional requests, so that reading a branch that has not changed does not count against GitHub's rate limit.
- Proposing, approving, merging and withdrawing are refused. A user's access never includes them, and `waiting` reports nothing.
