[![In-Memory Driver CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/in-memory-driver-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/in-memory-driver-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=in-memory-driver&style=flat-square)](https://app.codecov.io/gh/acuminous/filby?flags%5B0%5D=in-memory-driver)
[![Node.js 22.15 or later](https://img.shields.io/badge/node-%3E%3D22.15-43853d?style=flat-square)](package.json)
[![TypeScript definitions](https://img.shields.io/badge/types-TypeScript-3178c6?style=flat-square)](src/index.ts)
[![ISC licence](https://img.shields.io/badge/licence-ISC-blue?style=flat-square)](LICENSE.txt)

# Filby In-Memory Driver

The In-Memory Driver implements the [Filby Driver Interface](../driver-interface/README.md) and lets you explore the [GitOps workflow](../driver-interface/README.md#gitops-and-deployment-pipelines) in [Filby UI](../ui/README.md) without a real repository or a source control account. It keeps users, drafts, changes and releases in memory and discards them when it stops. Filby uses the driver in examples and tests. It is part of the Filby repository and is not published to npm.

## Trying the GitOps workflow

The [holiday park example](../examples/holiday-park) comes preconfigured with two environments, Staging and Production, and three users. Follow the instructions for [running the example](../README.md#running-the-holiday-park-example), then open [Filby UI](http://localhost:4000) and choose *Sign in to In-Memory Stub*.

| User | Username | Password |
| --- | --- | --- |
| Rose Tyler | rose | rose |
| Donna Noble | donna | donna |
| Sarah Jane Smith | sarah | sarah |

Try releasing two changes from Staging to Production.

1. Sign in as Rose Tyler and open *Releases* under Production.
2. Choose *Propose* beside *Shorten the webhook timeout*. Notice that the release also includes *Add examples to the OpenAPI document*. Confirm the proposal.
3. Sign out and sign back in as Donna Noble. Rose cannot approve her own proposal.
4. Approve the release, then merge it. Check that both changes now appear on the Production branch.

<p align="center">
  <img src="../docs/images/releases.jpg" alt="Rose Tyler signed in to Park DB. The Production Releases page shows two available changes, each with a Propose button."><br>
  <em>The Production Releases page before Rose proposes the release. Two changes are available from Staging.</em>
</p>

Staging and Production have separate simulated branches but share the same running holiday park service. Merging a release updates the simulated repository without deploying code or applying migrations. Filby UI can show a change as deployed immediately if the service already runs that version. Restart Filby UI to restore the example to its original state.

## Testing Filby

The [Sandbox](../sandbox/README.md) uses the In-Memory Driver alongside simulated Filby servers. Use it to test partially deployed releases, failed requests and unresponsive servers. To configure the driver for your own tests, populate a simulated repository or introduce delays and failures programmatically, see the [In-Memory Driver reference](REFERENCE.md).

## Licence

[ISC](LICENSE.txt)
