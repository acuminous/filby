# Changelog

## 0.1.0

The first release of `@filby/github-driver` connects Filby UI to a GitHub repository containing a Filby service and its migrations. It supports one linear deployment pipeline with a separate branch for each environment.

- Users sign in through a GitHub App using a device code. The driver acts on their behalf, subject to their permissions, the app’s permissions and the repository’s branch rules.
- Open pull requests against the first branch appear as drafts in Filby UI. Proposing a draft marks it ready for review. Withdrawing it returns it to draft status. Merging an approved draft squashes it into a single change.
- Proposing a release creates a temporary branch at the selected change and opens a pull request into the destination branch. Several users can approve a release, once each. Merging preserves the original commits. A failure to delete the temporary branch leaves the merge or withdrawal in place.
- The driver [classifies drafts and changes](README.md#how-the-driver-classifies-changes) so Filby UI can check deployment against new migrations and the application version. Editing an existing migration counts as *Other*.
- Filby UI picks up changes made directly on GitHub when it refreshes. The driver reports who proposed, approved and merged a release, identifies the change that introduced a migration and reads the package version at each change.
- The driver uses GitHub.com by default. Set `host` to use [GitHub Enterprise](README.md#github-enterprise), which is untested.
- Each request to GitHub has a 30-second timeout by default. Set `requestTimeout` in the [driver options](README.md#driver-options) to a duration from `1s` to `5m`. The driver retries REST `GET` requests once on a connection failure or HTTP 5xx response.

### Repository and session requirements

Allow [only merge commits](README.md#branches-and-merge-methods) on branches that receive releases. Squashing or rebasing a release can make its changes appear available again. The driver flags affected releases so Filby UI can warn users and link to the pull request.

A [shared session store](README.md#sessions-and-sign-out) keeps users signed in across restarts and lets any instance handle their requests. Set `FILBY_GITHUB_CLIENT_SECRET` to request token revocation when a user signs out or a session lapses through inactivity.
