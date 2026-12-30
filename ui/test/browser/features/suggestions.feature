Feature: Suggestions

Reference data repeats values, so a cell suggests the values its column already holds as she types.
A suggestion is only an offer, and the cell keeps what she typed unless she takes one.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027

Rule: A text field suggests the values of its column that start with what she typed

    Background:

        Given she has added Park

    Scenario: The values are in alphabetical order

        When she selects the county of DC
        And she types N
        Then the cell suggests
        ------
        Norfolk
        North Yorkshire
        Northumberland
        ------

    Scenario: Each further key narrows the list

        When she selects the county of DC
        And she types Nort
        Then the cell suggests
        ------
        North Yorkshire
        Northumberland
        ------

    Scenario: Small letters find a value that starts with a capital

        When she selects the county of DC
        And she types dor
        Then the cell suggests
        ------
        Dorset
        ------

    Scenario: A value that two parks hold is suggested once

        When she selects the county of DC
        And she types L
        Then the cell suggests
        ------
        Lincolnshire
        ------

    Scenario: The value the cell holds is not suggested back to it

        When she selects the county of RP
        And she types D
        Then the cell suggests
        ------
        Devon
        ------

    Scenario: A value she has typed in another row is suggested

        Given she has changed the county of GS to Nottinghamshire
        When she selects the county of DC
        And she types No
        Then the cell suggests
        ------
        Norfolk
        North Yorkshire
        Northumberland
        Nottinghamshire
        ------

    Scenario: F2 suggests nothing until she changes the text

        Given she has changed the county of RP to Devonshire
        When she selects the county of DC
        And she presses F2
        Then the cell suggests nothing
        When she types s
        Then the cell suggests
        ------
        Devonshire
        ------

    Scenario: Nothing is suggested when no value starts with what she typed

        When she selects the county of DC
        And she types Corn
        Then the cell suggests nothing

Rule: A list shows five values and counts the rest

    Scenario: The sixth model that starts with A is counted and not shown

        Given she has added Model
        And she has changed the name of RIO to Atlas Rio
        When she selects the name of VER
        And she types A
        Then the cell suggests
        ------
        ABI Ambleside
        ABI Arizona
        ABI Beverley
        Atlas Festival
        Atlas Moonstone
        ------
        And the list ends with 1 more

Rule: The cell keeps what she typed unless she takes a suggestion

    Background:

        Given she has added Park
        And she has selected the county of DC

    Scenario: Return keeps what she typed when she has not moved into the list

        When she types Dor
        Then the cell suggests
        ------
        Dorset
        ------
        And the list is on none of its values
        When she presses Return
        Then the county of DC reads Dor

    Scenario: The down arrow moves into the list, and Return takes the value it is on

        When she types N
        And she presses the down arrow
        Then the list is on Norfolk
        When she presses the down arrow
        And she presses Return
        Then the county of DC reads North Yorkshire
        And she is on the county of GS

    Scenario: The up arrow goes back from the first value to what she typed

        When she types N
        And she presses the down arrow
        And she presses the up arrow
        Then the list is on none of its values
        When she presses Return
        Then the county of DC reads N

    Scenario: A click takes a value

        When she types L
        And she picks Lincolnshire from the list
        Then the county of DC reads Lincolnshire
        And she is on the county of GS

    Scenario: With no list, the down arrow finishes the edit and moves down a row

        When she types Cornwall
        And she presses the down arrow
        Then the county of DC reads Cornwall
        And she is on the county of GS

Rule: Only a text field suggests the values of its column

    Scenario: A field that holds [Kind] suggests nothing

        Given she has added [Entity]
        When she selects [Cell]
        And she types [Text]
        Then the cell suggests nothing

        Where:
            Kind     | Entity | Cell               | Text
            a number | Model  | the berths of FES  | 6
            a date   | Park   | the opened of HC   | 19

    Scenario: An enum field offers the values of its enum, whether a park holds them or not

        Given she has added Park
        When she selects the region of DC
        And she types n
        Then she is offered the values
        ------
        North East
        North West
        ------

Rule: A key suggests values only when it is made of several fields

    Scenario: The key of Park is one field, and suggests nothing

        Given she has added Park
        And she has added a row beneath DC
        When she types D
        Then the cell suggests nothing

    Scenario: A field of the key of Park Amenity suggests its values, whichever park the row is for

        Given she has added Park Amenity
        When she copies row 1
        Then she is on the amenity_code of row 2
        When she types SP
        Then the cell suggests
        ------
        SPLASH_ZONE
        SPORTS_COURTS
        ------

Rule: The list opens where she can see all of it

    Scenario: Beside the last row in view, the list opens above the cell

        Given she has added Model
        And MOO is the last row in view
        When she selects the name of MOO
        And she types Atlas F
        Then the cell suggests
        ------
        Atlas Festival
        ------
        And the whole list is in view
