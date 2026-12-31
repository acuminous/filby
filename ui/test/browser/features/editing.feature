Feature: Editing

She changes the rows of a sheet by typing over them, as she would in a spreadsheet.
A value in force is grey, and a value she has typed is dark.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027

Rule: Typing on a cell replaces its value

    Background:

        Given she has added Park

    Scenario: Return keeps what she typed and moves down a row

        When she selects the name of DC
        And she types Devon Cliffs Resort
        And she presses Return
        Then the name of DC reads Devon Cliffs Resort
        And the name of DC is dark
        And she is on the name of GS

    Scenario: Tab keeps what she typed and moves to the right

        When she selects the name of DC
        And she types Devon Cliffs Resort
        And she presses Tab
        Then the name of DC reads Devon Cliffs Resort
        And she is on the address of DC

    Scenario: A slash goes into the cell, although it takes her to the search box from elsewhere on the page

        When she selects the address of DC
        And she types /Sandy Bay
        And she presses Return
        Then the address of DC reads /Sandy Bay

    Scenario: Escape gives up what she typed

        When she selects the name of DC
        And she types Devon Cliffs Resort
        And she presses Escape
        Then the name of DC reads Devon Cliffs
        And the name of DC is grey
        And she is on the name of DC

    Scenario: Typing the value in force puts the cell back to grey

        Given she has changed the name of DC to Devon Cliffs Resort
        When she changes the name of DC to Devon Cliffs
        Then the name of DC is grey

    Scenario: Finishing with nothing in the cell leaves it blank

        When she selects the name of DC
        And she presses F2
        And she deletes what the cell holds
        And she presses Return
        Then the name of DC is blank

Rule: F2 or a double click edits the value that is there

    Background:

        Given she has added Park

    Scenario: F2 lets her add to the value

        When she selects the address of DC
        And she presses F2
        And she types side
        And she presses Return
        Then the address of DC reads Sandy Bayside

    Scenario: A double click lets her add to the value

        When she double clicks the town of DC
        And she types -on-Sea
        And she presses Return
        Then the town of DC reads Exmouth-on-Sea

Rule: The bar above the sheet follows the cell she is on

    Background:

        Given she has added Park

    Scenario: The bar shows what she is typing

        When she selects the name of DC
        And she types Devon Cl
        Then the bar above the sheet shows Devon Cl

    Scenario: The value in force is shown beside a value she has changed

        Given she has changed the name of DC to Devon Cliffs Resort
        When she selects the name of DC
        Then the bar above the sheet shows Devon Cliffs Resort
        And it shows that Devon Cliffs is in force

Rule: Option with Return puts a line break in a cell

    Scenario: The row grows to show both lines

        Given she has added Park
        When she selects the address of DC
        And she types Sandy Bay
        And she presses Option with Return
        And she types Littleham
        And she presses Return
        Then the address of DC has the lines
        ------
        Sandy Bay
        Littleham
        ------
        And the row of DC is taller than the row of GS

Rule: A value in force that runs over several lines is shown on its lines

    Background:

        Given she has added Model

    Scenario: The row is as tall as the lines of its description

        Then the description of VER has the lines
        -------------------------------------------
        Entry level caravan with no fitted heating.
        Two bedrooms and a shower room.
        -------------------------------------------
        And the row of RIO is taller than the row of VER

    Scenario: A line she adds goes beneath the others

        When she selects the description of VER
        And she presses F2
        And she presses Option with Return
        And she types Sold without furniture.
        And she presses Return
        Then the description of VER has the lines
        -------------------------------------------
        Entry level caravan with no fitted heating.
        Two bedrooms and a shower room.
        Sold without furniture.
        -------------------------------------------
        And the description of VER is dark

    Scenario: The lines are copied as one cell

        When she selects the description of VER
        And she copies what she has selected
        Then a spreadsheet receives one cell with the lines
        -------------------------------------------
        Entry level caravan with no fitted heating.
        Two bedrooms and a shower room.
        -------------------------------------------

    Scenario: What she copies from one description can be pasted into another

        When she selects the description of RIO
        And she copies what she has selected
        And she selects the description of VER
        And she pastes
        Then the description of VER has the lines
        ----------------------------------------
        Open plan lounge with a gas fire.
        Galley kitchen and a family shower room.
        A first caravan for a small family.
        ----------------------------------------

    Scenario: Typing over the description leaves one line, and the row shrinks to it

        When she changes the description of RIO to A first caravan.
        Then the row of VER is taller than the row of RIO

Rule: Clearing leaves the selected cells blank

    Background:

        Given she has added Park

    Scenario: Delete clears the cell she is on

        When she selects the town of DC
        And she presses Delete
        Then the town of DC is blank

    Scenario: Clear on the toolbar clears every cell of a range

        When she selects from the town of DC to the county of GS
        And she clears the cells she has selected
        Then the town of DC is blank
        And the county of DC is blank
        And the town of GS is blank
        And the county of GS is blank
        But the town of HC reads Berwick-upon-Tweed

Rule: The key of a row in force cannot be changed

    Background:

        Given she has added Park
        And she has selected the code of DC

    Scenario: Typing on a key does nothing

        When she types XX
        Then nothing is being edited
        And the code of DC reads DC

    Scenario: F2 on a key does nothing

        When she presses F2
        Then nothing is being edited

    Scenario: Delete leaves a key as it was

        When she presses Delete
        Then the code of DC reads DC

Rule: A cell of an enum field takes only the values of its enum

    Background:

        Given she has added Park
        And she has selected the region of DC

    Scenario: The list of values narrows as she types

        When she types s
        Then she is offered the values
        ------
        Scotland
        South East
        South West
        ------

    Scenario: Return takes the value the list has narrowed to

        When she types wa
        And she presses Return
        Then the region of DC reads Wales

    Scenario: A value can be chosen from the list

        When she presses F2
        And she chooses Yorkshire from the values offered
        Then the region of DC reads Yorkshire

    Scenario: A value outside the enum is refused, and every value is offered again

        When she types Cornwall
        And she presses Return
        Then what she typed is refused
        And she is offered the values
        ------
        Scotland
        North East
        Yorkshire
        North West
        Wales
        Midlands
        East
        South East
        South West
        ------
        When she presses Escape
        Then the region of DC reads South West

Rule: A field of any type takes what she types

    Scenario: [Entity] takes a value for a field of type [Type]

        Given she has added [Entity]
        When she changes [Cell] to [Value]
        Then [Cell] reads [Value]
        And [Cell] is dark

        Where:
            Entity | Type         | Cell                     | Value
            Model  | TEXT         | the name of AMB          | ABI Ambleside Lodge
            Model  | INTEGER      | the berths of AMB        | 8
            Model  | NUMERIC(4,1) | the length of AMB        | 38.5
            Model  | BOOLEAN      | the double_glazed of AMB | false
            Model  | heating      | the heating of AMB       | Electric
            Park   | DATE         | the opened of DC         | 1955-06-01
