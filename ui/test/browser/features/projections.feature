Feature: Projections

A projection is a view of the reference data that an application can request.
Filby UI lists the projections of a server, and shows the documents of each one as they stood at any change set.

Background:

    Given Rose is using the Park DB Staging server

Rule: A projection is found in the list of projections and opened from its row

    Scenario: Each projection is listed with its description and the entity at its root

        When she lists the projections
        Then she sees 8 projections, including
        -----------------------------------------------------------------------------------
        Projection         | Description                                      | Root
        Beaches v1         | The beaches the parks reach, with their surfaces | Beach v1
        Parks (Minimal) v1 | Parks alone, for a list or a picker              | Park v1
        -----------------------------------------------------------------------------------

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

        When she looks at the Parks (Minimal) v1 projection
        Then she sees its timeline, newest first
        -----------------------------------------------------------------------------
        Change set | Description                               | Effective from
        13         | Park opening dates                        | 1 Feb 2027, 00:00
        10         | Greenacres sold                           | 1 Jul 2026, 01:00
        8          | 2026 season and Richmond becomes Skegness | 1 Mar 2026, 00:00
        3          | Parks                                     | 1 Oct 2024, 01:00
        -----------------------------------------------------------------------------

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
        And the response beneath it holds the 1 document with the code Gold
