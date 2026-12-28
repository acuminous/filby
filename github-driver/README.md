[![NPM version](https://img.shields.io/npm/v/@filby/github-driver.svg?style=flat-square)](https://www.npmjs.com/package/@filby/github-driver)
[![GitHub Driver CI](https://img.shields.io/github/actions/workflow/status/acuminous/filby/github-driver-ci.yml?branch=main&style=flat-square&label=build)](https://github.com/acuminous/filby/actions/workflows/github-driver-ci.yml)
[![Coverage](https://img.shields.io/codecov/c/github/acuminous/filby?flag=github-driver&style=flat-square)](https://app.codecov.io/gh/acuminous/filby?flags%5B0%5D=github-driver)
[![Node version](https://img.shields.io/node/v/@filby/github-driver.svg?style=flat-square)](https://www.npmjs.com/package/@filby/github-driver)
[![TypeScript definitions](https://img.shields.io/npm/types/@filby/github-driver.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/github-driver/src/types.ts)
[![Licence](https://img.shields.io/npm/l/@filby/github-driver.svg?style=flat-square)](https://github.com/acuminous/filby/blob/main/github-driver/LICENSE.txt)

# Filby GitHub Driver

The GitHub Driver implements the [Filby Driver Interface](https://github.com/acuminous/filby/tree/main/driver-interface) and connects [Filby UI](https://github.com/acuminous/filby/tree/main/ui) to the GitHub repository containing your service and its migrations. It lets you manage releases through a GitOps workflow, promoting changes between environments using GitHub pull requests. The driver acts on behalf of the signed-in user. GitHub applies the same repository permissions, approval requirements and branch protection rules as it would if that user were working directly on GitHub.

Before you start, read the [Driver Interface guide](https://github.com/acuminous/filby/blob/main/driver-interface/README.md), particularly the section on [GitOps and deployment pipelines](https://github.com/acuminous/filby/blob/main/driver-interface/README.md#gitops-and-deployment-pipelines). If you plan to use the GitHub Driver as a starting point for your own implementation, read the [Driver Interface reference](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md) too.

## Contents

- [Prerequisites](#prerequisites)
- [Installing](#installing)
- [Configuring GitHub](#configuring-github)
  - [Authenticating with GitHub](#authenticating-with-github)
  - [Branches and merge methods](#branches-and-merge-methods)
- [Configuring Filby UI](#configuring-filby-ui)
  - [Driver options](#driver-options)
- [Working with GitHub](#working-with-github)
  - [Changes made directly on GitHub](#changes-made-directly-on-github)
  - [How the driver classifies changes](#how-the-driver-classifies-changes)
- [Operational considerations](#operational-considerations)
  - [GitHub Enterprise](#github-enterprise)
  - [Sessions and sign-out](#sessions-and-sign-out)
    - [Revoking tokens on GitHub](#revoking-tokens-on-github)
- [Troubleshooting](#troubleshooting)
  - [Releases merged without a merge commit](#releases-merged-without-a-merge-commit)
- [Licence](#licence)

## Prerequisites

- Node.js 22.15 or later and [Filby UI](https://github.com/acuminous/filby/tree/main/ui).
- A repository on GitHub.com or [GitHub Enterprise](#github-enterprise) containing your service and its migrations, with a branch for each environment.
- A GitHub App installed on that repository. If you cannot register and install an app or configure the branch rules, ask the account or organisation administrator to help with the setup.

## Installing

Install Filby UI and the driver in the project that holds your Filby UI configuration.

```bash
npm install @filby/ui @filby/github-driver
```

Alternatively, once you have a [configuration file](#configuring-filby-ui), you can use `npx` to fetch and run both packages.

```bash
npx -p @filby/ui -p @filby/github-driver filby-ui --config filby-ui.json
```

The tutorial [Manage Filby releases with GitHub](https://github.com/acuminous/filby/blob/main/tutorials/04-manage-releases-with-github.md) takes you through setting up the repository, registering the app and configuring Filby UI, then follows a migration from Development to Production.

## Configuring GitHub

### Authenticating with GitHub

A GitHub App lets each user authorise Filby UI to act on their behalf. Enable Device Flow when you register the app and copy its Client ID into the [Filby UI configuration](#configuring-filby-ui). The driver needs no private key, personal access token, callback URL or webhook. It uses the optional client secret only to [revoke tokens](#revoking-tokens-on-github). Install the app on the repository containing your migrations and grant it the following repository permissions.

| Permission | Access | Purpose |
| --- | --- | --- |
| Contents | Read and write | Read commits and files, create and delete release branches and merge pull requests. |
| Pull requests | Read and write | Open, review and close pull requests, change their draft status and dismiss approvals. |
| Metadata | Read-only | Read repository details and branch rules. GitHub grants this automatically. |

Users can only do what both they and the app have permission to do. Read access lets a user inspect changes and releases. Proposing, approving, merging and withdrawing require write access.

### Branches and merge methods

> [!CAUTION]
> Allow only merge commits on branches that receive releases. Squashing or rebasing a release copies the changes without preserving the commits Filby uses to track them. Filby UI can then offer the same changes for release again. If this has already happened, see [Releases merged without a merge commit](#releases-merged-without-a-merge-commit).

Enable both *Allow squash merging* and *Allow merge commits* in the repository settings. The driver squashes a draft into one change on the first branch. It then preserves that commit as it promotes the change through the pipeline.

| Environment | Branch | Merge method |
| --- | --- | --- |
| Development | main | Allow Squash for drafts |
| Staging | staging | Merge only |
| Production | production | Merge only |

Where your GitHub plan supports [branch rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-a-pull-request-before-merging), require a pull request on every branch that receives releases and restrict the allowed merge methods to *Merge*. Prevent direct pushes and leave *Require linear history* off on those branches. Reserve the prefix `filby-release-` for the temporary branches the driver creates and deletes.

## Configuring Filby UI

The driver supports one repository and one linear deployment pipeline. Give each server its own branch. Leave `upstream` out on the first server. On each subsequent server, set it to the name of the preceding environment in the same pipeline. Two servers cannot share an upstream.

Save the following as `filby-ui.json`, substituting your server URLs, repository and GitHub App Client ID.

```json
{
  "servers": [
    {
      "name": "Park DB",
      "environment": "Development",
      "url": "https://development.example.com",
      "source": { "driver": "@filby/github-driver", "branch": "main" }
    },
    {
      "name": "Park DB",
      "environment": "Staging",
      "url": "https://staging.example.com",
      "source": { "driver": "@filby/github-driver", "branch": "staging" },
      "upstream": "Development"
    },
    {
      "name": "Park DB",
      "environment": "Production",
      "url": "https://production.example.com",
      "source": { "driver": "@filby/github-driver", "branch": "production" },
      "upstream": "Staging"
    }
  ],
  "drivers": {
    "@filby/github-driver": {
      "repository": "example/reference-data",
      "clientId": "Iv23xxxxxxxxxxxxxxxx"
    }
  }
}
```

If you installed both packages locally, start Filby UI from the directory containing the file.

```bash
npx filby-ui --config filby-ui.json
```

If you [embed Filby UI](https://github.com/acuminous/filby/tree/main/ui#embedding) in your application, pass `createFilbyDriver` from `@filby/github-driver` as the driver factory with the same options.

### Driver options

| Option | Default | Purpose |
| --- | --- | --- |
| repository | Required | GitHub repository in the form owner/name. |
| clientId | Required | Client ID of the GitHub App. The App ID is a separate identifier. |
| host | github.com | Host name of a [GitHub Enterprise](#github-enterprise) installation. |
| requestTimeout | 30s | Time allowed for each request to GitHub, including sign-in, token renewal and revocation. |
| migrations | migrations | Folder containing migrations, or a list of folders and their namespaces. |
| packageFile | package.json | File containing the version of the deployed application. |

To allow up to a minute for each GitHub request, add `"requestTimeout": "1m"` alongside `clientId`. Use a duration from `1s` to `5m` that amounts to a whole number of milliseconds, such as `1.5s` or `30s`. The limit covers connecting to GitHub, sending the request and receiving the full response. The [top-level timeout in Filby UI](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#request-timeout) applies only to requests to Filby servers.

If the connection fails or GitHub returns an HTTP 5xx response, the driver retries a REST `GET` request once with the full time limit. This retry excludes writes, GraphQL queries and requests that time out.

Specify the migration folders and package file relative to the repository root. These paths cannot contain `#` or `?`. For a single folder in the `default` namespace, set `migrations` to its path. For several folders or a different namespace, replace the options under `@filby/github-driver` with an object like the one below. Each folder must have a distinct namespace matching the one your service uses. Omitting `namespace` selects `default`, and folders must not overlap.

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

The driver uses these paths to [classify changes](#how-the-driver-classifies-changes). Increase the `version` in the package file when you change application code so Filby UI can tell when that code has been deployed.

## Working with GitHub

In Filby UI, open *Releases* and choose *Sign in to GitHub*. Copy the code from the banner at the top of the page. Follow the link beside it and enter the code on GitHub. Check the name of the app and authorise it, then return to Filby UI.

<p align="center">
  <img src="../docs/images/github-sign-in.jpg" alt="Development Releases page with a GitHub sign-in banner showing a one-time code, a copy button and a link to github.com/login/device."><br>
  <em>The Development Releases page showing the code and link used to sign in to GitHub.</em>
</p>

To promote changes from Staging to Production, open *Releases* under Production. Choose *Propose* beside the most recent change you want to include. The release includes that change and every earlier change still available to Production. Check the list and confirm the proposal to open a pull request on GitHub.

<p align="center">
  <img src="../docs/images/github-releases.jpg" alt="Production Releases page with Propose buttons beside Shorten the webhook timeout and Add examples to the OpenAPI document. Seasons by year is already deployed."><br>
  <em>Two changes are available to Production from Staging. Proposing the timeout change includes both. Proposing the OpenAPI examples leaves the timeout change on Staging.</em>
</p>

| Action in Filby UI | What happens on GitHub |
| --- | --- |
| Propose a draft | Marks the pull request as ready for review. |
| Approve a draft | Submits an approving review. Once GitHub marks the draft as approved, Filby UI accepts no further approvals. |
| Merge a draft | Squashes the pull request into the first branch, recording the author, approvers and pull request in the commit message. |
| Withdraw a draft | Returns the pull request to draft status and dismisses its approvals. The pull request stays open. |
| Propose a release | Creates a temporary branch at the selected commit and opens a pull request into the target branch. |
| Approve a release | Submits an approving review. Several users can approve a release, once each. |
| Merge a release | Creates a merge commit on the target branch. |
| Withdraw a release | Closes the pull request without merging it. |

Only one release can be open for each target branch. If two people propose a release at the same time and GitHub opens both pull requests, the driver keeps the one with the lower number. It closes the other and gives the second proposer a link to the open release.

When you merge or withdraw a release in Filby UI, the driver tries to delete its temporary branch. If GitHub refuses, the merge or withdrawal still stands. The driver logs a warning with the branch name. Once you have confirmed that the pull request is closed, you can delete the temporary branch on GitHub.

### Changes made directly on GitHub

Filby UI picks up changes made on GitHub the next time it refreshes. In this example, open pull requests targeting `main` appear on the Development Releases page as drafts with their current review status. Each commit pushed directly to `main` appears as a change. A pull request merged into `main` with a squash or merge commit appears as one change, even if the pull request contained several commits. A pull request targeting `staging` or `production` appears as a release once it is ready for review.

The driver uses the original pull request to identify the author and approver when the commit message omits them. For a direct push with no pull request or attribution in the message, Filby UI shows the commit author and no approver.

Merging updates the branch. Your deployment process updates the running service and Filby Framework applies its migrations. A change can therefore be available to Staging before Development has deployed it.

### How the driver classifies changes

The driver assigns each draft and change one or more [change types](https://github.com/acuminous/filby/blob/main/driver-interface/REFERENCE.md#change-types). Filby UI uses these to decide what to check on the running service.

| Type | What changed | What Filby UI checks |
| --- | --- | --- |
| Migrations | A new migration file was added directly to a configured migrations folder. | Whether the server has applied each new migration, by namespace and level. |
| Code | A file outside the migrations folders changed, including a script or documentation. | Whether the running service has reached the package version at that commit. |
| Other | An existing migration was edited, renamed or removed. This type also covers changes with no new migrations or code. | No separate check. A change with only this type stays Merged. |

Migration file names must start with a number and end in `.yaml`, `.yml`, `.json` or `.sql`. If GitHub reports a rename, the driver treats it as an edit even when the new name has a different migration level. Moving a migration into or out of the configured folders also counts as *Code*.

Supporting files in a migrations folder count as *Other* only when the change adds no new migration. For example, adding a migration and its CSV file together counts as *Migrations*. Changing the CSV alone counts as *Other*. If you keep the package file in a migrations folder, it counts as *Other* only when changed on its own. An empty commit also counts as *Other*.

## Operational considerations

### GitHub Enterprise

Add `host` to the [driver options](#driver-options) in `filby-ui.json`. For GitHub Enterprise Server, use the host name of your installation, including the port if required. For GitHub Enterprise Cloud with data residency, use the `ghe.com` host name alone, such as `octocorp.ghe.com`. Omit `https://` and any path. If you leave out `host`, the driver uses GitHub.com.

```json
{
  "drivers": {
    "@filby/github-driver": {
      "repository": "example/reference-data",
      "clientId": "Iv23xxxxxxxxxxxxxxxx",
      "host": "github.example.com"
    }
  }
}
```

Register the GitHub App on the same host as your repository and enable [Device Flow](#authenticating-with-github). The driver uses `host` to build the sign-in, REST and GraphQL URLs and links to commits, files, pull requests and user profiles.

We expect the driver to work with both editions. Automated tests check the URLs it generates. We have no GitHub Enterprise installation to test against, so neither edition is officially supported. We welcome pull requests from anyone who can test their changes on GitHub Enterprise.

### Sessions and sign-out

The driver renews your GitHub access token as needed. By default, an access token lasts eight hours and a refresh token lasts six months. If the refresh token expires or GitHub rejects it as invalid, you’ll need to sign in again. Other renewal failures, including [timeouts](#driver-options), leave you signed in. The driver tries again the next time it needs your access token.

Filby UI keeps sessions in memory by default. If it restarts or your next request reaches another instance, you’ll be asked to sign in again. To avoid this, configure a [shared session store](https://github.com/acuminous/filby/blob/main/ui/README.md#sessions).

#### Revoking tokens on GitHub

Choosing *Sign out* ends only your current Filby UI session. By default, both tokens remain valid on GitHub until they expire or you [revoke the app’s authorisation](https://docs.github.com/en/apps/using-github-apps/reviewing-and-revoking-authorization-of-github-apps). GitHub’s [revocation endpoint for exposed credentials](https://docs.github.com/en/rest/credentials/revoke) can trigger a security warning, so the driver uses the app’s client secret for revocation.

To enable revocation, open *Credentials* in the GitHub App’s settings and choose *Generate a new client secret*. Set `FILBY_GITHUB_CLIENT_SECRET` to that secret on each Filby UI instance. All GitHub Drivers on the same instance share this setting.

With the secret set, the driver asks GitHub to revoke the session’s access token when you sign out or your session ends through [inactivity](https://github.com/acuminous/filby/blob/main/ui/REFERENCE.md#idle-timeout). If the access token has expired, the driver renews it first. GitHub revokes the associated refresh token as part of the same request. The driver also requests revocation if GitHub issues an access token but the driver cannot complete sign-in.

Your Filby UI session ends even if GitHub is unreachable or rejects the secret. If the revocation request times out, the driver cannot tell whether GitHub revoked the tokens. They may remain valid until they expire.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Sign-in fails | Check that Device Flow is enabled and the Client ID matches the installed app. Request a new code if the original expired or sign-in failed after you authorised the app. |
| No repository data appears | Check the repository name, the app's installation and your GitHub account's access to the repository. |
| A migration is missing | Check the folder, namespace and filename against the [driver options](#driver-options). |
| You cannot approve | You need write access and another user must have opened the pull request. Check whether you have already approved it or GitHub has already marked the draft as approved. |
| You cannot merge | Check GitHub's review decision, required checks and conflicts. Check that the repository and branch rules [allow squash merging for drafts and merge commits for releases](#branches-and-merge-methods). |
| GitHub reports a rate limit | Wait until GitHub allows requests again, then refresh the page. |
| A request to GitHub times out | Refresh the page to check whether GitHub completed the action before you try again. If requests regularly time out, increase requestTimeout in the [driver options](#driver-options). |

### Releases merged without a merge commit

If someone squashes or rebases a release on GitHub, Filby UI warns that the release was merged without a merge commit. The files may already be on the target branch even though Filby still lists the changes as available. Check the original pull request to identify the last change it included.

1. In Filby UI, propose a release up to that same change. Leave any newer changes for a separate release.
2. Check the commits and file differences on GitHub. If the target branch already contains all the changes, the file comparison may be empty. Investigate any unexpected differences or conflicts before proceeding.
3. Ask a colleague to approve the release, then merge it in Filby UI and refresh the page.

The merge commit links the original changes to the target branch and clears the warning. Check the [branch rules](#branches-and-merge-methods) to prevent a recurrence.

## Licence

[ISC](LICENSE.txt)
