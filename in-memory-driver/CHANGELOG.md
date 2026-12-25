# Changelog

## 0.1.0

The first version of the in-memory driver, for the holiday park example and for tests of Filby UI.

- `createDriver`, which returns a driver that implements the driver interface and keeps its drafts, changes and releases in memory.
- Signing in with a user name and a password, for the users its configuration lists.
- Access for each user on each server, and for a visitor who has not signed in, taken from its configuration.
- A seed that holds the changes on each server with who released them to it, the drafts for a first server and the releases that are proposed when the driver is created.
- Proposing, approving and withdrawing a draft or a release.
- `createFixture` in `@filby/in-memory-driver/fixture`, which returns the fixture that the compliance cases of the driver interface need.
- The name of each server's branch, taken from `branch` in the server's `source` and otherwise from the server's identifier.
- `createFilbyDriver`, the factory that Filby UI calls to load the driver from a configuration file. Its options hold the users, the access and the seed, and its servers come from Filby UI, so access and the seed name each server by the identifier Filby UI gives it, such as `staging`.
- `getPackageVersion`, which returns the `packageVersion` that the seed gives a change, on a server that has the change or is offered it. The driver has the operation when every change and draft in the seed has a `packageVersion`, and a draft's change keeps its version once the draft is approved. With a seed that gives none, the driver does not read package versions. A seed that gives one to some and not to others is refused.
- `createControlledDriver`, which returns a driver with a controller. The controller makes a change or a draft arrive, acts as a named user, makes an operation fail or answer slowly, resets the driver to its seed and reports what the driver holds. It is for tests and demonstrations.
