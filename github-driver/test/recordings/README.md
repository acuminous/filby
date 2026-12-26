# Recordings

The driver's tests replay what GitHub answered when the driver was run against a real repository. This folder holds those answers, and this page describes the repository they came from, how to put it back into a known state, and how to record again.

## Contents

- [What is recorded](#what-is-recorded)
- [The recordings repository](#the-recordings-repository)
  - [The repository and its branches](#the-repository-and-its-branches)
  - [The ruleset](#the-ruleset)
  - [The GitHub App and the two users](#the-github-app-and-the-two-users)
- [Resetting the repository](#resetting-the-repository)
- [Recording](#recording)
- [What a recording holds](#what-a-recording-holds)

## What is recorded

| File | Holds |
|------|-------|
| `cases/NN.json` | One compliance case of `@filby/driver-interface`, by its position in the list of cases. Each was recorded on two branches made for it, with no rules |
| `cases/81.json` to `cases/83.json` | A release that was squashed or rebased on GitHub and then recovered by a release the driver merged: squashed and recovered with the same changes, squashed and recovered with a new change as well, and rebased. They are the driver's own, from `test/recovery.ts` |
| `ruled.json` | Two users working on the `development` and `staging` branches, which a ruleset protects |

`test/compliance.recorded.test.ts` replays each case, and `test/recorded.test.ts` replays `ruled.json`. `test/split.ts` lists the cases that run against a hand-written stand-in for GitHub and not from a recording, with the reason for each group. `test/compliance.test.ts` checks that every case is in exactly one of the lists.

A case cannot be recorded when it needs a server that has no changes at all while a pull request is open against it. A branch on GitHub always has a commit, and a pull request needs a branch that shares history with it. The case that starts a device sign-in and waits is not recorded either, because a recording never holds a sign-in.

## The recordings repository

### The repository and its branches

1. Create a public repository. GitHub shows the rules of a branch to a user without administrator rights only for a public repository or on a paid plan.
2. In its settings, allow merge commits and squash merging.
3. Create the branch `development` and make it the default. Give it a `migrations` folder with at least one migration, such as `migrations/0001.first.yaml`, and a `package.json` with a `version`.
4. Create the branch `staging` from `development`.

The steps of `test/ruled.ts` that read the oldest changes name commits and pull requests of the present repository by their ids. In a repository made afresh, change what those two steps expect.

### The ruleset

Create a branch ruleset named `reviews`, set it to Active, and target the branches `development` and `staging` by name. Add the rule "Require a pull request before merging" with these settings, and no other rule.

| Setting | Value |
|---------|-------|
| Required approvals | 1 |
| Require approval of the most recent reviewable push | On |
| Allowed merge methods | Merge and Squash |

Squash is allowed on `staging` so that the recording can merge a release without a merge commit, which is what the driver reports as unlinked.

### The GitHub App and the two users

Register a GitHub App and install it on the repository, as the [driver's README](https://github.com/acuminous/filby/tree/main/github-driver#registering-a-github-app) describes. Give two GitHub accounts write access to the repository as collaborators. The recordings need two, because nobody can approve their own pull request.

Each account needs a token file. Start a device sign-in with the app's client id, then open `https://github.com/login/device` as that account and enter the `user_code` from the answer.

```bash
curl -s -X POST -H 'Accept: application/json' -d 'client_id=Iv23xxxxxxxxxxxxxxxx' https://github.com/login/device/code
```

Then ask for the token with the `device_code` from the same answer.

```bash
curl -s -X POST -H 'Accept: application/json' \
  -d 'client_id=Iv23xxxxxxxxxxxxxxxx' \
  -d 'device_code=<device_code>' \
  -d 'grant_type=urn:ietf:params:oauth:grant-type:device_code' \
  https://github.com/login/oauth/access_token
```

Save the answer as a JSON file outside the repository, readable only by you, and add an `obtained` field with the time in seconds since 1970, which `date +%s` prints. The file then has `access_token`, `refresh_token`, `expires_in` and `obtained`. A token lasts eight hours. The scripts renew one that has expired or is about to, and write the new pair back to the same file before using it. Renewing needs the client id in `FILBY_GITHUB_CLIENT_ID`. Never run two commands that use the same token file at the same time, because renewing a token revokes the one before it.

## Resetting the repository

`npm run reset` puts the repository into its known state: the branches `development` and `staging` as they are, with no other branch and no open pull request. The ruleset allows no direct push to those two branches, so the script leaves their history alone. Each recording of `ruled.json` adds one change to `development` and two commits to `staging`, and expects nothing about how many there were before.

```bash
FILBY_GITHUB_USER_ONE=~/tokens/user-one.json npm run reset -- example/recordings
```

The script works only on the repository named on the command line, and stops without changing anything when that repository has no `development` or `staging` branch. It first prints the rule it found on each branch, each pull request it would close and each branch it would delete. It does them only when run again with `--proceed`.

```bash
FILBY_GITHUB_USER_ONE=~/tokens/user-one.json npm run reset -- example/recordings --proceed
```

## Recording

Reset the repository first. Then record the cases, and the ruled branches, with the token files of the two users.

```bash
export FILBY_GITHUB_CLIENT_ID=Iv23xxxxxxxxxxxxxxxx
export FILBY_GITHUB_USER_ONE=~/tokens/user-one.json
export FILBY_GITHUB_USER_TWO=~/tokens/user-two.json
npm run record -- example/recordings --again
npm run record -- example/recordings --ruled
```

| Argument | Meaning |
|----------|---------|
| `--again` | Record every case. Without it, only the cases that have no recording are recorded, so a run that stopped part of the way can be continued |
| A number | Record that case and no other. Several numbers can be given |
| `--ruled` | Record `ruled.json` and no case |

Each case is recorded on branches named `rec-`, then an identifier of the run, then the number of the case, which the recorder creates and deletes. A case takes up to a minute, because the recorder pauses after each write to stay within GitHub's limits on creating content. When a case fails, its recording is left as it was and the command goes on to the next.

Run `npm test` afterwards. The replayed tests fail when the driver asks for anything a recording does not hold, or writes anything other than what was written when it was recorded.

## What a recording holds

A recording is the list of requests the driver made, in the order of its writes, each with what was sent and what GitHub answered. The recorder removes everything that identifies the repository or a person before it writes the file.

| In the answers | In the recording |
|----------------|------------------|
| The repository | `example/recordings` |
| The two users, and anyone else who appears | `user-1`, `user-2` and so on, with ids from 1001 |
| Email addresses, other than GitHub's no-reply addresses | `someone@example.com` |
| The identifiers of reviews, and of pull requests in GitHub's GraphQL API | Small numbers, and `PR_` with the number of the pull request |
| The identifier of the run in branch names | Removed |
| Every field the driver does not read | Removed |

A recording never holds a token, because signing in is answered by the recorder and not by GitHub. The recorder refuses to write a file in which a token, the client id, the name of the repository or the login or id of either user remains.
