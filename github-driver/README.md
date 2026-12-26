# Filby GitHub driver

Show the Releases pages of Filby UI what is on a GitHub repository. Filby UI gives each server a Releases page, which lists the changes on their way to the server and the ones it already has. The page reads them through a driver. This driver reads them from the branches and pull requests of one repository, as the user who is signed in.

Each server has a branch. A change is a commit on the branch of the first server, and a pull request into that branch is a draft of one. A change reaches a later server when a pull request merges it into that server's branch, and Filby calls that pull request a release. The driver reports who authored and approved each change, and who proposed, approved and merged each release.

This version reads and does not act. A team proposes, approves, merges and withdraws on GitHub, and the Releases page shows the result the next time it reads.

## Contents

- [Prerequisites](#prerequisites)
- [Installing](#installing)
- [Registering a GitHub App](#registering-a-github-app)
- [Setting up the repository](#setting-up-the-repository)
- [Configuring Filby UI](#configuring-filby-ui)
  - [Options](#options)
  - [Servers](#servers)
- [Signing in](#signing-in)
- [What the driver reads](#what-the-driver-reads)
  - [Changes](#changes)
  - [Authors and approvers](#authors-and-approvers)
  - [Drafts](#drafts)
  - [Releases](#releases)
  - [Package versions](#package-versions)
  - [Where a migration came from](#where-a-migration-came-from)
- [Requests to GitHub](#requests-to-github)
- [What the driver does not do](#what-the-driver-does-not-do)
- [License](#license)

## Prerequisites

- Node.js 22.15 or later
- [Filby UI](https://github.com/acuminous/filby/tree/main/ui#readme)
- A GitHub repository that holds the team's migrations, with a branch for each server
- A GitHub App that the team registers for the driver, as described below. Registering one needs an owner of the organisation, or the owner of the account, that the repository belongs to

## Installing

Install the driver in the project that holds the Filby UI configuration file.

```bash
npm install @filby/ui @filby/github-driver
```

`npx` can also fetch both, with nothing installed beforehand.

```bash
npx -p @filby/ui -p @filby/github-driver filby-ui --config filby-ui.json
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

| Repository permission | Access | The driver uses it to read |
|-----------------------|--------|----------------------------|
| Contents | Read and write | Branches, commits, the migrations folders and the package file |
| Pull requests | Read and write | Pull requests, their files, their reviews and when each was marked ready for review |
| Metadata | Read-only | The repository, and the rules of a branch. GitHub selects it for every app |

A user's token can do no more than the app is permitted and no more than the user is permitted, whichever is less. Give each user of Filby UI read access to the repository on GitHub in the usual way.

## Setting up the repository

Give each server a branch of its own. The first server's branch is where changes enter, by a pull request or by a push. Create each later server's branch from the branch of the server before it, so that the two share their history.

To release changes to a later server, open a pull request into its branch. For the second server, open it from a branch created at the newest change to release, with no further commits. For a server after that, open it from the branch of the server before it.

Merge each release with a merge commit, which needs "Allow merge commits" in the repository's settings. A merge commit joins the history of the two branches, and that is how the driver tells which changes a server has. When a release is squashed or rebased, the server's branch has the content of the changes and none of their commits. The Releases page then shows the server as not having received them, and goes on offering them as available.

Pull requests into the first server's branch can be merged in any way. A squashed pull request and one merged with a merge commit are each one change.

## Configuring Filby UI

Filby UI loads the driver that a server's `source` names in its configuration file, and reads the driver's options from the file's `drivers` key. This `filby-ui.json` has a pipeline of three servers on one repository. Changes enter at Development, on the `main` branch. They are released from there to Staging, and from Staging to Production.

```json
{
  "servers": [
    { "name": "Development", "url": "https://development.example.com", "source": { "driver": "@filby/github-driver", "branch": "main" } },
    { "name": "Staging", "url": "https://staging.example.com", "source": { "driver": "@filby/github-driver", "branch": "staging" }, "release": { "from": "Development" } },
    { "name": "Production", "url": "https://www.example.com", "source": { "driver": "@filby/github-driver", "branch": "production" }, "release": { "from": "Staging" } }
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
| repository | | The repository, as `owner/name`. Required |
| clientId | | The client id of the team's GitHub App. Required |
| migrations | `migrations` | The folder that holds the migrations, as a path from the root of the repository. A repository with several folders gives a list, as below |
| packageFile | `package.json` | The file whose `version` is the application's version, as a path from the root of the repository |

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

Each server's `source` gives its `branch`, and nothing else beside the name of the driver. The servers that name the driver form one pipeline on the one repository, so exactly one of them has no `release`. That server is the first, and its branch is where changes enter.

## Signing in

Nothing from the repository is shown until a user signs in. The banner of Filby UI has a Sign in to GitHub button. It shows a code and a link to `https://github.com/login/device`. The user opens the link on any device, signs in to GitHub there if they are not already, enters the code and authorises the app. Filby UI signs them in a few seconds later. The code lasts 15 minutes.

The first time a user signs in, GitHub asks them to authorise the team's app. A user who declines, or who lets the code expire, is told so and can start again.

The driver keeps each user's token in the memory of the Filby UI server and nowhere else. It is never sent to the browser and never written to a log or a file. A user is signed out when they choose Sign out, when Filby UI restarts, or when GitHub stops accepting the token, which happens if the user revokes the app's authorisation. GitHub's tokens last eight hours. The driver renews each one a minute before it expires, for as long as the user stays signed in.

A signed-in user who cannot read the repository is shown nothing from it. The same happens when the app is not installed on the repository.

## What the driver reads

### Changes

A change is one commit on the first-parent line of the first server's branch. That line is the branch's own history: each commit that was merged or pushed to it, without the commits inside a merged pull request. A pull request that was squashed is one change, and so is one that was merged with a merge commit. A commit pushed straight to the branch is a change of its own.

| Part of a change | Where it comes from |
|------------------|---------------------|
| Title | The first line of the commit message |
| Comment | The rest of the message, without the trailers described below |
| Migrations | Each file the commit adds directly inside a migrations folder, whose name starts with a number and ends in `.yaml`, `.yml`, `.json` or `.sql`. The number is the migration's level |
| Change types | `MIGRATIONS` when the commit adds a migration. `CODE` when it adds, changes or removes any file outside the migrations folders |
| Link | The pull request the change came from, or the commit when there was none |
| Since | The date of the commit. On a later server, the date of the merge commit of the release that carried it |

Other files inside a migrations folder, such as CSV data or a corrected migration, count as neither a migration nor code.

A later server has every change that its branch shares with the first server's branch. The changes its upstream has and it lacks are the ones Filby UI offers as available. While a later server's branch does not exist, the server has nothing and is offered everything.

### Authors and approvers

The driver looks for the author and the approver of a change in three places, and uses the first that answers.

1. Trailers at the end of the commit message.
2. The pull request that the commit merged. The author is whoever opened it, and the approver is the first user whose approving review still stood when it merged.
3. The commit. Its author is the author of the change, and the change has no approver.

The trailers are `Authored-by`, `Approved-by` and `Draft`. Squashing a pull request on GitHub makes whoever pressed the button the author of the commit, so a team that wants the original author and the approver kept in the history writes them in the message of the squashed commit.

```
Add the parks for 2027

Opening dates follow in a later change.

Authored-by: Derick Example <12345+derick@users.noreply.github.com>
Approved-by: Alan Example <23456+alan@users.noreply.github.com>
Draft: https://github.com/example/reference-data/pull/212
```

The address in a trailer is the user's GitHub no-reply address, which holds their numeric id and their login. The driver identifies the user by that id, so the same person is recognised wherever they appear. Any other address is used as the identifier as it stands. `Draft` is the address of the pull request, and becomes the link of the change. When it names a pull request in the same repository, the driver takes the time of the approval from that pull request's reviews.

A user is shown by the name on their GitHub profile, or by their login when the profile has no name.

### Drafts

A draft is an open pull request into the first server's branch. Its title and description are the draft's title and comment, and its migrations and change types are worked out from its files in the same way as a change's.

| State of the draft | The pull request on GitHub |
|--------------------|----------------------------|
| Draft | Is a draft pull request |
| Proposed | Is ready for review and has no approving review that stands. The proposer is the user who marked it ready, or its author when it was opened ready |
| Approved | Is ready for review and has an approving review that stands. The approver is the first user to have given one |

An approving review stands until the same user requests changes or the review is dismissed.

Each proposed draft carries a hint about whether the signed-in user may approve it. GitHub does not let the author of a pull request approve it, so the hint is no for the author. Where a rule on the branch requires the most recent push to be approved by someone else, the hint is also no for the author of the newest commit. GitHub shows a branch's rules only for a public repository or on a paid plan. Where it does not, the driver assumes there are none. A hint can be wrong, and GitHub decides when the user acts.

### Releases

A release is a pull request into the branch of a server that has an upstream. A draft pull request is left out until it is ready for review.

| State of the release | The pull request on GitHub |
|----------------------|----------------------------|
| Proposed | Is open and has no approving review that stands |
| Approved | Is open and has at least one. The release lists every approval that stands |
| Merged | Was merged. The merger is the user who merged it |
| Withdrawn | Was closed without merging |

A release carries the changes that its pull request would bring to the server's branch, up to the commit the pull request was opened from. A merged release lists its changes when it was merged with a merge commit, as [Setting up the repository](#setting-up-the-repository) describes, and none otherwise.

Each change on a later server names who proposed, approved and merged the release that carried it. They come from the pull request that the merge commit belongs to. A branch that was merged with no pull request names the author of the merge commit as both proposer and merger, with no approvals.

### Package versions

The package version of a change is the `version` in the package file at the commit of the change. Filby UI compares it with the version a server reports, to tell whether the code in a change has been deployed. A change whose package file is missing, is not JSON or has no version shows an error in place of its version.

### Where a migration came from

For a migration that a server has, the driver finds the change that added the file and reports its author and approver, with the release that carried it to the server. It looks for the file in the migrations folder as the server's branch has it, by the migration's level. GitHub lists at most 1,000 files of a folder, so the origin of a migration cannot be found in a folder that holds more.

## Requests to GitHub

GitHub allows each signed-in user 5,000 requests an hour. Filby UI reads each server's branch about once a minute, and the driver is written so that this costs almost nothing once a page has been read.

- A commit never changes, so the driver reads each one once for each signed-in user and keeps it while that user stays signed in.
- For what can change, such as the newest commits on a branch and the open pull requests, the driver asks GitHub whether its copy is still current. GitHub answers "not modified" when it is, and does not count that request against the limit.
- Nothing one user has read is given to another. Each user's requests are made with their own token.

The driver reads no further back along a branch than the page it is asked for. GitHub lists 100 commits or 100 pull requests for one request, so the newest page of a server's changes, drafts or releases takes one such request, and each 100 further back takes one more. For a later server the driver also asks GitHub once where the server's branch meets the first server's branch.

Each change, draft or release on a page then takes a few requests of its own, for its files, its pull request and its reviews. A release lists every change it carries, so a release of many changes takes more.

When GitHub limits requests or fails, Filby UI shows the error and tries again as its own README describes.

## What the driver does not do

- It does not propose, approve, merge or withdraw. Filby UI offers no buttons for them, and marks nothing as waiting for the user. Do them on GitHub.
- It does not show anything to a visitor who has not signed in.
- It does not sign users in by redirect, so there is no callback URL to register.
- It does not read more than one repository, or more than one pipeline.
- It does not work with GitHub Enterprise Server.
- It does not revoke a user's token on GitHub when they sign out. It forgets the token. A user can revoke the app's authorisation in their GitHub settings.

## License

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/github-driver/LICENSE.txt).
