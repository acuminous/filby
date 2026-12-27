[![Node.js CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/driver-interface-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/driver-interface-ci.yml)
[![Node.js 22.15 or later](https://img.shields.io/badge/node-%3E%3D22.15-brightgreen?style=flat-square)](https://nodejs.org/)
[![Licence](https://img.shields.io/badge/licence-ISC-blue?style=flat-square)](https://github.com/acuminous/filby/blob/main/driver-interface/LICENSE.txt)

# Filby driver interface

Build a driver for [Filby UI](https://github.com/acuminous/filby/tree/main/ui) so your team can review and release changes in the system you already use. This package provides TypeScript definitions and compliance tests for sign-in, permissions and the release workflow.

## Contents

- [Prerequisites](#prerequisites)
- [Installing](#installing)
- [What a driver does](#what-a-driver-does)
- [Packaging a driver](#packaging-a-driver)
- [Running the compliance cases](#running-the-compliance-cases)
  - [With node:test](#with-nodetest)
  - [With another test runner](#with-another-test-runner)
- [Versions](#versions)
- [Reference](#reference)
- [Licence](#licence)

## Prerequisites

- Node.js 22.15 or later
- TypeScript, if you want the definitions checked against your driver

## Installing

Install the package as a dependency of your driver.

```bash
npm install @filby/driver-interface
```

## What a driver does

Filby UI asks your driver which changes an environment has received. It checks deployment separately by asking the Filby server which migrations it has applied and which application versions are running.

For example, a pricing team might use Staging and Production.

1. A reviewer approves a draft price list. Merging the draft creates a change on Staging.
2. The change becomes available to Production. A proposal includes the selected change and all earlier available changes.
3. Once the release merges, the driver reports those changes as present on Production. They can still be awaiting deployment.

Your driver authenticates users, reports which actions they can take and checks permissions again on each request. Return a refusal for a rejected action. Throw an error if the system cannot answer.

See the [in-memory driver](https://github.com/acuminous/filby/tree/main/in-memory-driver) for a working implementation.

## Packaging a driver

Filby UI loads a driver from a package that its configuration names. Each server in the configuration has a `source`, which names the driver's package and holds whatever differs between servers, such as a repository and a branch. Options for the driver as a whole are kept apart from the servers, under the package's name.

The package exports a factory named `createFilbyDriver`. Filby UI calls it once as it starts, with the driver's options and the servers that name the driver, and uses the driver it returns for as long as it runs. The factory is synchronous. Defer any asynchronous connection until the first request. In this example, `operations` supplies your implementation of the [driver operations](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#operations).

```js
import { interfaceVersion } from '@filby/driver-interface';

export function createFilbyDriver({ options, servers }) {
  return { interfaceVersion, ...operations(options, servers) };
}
```

| Argument | Meaning |
|----------|---------|
| options | The options the configuration gives for the driver, exactly as written. It is an empty object when the configuration gives none |
| servers | The servers whose source names the driver, in the order the configuration lists them |

Each server has these members.

| Member | Meaning |
|--------|---------|
| id | The identifier of the server. Every request that concerns the server gives it as server |
| name | The name Filby UI shows for the server |
| source | The server's source from the configuration, without the name of the driver |
| upstream | The identifier of the server that this one receives releases from. A server with none is the first server of a pipeline. An upstream is always one of the servers the driver is given |

The driver learns its servers from the factory and needs no list of its own. A request that names a server the driver was not given is refused with `NOT_FOUND`, except `access`, which is never refused and answers with an empty list.

The TypeScript type of the factory is `DriverFactory`. Give it the type of the driver's options to have them checked.

```ts
import type { DriverFactory } from '@filby/driver-interface';

type Options = { repository: string };

export const createFilbyDriver: DriverFactory<Options> = ({ options, servers }) => createDriver(options.repository, servers);
```

Check the options and each server's `source` in the factory, and throw an error that says what is wrong. Filby UI stops with that error as it starts.

## Running the compliance cases

Run the cases against an isolated test system. Each case resets its fixture, which clears drafts, changes, releases and sessions. Supply two users and two consecutive servers so the cases can test approvals and releases.

Implement the [fixture](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#the-fixture) and register the cases with your test runner.

### With node:test

The `@filby/driver-interface/node-test` entry point registers every case with `node:test`. It skips the cases that do not apply to the driver's capabilities, the cases whose needs are not met, and the cases that call a member the fixture lacks. Each appears in the output as skipped, with the reason.

```js
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from './fixture.js';

registerCases(createFixture());
```

Run the file with `node --test`. Pass a second argument to `registerCases` to name the suite, which helps when one file runs the cases against a driver in several configurations.

### With another test runner

Import the cases from the main entry point and register each one yourself. `casesFor` returns the cases that apply to a set of capabilities. `missingExtras` returns the optional members of the fixture that a case calls and the fixture lacks. `unmetNeeds` resets the fixture, asks the driver for the access of both users, and returns the needs of a case that are not met.

```js
import { casesFor, missingExtras, unmetNeeds } from '@filby/driver-interface';
import { test } from 'vitest';
import { createFixture } from './fixture.js';

const fixture = createFixture();
const capabilities = await fixture.driver.capabilities();

for (const each of casesFor(capabilities)) {
  test(each.name, async (context) => {
    const [missing] = missingExtras(each, fixture);
    if (missing) return context.skip(`Needs ${missing} in the fixture`);
    const [unmet] = await unmetNeeds(each, fixture);
    if (unmet) return context.skip(`Needs ${unmet.access} on the ${unmet.server} server`);
    await each.run(fixture);
  });
}
```

The cases share the fixture and reset it as they start, so run them one at a time.

## Versions

Export the package’s `interfaceVersion` from your driver as shown in [Packaging a driver](#packaging-a-driver).

Filby UI compares the driver's `interfaceVersion` with the version of the package it was built against, and refuses to load a driver that is not compatible. The package exports the comparison as `isCompatible`, so a driver's own tests can use the same rule.

```js
import { isCompatible } from '@filby/driver-interface';

isCompatible('1.4.0', '1.2.3'); // true
isCompatible('1.4.0', '2.0.0'); // false
isCompatible('0.1.3', '0.2.0'); // false
```

Two versions are compatible when one satisfies the caret range of the other, as semantic versioning defines it.

| Versions | Compatible when |
|----------|-----------------|
| 1.0.0 and later | They have the same major version |
| 0.1.0 to 0.x | They have the same minor version |
| Earlier than 0.1.0 | They are the same version |

From 1.0.0, a new behaviour that every driver must have is a new major version, and a driver must be updated to support it. An addition that a driver chooses to support through a capability is a minor version, so a driver that passes the cases of one minor version stays complete under the next.

## Reference

- [Concepts](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#concepts)
- [Requests and answers](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#requests-and-answers)
- [Capabilities, access, hints and refusals](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#capabilities-access-hints-and-refusals)
- [Operations](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#operations)
- [Compliance cases](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#compliance-cases)

## Licence

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/driver-interface/LICENSE.txt).
