# Manage Filby releases with GitHub

A holiday park operator has decided to start offering grass pitches for camping holidays. Before customers can book a camping holiday, the operator needs to record which pitch surfaces are available at each park. In this tutorial, you’ll write a migration that adds a *Pitch Surface* enum with two possible values, *Grass* and *Hardstanding*. You’ll open a draft pull request on GitHub and use Filby UI to promote the change through Development, Staging and Production.

| In this tutorial | What you’ll do |
| --- | --- |
| [Prepare the repository](#1-prepare-the-repository) | Choose a test service and a reviewer |
| [Create the deployment branches](#2-create-the-deployment-branches) | Give each environment a branch with the same starting point |
| [Configure the branch rules](#3-configure-the-branch-rules) | Require a review and protect the release history |
| [Register and install a GitHub App](#4-register-and-install-a-github-app) | Allow Filby UI to act on behalf of each user |
| [Configure Filby UI](#5-configure-filby-ui) | Connect the three servers to GitHub |
| [Sign in](#6-sign-in) | Check that you can see all three branches |
| [Merge a draft into Development](#7-merge-a-draft-into-development) | Add the migration and have a colleague review it |
| [Release to Staging](#8-release-to-staging) | Check the new enum before promoting it |
| [Release to Production](#9-release-to-production) | Promote the same change to the final environment |
| [Check the deployment history](#10-check-the-deployment-history) | Trace the deployed migration back to the original pull request |

## Prerequisites

- Node.js 22.15 or later.
- A test copy of a service built with Filby Framework 1.1.0 or later. Keep it in a GitHub.com repository that supports draft pull requests and [branch rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets).
- Three test environments with separate databases and a way to deploy a branch to each. Throughout this tutorial *Production* means the last of these test environments.
- Permission to configure the repository and [register and install a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app), or help from an administrator.
- A colleague with write access to the repository. GitHub prevents you from approving a pull request you opened.

The [Driver Interface guide](../driver-interface/README.md#gitops-and-deployment-pipelines) explains how releases move through a deployment pipeline. The [holiday park example](../examples/holiday-park) uses the In-Memory Driver to simulate that workflow. This tutorial uses real GitHub pull requests. You can follow it with any test service because the new enum has no dependencies on the holiday park data.

## 1. Prepare the repository

Start with a working version of the service on `main`. The example assumes that the repository has a `migrations` folder and a `package.json` at its root. Check that the service reports the version in that file and that Filby UI can reach its [projection and administrative APIs](../ui/README.md#configuration). If your service uses different paths or needs credentials, you’ll specify them in step 5.

Rose Tyler will open the draft, Donna Noble will review it and Sarah Jane Smith will propose the releases. With two people, take the roles of Rose and Sarah Jane yourself and ask your colleague to play Donna. Each of you should use your own GitHub account.

## 2. Create the deployment branches

On GitHub, open the branch selector and create `staging` from `main`. Then create `production` from `staging`. Check that all three branches point to the same commit before making any changes.

| Environment | Deploy this branch | Receives changes from |
| --- | --- | --- |
| Development | main | Pull requests from contributors |
| Staging | staging | Development |
| Production | production | Staging |

Deploy each branch to its test environment and check that the service starts and applies its migrations. If you use deployment automation, configure it to deploy each branch to the corresponding environment after a merge. If you deploy manually, repeat that deployment after each merge below. The GitHub Driver manages the pull requests and your deployment process updates the running service.

## 3. Configure the branch rules

> [!CAUTION]
> Allow only merge commits on `staging` and `production`. Keep squash merging available on `main` so the driver can turn a draft into a single change. Squashing or rebasing a release breaks the link to the original commits, so Filby UI can offer the same changes for release again. If this has already happened, see [Releases merged without a merge commit](../github-driver/README.md#releases-merged-without-a-merge-commit).

In the repository settings on GitHub, open *General*. Under *Pull Requests*, enable *Allow merge commits* and *Allow squash merging*. These settings apply to the whole repository. Use [branch rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository) to restrict the merge methods on individual branches.

1. Open *Rulesets* in the repository settings and choose *New ruleset*, then *New branch ruleset*.
2. Name the ruleset *Releases*, set enforcement to *Active* and target `staging` and `production`. Add each branch name as a separate inclusion pattern.
3. Select *Require a pull request before merging* and require one approval. Under the allowed merge methods, select only *Merge*. Leave *Require linear history* off and the bypass list empty.
4. Save the ruleset. Create a second active ruleset called *Drafts* targeting only `main`. Require a pull request and one approval, and allow *Squash*.
5. Check that neither ruleset targets branches beginning with `filby-release-`. The driver needs to create and delete these temporary branches.

## 4. Register and install a GitHub App

Register the app once for the team. Installing it gives the app access to the test repository. Each person then authorises the app to act on their behalf when they sign in to Filby UI.

1. Open the settings of the organisation or personal account that owns the repository. Under *Developer settings*, choose *GitHub Apps*, then *New GitHub App*.
2. Give the app a unique name that your team will recognise when signing in. Enter a homepage URL, such as the address of your Filby UI.
3. Select *Enable Device Flow*. This lets users sign in with a code. Leave the callback URL blank and leave *Request user authorization (OAuth) during installation* unticked. Keep token expiry enabled.
4. Under *Webhook*, clear *Active*. The driver reads changes from GitHub when Filby UI refreshes.
5. Under *Repository permissions*, give *Contents* and *Pull requests* read and write access. GitHub selects read-only access to *Metadata* automatically. Leave the other permissions at *No access*.
6. Limit installation to *Only on this account* and choose *Create GitHub App*.
7. Copy the *Client ID* from the app’s settings. Filby UI needs it to sign users in. The numeric *App ID* serves a different purpose.
8. The client secret is optional. To [revoke a user’s tokens when they sign out](../github-driver/README.md#sessions-and-sign-out), open *Credentials* in the app’s settings menu. Next to *Client secrets*, choose *Generate a new client secret*. Copy the secret before leaving the page.
9. Choose *Install App*, select the account and choose *Only select repositories*. Select the test repository and install the app.

## 5. Configure Filby UI

In a directory outside the service repository, install Filby UI and the GitHub Driver. If you and your reviewer are each running Filby UI locally, both of you should do this step.

```bash
npm install @filby/ui @filby/github-driver
```

Copy the [three-environment configuration](../github-driver/README.md#configuring-filby-ui) into `filby-ui.json` in that directory. Replace the three URLs with your test server URLs, `example/reference-data` with your repository’s owner and name, and `Iv23xxxxxxxxxxxxxxxx` with your app’s Client ID. Keep the branch and environment names as shown. If necessary, adjust the [driver options](../github-driver/README.md#driver-options) and [server credentials](../ui/README.md#credentials-for-a-server).

If you generated a client secret, create a `.env` file alongside `filby-ui.json`. Add the following line, replacing `your-client-secret` with the secret you copied from GitHub. The driver rejects client secrets in `filby-ui.json`. Keep `.env` out of source control.

```dotenv
FILBY_GITHUB_CLIENT_SECRET="your-client-secret"
```

Start Filby UI from the directory containing `filby-ui.json`. If you haven’t created a `.env` file, omit `--env .env`.

```bash
npx filby-ui --config filby-ui.json --env .env
```

## 6. Sign in

Open [Filby UI](http://localhost:4000), select *Releases* under Development and choose *Sign in to GitHub*. Copy the code from the banner at the top of the page, follow the link beside it and enter the code on GitHub. Check the name of the app and authorise it. Return to Filby UI and wait for your name to appear. Your colleague should sign in separately.

<p align="center">
  <img src="../docs/images/github-sign-in.jpg" alt="Development Releases page with a GitHub sign-in banner showing a one-time code, a copy button and a link to github.com/login/device."><br>
  <em>The Development Releases page while Filby UI waits for you to authorise the app on GitHub.</em>
</p>

Check that the Development Releases page shows `main`. Open *Releases* under Staging and Production and check that they show `main → staging` and `staging → production` respectively. All three should be up to date. If you see pending changes, check that you deployed the correct branch to each server before continuing.

## 7. Merge a draft into Development

As Rose, create a branch called `pitch-surface` from `main`. Add `migrations/0014.pitch-surface.yaml` with the following contents. The holiday park migrations end at level 13. If your service uses a different sequence, use its next free level and adjust the folder if necessary.

```yaml
- operation: ADD_ENUM
  name: Pitch Surface
  values:
    - Grass
    - Hardstanding
```

From the service root, validate the migrations before committing the file. Substitute your migrations folder if it has a different name.

```bash
npx filby validate migrations
```

1. Commit the file on `pitch-surface` and push the branch to GitHub. Open a draft pull request titled *Add pitch surfaces* targeting `main`.
2. In Filby UI, open *Releases* under Development and choose *Refresh*. Find *Add pitch surfaces* with the status *Draft*. Choose *Propose* and confirm. On GitHub the pull request is now ready for review.
3. Ask Donna to refresh the same page, review the migration and choose *Approve*. Once she confirms, refresh your page. The status should change from *Awaiting approval* to *Awaiting merge*.
4. Choose *Merge* and confirm. Check `main` on GitHub. The pull request has become one commit titled *Add pitch surfaces*.

Deploy `main` to Development if you deploy manually. On the Development Releases page, choose *Refresh*. The change shows *Awaiting deployment* until the server reports that it has applied the migration, then *Deployed*. If deployment is quick you may see *Deployed* straight away.

## 8. Release to Staging

As Sarah Jane, open *Releases* under Staging. The migration becomes *Available* as soon as it reaches `main`, even if Development has yet to deploy it. For this exercise, check that Development has applied it before proceeding.

1. Choose *Propose* beside *Add pitch surfaces*. Check the list of changes before confirming. A proposal includes all earlier available changes too.
2. On GitHub, open the new pull request titled *Release to staging*. Its source is a temporary branch pointing at the commit you selected. Later changes to `main` will not be added to this proposal.
3. Ask Donna to review and approve the release in Filby UI. Refresh the Staging Releases page, choose *Merge* and confirm. Check that GitHub created a merge commit on `staging`.

Deploy `staging` if necessary and refresh the Releases page until the change shows *Deployed*. Open *Enums* under Staging and select *Pitch Surface*. You should see *Grass* and *Hardstanding*. Check Production as well. The enum should still be absent there.

## 9. Release to Production

Open *Releases* under Production. Check that the change is available from Staging and choose *Propose*. Confirm the proposal and inspect *Release to production* on GitHub. Ask Donna to approve the release in Filby UI, then refresh the page and merge it. Deploy `production` if necessary.

## 10. Check the deployment history

Refresh the Production Releases page. Once *Add pitch surfaces* shows *Deployed*, check who proposed, approved and merged the release and when the server applied the migration. Follow the change title back to Rose’s original pull request and the migration filename to the file on GitHub. Open *Enums* under Production and check that *Pitch Surface* now lists both surfaces.

When you have finished, sign out of Filby UI and stop the local process with Ctrl+C. Signing out leaves the app authorised on GitHub. If you created the app solely for this exercise, you can [revoke your authorisation](https://docs.github.com/en/apps/using-github-apps/reviewing-and-revoking-authorization-of-github-apps) and ask the administrator to uninstall the app from the test repository.
