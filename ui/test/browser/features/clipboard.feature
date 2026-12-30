Feature: Copy, paste and fill

Most of what she enters is already in a spreadsheet.
She copies cells between the spreadsheet and the sheet, and fills a value into the cells beside it.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has added Park

Rule: Copy gives a spreadsheet the cells she has selected

    Scenario: A range arrives cell for cell

        When she selects from the name of DC to the address of GS
        And she copies what she has selected
        Then a spreadsheet receives the cells
        ------------------------
        Devon Cliffs | Sandy Bay
        Golden Sands | Quebec Road
        ------------------------

    Scenario: A hidden column between the cells she selected goes with them

        Given she has hidden the address column
        When she selects from the name of DC to the town of DC
        And she copies what she has selected
        Then a spreadsheet receives the cells
        ----------------------------------
        Devon Cliffs | Sandy Bay | Exmouth
        ----------------------------------

    Scenario: Cut also empties the cells, and one undo fills them again

        When she selects from the name of DC to the address of GS
        And she cuts what she has selected
        Then a spreadsheet receives the cells
        ------------------------
        Devon Cliffs | Sandy Bay
        Golden Sands | Quebec Road
        ------------------------
        And the name of DC is blank
        And the address of GS is blank
        When she undoes her last change
        Then the name of DC reads Devon Cliffs
        And the address of GS reads Quebec Road

    Scenario: What she copies from one row can be pasted into another

        When she selects from the address of DC to the town of DC
        And she copies what she has selected
        And she selects the address of GS
        And she pastes
        Then the address of GS reads Sandy Bay
        And the town of GS reads Exmouth

Rule: Paste goes in cell for cell from the cell she is on

    Scenario: Copied cells replace what was there, and one undo takes them all back

        Given she has copied these cells from a spreadsheet
        ----------------------------------------
        Devon Cliffs Resort | Sandy Bay Road
        Golden Sands Resort | Quebec Road North
        ----------------------------------------
        When she selects the name of DC
        And she pastes
        Then the name of DC reads Devon Cliffs Resort
        And the name of DC is dark
        And the address of GS reads Quebec Road North
        When she undoes her last change
        Then the name of DC reads Devon Cliffs
        And the address of GS reads Quebec Road

    Scenario: A blank cell empties the cell it lands on

        Given she has copied these cells from a spreadsheet
        ------------------------------------
        Devon Cliffs Resort |  | Exmouth Sands
        ------------------------------------
        When she selects the name of DC
        And she pastes
        Then the address of DC is blank
        And the town of DC reads Exmouth Sands

    Scenario: A heading among the copied cells is a value like any other

        Given she has copied these cells from a spreadsheet
        --------------
        address
        Sandy Bay Road
        --------------
        When she selects the name of DC
        And she pastes
        Then the name of DC reads address
        And the name of GS reads Sandy Bay Road

    Scenario: Cells that run past the last row add rows

        Given she has copied these cells from a spreadsheet
        ------------------
        SS | Seashore Park
        TB | Thornwick Bay
        WB | Whitley Bay
        ------------------
        When she selects the code of SS
        And she pastes
        Then the name of SS reads Seashore Park
        And the name of WB reads Whitley Bay
        And the row of TB is marked as added
        And the row of TB is beneath the row of SS
        And the sheet has 11 rows

    Scenario: A hidden column is written to, and comes back into view

        Given she has hidden the address column
        And she has copied these cells from a spreadsheet
        ----------------------------------------------------
        Devon Cliffs Resort | Sandy Bay Road | Exmouth Sands
        ----------------------------------------------------
        When she selects the name of DC
        And she pastes
        Then the address of DC reads Sandy Bay Road
        And the town of DC reads Exmouth Sands

    Scenario: One copied cell goes into every cell she has selected

        Given she has copied these cells from a spreadsheet
        ----------
        East Coast
        ----------
        When she selects from the county of DC to the county of HC
        And she pastes
        Then the county of DC reads East Coast
        And the county of GS reads East Coast
        And the county of HC reads East Coast

    Scenario: With changed rows only, the cells go into the rows she can see

        Given she has changed the name of DC to Devon Cliffs Resort
        And she has changed the name of HC to Haggerston
        And she has chosen to see changed rows only
        And she has copied these cells from a spreadsheet
        -------------
        Exmouth Sands
        Berwick
        -------------
        When she selects the town of DC
        And she pastes
        Then the town of HC reads Berwick
        And the sheet has 2 rows

Rule: A cell that cannot take its value is passed over, and the rest go in

    Scenario: The key of a row in force

        Given she has copied these cells from a spreadsheet
        ------------------------
        XX | Devon Cliffs Resort
        ------------------------
        When she selects the code of DC
        And she pastes
        Then the name of DC reads Devon Cliffs Resort
        And the sheet reports 1 of 2 cells pasted

    Scenario: A deleted row

        Given she has deleted the row of GS
        And she has copied these cells from a spreadsheet
        -------------------
        Devon Cliffs Resort
        Golden Sands Resort
        Haggerston
        -------------------
        When she selects the name of DC
        And she pastes
        Then the name of GS reads Golden Sands
        And the name of HC reads Haggerston
        And the sheet reports 2 of 3 cells pasted

    Scenario: A cell to the right of the last column

        Given she has copied these cells from a spreadsheet
        -----------------------
        1956-06-01 | South West
        -----------------------
        When she selects the opened of DC
        And she pastes
        Then the opened of DC reads 1956-06-01
        And the sheet reports 1 of 2 cells pasted

    Scenario: A value outside the list of an enum goes in, and is marked as failing

        Given she has copied these cells from a spreadsheet
        --------
        Cornwall
        --------
        When she selects the region of DC
        And she pastes
        Then the region of DC reads Cornwall
        And the region of DC is marked as failing

Rule: She is warned of unwanted characters before they are pasted

    Scenario: [Copied] is reported as [Class]

        Given she has copied [Copied] from a spreadsheet
        When she selects the name of DC
        And she pastes
        Then she is warned of [Class] in 1 cell, and of nothing else

        Where:
            Copied                                       | Class
            Devon Cliffs Resort with a space at the end  | spaces at the start or end
            Devon Cliffs Resort with non-breaking spaces | invisible characters
            Devon Cliffs Resort in curly quotes          | typographic characters

    Scenario: Each class is fixed unless she says otherwise

        Given she has copied Devon Cliffs Resort in curly quotes from a spreadsheet
        When she selects the name of DC
        And she pastes
        And she goes ahead with the paste
        Then the name of DC reads "Devon Cliffs Resort"

    Scenario: A class she chooses not to fix is pasted as it was

        Given she has copied Devon Cliffs Resort in curly quotes from a spreadsheet
        When she selects the name of DC
        And she pastes
        And she chooses not to fix typographic characters
        And she goes ahead with the paste
        Then the name of DC reads “Devon Cliffs Resort”

    Scenario: Cancelling pastes nothing

        Given she has copied Devon Cliffs Resort in curly quotes from a spreadsheet
        When she selects the name of DC
        And she pastes
        And she cancels the paste
        Then the name of DC reads Devon Cliffs
        And the name of DC is grey

    Scenario: A line break inside a cell is wanted

        Given she has copied a cell from a spreadsheet with the lines
        ---------
        Sandy Bay
        Exmouth
        ---------
        When she selects the address of DC
        And she pastes
        Then the address of DC has the lines
        ---------
        Sandy Bay
        Exmouth
        ---------

    Scenario: What she types is not checked

        When she changes the name of DC to Devon Cliffs…
        Then the name of DC reads Devon Cliffs…

Rule: Fill down gives the rows beneath the top row its values

    Scenario: It waits until she has selected more than one row

        When she selects the county of DC
        Then she cannot fill down

    Scenario: The top row fills the rest, and one undo takes it back

        When she selects from the county of DC to the county of HC
        And she fills down
        Then the county of GS reads Devon
        And the county of HC reads Devon
        When she undoes her last change
        Then the county of GS reads Lincolnshire
        And the county of HC reads Northumberland

    Scenario: The keys for fill down do the same

        When she selects from the county of DC to the county of GS
        And she presses the keys for fill down
        Then the county of GS reads Devon

    Scenario: The key of a row in force is not filled

        When she selects from the code of DC to the name of GS
        And she fills down
        Then the name of GS reads Devon Cliffs
        And the row of GS is not marked as a duplicate

Rule: The fill handle fills the cells it is dragged over

    Scenario: Dragged [Direction], it fills [Filled] with [Value]

        When she selects [From]
        And she drags the fill handle to [To]
        Then [Filled] reads [Value]

        Where:
            Direction | From             | To                 | Filled            | Value
            down      | the county of DC | the county of HC   | the county of HC  | Devon
            up        | the county of HC | the county of DC   | the county of DC  | Northumberland
            right     | the town of DC   | the postcode of DC | the county of DC  | Exmouth
            left      | the town of DC   | the name of DC     | the address of DC | Exmouth

    Scenario: A range repeats in the cells it is dragged over

        When she selects from the county of DC to the county of GS
        And she drags the fill handle to the county of KP
        Then the county of HC reads Devon
        And the county of KP reads Lincolnshire

    Scenario: One undo takes back everything it filled

        Given she has selected the county of DC
        When she drags the fill handle to the county of HC
        And she undoes her last change
        Then the county of GS reads Lincolnshire
        And the county of HC reads Northumberland
