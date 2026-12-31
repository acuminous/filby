Feature: Projections

A projection is a view of the reference data that an application can request.
Filby UI lists the projections of an environment, and shows the documents of each one as they stood at any change set.

Background:

    Given Rose is using the Staging environment of Park DB

Rule: A projection is found in the list of projections and opened from its row

    Scenario: Each projection is listed with its description and the entity at its root

        When she lists the projections
        Then she sees 8 projections, including
        ----------------------------------------------------------------------------------------------
        Projection | Description                                                         | Root
        Beaches v1 | The beaches the parks reach, with their surfaces                    | Beach v1
        Tides v1   | High and low tides at each beach, with the height of each in metres | Beach Tide v1
        ----------------------------------------------------------------------------------------------

    Scenario: A projection is opened by its [Part]

        Given she has listed the projections
        When she picks Beaches v1 by its [Part]
        Then she is shown the Beaches v1 projection

        Where:
            Part
            name
            description
            number of change sets

    Scenario: The root entity in a projection's row opens the entity and not the projection

        Given she has listed the projections
        When she picks Manufacturer v1, the root entity of Catalogue v1
        Then she is shown the Manufacturer v1 entity

Rule: A projection is read as it stood at a change set

    Scenario: The timeline lists the change sets that altered a projection, newest first

        When she looks at the Catalogue v1 projection
        Then she sees its timeline, newest first
        --------------------------------------------------------------
        Change set | Description                   | Effective from
        12         | 2027 catalogue and price list | 1 Jan 2027, 00:00
        7          | 2026 catalogue and price list | 1 Jan 2026, 00:00
        4          | 2025 catalogue and price list | 1 Jan 2025, 00:00
        --------------------------------------------------------------

    Scenario: A document is listed with the number of rows in each of its nests

        When she looks at the Grades v1 projection at change set 7, for the code Gold
        Then she sees the document
        --------------------------
        code | models | attributes
        Gold | 6      | 5
        --------------------------

    Scenario: The JSON view shows the request an application would make, and its response

        Given she is looking at the Grades v1 projection at change set 7, for the code Gold
        When she asks for the JSON view
        Then she is shown the request GET /api/projections/Grades/v1?code=Gold&fby_change_set_id=7
        And the response beneath it holds 1 document, with the code Gold

Rule: A projection can be read without some of what its documents hold

    Background:

        Given she is looking at the Grades v1 projection at change set 7, for the code Gold

    Scenario: A nest that is left out is gone from each document

        When she leaves out the attributes
        Then each document in the response holds its code and models alone

    Scenario: A nest that was left out is put back

        Given she has left out the attributes
        When she puts back what she left out
        Then she sees the document
        --------------------------
        code | models | attributes
        Gold | 6      | 5
        --------------------------

    Scenario: A nest that is asked for alone comes with the key of each document

        When she asks for the attributes alone
        Then each document in the response holds its code and attributes alone

    Scenario: The request an application would make names what is left out

        Given she has left out the attributes
        When she asks for the JSON view
        Then she is shown the request GET /api/projections/Grades/v1?code=Gold&fby_change_set_id=7&fby_exclude=attributes
