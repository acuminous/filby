Feature: Dates and times

A tide comes at a moment, and she reads and enters it as the time on a clock in the time zone of the workbook.
Each date and time is written with its offset from UTC, so that two moments with the same time on the clock can be told apart.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in

Rule: A date and time in force is shown in the time zone of the workbook, with its offset

    Background:

        Given she has started a workbook that takes effect on 1 December 2027
        And she has added Beach Tide

    Scenario: The tide at Sandy Bay [When] is at [Time]

        When she looks for [Time]
        And she presses Return
        Then the find bar reads 1 of 1
        And the bar above the sheet shows [Time]
        And the sheet shows the whole of [Time], offset included

        Where:
            When                                   | Time
            the night before the clocks go forward | 2027-03-27 23:17:00+00:00
            the morning the clocks go forward      | 2027-03-28 06:38:00+01:00
            the evening before the clocks go back  | 2027-10-30 20:31:00+01:00
            in the hour the clocks repeat          | 2027-10-31 01:52:00+00:00

    Scenario: Two tides at the same time on the clock, an hour apart, differ by their offset

        When she looks for 2027-10-31 01:52:00
        Then the find bar reads 0 of 2
        When she looks for 2027-10-31 01:52:00+01:00
        Then the find bar reads 0 of 1
        When she looks for 2027-10-31 01:52:00+00:00
        Then the find bar reads 0 of 1

    Scenario: A regular expression is matched against a time as it is shown

        When she looks for the regular expression ^2027-10-31 01:52:00\+0[01]:00$
        Then the find bar reads 0 of 2

Rule: Another time zone shows the same moments on its own clock, and changes nothing

    Background:

        Given she has started a workbook that takes effect on 1 December 2027
        And she has added Beach Tide

    Scenario: A tide in force is shown again in [Zone]

        Given she has looked for 2027-03-28 06:38:00+01:00
        And she presses Return
        When she says that the workbook is in [Zone]
        Then the bar above the sheet shows [Time]
        And she is told that times are shown in [Zone]
        And Beach Tide is not marked as changed

        Where:
            Zone             | Time
            UTC              | 2027-03-28 05:38:00+00:00
            America/New_York | 2027-03-28 01:38:00-04:00

    Scenario: A tide she can find by its time in London is found by its time in New York

        When she says that the workbook is in America/New_York
        And she looks for 2027-10-30 21:52:00-04:00
        Then the find bar reads 0 of 1
        When she looks for 2027-10-31 01:52:00+00:00
        Then the find bar reads 0 of 0

Rule: A date and time she enters with no offset takes the offset of the time zone of the workbook

    Background:

        Given she has started a workbook that takes effect on 1 February 2027
        And she has added Beach Tide
        And the sheet has 0 rows
        And she is entering a tide for SANDY_BAY

    Scenario: A time in [Season] takes the offset of London in [Season]

        When she types [Typed]
        And she presses Return
        Then the at of SANDY_BAY reads [Shown]

        Where:
            Season | Typed            | Shown
            summer | 2027-06-01 09:00 | 2027-06-01 09:00:00+01:00
            winter | 2027-01-15 09:00 | 2027-01-15 09:00:00+00:00

    Scenario: A time in the hour the clocks repeat is the earlier of the two moments

        When she types 2027-10-31 01:30
        And she presses Return
        Then the at of SANDY_BAY reads 2027-10-31 01:30:00+01:00

    Scenario: A time that names its own offset is kept as she typed it

        When she types 2027-10-31 01:30+00
        And she presses Return
        Then the at of SANDY_BAY reads 2027-10-31 01:30+00

    Scenario: A time takes the offset of the time zone the workbook is in when she enters it

        Given she has said that the workbook is in America/New_York
        When she selects the at of SANDY_BAY
        And she types 2027-06-01 09:00
        And she presses Return
        Then the at of SANDY_BAY reads 2027-06-01 09:00:00-04:00

    Scenario: A time she has entered is the same moment in another time zone

        Given she has entered 2027-06-01 09:00
        When she says that the workbook is in America/New_York
        Then the at of SANDY_BAY reads 2027-06-01 09:00:00+01:00

    Scenario: A time she has entered is the same moment when she opens the page again

        Given she has entered 2027-06-01 09:00
        When she opens the page again
        Then the at of SANDY_BAY reads 2027-06-01 09:00:00+01:00

Rule: A time the clocks skip is refused

    Background:

        Given she has started a workbook that takes effect on 1 February 2027
        And she has added Beach Tide
        And the sheet has 0 rows
        And she is entering a tide for SANDY_BAY

    Scenario: Typed, it is refused with the reason, and she can correct it

        When she types 2027-03-28 01:30
        And she presses Return
        Then what she typed is refused
        And the reason given is At '2027-03-28 01:30' is not a valid date and time in Europe/London.
        When she deletes what the cell holds
        And she types 2027-03-28 02:30
        And she presses Return
        Then the at of SANDY_BAY reads 2027-03-28 02:30:00+01:00

    Scenario: The same time is taken in a time zone whose clocks do not skip it

        Given she has said that the workbook is in UTC
        When she selects the at of SANDY_BAY
        And she types 2027-03-28 01:30
        And she presses Return
        Then the at of SANDY_BAY reads 2027-03-28 01:30:00+00:00

    Scenario: Pasted, it is left out and the other cells are pasted

        Given she has copied these cells from a spreadsheet
        ------
        2027-03-28 01:30 | High
        ------
        When she pastes
        Then the sheet reports 1 of 2 cells pasted
        And the at of SANDY_BAY is blank
        And the tide of SANDY_BAY reads High

    Scenario: Replaced, the cell keeps the time it had

        Given she has entered 2027-03-28 03:30
        When she looks for 03:30:00+01:00
        And she enters 01:30 as the replacement
        And she replaces every match
        Then the sheet reports 0 of 1 cell replaced
        And the at of SANDY_BAY reads 2027-03-28 03:30:00+01:00
