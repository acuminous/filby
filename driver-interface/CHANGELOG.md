# Changelog

## 0.1.0

The first version of the driver interface, for the parts of a driver that the Releases page of Filby UI uses.

- The TypeScript definitions of a driver: its name and capabilities, signing in and out, what a user may do on a server, reading drafts, changes, releases and the origin of a migration, and proposing, approving, merging and withdrawing a draft or a release.
- A constant for each fixed set of values, with a type of the same name: `Access`, `ChangeListing`, `DraftState`, `RefusalReason`, `ReleaseState`, `SignInMethod` and `SignInStatus`.
- `interfaceVersion`, the version of this package, which a driver states so that Filby UI can refuse a driver built against an incompatible version, and `isCompatible`, which compares two versions.
- The compliance cases, exported as plain objects that import no test runner, `casesFor`, which returns the cases that apply to a driver's capabilities, and `unmetNeeds`, which returns the access a case needs that the fixture's users lack.
- The definition of the fixture a driver supplies to run the cases.
- `registerCases` in `@filby/driver-interface/node-test`, which registers the cases with `node:test`.
- The two cases that check the `mayApprove` hint need `APPROVE_DRAFT` and `APPROVE_RELEASE`, so they are skipped for users who cannot approve. A driver may give `mayApprove: false` to a user who lacks the access to approve.
- Merging as a step of its own. `mergeDraft` and `mergeRelease` merge an approved draft and an approved release, with the access `MERGE_DRAFT` and `MERGE_RELEASE` and the hint `mayMerge`. `DraftState` has `APPROVED` and `ReleaseState` has `MERGED`, and a release names its `merger` and has `mergedAt`. `waiting` reports `toMerge`, for an approved draft or release that the user may merge. An approved draft or release can be withdrawn. A release, and the `release` of a change, lists its `approvals`, each with its `approver` and `approvedAt`.
- `mergesOnApproval` in a driver's capabilities, which says whether the driver merges as it approves. The compliance cases cover both kinds of driver.
- No rule about who may approve. A driver whose system forbids an author or a proposer to approve reports it through `mayApprove` and refuses with `NOT_PERMITTED`. The cases check that the `mayApprove` and `mayMerge` hints agree with what the driver lets a user do.
- `release` on a change, which names the proposer, the approvals and the merger of the most recent release that carried the change. For a change a server has, that is the release to the server. For an available change, and a change in a release, it is the release to the upstream. `release` on an origin names the release that carried a migration's change to the server asked about. Five cases check them, and that a change keeps its author and the approver of its draft on every server.
- `branch`, which names the branch of a server for the Releases page, with or without a signed-in user. Two cases check that each server names one, and that a server the driver was not given has none.
- `DriverFactory`, the type of the `createFilbyDriver` function that a driver package exports. Filby UI calls it once with the driver's options and the servers that name the driver, each as its identifier, its name, its `source` and the identifier of its upstream. `DriverSetup` and `DriverServer` describe the argument.
- `getPackageVersion`, which returns the package version of one change on a server or available to it. Three cases check that a change has the version it arrived with on both servers, that an unknown change or server is refused, and what the driver does without a signed-in user. An arrival in the fixture gives a `packageVersion`.
- `changeTypes` on a draft and a change, which lists `MIGRATIONS`, `CODE` or both. `MIGRATIONS` is there exactly when the change adds migrations, and `CODE` when it alters any other file.
