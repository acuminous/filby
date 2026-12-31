Feature: Releasing a change set made in the Workbook

A change set that Rose creates in the Workbook is a draft for the environment.
It is proposed, approved by someone else and merged, and is deployed once the environment has applied its migration.
A draft takes the next migration number when it is created, so a migration that is merged first leaves it behind or overtaken.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has described the workbook as Summer names
    And she has added Beach
    And she has changed the name of HEADS_OF_AYR to Ayr Heads

Rule: A change set is proposed, approved by someone else, merged and then deployed

    Scenario: Rose proposes her draft, and Sarah approves and merges it

        Given she has asked for a change set
        When she creates it
        Then she sees that Summer names has the status Draft
        And it adds the migration 0014.summer-names.yaml
        When she proposes Summer names
        Then she sees that Summer names has the status Awaiting approval
        And it offers her Withdraw
        When Sarah takes over from her
        Then she sees that Summer names has the status Awaiting approval
        And it offers her Approve and Reject
        When she approves Summer names
        Then she sees that Summer names has the status Awaiting merge
        And it offers her Merge and Reject
        When she merges Summer names
        Then she sees that Summer names has the status Awaiting deployment
        And she sees the change Summer names, by Rose Tyler
        When Summer names is deployed
        Then she sees that Summer names has the status Deployed

Rule: A draft falls behind when another migration is merged first, and is overtaken when that migration changes the rows it was made from

    Background:

        Given she has created and proposed a change set

    Scenario: A change set for [Entity] that takes effect on [Day] leaves the draft [Currency]

        When 0014.other-changes.yaml is merged first, with a change set for [Entity] that takes effect on [Day]
        Then she sees that Summer names is [Currency]

        Where:
            Entity | Day         | Currency
            Park   | 1 May 2027  | Behind
            Beach  | 2 June 2027 | Behind
            Beach  | 1 May 2027  | Overtaken

Rule: A draft that is behind is updated before it is approved

    Background:

        Given she has created and proposed a change set
        And 0014.park-prices.yaml has been merged first, with a change set for Park that takes effect on 1 May 2027

    Scenario: A draft that is behind can be updated, and cannot be approved

        Then she sees that Summer names is Behind
        And it offers her Update and Withdraw
        When Sarah takes over from her
        Then she sees that Summer names is Behind
        And it offers her Update and Reject

    Scenario: Updating gives the draft the next migration number

        When she updates Summer names
        Then she sees that Summer names is no longer Behind
        And it adds the migration 0015.summer-names.yaml
        And it offers her Withdraw

    Scenario: Once updated, it is approved, merged and deployed

        Given she has updated Summer names
        When Sarah takes over from her
        And she approves Summer names
        And she merges Summer names
        Then she sees that Summer names has the status Awaiting deployment
        And it adds the migration 0015.summer-names.yaml
        When Summer names is deployed
        Then she sees that Summer names has the status Deployed

Rule: A change that ends is a draft of two migrations, the change and then its expiry, which keep their order

    Background:

        Given she has said that the change ends on 1 September 2027
        And she has created and proposed a change set

    Scenario: Updating gives both migrations the next numbers

        Given 0014.park-prices.yaml has been merged first, with a change set for Park that takes effect on 1 May 2027
        When she updates Summer names
        Then she sees that Summer names is no longer Behind
        And it adds the migrations 0015.summer-names.yaml and 0016.summer-names-expiry.yaml, in that order

    Scenario: A change set for Beach that takes effect on 1 July 2027, before the expiry, leaves the draft Overtaken

        When 0014.beach-flags.yaml is merged first, with a change set for Beach that takes effect on 1 July 2027
        Then she sees that Summer names is Overtaken

Rule: A draft that is overtaken goes no further

    Background:

        Given she has created and proposed a change set
        And 0014.beach-flags.yaml has been merged first, with a change set for Beach that takes effect on 1 May 2027

    Scenario: Its author can only withdraw it

        Then she sees that Summer names is Overtaken
        And it offers her Withdraw

    Scenario: Nobody else can approve it

        When Sarah takes over from her
        Then she sees that Summer names is Overtaken
        And it offers her Reject

    Scenario: Once withdrawn it is a draft that offers nothing

        When she withdraws Summer names
        Then she sees that Summer names has the status Draft
        And she sees that Summer names is Overtaken
        And it offers her no actions
