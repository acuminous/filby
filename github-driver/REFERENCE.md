# Filby GitHub driver reference

[Back to the guide](https://github.com/acuminous/filby/blob/main/github-driver/README.md)

## Contents

- [What the driver reads](#what-the-driver-reads)
  - [Changes](#changes)
  - [Commit attribution](#commit-attribution)
  - [Drafts](#drafts)
  - [Releases](#releases)
  - [Package versions](#package-versions)
  - [Where a migration came from](#where-a-migration-came-from)
- [What the driver does on GitHub](#what-the-driver-does-on-github)
  - [Who may act](#who-may-act)
  - [When GitHub refuses](#when-github-refuses)
- [Requests to GitHub](#requests-to-github)

## What the driver reads

### Changes

A change is one commit on the first-parent line of the first server's branch. That line is the branch's own history: each commit that was merged or pushed to it, without the commits inside a merged pull request. A pull request that was squashed is one change, and so is one that was merged with a merge commit. A commit pushed straight to the branch is a change of its own.

| Part of a change | Where it comes from |
|------------------|---------------------|
| Title | The first line of the commit message |
| Comment | The rest of the message, without the trailers described below |
| Migrations | Each file the commit adds directly inside a migrations folder, whose name starts with a number and ends in .yaml, .yml, .json or .sql. The number is the migration's level |
| Change types | MIGRATIONS when the commit adds a migration. CODE when it adds, changes or removes any file outside the migrations folders |
| Link | The pull request the change came from, or the commit when there was none |
| Since | The date of the commit. On a later server, the date of the merge commit of the release that carried it |

Other files inside a migrations folder, such as CSV data or a corrected migration, count as neither a migration nor code.

A later server has every change that its branch shares with the first server's branch. The changes its upstream has and it lacks are the ones Filby UI offers as available. While a later server's branch does not exist, the server has nothing and is offered everything.

### Commit attribution

The driver looks for the author and the approver of a change in three places, and uses the first that answers.

1. Trailers at the end of the commit message.
2. The pull request that the commit merged. The author is whoever opened it, and the approver is the first user whose approving review still stood when it merged.
3. The commit. Its author is the author of the change, and the change has no approver.

The trailers are `Authored-by`, `Approved-by` and `Draft`. Squashing a pull request on GitHub makes whoever pressed the button the author of the commit, so a team that wants the original author and the approver kept in the history writes them in the message of the squashed commit.

See the [example commit message](https://github.com/acuminous/filby/blob/main/github-driver/README.md#authors-and-approvers).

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

The name of a release is the number of its pull request, such as `#12`. A release carries the changes that its pull request would bring to the server's branch, up to the commit the pull request was opened from. A merged release lists its changes when it was merged with a merge commit, as [Setting up the repository](https://github.com/acuminous/filby/blob/main/github-driver/README.md#setting-up-the-repository) describes, and none otherwise.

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
| Merge a draft | Squashes the pull request into the first server's branch. The commit's title is the pull request's title. Its message is the pull request's description, followed by the Authored-by, Approved-by and Draft trailers that [Authors and approvers](#commit-attribution) describes, with one Approved-by for each approving review that stands |
| Withdraw a draft | Converts the pull request back to a draft and dismisses its approving reviews. The pull request stays open with its commits, and can be proposed again |
| Propose a release | Creates a branch at the chosen change, named filby-release-, then the server's branch, then the first 12 characters of the commit. Opens a pull request from it into the server's branch, titled "Release to" and the branch |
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

The driver caches commits separately for each signed-in user. It rechecks mutable data such as branch tips and open pull requests with conditional requests. A refresh can therefore pick up changes made directly on GitHub without downloading the full history again.
