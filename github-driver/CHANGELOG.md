# Changelog

## 0.1.0

Not yet released. The first version of the GitHub driver, which signs users in, reads, and proposes, approves, merges and withdraws as the signed-in user.

- `createFilbyDriver`, the factory that Filby UI calls to load the driver from a configuration file. Its options are the repository, the client id of the team's GitHub App, the migrations folders with their namespaces and the package file. Each server's `source` gives its branch.
- Signing in with a code through GitHub's device flow, which needs the app's client id and no secret. The driver keeps each user's token in memory, renews it before it expires and never refreshes one session twice at once.
- The changes on the first server's branch, read by following the first parent of each commit, with the title, comment, migrations, change types and link of each.
- Lists read a page at a time. The driver reads no further back along a branch, or through the pull requests, than the page asked for, at one request to GitHub for every 100 commits or pull requests.
- The author and the approver of a change, from the `Authored-by`, `Approved-by` and `Draft` trailers of its commit message, then from the pull request that the commit merged, then from the commit.
- The changes a later server has and the ones available to it, with who proposed, approved and merged the release that carried each.
- The open pull requests against the first server's branch as drafts, and the pull requests against a later server's branch as releases that are proposed, approved, merged or withdrawn. A draft or release is approved when GitHub reports its pull request as approved, so an approving review that the rules of the branch do not count leaves it proposed.
- Proposing a draft marks its pull request ready for review, approving one submits an approving review, and withdrawing one converts it back to a draft and dismisses its approvals.
- Merging a draft squashes its pull request, with the title, the description and `Authored-by`, `Approved-by` and `Draft` trailers as the commit message.
- Proposing a release opens a pull request from a branch the driver creates at the chosen change. Merging one always uses a merge commit. Withdrawing one closes the pull request. The driver deletes the branch it created when the release is merged or withdrawn.
- Hints about whether the signed-in user may approve and may merge each draft and release, from the user's access to the repository, GitHub's review decision and the rules of the branch. `waiting` reports what the user can propose, approve and merge.
- A refusal by GitHub is reported in GitHub's own words, with a link to the pull request.
- A release is named by the number of its pull request, and is marked `unlinked` when it was merged on GitHub without a merge commit, until a later release carries its changes with one.
- `getPackageVersion`, which reads the `version` of the package file at a change's commit.
- `getOrigin`, which finds the change that added a migration.
- Conditional requests, so that reading a branch that has not changed does not count against GitHub's rate limit.
