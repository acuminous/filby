Feature: Creating a change set

When her workbook is ready she turns it into a change set, which takes effect on the date of the workbook.
It is made as a draft for the environment, which she can propose as she creates it, and the workbook is then finished with.
A change that she says will end is made as two change sets in the one draft.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has described the workbook as Summer names

Rule: A change set needs a workbook with changes

    Scenario: A workbook with no entities

        Then she cannot create a change set

    Scenario: An entity with no changes

        Given she has added Park
        Then she cannot create a change set

    Scenario: A change makes it possible

        Given she has added Park
        When she changes the name of DC to Devon Cliffs Resort
        Then she can create a change set

    Scenario: It can be created from the maximised workbook

        Given she has added Park
        And she has changed the name of DC to Devon Cliffs Resort
        When she maximises the workbook
        Then she can create a change set

Rule: She is shown what the change set will change before it is created

    Scenario: The rows added, changed and deleted are counted for each entity

        Given she has added Park and Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has changed the name of SANDY_BAY to Sandy Cove
        And she has deleted the row of ROCKLEY_POINT
        And she has turned to Park
        And she has changed the name of DC to Devon Cliffs Resort
        When she asks for a change set
        Then she is shown what it will change
        ---------------------------------
        Entity | Added | Changed | Deleted
        Park   | 0     | 1       | 0
        Beach  | 0     | 2       | 1
        ---------------------------------
        But she is not told that any change set will be re-issued

    Scenario: An entity she has not changed is left out

        Given she has added Park and Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        When she asks for a change set
        Then she is shown what it will change
        ---------------------------------
        Entity | Added | Changed | Deleted
        Beach  | 0     | 1       | 0
        ---------------------------------

    Scenario: A change set dated before others for the same entity re-issues them

        Given she has said that the workbook takes effect on 10 January 2026
        And she has added Park
        And she has changed the name of DC to Devon Cliffs Resort
        When she asks for a change set
        Then she is told that 3 later change sets for the same entities will be re-issued
        --------------------------------------------------------------
        Change set                                | Effective from
        2026 season and Richmond becomes Skegness | 1 Mar 2026, 00:00
        Greenacres sold                           | 1 Jul 2026, 01:00
        Park opening dates                        | 1 Feb 2027, 00:00
        --------------------------------------------------------------

Rule: A change that ends is made as two change sets, and the second puts back what the first changed

    Background:

        Given she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has deleted the row of ROCKLEY_POINT

    Scenario: A change with no end is one change set

        When she asks for a change set
        Then the first change set is Summer names, from 1 June 2027 at 00:00
        ---------------------------------
        Entity | Added | Changed | Deleted
        Beach  | 0     | 1       | 1
        ---------------------------------
        And it is the only change set

    Scenario: The second change set takes effect when the change ends, and adds the row the first deletes

        Given she has said that the change ends on 1 September 2027 at 09:30
        When she asks for a change set
        Then the first change set is Summer names, from 1 June 2027 at 00:00
        ---------------------------------
        Entity | Added | Changed | Deleted
        Beach  | 0     | 1       | 1
        ---------------------------------
        And the second change set is Summer names expiry, from 1 September 2027 at 09:30
        ---------------------------------
        Entity | Added | Changed | Deleted
        Beach  | 1     | 1       | 0
        ---------------------------------
        And they are numbered 1 of 2 and 2 of 2

    Scenario: A change that no longer ends goes back to one change set

        Given she has said that the change ends on 1 September 2027
        When she says that the change does not end
        And she asks for a change set
        Then the first change set is Summer names, from 1 June 2027 at 00:00
        ---------------------------------
        Entity | Added | Changed | Deleted
        Beach  | 0     | 1       | 1
        ---------------------------------
        And it is the only change set

    Scenario: The two change sets are created as one draft, with a migration for the change and then a migration for its expiry

        Given she has said that the change ends on 1 September 2027
        And she has asked for a change set
        When she creates and proposes it
        Then she sees that Summer names has the status Awaiting approval
        And it adds the migrations 0014.summer-names.yaml and 0015.summer-names-expiry.yaml, in that order

    Scenario: A change cannot end on [Day], which is not later than it takes effect

        Given she has said that the change ends on [Day]
        When she asks for a change set
        Then she is told that the change does not end later than it takes effect
        But she is not shown what it will change

        Where:
            Day
            1 June 2027
            31 May 2027

Rule: The change set is created as a draft, which she can propose as she creates it

    Background:

        Given she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has asked for a change set

    Scenario: Created and proposed

        When she creates and proposes it
        Then she is taken to the releases of the Staging environment of Park DB
        And she sees that Summer names has the status Awaiting approval
        And it adds the migration 0014.summer-names.yaml
        And it offers her Withdraw

    Scenario: Created without being proposed

        When she creates it
        Then she is taken to the releases of the Staging environment of Park DB
        And she sees that Summer names has the status Draft
        And it offers her Propose

    Scenario: Cancelled

        When she cancels the change set
        Then the name of HEADS_OF_AYR reads Ayr Heads
        And she can create a change set

Rule: Creating the change set finishes with the workbook

    Background:

        Given she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has created a change set

    Scenario: The workbook is empty when she goes back to it

        When she opens the Workbook
        Then the workbook has no tabs
        And she cannot add an entity

    Scenario: Her work does not come back when she opens the page again

        Given she has opened the Workbook
        When she opens the page again
        Then the workbook has no tabs
        And she cannot add an entity

Rule: Every entity is checked first, and the first that fails is opened

    Scenario: The entity that fails is put on show, at its failure

        Given she has added Park and Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has turned to Park
        And she has changed the opened of DC to next week
        And she has turned to Beach
        When she asks for a change set
        Then Park is the tab on show
        And the opened of DC is marked as failing
        And the reason given is invalid input syntax for type date: "next week"
        But she is not shown what it will change

Rule: No change set is made from rows that are no longer the rows in force

    Scenario: Another change set has since given one of her entities other rows

        Given she has added Park and Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has turned to Park
        And she has changed the name of DC to Devon Cliffs Resort
        And a change set has since given Beach other rows
        When she asks for a change set
        Then she is told that Beach has different rows in force since the workbook loaded them
        But she is not shown what it will change

Rule: A change set waits for a merged migration that would change the rows in force for its entities

    Background:

        Given she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads

    Scenario: A change set for one of her entities, which takes effect before hers

        Given 0014.beach-flags.yaml has been merged but not deployed, with a change set for Beach that takes effect on 1 May 2027
        When she asks for a change set
        Then she is told that 0014.beach-flags.yaml is awaiting deployment and changes Beach
        But she is not shown what it will change

    Scenario: A change set for one of her entities, which takes effect before hers ends

        Given she has said that the change ends on 1 September 2027
        And 0014.beach-flags.yaml has been merged but not deployed, with a change set for Beach that takes effect on 1 July 2027
        When she asks for a change set
        Then she is told that 0014.beach-flags.yaml is awaiting deployment and changes Beach
        But she is not shown what it will change

    Scenario: A SQL migration, which might change anything

        Given the SQL migration 0014.indexes.sql has been merged but not deployed
        When she asks for a change set
        Then she is told that 0014.indexes.sql is awaiting deployment, and that Filby cannot tell what it changes
        But she is not shown what it will change

    Scenario: A change set for [Entity] that takes effect on [Day] does not hold hers back

        Given 0014.other-changes.yaml has been merged but not deployed, with a change set for [Entity] that takes effect on [Day]
        When she asks for a change set
        Then she is shown what it will change
        ---------------------------------
        Entity | Added | Changed | Deleted
        Beach  | 0     | 1       | 0
        ---------------------------------

        Where:
            Entity | Day
            Park   | 1 May 2027
            Beach  | 2 June 2027

Rule: The workbook is kept when the change set cannot be created

    Scenario: The environment takes no drafts at the moment

        Given she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And the Staging environment of Park DB takes no drafts at the moment
        And she has asked for a change set
        When she tries to create it
        Then she is told that it was not created
        When she cancels the change set
        Then the name of HEADS_OF_AYR reads Ayr Heads
        And Beach is marked as changed
        And she can create a change set
