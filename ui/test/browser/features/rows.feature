Feature: Rows

A change set adds and deletes rows as well as changing them.
She adds, copies and deletes rows, puts back what she has changed, and takes back a mistake.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has added Park

Rule: Add row puts a blank row beneath the one she is on

    Scenario: The new row waits for its key, and stays where it was put

        When she selects the name of DC
        And she adds a row
        And she types TB
        And she presses Tab
        And she types Thornwick Bay
        And she presses Return
        Then the name of TB reads Thornwick Bay
        And the row of TB is beneath the row of DC
        And the sheet has 10 rows

    Scenario: A new row that takes a key in force is marked with the row that has it

        When she selects the name of DC
        And she adds a row
        And she types GS
        And she presses Return
        Then both rows with the key GS are marked as duplicates

Rule: Copy row puts a copy beneath the row, key included

    Scenario: Both rows are marked as duplicates until one of the keys changes

        When she selects the name of DC
        And she copies the row
        Then both rows with the key DC are marked as duplicates
        When she types DL
        And she presses Return
        Then the name of DL reads Devon Cliffs
        And the row of DL is beneath the row of DC
        And the row of DC is not marked as a duplicate
        And the row of DL is not marked as a duplicate

    Scenario: With a key of two fields, she lands on the last of them

        Given she has added Park Amenity
        When she copies row 1
        Then she is on the amenity_code of row 2

Rule: Delete row marks a row in force as deleted, and removes a row she added

    Scenario: A deleted row is struck through and cannot be edited

        When she selects the name of DC
        And she deletes the row
        Then the row of DC is struck through
        When she types Devon
        Then nothing is being edited
        And the name of DC reads Devon Cliffs

    Scenario: A row that is already deleted cannot be deleted again

        Given she has deleted the row of DC
        When she selects the name of DC
        Then she cannot delete the row

    Scenario: A row she added is removed

        Given she has added a row for TB beneath DC
        When she selects the name of TB
        And she deletes the row
        Then the sheet has no row for TB
        And the sheet has 9 rows

Rule: Each row she has touched is marked beside its number

    Scenario: The marks differ in shape as well as in colour

        Given she has changed the name of DC to Devon Cliffs Resort
        And she has deleted the row of GS
        And she has added a row for TB beneath HC
        Then the row of DC is marked as changed, with one bar
        And the row of GS is marked as deleted, with one bar
        And the row of GS is struck through
        And the row of TB is marked as added, with two bars
        But the row of HC is not marked

Rule: Revert puts back whatever she has selected

    Scenario: A changed cell goes back to the value in force

        Given she has changed the name of DC to Devon Cliffs Resort
        When she selects the name of DC
        And she reverts what she has selected
        Then the name of DC reads Devon Cliffs
        And the name of DC is grey
        And the row of DC is not marked

    Scenario: A deleted row comes back

        Given she has deleted the row of DC
        When she selects the name of DC
        And she reverts what she has selected
        Then the row of DC is not marked

    Scenario: An added row is removed when the whole row is selected

        Given she has added a row for TB beneath DC
        When she selects the row of TB
        And she reverts what she has selected
        Then the sheet has no row for TB

    Scenario: One cell of an added row holds nothing to revert

        Given she has added a row for TB beneath DC
        When she selects the code of TB
        Then she cannot revert

    Scenario: Revert is offered only when she has selected a change

        Given she has changed the name of DC to Devon Cliffs Resort
        When she selects the address of DC
        Then she cannot revert
        When she selects the name of DC
        Then she can revert

    Scenario: Selecting everything and reverting resets the tab, and one undo brings it all back

        Given she has changed the name of DC to Devon Cliffs Resort
        And she has deleted the row of GS
        And she has added a row for TB beneath HC
        When she selects the whole sheet
        And she reverts what she has selected
        Then Park is not marked as changed
        And the sheet has 9 rows
        When she undoes her last change
        Then the name of DC reads Devon Cliffs Resort
        And the row of GS is marked as deleted
        And the row of TB is marked as added

Rule: Undo takes back one change, and redo puts it back

    Scenario: A value she typed

        Given she has changed the name of DC to Devon Cliffs Resort
        When she undoes her last change
        Then the name of DC reads Devon Cliffs
        When she redoes it
        Then the name of DC reads Devon Cliffs Resort

    Scenario: A row she added

        Given she has added a row beneath DC
        When she undoes her last change
        Then the sheet has 9 rows
        When she redoes it
        Then the sheet has 10 rows

    Scenario: A row she copied

        Given she has copied the row of DC
        When she undoes her last change
        Then the sheet has 9 rows
        And the row of DC is not marked as a duplicate
        When she redoes it
        Then both rows with the key DC are marked as duplicates

    Scenario: A row she deleted

        Given she has deleted the row of DC
        When she undoes her last change
        Then the row of DC is not marked
        When she redoes it
        Then the row of DC is marked as deleted

    Scenario: A row she added and then removed comes back with what she typed in it

        Given she has added a row for TB beneath DC
        And she has changed the name of TB to Thornwick Bay
        And she has selected the name of TB
        When she deletes the row
        And she undoes her last change
        Then the name of TB reads Thornwick Bay
        And the row of TB is beneath the row of DC

    Scenario: The keys for undo and redo do the same, and take her to the cell

        Given she has changed the name of DC to Devon Cliffs Resort
        And she has selected the town of HC
        When she presses the keys for undo
        Then the name of DC reads Devon Cliffs
        And she is on the name of DC
        When she presses the keys for redo
        Then the name of DC reads Devon Cliffs Resort

    Scenario: While she is typing in a cell, the keys for undo leave the sheet alone

        Given she has changed the name of DC to Devon Cliffs Resort
        When she selects the town of DC
        And she types Exm
        And she presses the keys for undo
        And she presses Escape
        Then the name of DC reads Devon Cliffs Resort
        And the town of DC reads Exmouth

    Scenario: Undo brings the row it changed into view

        Given she has added Park Amenity
        And she has deleted row 1
        And she has scrolled to the end of the sheet
        When she undoes her last change
        Then she sees row 1

Rule: With changed rows only, a row is listed while it holds a change

    Background:

        Given she has changed the name of DC to Devon Cliffs Resort
        And she has changed the name of HC to Haggerston
        And she has chosen to see changed rows only

    Scenario: A row she adds is listed beneath the one she is on

        When she selects the name of DC
        And she adds a row
        And she types TB
        And she presses Return
        Then the sheet has 3 rows
        And the row of TB is beneath the row of DC

    Scenario: A row she reverts leaves the list, and she is on the row that follows

        When she selects the row of DC
        And she reverts what she has selected
        Then the sheet has 1 row
        And she is on the code of HC
