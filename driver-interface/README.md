[![NPM version](https://img.shields.io/npm/v/@filby/driver-interface.svg?style=flat-square)](https://www.npmjs.com/package/@filby/driver-interface)
[![Driver Interface CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/driver-interface-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/driver-interface-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=driver-interface&style=flat-square)](https://app.codecov.io/gh/acuminous/filby?flags%5B0%5D=driver-interface)
[![Node version](https://img.shields.io/node/v/@filby/driver-interface.svg?style=flat-square)](https://www.npmjs.com/package/@filby/driver-interface)
[![TypeScript definitions](https://img.shields.io/npm/types/@filby/driver-interface.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/driver-interface/src/interface.ts)
[![Licence](https://img.shields.io/npm/l/@filby/driver-interface.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/driver-interface/LICENSE.txt)

# Filby Driver Interface

A driver connects [Filby UI](https://github.com/acuminous/filby/tree/main/ui) to the source control management (SCM) system where you keep the source code and migrations for your [Filby Framework](https://github.com/acuminous/filby/tree/main/framework) service. It enables users to manage releases through a GitOps workflow directly from Filby UI. The driver acts on behalf of the signed-in user, using their credentials and respecting the permissions and approval rules configured in the SCM.

Filby supports multiple SCMs through pluggable drivers. The [GitHub Driver](https://github.com/acuminous/filby/tree/main/github-driver) is provided. To support another SCM, you can implement your own driver. All drivers must conform to the common interface defined by this package.

- *TypeScript definitions* describe the operations a driver must implement and the data exchanged with Filby UI.
- *Compliance tests* verify that a driver behaves as Filby UI expects.

## Contents

- [GitOps and deployment pipelines](#gitops-and-deployment-pipelines)
- [Developing a driver](#developing-a-driver)
  - [Installation](#installation)
  - [Operations](#operations)
  - [Authentication](#authentication)
  - [Capabilities, access and hints](#capabilities-access-and-hints)
  - [Handling refusals and errors](#handling-refusals-and-errors)
  - [Packaging](#packaging)
- [Running the compliance tests](#running-the-compliance-tests)
- [Versions](#versions)
- [References](#references)
- [Licence](#licence)

## GitOps and deployment pipelines

GitOps uses a Git repository to describe the desired state of a deployed application. Changes go through the same review and approval process as any other code change. Once a change is merged, deployment automation brings the application into line with the repository. Git provides a history of what changed, when and by whom.

Consider a holiday park service with two environments, Staging and Production. Each has its own branch in the repository. Staging receives new changes and Production receives releases from Staging. In Filby terminology, Staging is the *upstream* of Production.

Suppose Sarah prepares a migration containing next year’s caravan prices. With the GitHub Driver, the team can take the migration through the following steps.

1. *Draft.* Sarah creates a branch containing the migration and opens a draft pull request targeting Staging. The draft appears on the Staging Releases page in Filby UI.
2. *Proposal.* Sarah proposes the draft for approval. The driver marks the pull request as ready for review.
3. *Approval.* Donna reviews and approves the proposed change.
4. *Merge.* Sarah merges the pull request into the Staging branch. The draft becomes a *change*, which is now available for release to Production.
5. *Release.* Rose proposes a release to Production containing the change. Donna approves the release and Rose merges it into the Production branch.

A release can contain several changes. If A, B and C become available to Production in that order, proposing a release up to B includes both A and B. C remains available for a subsequent release. Each server can have at most one open release.

The driver manages changes in source control. Your deployment pipeline deploys the service, and Filby Framework applies its migrations. To determine deployment status, Filby UI compares the changes reported by the driver with the migrations and application versions reported by each server.

Some changes have nothing to deploy. For example, if Sarah edits a migration that Staging has already applied, Filby will not run it again. The driver classifies this as an *Other* change and Filby UI shows it as *Merged*. To change the prices on Staging, Sarah needs to add a new migration.

## Developing a driver

### Installation

You will need Node.js 22.15 or later. Install the driver interface as a dependency of your driver.

```bash
npm install @filby/driver-interface
```

The package includes TypeScript definitions and [constants](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#constants) for implementing a driver. The [GitHub Driver](https://github.com/acuminous/filby/tree/main/github-driver) provides an example of integrating with an SCM. The [In-Memory Driver](https://github.com/acuminous/filby/tree/main/in-memory-driver) provides a simpler implementation that you can explore without connecting to an external system.

### Operations

A driver implements the `Driver` interface. Select a group of operations to see the method signatures and the behaviour Filby UI expects.

| Group | Responsibility |
| --- | --- |
| [Capabilities](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#ƒ-capabilities) | Describe the SCM, how users authenticate and whether approval automatically merges a draft or release. |
| [Authentication](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#driver-and-session-operations) | Sign users in and out and identify the user associated with a session. |
| [Access](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#ƒ-access) | Determine which operations a user can perform on each server. |
| [Drafts](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#draft-operations) | Retrieve, propose, approve, merge and withdraw drafts. |
| [Branches](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#ƒ-branch) | Identify the branch associated with each server. |
| [Changes](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#changes-and-migration-history) | List the changes on each server’s branch and those available from its upstream. Retrieve the application version associated with a change. |
| [Releases](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#release-operations) | Retrieve, propose, approve, merge and withdraw releases. |
| [History](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#ƒ-getorigin) | Identify who authored and approved a migration and who subsequently promoted it between environments. |
| [Pending actions](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#ƒ-waiting) | Report whether the signed-in user has anything to propose, approve or merge. |

The driver translates these operations into the corresponding operations supported by the SCM. For example, the GitHub Driver implements release proposals by creating pull requests and approvals by submitting pull request reviews. The SCM remains the source of truth. Changes made directly in the SCM must also be visible through the driver when Filby UI next requests them.

### Authentication

Each driver supports one of three authentication methods.

| Method | How the user signs in |
| --- | --- |
| Password | Enters a username and password in Filby UI. |
| Device code | Enters a code supplied by Filby UI on the SCM’s authentication page. |
| Redirect | Visits the SCM’s authentication page and is redirected back to Filby UI. |

Once the user signs in, the driver returns a new session ID and the user’s details to Filby UI. A single driver instance serves multiple users concurrently. Filby UI supplies the session ID with subsequent requests so the driver can identify the user and act on their behalf.

Keep pending sign-ins and active sessions in the [session store](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#session-store) supplied by Filby UI. The default store keeps records in memory. If Filby UI restarts or another instance handles the next request, the user has to sign in again. With a [shared store](https://github.com/acuminous/filby/blob/main/ui/README.md#sessions), any instance can look up the session. Read the record on each request so your driver picks up renewed credentials and recognises when the user has signed out.

### Capabilities, access and hints

Filby UI uses information supplied by the driver to determine which features and actions are available to each user.

| Concept | Scope | Example |
| --- | --- | --- |
| Capabilities | The driver | The driver uses device code authentication and requires a separate merge step. |
| Access | One user on one server | A user can propose and approve releases to Production. |
| Hints | One user and one draft or release | The user cannot approve a release they proposed themselves. |

In the holiday park example, Rose and Donna can both approve releases to Production, but the SCM prohibits users from approving their own proposals. When Rose proposes a release, the driver still includes `Access.APPROVE_RELEASE` in both users’ access to Production. For this particular release, it returns `mayApprove: false` for Rose and `mayApprove: true` for Donna. Filby UI shows the Approve button to Donna and hides it from Rose.

Hints are optional. Omit a hint if the driver cannot determine whether an action is permitted. Permissions and circumstances can change between displaying a page and performing an action, so the driver must respect the SCM’s decision when the action is attempted.

### Handling refusals and errors

An operation can succeed, be refused or fail. Suppose the driver omits the `mayApprove` hint and Filby UI shows Rose the Approve button. If she tries to approve her own release, the SCM refuses and the driver returns a [result](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#results-and-refusals) with `ok: false`, a reason and a message. Filby UI responds to the browser with HTTP 200 because it successfully processed the request. The `ok` field tells the browser whether the approval succeeded.

```json
{
  "ok": false,
  "refusal": {
    "reason": "NOT_PERMITTED",
    "message": "The user who proposed a release cannot approve it"
  }
}
```

Filby UI displays the message to the user. The driver can also include a link to further information in the SCM. If the operation fails unexpectedly, for example because the SCM is unavailable, the driver throws an error. For an approval request, Filby UI then responds with HTTP 502.

A single driver operation may involve several requests to the SCM. Wherever possible, order these requests so that a refusal leaves the repository unchanged. Once the driver has completed the requested action, a subsequent failure should not disguise its success. For example, if the SCM merges a release but refuses to delete its temporary branch, report the merge as successful and log a warning identifying the branch.

### Packaging

The entry point of your driver’s npm package must export a function named `createFilbyDriver`. Filby UI calls this function once at startup, supplying the driver’s configuration, the servers that use it and the session store. The function must validate the configuration and return an implementation of the `Driver` interface synchronously.

The following example shows the entry point for a driver whose implementation is provided by `createDriver`.

```ts
import type { DriverFactory } from '@filby/driver-interface';
import { createDriver } from './driver.js';
import type { Options } from './options.js';

export const createFilbyDriver: DriverFactory<Options> =
  ({ options, servers, sessionStore }) => createDriver(options, servers, sessionStore);
```

See [Configuring drivers](https://github.com/acuminous/filby/tree/main/ui#drivers) for details of how Filby UI loads and configures a driver.

## Running the compliance tests

The compliance tests verify the behaviour that Filby UI depends on. They cover authentication, session management, permissions, draft and release workflows, pagination, migration history and the consistency of hints with the actions a user can perform.

To run the tests, provide a test fixture that implements the [`Fixture` interface](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#fixture). The fixture allows the tests to establish a known starting state and simulate activity that takes place outside Filby UI, such as a developer opening a pull request. Each test needs the following from the fixture.

- An instance of the driver under test.
- Two servers in a deployment pipeline.
- Two distinct users who can read changes on both servers.
- A means of signing in as either user.
- A means of introducing drafts and changes.
- A means of resetting the test environment between tests.

Use an isolated test repository or a test double of your SCM. The [In-Memory Driver’s test fixture](https://github.com/acuminous/filby/blob/main/in-memory-driver/src/fixture.ts) provides a working example.

To test shared sessions, implement `otherInstance()` on your fixture. The tests check that both instances recognise a session and that signing out on either ends it. For device authentication, they also check that one instance can continue a sign-in started on the other. If your driver renews access, implement `accessExpires()` and `renewals()` so the tests can check that concurrent requests trigger only one renewal.

If you are writing a session store, run the [session store compliance tests](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#testing-a-session-store) against it. These use a separate fixture that supplies an empty store for each test.

### Using the built-in Node.js test runner

Assuming your fixture is defined in `test/fixture.js`, create `test/compliance.test.js` with the following contents.

```js
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from './fixture.js';

registerCases(createFixture());
```

Run the tests from the root of your driver project.

```bash
node --test test/compliance.test.js
```

The test runner skips cases that do not apply to the driver’s capabilities or require permissions either test user lacks. It also skips cases that need `releaseMergesUnlinked()`, `otherInstance()`, `accessExpires()` or `renewals()` if the fixture omits the relevant method. If your driver uses password authentication, your fixture must implement `password()`. Without it, both password tests fail.

Check the reason given for each skip to make sure the suite exercises all the functionality your driver supports. Write additional tests for behaviour specific to your SCM, including how it handles users with insufficient permissions. Where an operation involves several requests to the SCM, test what happens if an individual request fails. The compliance tests cannot simulate these failures.

The [reference](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#selecting-cases) explains how to use other test runners and includes a [Vitest example](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#using-vitest).

## Versions

Each driver declares the version of `@filby/driver-interface` it implements using the `interfaceVersion` property. Import this value directly from the package.

```ts
import { interfaceVersion } from '@filby/driver-interface';
```

Filby UI checks compatibility when loading a driver and refuses to load an incompatible version. The reference describes the [compatibility rules](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#version-compatibility) and how to check them using `isCompatible`.

## References

- [Driver Interface reference](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md) covers the operations, data types, authentication flows, draft and release lifecycles, refusals and compliance tests.
- [TypeScript definitions](https://github.com/acuminous/filby/blob/main/driver-interface/src/interface.ts) specify the methods a driver must implement and the types it exchanges with Filby UI.
- [Compliance tests](https://github.com/acuminous/filby/blob/main/driver-interface/src/cases.ts) show the requests each test makes and the results it expects.

## Licence

[ISC](LICENSE.txt)
