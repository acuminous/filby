# Recordings

The driver's tests replay what GitHub answered when the driver was run against a real repository. This folder holds those answers, and this page describes the repository they came from, how to put it back into a known state, and how to record again.

## Contents

- [What is recorded](#what-is-recorded)
- [The recordings repository](#the-recordings-repository)
  - [The repository and its branches](#the-repository-and-its-branches)
  - [The GitHub App and the two users](#the-github-app-and-the-two-users)
  - [The addresses on commits](#the-addresses-on-commits)
  - [The first changes](#the-first-changes)
  - [The ruleset](#the-ruleset)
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

Some cases need an open pull request against a branch with no commits. GitHub requires the two branches to share a commit, so these cases use the stand-in. The stand-in also handles tests that leave a device sign-in pending or share a session between two driver instances.

The cases in `awaitsTheNextRecording` in [test/split.ts](../split.ts) use the stand-in until someone records them. They cover repeat approvals, pagination of releases and available changes, and edits to existing migrations. The recorder skips these cases while they remain on that list, even with `--again`.

## The recordings repository

### The repository and its branches

1. Create a private repository. It becomes public in [The first changes](#the-first-changes), once the addresses on its commits have been checked.
2. In its settings, allow merge commits, squash merging and rebase merging. One recording rebases a release.
3. Create the branch `development` and make it the default. Give it a `migrations` folder with at least one migration, such as `migrations/0001.first.yaml`, and a `package.json` with a `version`.
4. Create the branch `staging` from `development`.

### The GitHub App and the two users

Follow the [GitHub tutorial](../../../tutorials/04-manage-releases-with-github.md#4-register-and-install-a-github-app) to register a GitHub App and install it on the recordings repository. Give two GitHub accounts write access to the repository as collaborators. The recordings need two, because nobody can approve their own pull request.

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

Save the answer as a JSON file outside the repository, readable only by you, and add an `obtained` field with the time in seconds since 1970, which `date +%s` prints. The file then has `access_token`, `refresh_token`, `expires_in` and `obtained`. A token lasts eight hours. The scripts renew one that has expired or is about to, and write the new pair back to the same file before using it. The recorder renews a token that has less than two hours left, so that it lasts the whole run. Renewing needs the client id in `FILBY_GITHUB_CLIENT_ID`. Never run two commands that use the same token file at the same time, because renewing a token revokes the one before it.

### The addresses on commits

GitHub writes an email address on every commit it makes for an account: each merge, each squash and each commit made through its API. It writes the account's primary address unless the account keeps its addresses private, and then it writes a noreply address such as `1001+user-1@users.noreply.github.com`. Anyone can read the addresses on the commits of a public repository, and an address cannot be taken off a commit afterwards. Deleting the repository is the only way to remove it.

Before either account writes to the repository, sign in to GitHub as each account in turn and turn on both of these under Settings, Emails.

| Setting | What it does |
|---------|--------------|
| Keep my email addresses private | GitHub writes the account's noreply address on the commits it makes for the account |
| Block command line pushes that expose my email | GitHub rejects a push with a commit that carries the account's own address |

The scripts cannot read these settings, so they read the commits instead. Before `npm run seed`, `npm run reset` or `npm run record` changes anything, it looks at the commits that GitHub made for each of the two accounts, on `development`, on `staging` and in the 30 pull requests that changed most recently. It stops without changing anything when one of them carries an address that is not a GitHub noreply address, or when an account has no such commit, because then nothing shows which address its next commit would carry. A commit whose author a script supplied does not count, because it says nothing about the account's setting.

The check shows what the setting was when those commits were made. An account that turns the setting off afterwards is found on the next run, after its address is on a commit.

### The first changes

`npm run seed` gives the two branches the history that `ruled.json` reads, through pull requests that one user opens and the other approves.

```bash
export FILBY_GITHUB_CLIENT_ID=Iv23xxxxxxxxxxxxxxxx
export FILBY_GITHUB_USER_ONE=~/tokens/user-one.json
export FILBY_GITHUB_USER_TWO=~/tokens/user-two.json
npm run seed -- example/recordings
```

| Added | How it reaches the branch |
|-------|---------------------------|
| Parks | A pull request with one migration, squashed into `development` with a message that names its author and approver in `Authored-by` and `Approved-by` lines |
| Raise the version | A pull request by the second user that changes `package.json`, squashed into `development` with the message GitHub writes for one commit |
| Release to staging | A pull request that takes those two changes to `staging` with a merge commit |
| Lodges | A pull request with commits by both users and two migrations, squashed into `development` with the message GitHub writes for several commits |

The seed adds only what is missing, so it can be run again after it stopped part of the way.

Run it for the first time while the repository is private. In a private repository the seed goes ahead when an account has no commit yet, makes the first ones, and then reads them back. When it reports that every commit carries a noreply address, make the repository public. When it reports otherwise, the repository holds the address. Correct the account's settings and start again with a new repository.

GitHub shows the rules of a branch to a user without administrator rights only for a public repository or on a paid plan, and the driver reads them, so the recordings need the repository to be public.

After recording, `npm run seed -- example/recordings --drafts` also opens two draft pull requests into `development`, "Winter breaks" by the first user and "Pet fees" by the second, each with one new migration. They give someone trying Filby UI against the repository a draft to propose, approve and merge. It leaves alone a draft that is already open.

### The ruleset

Create the ruleset once the repository is public. Create a branch ruleset named `reviews`, set it to Active, and target the branches `development` and `staging` by name. Add the rule "Require a pull request before merging" with these settings, and no other rule.

| Setting | Value |
|---------|-------|
| Required approvals | 1 |
| Require approval of the most recent reviewable push | On |
| Allowed merge methods | Merge and Squash |

Squash is allowed on `staging` so that the recording can merge a release without a merge commit, which is what the driver reports as unlinked.

## Resetting the repository

`npm run reset` puts the repository into its known state: the branches `development` and `staging` as they are, with no other branch and no open pull request. The ruleset allows no direct push to those two branches, so the script leaves their history alone. Each recording of `ruled.json` adds one change to `development` and two commits to `staging`. It finds the first changes by their titles and expects nothing about how many changes came after them.

```bash
export FILBY_GITHUB_USER_ONE=~/tokens/user-one.json
export FILBY_GITHUB_USER_TWO=~/tokens/user-two.json
npm run reset -- example/recordings
```

The script works only on the repository named on the command line, and stops without changing anything when that repository has no `development` or `staging` branch. It first prints the rule it found on each branch, each pull request it would close and each branch it would delete. It does them only when run again with `--proceed`. The pull requests it closes include the two drafts that `npm run seed -- example/recordings --drafts` opens.

```bash
npm run reset -- example/recordings --proceed
```

The script acts as the first user. It needs the second user's token file only to learn which account to [check the addresses](#the-addresses-on-commits) of.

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
| --again | Record all cases selected for recording. Omit this option to resume a run by recording only the cases still missing. |
| A number | Record only the specified case. You can give several numbers. |
| --ruled | Record only ruled.json. |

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
