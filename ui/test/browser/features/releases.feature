Feature: Releases

Filby UI lists the changes made to an environment, with the author of each one.
A change begins as a draft, which is shown only to the people who may read it, with what each of them can do next.

Background:

    Given Rose is looking at the releases of the Staging environment of Park DB

Rule: A draft is shown only to someone who has signed in

    Scenario: Someone who has not signed in sees the merged changes and no drafts

        Given she has not signed in
        Then she sees the change Shorten the webhook timeout, by Sarah Jane Smith
        But she does not see the draft Time out the health check

    Scenario: Signing in reveals the drafts

        When she signs in
        Then she is signed in as Rose Tyler
        And she sees the draft Time out the health check, by Rose Tyler

Rule: A change offers the actions that its status allows

    Scenario: A change with the status [Status] offers [Actions]

        Given she has signed in
        Then she sees that [Change] has the status [Status]
        And it offers her [Actions]

        Where:
            Change                               | Status            | Actions
            Time out the health check            | Draft             | Propose
            Log the response of a failed webhook | Awaiting approval | Approve and Reject
            Shorten the webhook timeout          | Deployed          | no actions
