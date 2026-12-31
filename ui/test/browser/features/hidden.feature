Feature: Hidden columns

She hides the columns she does not need for the work in hand.
What she does to the cells she can see must not change a cell she cannot see.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has added Park

Rule: Copy takes the cells she can see

    Scenario: A hidden column between the cells she selected is left out

        Given she has hidden the address column
        When she selects from the name of DC to the town of DC
        And she copies what she has selected
        Then a spreadsheet receives the cells
        ----------------------
        Devon Cliffs | Exmouth
        ----------------------

Rule: Paste, fill, clear and cut are refused across a hidden column, and the sheet counts the column

    Background:

        Given she has hidden the address column

    Scenario: Copied cells that would reach the hidden column

        Given she has copied these cells from a spreadsheet
        ----------------------------------------------------
        Devon Cliffs Resort | Sandy Bay Road | Exmouth Sands
        ----------------------------------------------------
        When she selects the name of DC
        And she pastes
        Then the sheet reports 0 of 3 cells pasted, with 1 hidden column
        And the name of DC reads Devon Cliffs
        And the sheet has no address column

    Scenario: One copied cell over a range that spans the hidden column

        Given she has copied these cells from a spreadsheet
        -------
        Exmouth
        -------
        When she selects from the name of DC to the town of DC
        And she pastes
        Then the sheet reports 0 of 2 cells pasted, with 1 hidden column
        And the name of DC reads Devon Cliffs

    Scenario: Copied cells that stop short of the hidden column go in

        Given she has copied these cells from a spreadsheet
        -------------------
        Devon Cliffs Resort
        -------------------
        When she selects the name of DC
        And she pastes
        Then the name of DC reads Devon Cliffs Resort

    Scenario: Fill down

        When she selects from the name of DC to the town of GS
        And she fills down
        Then the sheet reports 0 of 2 cells filled, with 1 hidden column
        And the town of GS reads Mablethorpe

    Scenario: The fill handle

        When she selects the name of DC
        And she drags the fill handle to the town of DC
        Then the sheet reports 0 of 1 cell filled, with 1 hidden column
        And the town of DC reads Exmouth

    Scenario: Delete

        When she selects from the name of DC to the town of DC
        And she presses Delete
        Then the sheet reports 0 of 2 cells cleared, with 1 hidden column
        And the name of DC reads Devon Cliffs

    Scenario: Clear on the toolbar, with a whole row selected

        Given she has hidden the county column
        When she selects the row of DC
        And she clears the cells she has selected
        Then the sheet reports 0 of 7 cells cleared, with 2 hidden columns
        And the name of DC reads Devon Cliffs

    Scenario: Cut

        When she selects from the name of DC to the town of DC
        And she cuts what she has selected
        Then the sheet reports 0 of 2 cells cut, with 1 hidden column
        And a spreadsheet receives nothing
        And the name of DC reads Devon Cliffs

    Scenario: The same cells can be cleared once the column is shown

        When she selects from the name of DC to the town of DC
        And she presses Delete
        And she shows the hidden columns
        And she selects from the name of DC to the town of DC
        And she presses Delete
        Then the name of DC is blank
        And the address of DC is blank
        And the town of DC is blank

Rule: Revert and deleting a row go ahead across a hidden column

    Scenario: Reverting a whole row puts back its hidden cell too

        Given she has changed the address of DC to Sandy Bay Road
        And she has changed the town of DC to Exmouth Sands
        And she has hidden the address column
        When she selects the row of DC
        And she reverts what she has selected
        And she shows the hidden columns
        Then the address of DC reads Sandy Bay
        And the town of DC reads Exmouth

    Scenario: A row with a hidden cell is deleted whole

        Given she has hidden the address column
        When she selects the row of DC
        And she deletes the row
        Then the row of DC is marked as deleted
