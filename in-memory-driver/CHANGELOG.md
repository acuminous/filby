# Changelog

## 0.1.0

The first version of `@filby/in-memory-driver` lets you try the Filby release workflow and test Filby UI without a real repository or source control account. It is a private workspace package used by the holiday park example, the Sandbox and automated tests.

- Configure users, permissions and branches, then seed the repository with drafts, changes and releases. Users sign in with a username and password. Approval and merging are separate steps, and users cannot approve their own drafts or release proposals.
- The driver checks the configuration and seed for unknown fields, invalid timestamps and duplicate migration levels within a namespace. It also checks new drafts and changes against migrations already in the repository.
- Use `ChangeType.OTHER` to simulate changes such as editing an existing migration. A change of this type alone stays *Merged* in Filby UI.
- Load the driver from Filby UI with `createFilbyDriver()` or use `createDriver()` in a test. Merging updates the simulated branch. It does not deploy code or apply migrations.
- Use `createControlledDriver()` to introduce new drafts and changes, act as a named user, simulate a squashed release, delay or fail operations and reset the repository to its initial state.
- `createFixture()` from `@filby/in-memory-driver/fixture` supplies the fixture for the driver interface compliance tests.
