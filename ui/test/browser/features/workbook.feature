Feature: Workbook

The Workbook is where someone enters a change set by hand.
She says when the change takes effect and what it is for, then opens each entity she wants to change in a tab of its own.

Background:

    Given Rose is using the Staging environment of Park DB

Rule: The Workbook is offered under Edit, above the environments of a space, to someone who has signed in

    Scenario: Someone who has not signed in is not offered the Workbook

        Given she has not signed in
        Then Park DB does not offer her the Workbook

    Scenario: Signing in offers the Workbook under Edit, and in no environment

        When she signs in
        Then Park DB offers her the Workbook under Edit, above its environments
        But the Staging environment of Park DB does not list the Workbook
        And the Production environment of Park DB does not list the Workbook

    Scenario: Edit closes and opens as an environment does

        Given she has signed in
        When she closes Edit
        Then Park DB keeps the Workbook out of sight
        When she opens Edit
        Then Park DB offers her the Workbook under Edit, above its environments

    Scenario: She reaches the Workbook with the keyboard alone

        Given she has signed in
        When she closes Edit with the keyboard
        Then Park DB keeps the Workbook out of sight
        When she opens Edit with the keyboard
        And she chooses the Workbook with the keyboard
        Then she is in the Workbook

Rule: A new workbook is in the drafting time zone, whatever time her computer keeps

    Background:

        Given her computer keeps time in Europe/London
        And the drafting time zone is America/New_York

    Scenario: A new workbook takes effect at midnight, in the drafting time zone

        Given she has signed in
        When she opens the Workbook
        Then the workbook takes effect at 00:00 in America/New_York

    Scenario: She can put a workbook in another time zone

        Given she has signed in
        And she has opened the Workbook
        When she says that the workbook is in Asia/Tokyo
        Then the workbook takes effect at 00:00 in Asia/Tokyo

    Scenario: She cannot change the time zone once the choice has been removed

        Given nobody may choose the time zone of a workbook
        And she has signed in
        When she opens the Workbook
        Then the workbook takes effect at 00:00 in America/New_York
        And she cannot change the time zone of the workbook

Rule: A workbook says when its change takes effect and what it is for before it holds any entity

    Background:

        Given she has signed in
        And she has opened the Workbook

    Scenario: No entity can be added until the workbook has a date and a description

        Then she cannot add an entity
        When she says that the workbook takes effect on 1 June 2027
        Then she still cannot add an entity
        When she describes the workbook as 2027 prices
        Then she can add an entity

    Scenario: Times are shown in the time zone of the workbook

        When she says that the workbook is in America/New_York
        Then she is told that times are shown in America/New_York

Rule: Each entity opens in a tab

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027

    Scenario: A workbook starts with no tabs

        Then the workbook has no tabs

    Scenario: An entity opens in a new tab after the others, and its tab is the one on show

        When she adds Park
        And she adds Beach
        Then the workbook has the tabs
        ------
        Park
        Beach
        ------
        And Beach is the tab on show

    Scenario: An entity that is open is not offered again

        When she adds Park
        Then she is not offered Park
        But she is offered Beach

    Scenario: Dragging a tab past another puts it there

        Given she has added Park, Beach and Grade
        When she drags Park past Grade
        Then the workbook has the tabs
        ------
        Beach
        Grade
        Park
        ------

    Scenario: A tab with no changes is removed without asking

        Given she has added Park and Beach
        When she removes Park
        Then the workbook has the tabs
        ------
        Beach
        ------

    Scenario: Tabs that do not fit are brought back one at a time

        Given she has added Accessory, Amenity, Beach, Beach Route, Grade, Grade Attribute, Grade Model, Manufacturer, Model, Park, Park Amenity, Park Model and Park Offer
        Then Accessory is out of view
        And Park Offer is in view
        When she moves back through the tabs to Accessory
        Then Accessory is in view
        But Park Offer is out of view

Rule: An entity with a field of a type the Workbook cannot edit is not opened

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027

    Scenario: Park is not opened when one of its fields is [FieldType]

        Given the opened of Park is declared as [FieldType]
        When she tries to add Park
        Then she is told that Park cannot be opened, because opened is [FieldType]
        And the workbook has no tabs

        Where:
            FieldType
            TIME WITH TIME ZONE
            TIMETZ[]
            INTERVAL
            BYTEA
            POINT
            CIRCLE
            DATE[][]
            MONEY
            CITEXT
            BOX[]

    Scenario: An entity she can edit still opens afterwards

        Given the opened of Park is declared as TIME WITH TIME ZONE
        And she has been told that Park cannot be opened
        When she adds Beach
        Then the workbook has the tabs
        ------
        Beach
        ------

Rule: An entity is not opened while one of its rows in force holds a number that is not finite

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027

    Scenario: Pool is not opened while the temperature of a pool is NaN

        Given the temperature of LAGOON in Pool is NaN
        When she tries to add Pool
        Then she is told that Pool cannot be opened, because a temperature is NaN
        And the workbook has no tabs

    Scenario: An entity she can edit still opens after Pool was not

        Given the temperature of LAGOON in Pool is NaN
        And she has been told that Pool cannot be opened
        When she adds Beach
        Then the workbook has the tabs
        ------
        Beach
        ------

Rule: A tab that holds changes is marked, and removing it asks first

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027
        And she has added Park and Beach

    Scenario: A tab is marked once a value in it has changed

        Then Beach is not marked as changed
        When she changes the name of HEADS_OF_AYR to Heads of Ayr Bay
        Then Beach is marked as changed
        But Park is not marked as changed

    Scenario: The mark goes when the value in force is typed back

        Given she has changed the name of HEADS_OF_AYR to Heads of Ayr Bay
        When she changes the name of HEADS_OF_AYR to Heads of Ayr
        Then Beach is not marked as changed

    Scenario: Removing a tab with changes says how many rows she would lose

        Given she has changed the name of BLACK_ROCK_SANDS to Black Rock
        And she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has changed the name of ROCKLEY_POINT to Rockley
        When she removes Beach
        Then she is asked "Do you really want to remove Beach from the workbook? You will lose changes to 3 rows."
        When she answers Remove
        Then the workbook has the tabs
        ------
        Park
        ------

    Scenario: Rows she has added and deleted count among those she would lose

        Given she has changed the name of HEADS_OF_AYR to Ayr Heads
        And she has deleted the row of ROCKLEY_POINT
        And she has added a row for SALTWICK_BAY beneath HEADS_OF_AYR
        When she removes Beach
        Then she is asked "Do you really want to remove Beach from the workbook? You will lose changes to 3 rows."

    Scenario: Changing her mind keeps the tab and its changes

        Given she has changed the name of HEADS_OF_AYR to Ayr Heads
        When she removes Beach
        And she answers Cancel
        Then Beach is the tab on show
        And the name of HEADS_OF_AYR reads Ayr Heads

Rule: The effective date can move only while every open entity would start from the same rows

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027
        And she has added Park

    Scenario: A date at which Park had the same rows is accepted

        When she says that the workbook takes effect on 1 July 2027
        Then the workbook takes effect on 1 July 2027

    Scenario: A date at which Park had other rows is refused

        When she says that the workbook takes effect on 1 January 2026
        Then she is told that Park has different rows in force on that date
        And the workbook takes effect on 1 June 2027

Rule: Discarding the workbook always asks first

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027
        And she has added Park

    Scenario: Discarding empties the workbook

        When she discards the workbook
        Then she is asked "Do you really want to discard the workbook?"
        When she answers Discard
        Then the workbook has no tabs
        And she cannot add an entity

    Scenario: Changing her mind keeps the workbook

        When she discards the workbook
        And she answers Cancel
        Then the workbook has the tabs
        ------
        Park
        ------

Rule: The workbook can be given more room

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027
        And she has added Park

    Scenario: Maximising hides everything but the tabs and the entity on show

        When she maximises the workbook
        Then she sees nothing but the workbook

    Scenario: Escape does not leave a maximised workbook

        Given she has maximised the workbook
        When she presses Escape
        Then she sees nothing but the workbook

    Scenario: Restoring brings back what maximising hid

        Given she has maximised the workbook
        When she restores the workbook
        Then she sees the menu beside the workbook

    Scenario: Collapsing the menu leaves only the way to bring it back

        When she collapses the menu
        Then the menu holds nothing but the way to expand it
        When she expands the menu
        Then she sees the menu beside the workbook
