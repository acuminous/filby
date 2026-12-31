Feature: Sheets

Each tab of the Workbook holds a sheet, with a row for each record of the entity and a column for each of its fields.
She moves around the sheet, and arranges its columns, as she would in a spreadsheet.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027

Rule: A sheet longer than the window scrolls beneath its headings

    Background:

        Given she has added Park Amenity

    Scenario: Scrolling to the end shows the last rows, with the headings still in view

        Then the sheet has 55 rows
        And she sees row 1
        When she scrolls to the end of the sheet
        Then she sees row 55
        But she does not see row 1
        And she still sees the headings park_code and amenity_code

    Scenario: The keyboard goes straight to the last row

        When she goes to the last row with the keyboard
        Then she sees row 55
        And the cell she is on is in row 55

Rule: A column is as wide as she makes it

    Background:

        Given she has added Park

    Scenario: Dragging the edge of a heading widens its column

        When she drags the edge of the name heading to the right
        Then the name column is wider than the address column

    Scenario: Double clicking the edge of a heading fits the column to its longest value

        When she double clicks the edge of the address heading
        Then the address column is narrower than the name column
        And the address column shows the whole of Primrose Valley Road

Rule: Frozen keys stay in view when a wide sheet is scrolled sideways

    Background:

        Given she has added Model

    Scenario: The key stays beside the last column

        When she scrolls the sheet sideways to the end
        Then she sees the vat_code column
        And she sees the code column

    Scenario: A key that is not frozen scrolls away

        Given she has stopped freezing the keys
        When she scrolls the sheet sideways to the end
        Then she sees the vat_code column
        But she does not see the code column

Rule: An arrow at each side counts the columns that are off screen

    Scenario: Following an arrow brings one more column into view

        Given her window is 1280 by 720
        And she has added Model
        Then she is told that there are 5 more columns to the right
        When she follows the arrow to the right
        Then she is told that there are 4 more columns to the right
        And she is told that there is 1 more column to the left

Rule: An entity opens with the widths and zoom she last left it with, and with every column shown

    Scenario: Widths and zoom are kept when the page is opened again

        Given she has added Park
        And she has dragged the edge of the name heading to the right
        And she has zoomed the sheet to 150%
        When she opens the page again
        Then the name column is wider than the address column
        And the sheet is zoomed to 150%

    Scenario: A hidden column is shown when the page is opened again

        Given she has added Park
        And she has hidden the region column
        When she opens the page again
        Then the sheet has a region column

Rule: Zoom keeps each heading over its column and each row number beside its row

    Scenario: At [Zoom] the headings and row numbers line up with the cells

        Given she has added Park
        When she zooms the sheet to [Zoom]
        Then each heading is over its column
        And each row number is beside its row

        Where:
            Zoom
            50%
            200%
