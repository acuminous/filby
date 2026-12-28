# Changelog

## 0.1.0

The first release of `@filby/driver-interface` defines how Filby UI works with a source control repository on behalf of the signed-in user. It includes TypeScript definitions and [compliance tests](README.md#running-the-compliance-tests) for driver authors.

- `DriverFactory` describes how Filby UI creates a driver. `Driver` defines the operations for signing in, inspecting changes and managing drafts and releases.
- Keep pending sign-ins and active sessions in the [session store](REFERENCE.md#session-store) supplied by Filby UI. Stores return the records removed by `deleteLapsed()` so Filby UI can sign out idle users.
- A driver declares its sign-in method and whether it merges on approval. It reports each user’s permissions per server and can indicate whether they may approve or merge a particular proposal.
- Drivers report which changes each branch contains and which are available for release. Each draft and change has one or more [change types](REFERENCE.md#change-types) covering new migrations, code and other changes such as edits to existing migrations.
- `getPackageVersion()` returns the package version at a change. `getOrigin()` traces a migration back to its author and the release that carried it.
- The package exports eight sets of constants, each with a matching TypeScript type. They are `Access`, `ChangeListing`, `ChangeType`, `DraftState`, `RefusalReason`, `ReleaseState`, `SignInMethod` and `SignInStatus`.
- `interfaceVersion` and `isCompatible()` let Filby UI check whether it can use a driver.
- Compliance tests cover both drivers and session stores. Use `casesFor()` to select driver tests for your own runner or `registerCases()` to run them with `node:test`. Drivers that use password authentication must supply `password()` on the test fixture.
