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

    Scenario: Every cell that holds the text is a match

        When she looks for Road
        Then the find bar reads 0 of 5
        And the address of CT is lit as a match
        And the address of PV is lit as a match
        But the address of DC is not lit

    Scenario: Text that no cell holds is counted as none

        When she looks for Blackpool
        Then the find bar reads 0 of 0
        And no cell is lit

Rule: Find matches the case she types, until she says that case does not matter

    Background:

        Given she has added Park

    Scenario: Text in another case is not a match

        When she looks for road
        Then the find bar reads 0 of 0
        And no cell is lit

    Scenario: With case set aside, text in any case is a match

        When she looks for road
        And she stops matching case
        Then the find bar reads 0 of 5
        And the address of CT is lit as a match

    Scenario: Replace follows the same rule

        When she looks for skegness
        And she enters Skeggy as the replacement
        Then she cannot replace
        When she stops matching case
        And she replaces every match
        Then the name of RI reads Skeggy
        And the town of RI reads Skeggy

Rule: She says whether what she types is text or a regular expression, and to begin with it is text

    Background:

        Given she has added Park

    Scenario: Text is looked for as she typed it

        When she looks for Road|Drive
        Then the find bar reads 0 of 0

    Scenario: A regular expression finds every cell it matches

        When she looks for the regular expression Road|Drive
        Then the find bar reads 0 of 7
        And the address of CT is lit as a match
        And the address of SS is lit as a match

    Scenario: A regular expression matches the case she types, until she says that case does not matter

        When she looks for the regular expression ^[a-z]+ road$
        Then the find bar reads 0 of 0
        When she stops matching case
        Then the find bar reads 0 of 4
        And the address of CT is lit as a match
        But the address of PV is not lit

    Scenario: Each value of a list is matched by itself

        When she looks for the regular expression ^Dunure
        Then the find bar reads 0 of 2
        And the address of CT is lit as a match
        And the also_known_as of CT is lit as a match

    Scenario: On [Computer], [Keys] changes between text and a regular expression

        Given her computer is [Computer]
        When she looks for Road|Drive
        And she presses [Keys]
        Then the find bar reads 0 of 7
        When she presses [Keys]
        Then the find bar reads 0 of 0

        Where:
            Computer     | Keys
            a Mac        | Control with R
            a Windows PC | Alt with R

Rule: A regular expression that cannot be read is marked, and finds nothing

    Background:

        Given she has added Park

    Scenario: A bracket left open

        When she looks for the regular expression (Road
        Then the expression is marked as one that cannot be read
        And the find bar reads 0 of 0
        And she cannot replace
        When she looks for the regular expression (Road)
        Then the expression is not marked
        And the find bar reads 0 of 5

    Scenario: The same characters are not marked when they are text

        When she looks for (Road
        Then the expression is not marked
        And the find bar reads 0 of 0

Rule: A cell is a match only where a regular expression matches some of its text

    Background:

        Given she has added Park

    Scenario: The start of every value is not a match

        When she looks for the regular expression ^
        Then the find bar reads 0 of 0
        And she cannot replace

    Scenario: An expression that matches some text or none is replaced only where it matches some

        When she looks for the regular expression x*
        Then the find bar reads 0 of 1
        When she enters ks as the replacement
        And she replaces every match
        Then the town of DC reads Eksmouth

Rule: A regular expression that takes too long does not hold her up, and finds nothing

    Background:

        Given she has added Park
        And she has changed the address of CT to Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch

    Scenario: She goes on working while it is looked for

        When she looks for the regular expression ^(\w+\s?)+;$
        And she enters Lane as the replacement
        And she presses Escape
        Then find has closed

    Scenario: It finds nothing, and the next expression is looked for as usual

        When she looks for the regular expression Road
        Then the find bar reads 0 of 4
        When she looks for the regular expression ^(\w+\s?)+;$
        Then the find bar reads 0 of 0
        When she looks for the regular expression Road
        Then the find bar reads 0 of 4

Rule: The page leaves every regular expression to a worker, and works out only text itself

    Scenario: Finding, going to a match, replacing it and replacing every match

        Given she has added Park
        And the page notes each pattern that it works out itself
        When she looks for Dunure
        Then the find bar reads 0 of 2
        And the page has worked out Dunure itself
        When she looks for the regular expression Qu[e]bec|N[a]pier
        And she presses Return
        Then she is on the address of GS
        When she enters Lane as the replacement
        And she replaces the match she is on
        Then the address of GS reads Lane Road
        When she replaces every match
        Then the address of RP reads Lane Road
        But the page has not worked out Qu[e]bec|N[a]pier itself

Rule: The replacement for a regular expression can hold what the expression captured

    Background:

        Given she has added Park

    Scenario: [Replacement] is written with what was captured from each match

        When she looks for the regular expression ^(\w+) (Road)$
        And she enters [Replacement] as the replacement
        And she replaces every match
        Then the address of CT reads [Dunure Road]
        And the address of GS reads [Quebec Road]
        And the address of PV reads Primrose Valley Road

        Where:
            Replacement | Dunure Road       | Quebec Road
            $2, $1      | Road, Dunure      | Road, Quebec
            $& North    | Dunure Road North | Quebec Road North

    Scenario: The replacement for text is written as she typed it

        When she looks for Dunure Road
        And she enters $& and $1 as the replacement
        And she replaces every match
        Then the address of CT reads $& and $1

Rule: She chooses the columns to look in, and to begin with they are the columns she can see

    Background:

        Given she has added Park

    Scenario: Every column she can see is looked in

        When she looks for Primrose
        Then she is looking in 9 of 9 columns
        And the find bar reads 0 of 2
        And the name of PV is lit as a match
        And the address of PV is lit as a match

    Scenario: One column and no other

        When she looks for Primrose
        And she looks only in the name column
        Then she is looking in 1 of 9 columns
        And the find bar reads 0 of 1
        And the name of PV is lit as a match
        But the address of PV is not lit

    Scenario: Several columns at once

        When she looks for Sandy Bay
        Then the find bar reads 0 of 2
        When she looks only in the name and address columns
        Then she is looking in 2 of 9 columns
        And the find bar reads 0 of 1
        And the address of DC is lit as a match
        But the also_known_as of DC is not lit

    Scenario: A hidden column is left out

        Given she has hidden the address column
        When she looks for Primrose
        Then she is looking in 8 of 9 columns
        And the find bar reads 0 of 1

    Scenario: Replace all changes nothing in a hidden column

        Given she has hidden the address column
        When she looks for Primrose
        And she enters Cowslip as the replacement
        And she replaces every match
        And she shows the hidden columns
        Then the name of PV reads Cowslip Valley
        And the address of PV reads Primrose Valley Road

    Scenario: A hidden column she chooses is shown as soon as it holds a match

        Given she has hidden the address column
        When she looks for Primrose
        And she looks in the address column as well
        Then the find bar reads 0 of 2
        And the address of PV is lit as a match

    Scenario: She opens the list of columns and chooses from it without the mouse

        When she looks for Primrose
        And she presses Option with the down arrow
        And she presses the down arrow
        And she presses Space
        Then she is looking in 8 of 9 columns
        When she presses Escape
        Then she is looking in 8 of 9 columns
        And the find bar reads 0 of 2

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
        And she stops matching case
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
