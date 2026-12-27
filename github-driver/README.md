[![Node.js CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/github-driver-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/github-driver-ci.yml)
[![Node.js 22.15 or later](https://img.shields.io/badge/node-%3E%3D22.15-brightgreen?style=flat-square)](https://nodejs.org/)
[![Licence](https://img.shields.io/badge/licence-ISC-blue?style=flat-square)](https://github.com/acuminous/filby/blob/main/github-driver/LICENSE.txt)

# Filby GitHub driver

Use GitHub pull requests to review and release changes from [Filby UI](https://github.com/acuminous/filby/tree/main/ui). Each environment has its own branch. For example, your team can review a new price list on `main`, release it to Staging and then promote it to Production.

The driver acts as the signed-in GitHub user. GitHub enforces repository permissions and branch rules. Your deployment pipeline applies the changes after the pull request merges.

## Contents

- [Prerequisites](#prerequisites)
- [Installing](#installing)
- [Registering a GitHub App](#registering-a-github-app)
- [Setting up the repository](#setting-up-the-repository)
- [Configuring Filby UI](#configuring-filby-ui)
  - [Options](#options)
  - [Servers](#servers)
- [Signing in](#signing-in)
- [Releasing changes](#releasing-changes)
  - [Authors and approvers](#authors-and-approvers)
- [Reference](#reference)
- [Licence](#licence)

## Prerequisites

- Node.js 22.15 or later
- [Filby UI](https://github.com/acuminous/filby/tree/main/ui#readme)
- A GitHub repository that holds the team's migrations, with a branch for each server
- A GitHub App that the team registers for the driver, as described below. Registering one needs an owner of the organisation, or the owner of the account, that the repository belongs to

## Installing

Build the unreleased driver and Filby UI from the root of a [Filby checkout](https://github.com/acuminous/filby). Run the last command once you have [configured Filby UI](#configuring-filby-ui).

```bash
npm ci
npm run build --workspace github-driver
npm run build --workspace ui
node ui/bin/filby-ui.js --config filby-ui.json
```

## Registering a GitHub App

The driver signs each user in to GitHub through a GitHub App that belongs to the team. The app acts as the signed-in user, so a user sees a repository in Filby UI only when GitHub lets that user read it. The app never acts by itself, so the driver needs no private key and no client secret.

1. On GitHub, open the settings of the organisation or account that owns the repository. Choose Developer settings, then GitHub Apps, then New GitHub App.
2. Give the app a name and a homepage URL. Users see the name when they sign in. The homepage can be the address of your Filby UI.
3. Leave the callback URL empty, and leave "Request user authorization (OAuth) during installation" unticked.
4. Leave "Expire user authorization tokens" ticked. The driver renews each user's token before it expires.
5. Tick "Enable Device Flow". The driver cannot sign anyone in without it.
6. Under Webhook, untick Active. The driver receives nothing from GitHub.
7. Under Repository permissions, choose the access in the table below. Leave every other permission at No access.
8. Under "Where can this GitHub App be installed?", choose "Only on this account".
9. Create the app, and copy its client id from the page that follows. It starts with `Iv`. The client id identifies the app and is not a secret.
10. Choose Install App, pick the organisation or account, choose "Only select repositories", and select the repository.

| Repository permission | Access | The driver uses it to |
|-----------------------|--------|-----------------------|
| Contents | Read and write | Read branches, commits, the migrations folders and the package file. Merge a pull request. Create the branch of a release, and delete it afterwards |
| Pull requests | Read and write | Read pull requests, their files, their reviews and when each was marked ready for review. Mark a pull request ready or convert it to a draft, review it, open one for a release and close it |
| Metadata | Read-only | Read the repository, and the rules of a branch. GitHub selects it for every app |

A user's token can do no more than the app is permitted and no more than the user is permitted, whichever is less. Give each user of Filby UI access to the repository on GitHub in the usual way. A user with read access sees the Releases pages. A user with write access can also propose, approve, merge and withdraw.

## Setting up the repository

Create a branch for each environment, starting each branch from its upstream so they share history. Enable both squash merging and merge commits in the repository settings.

| Target | Pull request | Merge method |
| --- | --- | --- |
| First branch, e.g. main | A draft containing a proposed change | Allow squash merging for drafts merged from Filby UI |
| Later branch, e.g. staging or production | A release containing one or more changes | Require a merge commit to preserve the link to each upstream commit |

For each later branch, configure a ruleset to require a pull request and allow only Merge. Squashing or rebasing a release can leave its changes listed as available even after deployment. See [how to restore the history](https://github.com/acuminous/filby/blob/main/github-driver/REFERENCE.md#releases-merged-without-a-merge-commit).

## Configuring Filby UI

Filby UI loads the driver that a server's `source` names in its configuration file, and reads the driver's options from the file's `drivers` key. This `filby-ui.json` has a pipeline of three servers on one repository. Changes enter at Development, on the `main` branch. They are released from there to Staging, and from Staging to Production.

```json
{
  "servers": [
    { "name": "Park DB", "environment": "Development", "url": "https://development.example.com", "source": { "driver": "@filby/github-driver", "branch": "main" } },
    { "name": "Park DB", "environment": "Staging", "url": "https://staging.example.com", "source": { "driver": "@filby/github-driver", "branch": "staging" }, "upstream": "Development" },
    { "name": "Park DB", "environment": "Production", "url": "https://www.example.com", "source": { "driver": "@filby/github-driver", "branch": "production" }, "upstream": "Staging" }
  ],
  "drivers": {
    "@filby/github-driver": {
      "repository": "example/reference-data",
      "clientId": "Iv23xxxxxxxxxxxxxxxx"
    }
  }
}
```

An application that mounts Filby UI with `createUi` passes the driver's `createFilbyDriver` function and the same options, as the [Filby UI README](https://github.com/acuminous/filby/tree/main/ui#readme) describes.

Filby UI stops as it starts, with a message that says what is wrong, when an option is missing or misspelt, when a server has no branch, or when two servers have the same branch.

### Options

The options hold nothing secret, and the driver reads no environment variables. It refuses an option whose name suggests a secret, such as `clientSecret` or `token`, so that one is not left in a configuration file by mistake.

| Option | Default | Meaning |
|--------|---------|---------|
| repository | | The repository, as owner/name. Required |
| clientId | | The client id of the team's GitHub App. Required |
| migrations | migrations | The folder that holds the migrations, as a path from the root of the repository. A repository with several folders gives a list, as below |
| packageFile | package.json | The file whose version is the application's version, as a path from the root of the repository |

Filby records each migration under a namespace, which is `default` unless the folder has a `.marvrc` file that names another. The driver does not read `.marvrc`, so a repository with more than one migrations folder lists each folder with the namespace Filby gives it. A folder with no `namespace` has the namespace `default`.

```json
{
  "repository": "example/reference-data",
  "clientId": "Iv23xxxxxxxxxxxxxxxx",
  "migrations": [
    { "folder": "migrations" },
    { "folder": "prices/migrations", "namespace": "prices" }
  ],
  "packageFile": "services/api/package.json"
}
```

### Servers

Each server's `source` gives its `branch`, and nothing else beside the name of the driver. The servers that name the driver form one pipeline on the one repository, so exactly one of them has no `upstream`. That server is the first, and its branch is where changes enter.

## Signing in

Choose Sign in to GitHub, open [github.com/login/device](https://github.com/login/device) and enter the displayed code within 15 minutes. Authorise your team’s app. If the page shows no repository data, check that the app is installed on the repository and that your account has read access.

Filby UI keeps the token in server memory and renews it while you are signed in. Signing out or restarting Filby UI clears the session. To revoke the authorisation, use your GitHub account settings.

## Releasing changes

1. Open a draft pull request against the first branch. Propose it for review in Filby UI, then have another reviewer approve it before merging.
2. On the next environment’s Releases page, propose the newest change you want to include. The driver opens a pull request containing that change and all earlier outstanding changes. Only one release can be open per environment.
3. Review and merge the release. To cancel it, withdraw the proposal. The driver closes the pull request and removes the branch it created.

Resolve conflicts on GitHub. The driver supports one pipeline in one GitHub.com repository.

### Authors and approvers

When Filby UI squashes a draft it records the original author, approvals and pull request in the commit message. If you squash a draft on GitHub, include the same trailers to preserve attribution.

```
Add the parks for 2027

Opening dates follow in a later change.

Authored-by: Derick Example <12345+derick@users.noreply.github.com>
Approved-by: Alan Example <23456+alan@users.noreply.github.com>
Draft: https://github.com/example/reference-data/pull/212
```

## Reference

- [What the driver reads](https://github.com/acuminous/filby/blob/main/github-driver/REFERENCE.md#what-the-driver-reads)
- [What the driver does on GitHub](https://github.com/acuminous/filby/blob/main/github-driver/REFERENCE.md#what-the-driver-does-on-github)
- [Requests to GitHub](https://github.com/acuminous/filby/blob/main/github-driver/REFERENCE.md#requests-to-github)

## Licence

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/github-driver/LICENSE.txt).
