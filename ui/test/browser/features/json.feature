Feature: JSON

A field can hold JSON, such as the marker a map draws for a park.
The cell shows the JSON on one line, and she edits it in a box of its own, set out over several.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has added Park Map Pin

Rule: A cell shows its JSON on one line, and the box sets it out with a line for each property

    Scenario: The cell shows the marker on one line

        Then the marker of HC reads {"icon":"castle","zoom":12}

    Scenario: The box sets the marker out

        When she opens the JSON of the marker of HC
        Then the box holds the JSON
        --------------------
        {
          "icon": "castle",
          "zoom": 12
        }
        --------------------

Rule: She edits JSON in the box

    Background:

        Given she has opened the JSON of the marker of HC

    Scenario: What she writes replaces the marker

        When she writes the JSON
        ------------------------------
        {"icon": "castle", "zoom": 11}
        ------------------------------
        And she finishes the JSON
        Then the marker of HC reads {"icon":"castle","zoom":11}
        And the marker of HC is dark

    Scenario: The properties of in-force JSON written in another order are not a change

        When she writes the JSON
        ------------------------------
        {"zoom": 12, "icon": "castle"}
        ------------------------------
        And she finishes the JSON
        Then the marker of HC is grey

    Scenario: Text that is not JSON cannot be finished

        When she writes the JSON
        ----------------------------
        {"icon": "castle", "zoom": }
        ----------------------------
        And she tries to finish the JSON
        Then the JSON is refused

    Scenario: It can be finished once she has put it right

        Given she has written the JSON
        ----------------------------
        {"icon": "castle", "zoom": }
        ----------------------------
        And she has tried to finish the JSON
        When she writes the JSON
        ------------------------------
        {"icon": "castle", "zoom": 10}
        ------------------------------
        And she finishes the JSON
        Then the marker of HC reads {"icon":"castle","zoom":10}

    Scenario: Cancelling leaves the marker as it was

        When she writes the JSON
        ------------------------------
        {"icon": "castle", "zoom": 11}
        ------------------------------
        And she cancels the JSON
        Then the marker of HC reads {"icon":"castle","zoom":12}
        And the marker of HC is grey

    Scenario: One undo takes back what she wrote

        Given she has written the JSON
        ------------------------------
        {"icon": "castle", "zoom": 11}
        ------------------------------
        And she has finished the JSON
        When she undoes her last change
        Then the marker of HC reads {"icon":"castle","zoom":12}

Rule: Copy writes JSON on one line, and paste reads the same

    Scenario: A copied marker

        When she selects the marker of HC
        And she copies what she has selected
        Then a spreadsheet receives the cells
        ---------------------------
        {"icon":"castle","zoom":12}
        ---------------------------

    Scenario: A pasted marker replaces the one in the cell

        Given she has copied these cells from a spreadsheet
        -----------------------------
        {"icon": "tower", "zoom": 16}
        -----------------------------
        When she selects the marker of HC
        And she pastes
        Then the marker of HC reads {"icon":"tower","zoom":16}

    Scenario: Pasted text that is not JSON is marked as failing

        Given she has copied these cells from a spreadsheet
        ------
        castle
        ------
        When she selects the marker of HC
        And she pastes
        Then the marker of HC is marked as failing

Rule: A row that holds JSON is written to a change set

    Background:

        Given she has opened the JSON of the marker of HC
        And she has written the JSON
        ------------------------------
        {"icon": "castle", "zoom": 11}
        ------------------------------
        And she has finished the JSON
        And she has described the workbook as A closer look at the castle

    Scenario: The row is counted as changed

        When she asks for a change set
        Then she is shown what it will change
        ---------------------------------------
        Entity       | Added | Changed | Deleted
        Park Map Pin | 0     | 1       | 0
        ---------------------------------------

    Scenario: The change set is created

        Given she has asked for a change set
        When she creates and proposes it
        Then she sees that A closer look at the castle has the status Awaiting approval
