Feature: Hidden deleted rows

A row she deletes stays on the sheet, struck through, until the change set is created.
She hides the deleted rows to read what will be in force.
What she does to the rows she can see must not reach across a row she cannot see.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has added Park

Rule: She hides the deleted rows and shows them again, and the sheet counts them

    Scenario: The deleted rows go from view and come back

        Given she has deleted the row of GS
        And she has deleted the row of RI
        When she hides the deleted rows
        Then the sheet has 7 rows
        And the sheet has no row for GS
        And the sheet has no row for RI
        And 2 deleted rows are hidden
        When she shows the deleted rows
        Then the sheet has 9 rows
        And the row of GS is struck through
        And no deleted row is hidden

    Scenario: There is nothing to hide while no row is deleted

        Then she cannot hide the deleted rows

    Scenario: A row deleted while they are hidden goes from view at once, and she is on the row that takes its place

        Given she has deleted the row of GS
        And she has hidden the deleted rows
        When she selects the name of DC
        And she deletes the row
        Then the sheet has no row for DC
        And 2 deleted rows are hidden
        And she is on the name of HC

    Scenario: A row comes back into view when its deletion is undone

        Given she has deleted the row of GS
        And she has hidden the deleted rows
        When she selects the name of DC
        And she deletes the row
        And she undoes her last change
        Then the row of DC is not marked
        And 1 deleted row is hidden

    Scenario: With changed rows only as well, the sheet shows the rows she has added or changed

        Given she has changed the town of DC to Exmouth Sands
        And she has deleted the row of GS
        And she has chosen to see changed rows only
        When she hides the deleted rows
        Then the sheet has 1 row
        And the town of DC reads Exmouth Sands

    Scenario: Every row is shown when the page is opened again

        Given she has deleted the row of GS
        And she has hidden the deleted rows
        When she opens the page again
        Then the row of GS is struck through
        And no deleted row is hidden

Rule: Copy takes the rows she can see

    Scenario: A hidden row between the rows she selected is left out

        Given she has deleted the row of GS
        And she has hidden the deleted rows
        When she selects from the name of DC to the address of HC
        And she copies what she has selected
        Then a spreadsheet receives the cells
        ------------------------
        Devon Cliffs      | Sandy Bay
        Haggerston Castle | Beal
        ------------------------

Rule: Paste, fill, clear and cut are refused across a hidden row, and the sheet counts the row

    Background:

        Given she has deleted the row of GS
        And she has hidden the deleted rows

    Scenario: Copied cells that would cross the hidden row

        Given she has copied these cells from a spreadsheet
        -------------------------
        Devon Cliffs Resort
        Haggerston Castle Resort
        -------------------------
        When she selects the name of DC
        And she pastes
        Then the sheet reports 0 of 2 cells pasted, with 1 hidden row
        And the name of DC reads Devon Cliffs
        And the name of HC reads Haggerston Castle

    Scenario: One copied cell over a range that spans the hidden row

        Given she has copied these cells from a spreadsheet
        -------
        Resort
        -------
        When she selects from the name of DC to the name of HC
        And she pastes
        Then the sheet reports 0 of 2 cells pasted, with 1 hidden row
        And the name of DC reads Devon Cliffs

    Scenario: Copied cells that stop short of the hidden row go in

        Given she has copied these cells from a spreadsheet
        --------------------
        Craig Tara Resort
        Devon Cliffs Resort
        --------------------
        When she selects the name of CT
        And she pastes
        Then the name of CT reads Craig Tara Resort
        And the name of DC reads Devon Cliffs Resort

    Scenario: Copied cells that would cross a hidden row and reach a hidden column

        Given she has hidden the address column
        And she has copied these cells from a spreadsheet
        ----------------------------------------
        Devon Cliffs Resort      | Sandy Bay Road
        Haggerston Castle Resort | Beal Road
        ----------------------------------------
        When she selects the name of DC
        And she pastes
        Then the sheet reports 0 of 4 cells pasted, with 1 hidden column and 1 hidden row
        And the name of DC reads Devon Cliffs

    Scenario: Fill down

        When she selects from the name of DC to the name of HC
        And she fills down
        Then the sheet reports 0 of 1 cell filled, with 1 hidden row
        And the name of HC reads Haggerston Castle

    Scenario: The fill handle

        When she selects the name of DC
        And she drags the fill handle to the name of HC
        Then the sheet reports 0 of 1 cell filled, with 1 hidden row
        And the name of HC reads Haggerston Castle

    Scenario: Delete

        When she selects from the name of DC to the name of HC
        And she presses Delete
        Then the sheet reports 0 of 2 cells cleared, with 1 hidden row
        And the name of DC reads Devon Cliffs

    Scenario: Cut

        When she selects from the name of DC to the name of HC
        And she cuts what she has selected
        Then the sheet reports 0 of 2 cells cut, with 1 hidden row
        And a spreadsheet receives nothing
        And the name of DC reads Devon Cliffs

    Scenario: The same cells can be cleared once the deleted rows are shown

        When she shows the deleted rows
        And she selects from the name of DC to the name of HC
        And she presses Delete
        Then the name of DC is blank
        And the name of GS reads Golden Sands
        And the name of HC is blank

Rule: Deleting rows and Revert go ahead across a hidden row

    Scenario: The rows on either side of a hidden row are deleted

        Given she has deleted the row of GS
        And she has hidden the deleted rows
        When she selects from the name of DC to the name of HC
        And she deletes the row
        Then the sheet has 6 rows
        And 3 deleted rows are hidden

    Scenario: Reverting the rows on either side leaves the hidden row deleted

        Given she has changed the town of DC to Exmouth Sands
        And she has deleted the row of GS
        And she has hidden the deleted rows
        When she selects from the code of DC to the town of HC
        And she reverts what she has selected
        Then the town of DC reads Exmouth
        And 1 deleted row is hidden

    Scenario: Reverting the whole sheet brings the hidden rows back

        Given she has deleted the row of GS
        And she has hidden the deleted rows
        When she selects the whole sheet
        And she reverts what she has selected
        Then the sheet has 9 rows
        And the row of GS is not marked
        And 0 deleted rows are hidden

Rule: Find shows the deleted rows when one of them holds a match, so nothing is replaced unseen

    Background:

        Given she has deleted the row of GS
        And she has hidden the deleted rows

    Scenario: A match in a hidden row brings the deleted rows back

        When she looks for Golden
        Then the row of GS is struck through
        And the name of GS is lit as a match
        And no deleted row is hidden

    Scenario: The deleted rows stay hidden while none of them holds a match

        When she looks for Devon
        Then the name of DC is lit as a match
        And 1 deleted row is hidden

    Scenario: Replace all changes the rows she can see and leaves the deleted row as it was

        When she looks for Road
        And she enters Lane as the replacement
        And she replaces every match
        Then the sheet reports 4 of 5 cells replaced
        And the address of CT reads Dunure Lane
        And the address of GS reads Quebec Road
