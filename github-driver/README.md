# Filby GitHub driver

Run the Releases pages of Filby UI from a GitHub repository. Filby UI gives each server a Releases page, which lists the changes on their way to the server and the ones it already has. The page reads them through a driver, and acts through it. This driver works with the branches and pull requests of one repository, as the user who is signed in.

Each server has a branch. A change is a commit on the branch of the first server, and a pull request into that branch is a draft of one. A change reaches a later server when a pull request merges it into that server's branch, and Filby calls that pull request a release. The driver reports who authored and approved each change, and who proposed, approved and merged each release.

A user proposes, approves, merges and withdraws from the Releases page, and the driver does each on GitHub as that user, with their own token. GitHub decides who may approve and merge, through the repository's permissions and the rules of each branch. Work done on GitHub directly appears the next time the page reads.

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
- [What the driver does on GitHub](#what-the-driver-does-on-github)
  - [Who may act](#who-may-act)
  - [When GitHub refuses](#when-github-refuses)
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

| Repository permission | Access | The driver uses it to |
|-----------------------|--------|-----------------------|
| Contents | Read and write | Read branches, commits, the migrations folders and the package file. Merge a pull request. Create the branch of a release, and delete it afterwards |
| Pull requests | Read and write | Read pull requests, their files, their reviews and when each was marked ready for review. Mark a pull request ready or convert it to a draft, review it, open one for a release and close it |
| Metadata | Read-only | Read the repository, and the rules of a branch. GitHub selects it for every app |

A user's token can do no more than the app is permitted and no more than the user is permitted, whichever is less. Give each user of Filby UI access to the repository on GitHub in the usual way. A user with read access sees the Releases pages. A user with write access can also propose, approve, merge and withdraw.

## Setting up the repository

Give each server a branch of its own. The first server's branch is where changes enter, by a pull request or by a push. Create each later server's branch from the branch of the server before it, so that the two share their history.

A release is a pull request into a later server's branch. The driver opens one when a user proposes a release, as [What the driver does on GitHub](#what-the-driver-does-on-github) describes. A pull request opened on GitHub is a release too. Open it from a branch created at the newest change to release, with no further commits. For a server after the second, it can also come from the branch of the server before it.

A release must be merged with a merge commit, which needs "Allow merge commits" in the repository's settings. A merge commit joins the history of the two branches, and that is how the driver tells which changes a server has. The driver always merges a release this way. The Squash and Rebase buttons on GitHub's own page do not: they leave the server's branch with the content of the changes and none of their commits. [Releases merged without a merge commit](#releases-merged-without-a-merge-commit) describes what the Releases page shows then, and how to put it right.

To keep those buttons off a release, protect each later server's branch with a ruleset whose "Require a pull request before merging" rule allows only the merge method Merge. In the ruleset's JSON that is `"allowed_merge_methods": ["merge"]`. The same rule can require approvals, and can require the most recent push to be approved by someone else.

Pull requests into the first server's branch can be merged in any way. A squashed pull request and one merged with a merge commit are each one change. The driver squashes a draft when a user merges it from Filby UI, so a ruleset on the first server's branch must allow Squash, and the repository's settings must allow squash merging.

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

Each server's `source` gives its `branch`, and nothing else beside the name of the driver. The servers that name the driver form one pipeline on the one repository, so exactly one of them has no `upstream`. That server is the first, and its branch is where changes enter.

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
| Proposed | Is ready for review and GitHub does not report it as approved. The proposer is the user who marked it ready, or its author when it was opened ready |
| Approved | Is ready for review and GitHub reports it as approved. The approver is the first user whose approving review stands |

GitHub reports a pull request as approved when it has the approving reviews that the rules of its branch require, and no reviewer is asking for changes. On a branch with no such rule, one approving review from a user with write access is enough. GitHub accepts an approving review that its rules do not count, such as one from the last user to push where the branch requires someone else to approve the most recent push. The draft then stays proposed. An approving review stands until the same user requests changes or the review is dismissed.

### Releases

A release is a pull request into the branch of a server that has an upstream. A draft pull request is left out until it is ready for review.

| State of the release | The pull request on GitHub |
|----------------------|----------------------------|
| Proposed | Is open and GitHub does not report it as approved |
| Approved | Is open and GitHub reports it as approved, in the same way as for a [draft](#drafts). The release lists every approving review that stands |
| Merged | Was merged. The merger is the user who merged it |
| Withdrawn | Was closed without merging |

The name of a release is the number of its pull request, such as `#12`. A release carries the changes that its pull request would bring to the server's branch, up to the commit the pull request was opened from. A merged release lists its changes when it was merged with a merge commit, as [Setting up the repository](#setting-up-the-repository) describes, and none otherwise.

Each change on a later server names who proposed, approved and merged the release that carried it. They come from the pull request that the merge commit belongs to. A branch that was merged with no pull request names the author of the merge commit as both proposer and merger, with no approvals.

#### Releases merged without a merge commit

A release that was squashed or rebased on GitHub is merged, and the server's branch does not contain the commit its pull request was opened from. The driver marks such a release as unlinked. Filby UI then shows "Release #12 was merged without a merge commit" at the top of that server's table, with the number of the pull request, and an amber marker on the server in the menu. The server is shown as not having received the changes of that release, and they are still offered as available.

To put it right from Filby UI, release the same changes again.

1. On the server's Releases page, propose a release up to the newest available change. It can be the same change the squashed release ended at, or a later one that arrived since.
2. Have another user approve it.
3. Merge it.

GitHub opens the pull request although the server's branch already has the content of the changes, so the pull request has commits and no file differences for the changes that were squashed. The merge does not conflict, because both branches hold the same content. Its merge commit joins the two branches, so the changes are then on the server and the earlier release is no longer unlinked. Filby UI looks only at the newest merged release, so the message goes when this release is merged.

The driver deletes the branch it created for a release when it merges or withdraws that release. When a release is merged on GitHub its branch stays. The driver uses it again for a later release up to the same change, and deletes it when that release is merged. After a later release up to a different change, delete the earlier branch on GitHub.

The driver works this out from the server's branch each time it reads, so it is right as soon as the branch changes. A release that the driver merged is never unlinked.

### Package versions

The package version of a change is the `version` in the package file at the commit of the change. Filby UI compares it with the version a server reports, to tell whether the code in a change has been deployed. A change whose package file is missing, is not JSON or has no version shows an error in place of its version.

### Where a migration came from

For a migration that a server has, the driver finds the change that added the file and reports its author and approver, with the release that carried it to the server. It looks for the file in the migrations folder as the server's branch has it, by the migration's level. GitHub lists at most 1,000 files of a folder, so the origin of a migration cannot be found in a folder that holds more.

## What the driver does on GitHub

Each action a user takes on a Releases page is one change to a pull request, made with that user's token. GitHub records it as theirs.

| Action in Filby UI | What the driver does |
|--------------------|----------------------|
| Propose a draft | Marks the pull request ready for review |
| Approve a draft | Submits an approving review of the pull request's newest commit |
| Merge a draft | Squashes the pull request into the first server's branch. The commit's title is the pull request's title. Its message is the pull request's description, followed by the `Authored-by`, `Approved-by` and `Draft` trailers that [Authors and approvers](#authors-and-approvers) describes, with one `Approved-by` for each approving review that stands |
| Withdraw a draft | Converts the pull request back to a draft and dismisses its approving reviews. The pull request stays open with its commits, and can be proposed again |
| Propose a release | Creates a branch at the chosen change, named `filby-release-`, then the server's branch, then the first 12 characters of the commit. Opens a pull request from it into the server's branch, titled "Release to" and the branch |
| Approve a release | Submits an approving review of the pull request |
| Merge a release | Merges the pull request with a merge commit, never by squashing or rebasing, then deletes the branch the driver created for it |
| Withdraw a release | Closes the pull request, and deletes its branch when the driver created it. A branch that someone else opened a release from is left alone |

A release carries the chosen change and every available change before it, because its branch starts at the chosen change's commit. A server has one open release at a time, so proposing another is refused while a pull request into its branch is open and ready for review.

### Who may act

A user who can write to the repository is offered every action, and a user who can only read is offered none. GitHub's rules then decide each approval and each merge. Each draft and each release carries two hints for the signed-in user, which Filby UI uses to decide which buttons to show and what to mark as waiting.

| Hint | Yes when |
|------|----------|
| May approve | The pull request is ready for review, the user can write to the repository, did not open it and has not already approved it. A draft must also not be approved yet, and the user must not be the author of its newest commit where a rule on the branch requires the most recent push to be approved by someone else. A release that is already approved can be given a further approval |
| May merge | GitHub reports the pull request as approved, the user can write to the repository, and the rules of the branch allow the way the driver merges: Squash for a draft, Merge for a release |

GitHub shows a branch's rules only for a public repository or on a paid plan. Where it does not, the driver assumes there are none. A hint can be wrong, and GitHub decides when the user acts. The driver does not ask GitHub in advance whether a pull request can be merged. It attempts the merge and reports the answer.

### When GitHub refuses

When GitHub refuses an action, nothing changes, and Filby UI shows the reason in GitHub's own words with a link to the pull request.

| What happened | What the user is told |
|---------------|-----------------------|
| The user tried to approve a pull request they opened | Not permitted. GitHub says "Can not approve your own pull request" |
| The user cannot write to the repository | Not permitted |
| The draft or release has not been approved, the release was already merged or withdrawn, or this user has already approved it | Wrong state. The driver refuses these without asking GitHub |
| The rules of the branch do not allow the merge, for example because a required review is missing or the merge method is not allowed | Wrong state, with the rule that GitHub names |
| The pull request conflicts with its branch | Wrong state. Resolve the conflict on GitHub, then merge again |
| The pull request gained a commit while the user was looking at it | Wrong state. The page shows the new commit when it next reads |
| Merge commits are turned off for the repository | An error that says to allow merge commits, since a release cannot be merged any other way |

## Requests to GitHub

GitHub allows each signed-in user 5,000 requests an hour. Filby UI reads each server's branch about once a minute, and the driver is written so that this costs almost nothing once a page has been read.

- A commit never changes, so the driver reads each one once for each signed-in user and keeps it while that user stays signed in.
- For what can change, such as the newest commits on a branch and the open pull requests, the driver asks GitHub whether its copy is still current. GitHub answers "not modified" when it is, and does not count that request against the limit.
- Nothing one user has read is given to another. Each user's requests are made with their own token.

The driver reads no further back along a branch than the page it is asked for. GitHub lists 100 commits or 100 pull requests for one request, so the newest page of a server's changes, drafts or releases takes one such request, and each 100 further back takes one more. For a later server the driver also asks GitHub once where the server's branch meets the first server's branch.

Each change, draft or release on a page then takes a few requests of its own, for its files, its pull request and its reviews. A release lists every change it carries, so a release of many changes takes more.

Whether GitHub reports a pull request as approved comes from its GraphQL API, which has no "not modified" answer. Reading a server's open pull requests this way is one request for up to 100 of them, and counts as one against a separate limit of 5,000 points an hour. Each action a user takes is one or two requests more.

When GitHub limits requests or fails, Filby UI shows the error and tries again as its own README describes.

## What the driver does not do

- It does not merge as it approves. Approving and merging are separate steps, as they are on GitHub.
- It does not create a draft. A draft is a pull request that someone opens on GitHub.
- It does not close or delete a draft. Withdrawing one returns it to a draft pull request.
- It does not resolve conflicts or update a pull request's branch.
- It does not show anything to a visitor who has not signed in.
- It does not sign users in by redirect, so there is no callback URL to register.
- It does not read more than one repository, or more than one pipeline.
- It does not work with GitHub Enterprise Server.
- It does not revoke a user's token on GitHub when they sign out. It forgets the token. A user can revoke the app's authorisation in their GitHub settings.

## License

ISC. See [LICENSE.txt](https://github.com/acuminous/filby/blob/main/github-driver/LICENSE.txt).
