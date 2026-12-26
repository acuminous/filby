# Changelog

## 0.1.0

The first version of the in-memory driver, for the holiday park example and for tests of Filby UI.

- `createDriver`, which returns a driver that implements the driver interface and keeps its drafts, changes and releases in memory.
- Signing in with a user name and a password, for the users its configuration lists.
- Access for each user on each server, and for a visitor who has not signed in, taken from its configuration.
- A seed that holds the changes on each server with who released them to it, the drafts for a first server and the releases that are proposed, or approved and not merged, when the driver is created.
- Proposing, approving, merging and withdrawing a draft or a release. Approving does not merge, as on GitHub. The author of a draft and the proposer of a release cannot approve it, and may merge it once it is approved. A release can have several approvals. The driver reports who may approve and merge through hints, and `waiting` reports an approved draft or release to each user who has the access to merge it.
- `createFixture` in `@filby/in-memory-driver/fixture`, which returns the fixture that the compliance cases of the driver interface need.
- The name of each server's branch, taken from `branch` in the server's `source` and otherwise from the server's identifier.
- `createFilbyDriver`, the factory that Filby UI calls to load the driver from a configuration file. Its options hold the users, the access and the seed, and its servers come from Filby UI, so access and the seed name each server by the identifier Filby UI gives it, such as `staging`.
- `getPackageVersion`, which returns the `packageVersion` that the seed gives a change, on a server that has the change or is offered it. Every change and draft in the seed needs a `packageVersion`, and a draft's change keeps its version once the draft is merged.
- A release that is merged without a merge commit, as a squash or a rebase does on GitHub. `squashRelease` on the controller's `as` merges an open release that way, and a release in the seed can be `squashed`. The release is `unlinked` and lists no changes. Its changes are not on the server and stay available, until a later release that carries them is merged. A release in the seed can have a `name`, and a release that a user proposes is named by a number, such as `#1`.
- `createControlledDriver`, which returns a driver with a controller. The controller makes a change or a draft arrive, acts as a named user, makes an operation fail or answer slowly, resets the driver to its seed and reports what the driver holds. It is for tests and demonstrations.
