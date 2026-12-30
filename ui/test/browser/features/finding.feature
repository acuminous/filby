Feature: Find and replace

She must change one value wherever a sheet holds it.
She looks for it as she would in a spreadsheet, goes from one match to the next, and replaces them one at a time or all at once.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027

Rule: Find counts the cells that hold what she looks for, and lights them

    Background:

        Given she has added Park

    Scenario: Every cell that holds the text is a match, whatever its case

        When she looks for road
        Then the find bar reads 0 of 5
        And the address of CT is lit as a match
        And the address of PV is lit as a match
        But the address of DC is not lit

    Scenario: Text that no cell holds is counted as none

        When she looks for Blackpool
        Then the find bar reads 0 of 0
        And no cell is lit

    Scenario: She can look in the column she is on and nowhere else

        Given she has selected the name of RI
        When she looks for Skegness
        Then the find bar reads 1 of 2
        And the town of RI is lit as a match
        When she looks in the column she is on
        Then the find bar reads 1 of 1
        And the town of RI is not lit

Rule: Return goes to the next match, and Shift with Return to the one before

    Background:

        Given she has added Park
        And she has looked for Road

    Scenario: Each Return moves on by one match

        When she presses Return
        Then she is on the address of CT
        And the find bar reads 1 of 5
        When she presses Return
        Then she is on the address of GS
        And the find bar reads 2 of 5

    Scenario: Before the first match comes the last, and after the last comes the first

        When she presses Shift with Return
        Then she is on the address of RP
        And the find bar reads 5 of 5
        When she presses Return
        Then she is on the address of CT
        And the find bar reads 1 of 5

Rule: A match she cannot see is brought into view

    Scenario: A match beyond the bottom of the window

        Given she has added Park Amenity
        When she looks for SPORTS_COURTS
        Then the find bar reads 0 of 2
        And she does not see row 51
        When she presses Shift with Return
        Then she sees row 51
        And the cell she is on is in row 51

    Scenario: A match in a hidden column brings the column back

        Given she has added Park
        And she has hidden the address column
        When she looks for Quebec
        Then the find bar reads 0 of 1
        When she presses Return
        Then she is on the address of GS

Rule: Replace changes the match she is on and goes to the next

    Scenario: The other matches wait their turn

        Given she has added Park
        When she looks for Road
        And she presses Return
        And she enters Lane as the replacement
        And she replaces the match she is on
        Then the address of CT reads Dunure Lane
        And the address of CT is dark
        And the address of GS reads Quebec Road
        And she is on the address of GS
        And the find bar reads 1 of 4

Rule: Replace all changes every match, and one undo takes them all back

    Background:

        Given she has added Park

    Scenario: Every match changes at once

        When she looks for Lincolnshire
        And she enters Lincs as the replacement
        And she replaces every match
        Then the county of GS reads Lincs
        And the county of RI reads Lincs
        And the find bar reads 0 of 0
        When she undoes her last change
        Then the county of GS reads Lincolnshire
        And the county of RI reads Lincolnshire

    Scenario: A cell left with nothing is blank

        When she looks for Beal
        And she leaves the replacement blank
        And she replaces every match
        Then the address of HC is blank

Rule: A cell that cannot change is left alone, and the sheet says how many cells were replaced

    Background:

        Given she has added Park

    Scenario: The key of a row in force

        When she looks for ss
        And she enters ss-on-Sea as the replacement
        And she replaces every match
        Then the name of RI reads Skegness-on-Sea
        And the town of RI reads Skegness-on-Sea
        And the code of SS reads SS
        And the sheet reports 2 of 3 cells replaced

    Scenario: A deleted row

        Given she has deleted the row of RI
        When she looks for Lincolnshire
        And she enters Lincs as the replacement
        And she replaces every match
        Then the county of GS reads Lincs
        And the county of RI reads Lincolnshire
        And the sheet reports 1 of 2 cells replaced

    Scenario: A value that the region's list does not hold

        When she looks for Wales
        And she enters Cymru as the replacement
        And she replaces every match
        Then the region of KP reads Wales
        And the sheet reports 0 of 1 cell replaced

Rule: With changed rows only, find and replace work on the rows she can see

    Scenario: A match in a row she has not changed is neither counted nor replaced

        Given she has added Park
        And she has changed the address of GS to Quebec Road North
        And she has chosen to see changed rows only
        When she looks for Road
        Then the find bar reads 1 of 1
        When she enters Rd as the replacement
        And she replaces every match
        And she chooses to see every row
        Then the address of GS reads Quebec Rd North
        And the address of CT reads Dunure Road

Rule: Escape closes find and gives her back the sheet

    Scenario: She carries on from the match she reached

        Given she has added Park
        When she looks for Road
        And she presses Return
        And she presses Escape
        Then find has closed
        And no cell is lit
        When she types Coast Road
        And she presses Return
        Then the address of CT reads Coast Road
