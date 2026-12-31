Feature: Lists

A field can hold a list of values, such as the surfaces of a beach.
She edits a list one value at a time, so the order is hers and a value may hold a comma.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has added Beach

Rule: A cell shows the values of its list on one line, and the bar above the sheet shows each apart

    Scenario: The values are in the order of the list

        Then the surfaces of HEADS_OF_AYR lists
        -------
        Sandy
        Pebbles
        -------

    Scenario: The bar shows the values of the cell she is on

        When she selects the surfaces of HEADS_OF_AYR
        Then the bar above the sheet lists
        -------
        Sandy
        Pebbles
        -------

    Scenario: The bar shows the list in force beside the one she has made

        Given she has opened the list of the surfaces of HEADS_OF_AYR
        When she adds Rocky to the list
        And she finishes the list
        Then the bar above the sheet lists
        -------
        Sandy
        Pebbles
        Rocky
        -------
        And it lists what is in force
        -------
        Sandy
        Pebbles
        -------

Rule: She edits a list in a box of its own, which offers the values of an enum

    Background:

        Given she has opened the list of the surfaces of HEADS_OF_AYR

    Scenario: Every value of the enum is offered

        Then she can add the values
        -------
        Sandy
        Shingle
        Pebbles
        Rocky
        -------

    Scenario: A value she adds goes to the end

        When she adds Rocky to the list
        And she finishes the list
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Sandy
        Pebbles
        Rocky
        -------
        And the surfaces of HEADS_OF_AYR is dark

    Scenario: A value can be added twice, as the list allows

        When she adds Sandy to the list
        And she finishes the list
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Sandy
        Pebbles
        Sandy
        -------

    Scenario: A value is changed where it stands

        When she changes the first value to Shingle
        And she finishes the list
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Shingle
        Pebbles
        -------

    Scenario: A value moved [Direction] changes the order

        When she moves the [Position] value [Direction]
        And she finishes the list
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Pebbles
        Sandy
        -------
        And the surfaces of HEADS_OF_AYR is dark

        Where:
            Position | Direction
            second   | up
            first    | down

    Scenario: A value is removed

        When she removes the first value
        And she finishes the list
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Pebbles
        -------

    Scenario: A list put back as it is in force is no longer a change

        Given she has moved the second value up
        And she has finished the list
        And she has opened the list of the surfaces of HEADS_OF_AYR
        When she moves the second value up
        And she finishes the list
        Then the surfaces of HEADS_OF_AYR is grey

    Scenario: Cancelling leaves the list as it was

        When she removes the first value
        And she cancels the list
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Sandy
        Pebbles
        -------
        And the surfaces of HEADS_OF_AYR is grey

    Scenario: One undo takes back everything she did to the list

        Given she has added Rocky to the list
        And she has removed the first value
        And she has finished the list
        When she undoes her last change
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Sandy
        Pebbles
        -------

Rule: The keyboard alone edits a list

    Scenario: A letter typed on the cell opens the box at the value it starts

        When she selects the surfaces of ROCKLEY_POINT
        And she types r
        And she presses Return
        And she presses the keys for done
        Then the surfaces of ROCKLEY_POINT lists
        -------
        Shingle
        Rocky
        -------

    Scenario: Option with the up arrow moves the value she is on

        Given she has opened the list of the surfaces of HEADS_OF_AYR
        And she has gone to the second value
        When she presses Option with the up arrow
        And she presses the keys for done
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Pebbles
        Sandy
        -------

    Scenario: Delete removes the value she is on

        Given she has opened the list of the surfaces of HEADS_OF_AYR
        And she has gone to the first value
        When she presses Delete
        And she presses the keys for done
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Pebbles
        -------

Rule: An empty list and NULL are different values

    Background:

        Given she has opened the list of the surfaces of ROCKLEY_POINT

    Scenario: A list with its last value removed is empty

        When she removes the first value
        And she finishes the list
        Then the surfaces of ROCKLEY_POINT is an empty list
        And the bar above the sheet shows an empty list

    Scenario: NULL in place of the list leaves the cell blank

        When she chooses NULL in place of the list
        And she finishes the list
        Then the surfaces of ROCKLEY_POINT is blank
        And the bar above the sheet shows no list

    Scenario: A list in place of NULL starts empty

        Given she has chosen NULL in place of the list
        And she has finished the list
        And she has opened the list of the surfaces of ROCKLEY_POINT
        When she chooses a list in place of NULL
        And she finishes the list
        Then the surfaces of ROCKLEY_POINT is an empty list

    Scenario: A value added to NULL makes a list

        Given she has chosen NULL in place of the list
        And she has finished the list
        And she has opened the list of the surfaces of ROCKLEY_POINT
        When she adds Sandy to the list
        And she finishes the list
        Then the surfaces of ROCKLEY_POINT lists
        -----
        Sandy
        -----

    Scenario: Delete on the cell sets NULL

        Given she has cancelled the list
        When she presses Delete
        Then the surfaces of ROCKLEY_POINT is blank

Rule: Copy writes a list in braces, as the database does, and paste reads the same

    Scenario: A copied list

        When she selects the surfaces of HEADS_OF_AYR
        And she copies what she has selected
        Then a spreadsheet receives the cells
        ---------------
        {Sandy,Pebbles}
        ---------------

    Scenario: A pasted list replaces the values of the cell

        Given she has copied these cells from a spreadsheet
        ---------------
        {Rocky,Shingle}
        ---------------
        When she selects the surfaces of HEADS_OF_AYR
        And she pastes
        Then the surfaces of HEADS_OF_AYR lists
        -------
        Rocky
        Shingle
        -------

    Scenario: An empty list and a blank cell are pasted as they are

        Given she has copied these cells from a spreadsheet
        -------
        {}

        {Rocky}
        -------
        When she selects the surfaces of HEADS_OF_AYR
        And she pastes
        Then the surfaces of HEADS_OF_AYR is an empty list
        And the surfaces of HUNMANBY_GAP is blank
        And the surfaces of MABLETHORPE lists
        -----
        Rocky
        -----

    Scenario: An empty list and NULL are copied as they are

        Given she has opened the list of the surfaces of HEADS_OF_AYR
        And she has removed the first value
        And she has removed the first value
        And she has finished the list
        And she has set the surfaces of HUNMANBY_GAP to NULL
        When she selects from the surfaces of HEADS_OF_AYR to the surfaces of MABLETHORPE
        And she copies what she has selected
        Then a spreadsheet receives the cells
        -------
        {}

        {Sandy}
        -------

    Scenario: What she copies from one list can be pasted into another

        When she selects the surfaces of HEADS_OF_AYR
        And she copies what she has selected
        And she selects the surfaces of ROCKLEY_POINT
        And she pastes
        Then the surfaces of ROCKLEY_POINT lists
        -------
        Sandy
        Pebbles
        -------

    Scenario: [Copied] is pasted as the one value [Value], which the enum does not list

        Given she has copied these cells from a spreadsheet
        --------
        [Copied]
        --------
        When she selects the surfaces of HEADS_OF_AYR
        And she pastes
        Then the surfaces of HEADS_OF_AYR lists
        -------
        [Value]
        -------
        And the surfaces of HEADS_OF_AYR is marked as failing

        Where:
            Copied                      | Value
            {"Sandy, Pebbles"}          | Sandy, Pebbles
            Sandy, Pebbles              | Sandy, Pebbles
            {"Sea \"glass\" and sand"}  | Sea "glass" and sand

    Scenario: A list that holds a value the enum does not list cannot be finished

        Given she has copied these cells from a spreadsheet
        -----------
        {Sandy,Mud}
        -----------
        And she has selected the surfaces of HEADS_OF_AYR
        And she has pasted
        And she has opened the list of the surfaces of HEADS_OF_AYR
        When she tries to finish the list
        Then the list is refused

    Scenario: It can be finished once she has changed that value

        Given she has copied these cells from a spreadsheet
        -----------
        {Sandy,Mud}
        -----------
        And she has selected the surfaces of HEADS_OF_AYR
        And she has pasted
        And she has opened the list of the surfaces of HEADS_OF_AYR
        When she changes the second value to Rocky
        And she finishes the list
        Then the surfaces of HEADS_OF_AYR lists
        -----
        Sandy
        Rocky
        -----

Rule: A list of text takes whatever she types, such as the other names a park is known by

    Background:

        Given she has added Park

    Scenario: The names are in the order of the list

        Then the also_known_as of CT lists
        ------------
        Heads of Ayr
        Dunure Shore
        ------------

    Scenario: A park with no other name has an empty list

        Then the also_known_as of PV is an empty list

    Scenario: A name she types goes to the end

        Given she has opened the list of the also_known_as of CT
        When she adds the name Ayr Bay to the list
        And she finishes the list
        Then the also_known_as of CT lists
        ------------
        Heads of Ayr
        Dunure Shore
        Ayr Bay
        ------------
        And the also_known_as of CT is dark

    Scenario: A name with a comma in it is one value

        Given she has opened the list of the also_known_as of PV
        When she adds the name Primrose Valley, Filey to the list
        And she finishes the list
        And she selects the also_known_as of PV
        Then the bar above the sheet lists
        ----------------------
        Primrose Valley, Filey
        ----------------------

    Scenario: A name she has typed but not added is kept when she finishes

        Given she has opened the list of the also_known_as of PV
        When she types Filey Bay
        And she finishes the list
        Then the also_known_as of PV lists
        ---------
        Filey Bay
        ---------

    Scenario: A name is changed where it stands

        Given she has opened the list of the also_known_as of CT
        When she changes the second name to Dunure
        And she finishes the list
        Then the also_known_as of CT lists
        ------------
        Heads of Ayr
        Dunure
        ------------

    Scenario: A name with a comma in it is copied in quotes

        Given she has opened the list of the also_known_as of PV
        And she has added the name Primrose Valley, Filey to the list
        And she has finished the list
        When she selects the also_known_as of PV
        And she copies what she has selected
        Then a spreadsheet receives the cells
        --------------------------
        {"Primrose Valley, Filey"}
        --------------------------

Rule: A changed list is a changed row of the change set

    Background:

        Given she has opened the list of the surfaces of HEADS_OF_AYR
        And she has added Rocky to the list
        And she has removed the first value
        And she has finished the list
        And she has described the workbook as Rockier beaches
        And she has asked for a change set

    Scenario: The row is counted once, however many values changed

        Then she is shown what it will change
        ---------------------------------
        Entity | Added | Changed | Deleted
        Beach  | 0     | 1       | 0
        ---------------------------------

    Scenario: The change set is created

        When she creates and proposes it
        Then she is taken to the releases of the Staging environment of Park DB
        And she sees that Rockier beaches has the status Awaiting approval
        And it adds the migration 0014.rockier-beaches.yaml
