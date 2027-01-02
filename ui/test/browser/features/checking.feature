Feature: Checking

Before she proposes her changes she wants to know that the environment will take them.
Check tries the rows she has added and changed on the sheet she is on, marks each value that would be refused, and gives the reason.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027

Rule: Check finds nothing wrong with rows the environment would take

    Background:

        Given she has added Park

    Scenario: A sheet she has not changed

        When she checks the sheet
        Then the sheet reports no failures
        And nothing is marked as failing

    Scenario: A date that is a date

        Given she has changed the opened of DC to 1955-05-29
        When she checks the sheet
        Then the sheet reports no failures
        And nothing is marked as failing

Rule: A value the environment would refuse is marked, and she is taken to it and given the reason

    Background:

        Given she has added Park

    Scenario: A date that is not a date

        Given she has changed the opened of DC to next week
        When she checks the sheet
        Then the opened of DC is marked as failing
        And she is on the opened of DC
        And she is on failure 1 of 1
        And the reason given is Opened 'next week' is not a valid date.

    Scenario: A day that the month does not have

        Given she has changed the opened of GS to 1968-04-31
        When she checks the sheet
        Then the opened of GS is marked as failing
        And the reason given is Opened '1968-04-31' is not a valid date.

    Scenario: A code that breaks the rule for the length of a park's code

        Given she has added a row for DCX beneath DC
        When she checks the sheet
        Then the code of DCX is marked as failing
        And the reason given is Code 'DCX' fails the check 'park_code_len'.

    Scenario: The reason leads to the design of the entity, where the rule is written

        Given she has added a row for DCX beneath DC
        And she has checked the sheet
        When she follows the reason given
        Then she is shown the design of the Park v1 entity

Rule: A number that is not finite is refused

    Background:

        Given she has added Beach Tide

    Scenario: A tide whose height is NaN

        Given she has changed the height of row 1 to NaN
        When she checks the sheet
        Then the height of row 1 is marked as failing
        And she is on failure 1 of 1
        And the reason given is Height 'NaN' is not a valid number.

Rule: A row that breaks a rule about several of its fields is marked as a whole

    Background:

        Given she has added Park Season v2
        And she has changed the closes of row 1 to 2026-01-01

    Scenario: A season that closes before it opens

        When she checks the sheet
        Then row 1 is marked as failing
        And she is on failure 1 of 1
        And the reason given is This row fails the check 'park_season_order'.

    Scenario: The reason is given on any cell of the row

        Given she has checked the sheet
        When she selects the opens of row 1
        Then the reason given is This row fails the check 'park_season_order'.

    Scenario: The mark goes when she changes any cell of the row

        Given she has checked the sheet
        When she changes the opens of row 1 to 2025-12-01
        Then row 1 is not marked as failing
        And nothing is marked as failing

Rule: The arrows step through the failures in the order of the sheet

    Background:

        Given she has added Park
        And she has changed the opened of DC to next week
        And she has changed the opened of GS to 1968-04-31
        And she has checked the sheet

    Scenario: Each step moves on by one failure

        Then she is on failure 1 of 2
        When she goes to the next failure
        Then she is on the opened of GS
        And she is on failure 2 of 2
        And the reason given is Opened '1968-04-31' is not a valid date.

    Scenario: After the last failure comes the first, and before the first comes the last

        When she goes to the next failure
        And she goes to the next failure
        Then she is on the opened of DC
        And she is on failure 1 of 2
        When she goes to the failure before
        Then she is on the opened of GS

    Scenario: From a cell that passes, the count is of every failure

        When she selects the name of HC
        Then the sheet counts 2 failures
        When she goes to the failure before
        Then she is on the opened of GS

Rule: A mark goes when she changes its cell

    Scenario: The other failures keep their marks

        Given she has added Park
        And she has changed the opened of DC to next week
        And she has changed the opened of GS to 1968-04-31
        And she has checked the sheet
        When she changes the opened of DC to 1955-05-29
        Then the opened of DC is not marked as failing
        But the opened of GS is marked as failing
        And she is on failure 1 of 1

    Scenario: The box goes with the last mark

        Given she has added Park
        And she has changed the opened of DC to next week
        And she has checked the sheet
        When she changes the opened of DC to 1955-05-29
        Then nothing is marked as failing

Rule: Check brings back a hidden column that holds a failure

    Scenario: The column comes back, and she is on the failure

        Given she has added Park
        And she has changed the opened of DC to next week
        And she has hidden the opened column
        And she has hidden the county column
        When she checks the sheet
        Then she is on the opened of DC
        And the reason given is Opened 'next week' is not a valid date.
        But the sheet has no county column

Rule: A failure the sheet finds by itself is given without a Check

    Background:

        Given she has added Park

    Scenario: A key that two rows share

        When she selects the name of DC
        And she copies the row
        Then both rows with the key DC are marked as duplicates
        And she is on failure 2 of 2
        And the reason given is Code 'DC' is in more than one row of this change set.

    Scenario: A pasted value outside the list of an enum

        Given she has copied these cells from a spreadsheet
        --------
        Cornwall
        --------
        When she selects the region of DC
        And she pastes
        Then the region of DC is marked as failing
        And she is on failure 1 of 1
        And the reason given is Region 'Cornwall' is not one of Scotland, North East, Yorkshire, North West, Wales, Midlands, East, South East, South West.

    Scenario: A typed value outside the list of an enum, which the cell refuses

        When she selects the region of DC
        And she types Cornwall
        And she presses Return
        Then what she typed is refused
        And the reason given is Region 'Cornwall' is not one of Scotland, North East, Yorkshire, North West, Wales, Midlands, East, South East, South West.

Rule: A tab is marked while its sheet holds a failure

    Background:

        Given she has added Park
        And she has changed the opened of DC to next week

    Scenario: The mark takes the place of the mark for changes, and gives it back

        Then Park is marked as changed
        When she checks the sheet
        Then Park is marked as failing
        But Park is not marked as changed
        And the tab of Park is as wide as it was before she checked
        When she changes the opened of DC to 1955-05-29
        Then Park is marked as changed
        But Park is not marked as failing

    Scenario: The mark stays while another tab is on show

        Given she has checked the sheet
        When she adds Beach
        Then Beach is the tab on show
        And Park is marked as failing
        But Beach is not marked as failing

    Scenario: The failures are there when she turns back to the tab

        Given she has checked the sheet
        And she has added Beach
        When she turns to Park
        Then the opened of DC is marked as failing
        And the sheet counts 1 failure
