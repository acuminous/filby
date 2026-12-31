Feature: Stored work

A workbook is kept in the browser while someone works on it, so that closing the page by accident does not lose her work.
It is kept for her alone, until the end of the fifth day after the day she last changed it.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027

Rule: A workbook is as she left it when she opens the page again

    Background:

        Given she has added Park and Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has deleted the row of ROCKLEY_POINT
        And she has added a row for SALTWICK_BAY beneath HEADS_OF_AYR
        And she has turned to Park
        And she has changed the name of DC to Devon Cliffs Resort

    Scenario: Work in several tabs survives opening the page again

        When she opens the page again
        Then the workbook takes effect on 1 June 2027
        And the workbook has the tabs
        ------
        Park
        Beach
        ------
        And Park is the tab on show
        And the name of DC reads Devon Cliffs Resort
        When she turns to Beach
        Then the name of HEADS_OF_AYR reads Ayr Heads
        And the row of ROCKLEY_POINT is marked as deleted
        And the row of SALTWICK_BAY is beneath the row of HEADS_OF_AYR

    Scenario: The end of her change survives opening the page again

        Given she has said that the change ends on 1 September 2027 at 09:30
        When she opens the page again
        Then the change ends on 1 September 2027 at 09:30

    Scenario: A change with no end still has none when she opens the page again

        When she opens the page again
        Then the change does not end

    Scenario: Each tab that held changes is still marked

        When she opens the page again
        Then Park is marked as changed
        And Beach is marked as changed

    Scenario: What she did before she left can no longer be undone

        When she opens the page again
        Then she has nothing to undo

Rule: A discarded workbook is not kept

    Scenario: A discarded workbook does not come back

        Given she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        When she discards the workbook
        And she answers Discard
        And she opens the page again
        Then the workbook has no tabs
        And she cannot add an entity

Rule: Signing out clears the workbook, and asks first when it has changes

    Background:

        Given she has added Beach

    Scenario: Signing out says how many rows she would lose

        Given she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has deleted the row of ROCKLEY_POINT
        When she signs out
        Then she is asked "Do you really want to sign out? You will lose changes to 2 rows."

    Scenario: Changing her mind keeps her signed in, with the workbook as it was

        Given she has changed the name of HEADS_OF_AYR to Ayr Heads
        When she signs out
        And she answers Cancel
        Then she is signed in as Rose Tyler
        And the name of HEADS_OF_AYR reads Ayr Heads

    Scenario: A sign-out that fails says why, and keeps her signed in with the workbook as it was

        Given she has changed the name of HEADS_OF_AYR to Ayr Heads
        And signing out will fail because The repository is not answering
        When she signs out
        And she answers Sign out
        Then she is told that she was not signed out because The repository is not answering
        And she is signed in as Rose Tyler
        And the name of HEADS_OF_AYR reads Ayr Heads

    Scenario: The workbook has gone when she signs in again

        Given she has changed the name of HEADS_OF_AYR to Ayr Heads
        When she signs out
        And she answers Sign out
        And she signs in
        And she opens the Workbook
        Then the workbook has no tabs
        And she cannot add an entity

    Scenario: A workbook with no changes is cleared without asking

        When she signs out
        And she signs in
        And she opens the Workbook
        Then the workbook has no tabs

Rule: A workbook outlives a session that lapses, and is shown to nobody else

    Background:

        Given she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And her session has lapsed

    Scenario: She finds her work when she signs in again

        When she signs in
        And she opens the Workbook
        Then the name of HEADS_OF_AYR reads Ayr Heads

    Scenario: Someone else who signs in on the same computer is shown none of it

        When Donna signs in and opens the Workbook
        Then the workbook has no tabs

    Scenario: Her work is still there after someone else has used the computer

        Given Donna has signed in and opened the Workbook
        And her session has lapsed
        When Rose signs in and opens the Workbook
        Then the name of HEADS_OF_AYR reads Ayr Heads

Rule: A workbook is kept until the end of the fifth day after the day it was last changed

    Background:

        Given it is 17:30 on Thursday 25 March 2027
        And she has added Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads

    Scenario: Work left on the Thursday before Easter is still there late on the Tuesday

        When she opens the Workbook at 23:30 on Tuesday 30 March 2027
        Then the name of HEADS_OF_AYR reads Ayr Heads

    Scenario: It has gone once the Tuesday has ended

        When she opens the Workbook at 00:30 on Wednesday 31 March 2027
        Then the workbook has no tabs
        And she cannot add an entity

    Scenario: Looking at the workbook does not keep it any longer

        Given she has opened the Workbook at 09:00 on Monday 29 March 2027
        When she opens the Workbook at 00:30 on Wednesday 31 March 2027
        Then the workbook has no tabs

    Scenario: Changing it again keeps it for five more days

        Given she has opened the Workbook at 09:00 on Monday 29 March 2027
        And she has changed the name of HEADS_OF_AYR to Heads of Ayr Bay
        When she opens the Workbook at 23:30 on Saturday 3 April 2027
        Then the name of HEADS_OF_AYR reads Heads of Ayr Bay

Rule: A workbook is not restored once an entity in it has other rows in force

    Background:

        Given she has added Park and Beach
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And a change set has since given Beach other rows

    Scenario: She is told which entity has changed

        When she opens the page again
        Then she is told that the workbook was not restored, because Beach has different rows in force

    Scenario: She is told again until she dismisses it

        Given she has opened the page again
        When she opens the page again
        Then she is told that the workbook was not restored, because Beach has different rows in force

    Scenario: Dismissing it leaves her with a new workbook

        Given she has opened the page again
        When she dismisses what she is told
        Then the workbook has no tabs
        And she cannot add an entity

    Scenario: The workbook she was told about does not come back

        Given she has opened the page again
        And she has dismissed what she is told
        When she opens the page again
        Then the workbook has no tabs
