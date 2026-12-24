# Changelog

## 0.1.0

The first version of the in-memory driver, for the holiday park example and for tests of Filby UI.

- `createDriver`, which returns a driver that implements the driver interface and keeps its drafts, changes and releases in memory.
- Signing in with a user name and a password, for the users its configuration lists.
- Access for each user on each server, and for a visitor who has not signed in, taken from its configuration.
- A seed that holds the changes on each server with who released them to it, the drafts for a first server and the releases that are proposed when the driver is created.
- Proposing, approving and withdrawing a draft or a release.
- `createFixture` in `@filby/in-memory-driver/fixture`, which returns the fixture that the compliance cases of the driver interface need.
