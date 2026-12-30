Feature: Entities

An entity holds the records that projections are built from.
Filby UI shows each record as it stood at a change set, and what each change set wrote to it.

Background:

    Given Rose is using the Park DB Staging server

Rule: The timeline of a record lists the change sets that wrote to it

    Scenario: A park that was renamed has the change set that created it and the one that renamed it

        When she looks at the timeline of the Park v1 record with the code RI
        Then she sees its timeline, newest first
        -----------------------------------------------------------------------------
        Change set | Description                               | Effective from
        8          | 2026 season and Richmond becomes Skegness | 1 Mar 2026, 00:00
        3          | Parks                                     | 1 Oct 2024, 01:00
        -----------------------------------------------------------------------------

Rule: The aggregate is the whole record as it stood at a change set

    Scenario: At change set [Change set] the park is named [Name]

        When she looks at the Park v1 record with the code RI at change set [Change set]
        Then she sees the record
        ---------------------------------------------------------------------------------
        code | name   | address        | town     | county       | postcode | region
        RI   | [Name] | Richmond Drive | Skegness | Lincolnshire | PE25 2SE | Midlands
        ---------------------------------------------------------------------------------

        Where:
            Change set | Name
            3          | Richmond
            8          | Skegness

Rule: The delta is what one change set wrote to a record

    Scenario: A change set that renamed a park shows the new name above the one it replaced

        When she looks at what change set 8 wrote to the Park v1 record with the code RI
        Then she sees the record
        ---------------------------------------------------------------------------------
        code | name     | address        | town     | county       | postcode | region
        RI   | Skegness | Richmond Drive | Skegness | Lincolnshire | PE25 2SE | Midlands
        ---------------------------------------------------------------------------------
        And she sees that the change set replaced the name Richmond

    Scenario: The change set that created a park replaced nothing

        When she looks at what change set 3 wrote to the Park v1 record with the code RI
        Then she sees that the change set replaced nothing

    Scenario: Moving from the aggregate to the delta keeps the same record in view

        Given she is looking at the Park v1 record with the code RI at change set 8
        When she asks for the delta
        Then she is still looking at the record with the code RI
        And she sees that the change set replaced the name Richmond
