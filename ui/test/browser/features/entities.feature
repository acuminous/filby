Feature: Entities

An entity holds the records that projections are built from.
Filby UI shows each record as it stood at a change set, and what each change set wrote to it.

Background:

    Given Rose is using the Staging environment of Park DB

Rule: The timeline of a record lists the change sets that wrote to it

    Scenario: A park that was renamed has the change set that created it and the one that renamed it

        When she looks at the timeline of the Park v1 record with the code RI
        Then she sees its timeline, newest first
        --------------------------------------------------------------------------
        Change set | Description                               | Effective from
        8          | 2026 season and Richmond becomes Skegness | 1 Mar 2026, 00:00
        3          | Parks                                     | 1 Oct 2024, 01:00
        --------------------------------------------------------------------------

Rule: The aggregate is the whole record as it stood at a change set

    Scenario: At change set [Change set] the park is named [Name]

        When she looks at the Park v1 record with the code RI at change set [Change set]
        Then she sees the record
        ------------------------------------------------------------------------------
        code | name   | address        | town     | county       | postcode | region
        RI   | [Name] | Richmond Drive | Skegness | Lincolnshire | PE25 2SE | Midlands
        ------------------------------------------------------------------------------

        Where:
            Change set | Name
            3          | Richmond
            8          | Skegness

Rule: The delta is what one change set wrote to a record

    Scenario: A change set that renamed a park shows the new name above the one it replaced

        When she looks at what change set 8 wrote to the Park v1 record with the code RI
        Then she sees the record
        --------------------------------------------------------------------------------
        code | name     | address        | town     | county       | postcode | region
        RI   | Skegness | Richmond Drive | Skegness | Lincolnshire | PE25 2SE | Midlands
        --------------------------------------------------------------------------------
        And she sees that the change set replaced the name Richmond

    Scenario: The change set that created a park replaced nothing

        When she looks at what change set 3 wrote to the Park v1 record with the code RI
        Then she sees that the change set replaced nothing

    Scenario: Moving from the aggregate to the delta keeps the same record in view

        Given she is looking at the Park v1 record with the code RI at change set 8
        When she asks for the delta
        Then she is still looking at the record with the code RI
        And she sees that the change set replaced the name Richmond

Rule: The records of an entity are read a page at a time, in the order of their key

    Background:

        Given she is reading the Beach Tide v1 records at change set 15, 25 to a page

    Scenario: The first page says how many records there are

        Then she sees records 1 to 25 of 9565
        And the first is the tide at BLACK_ROCK_SANDS on 1 Mar 2027 at 02:53
        And there is no page before it

    Scenario: The next page starts after the last record of the page before

        When she turns to the next page
        Then she sees records 26 to 50 of 9565
        And the first is the tide at BLACK_ROCK_SANDS on 7 Mar 2027 at 14:04

    Scenario: Turning back shows the page she left

        Given she has turned on 2 pages
        When she turns back a page
        Then she sees records 26 to 50 of 9565
        And the first is the tide at BLACK_ROCK_SANDS on 7 Mar 2027 at 14:04

    Scenario: Turning back from the second page leaves no page before it

        Given she has turned on 1 page
        When she turns back a page
        Then she sees records 1 to 25 of 9565
        And there is no page before it

    Scenario: She keeps her place when she opens the page again

        Given she has turned on 2 pages
        When she opens the page again
        Then she sees records 51 to 75 of 9565
        And the first is the tide at BLACK_ROCK_SANDS on 14 Mar 2027 at 01:24

    Scenario: Going back in her browser returns her to the records she came from

        Given she has turned on 2 pages
        When she goes back in her browser
        Then she sees records 26 to 50 of 9565

    Scenario: Asking for more records to a page starts again from the first record

        Given she has turned on 2 pages
        When she asks for 50 records to a page
        Then she sees records 1 to 50 of 9565
        And the first is the tide at BLACK_ROCK_SANDS on 1 Mar 2027 at 02:53

Rule: A filter is kept from page to page

    Scenario: The last page of the tides at one beach has no page after it

        Given she is reading the Beach Tide v1 records with the beach_code MABLETHORPE at change set 15, 1000 to a page
        When she turns to the next page
        Then she sees records 1001 to 1063 of 1063
        And the first is the tide at MABLETHORPE on 14 Nov 2027 at 22:14
        And there is no page after it

Rule: What a change set wrote is read a page at a time too

    Scenario: The next page of what a change set wrote starts after the last record of the page before

        Given she is reading what change set 15 wrote to the Beach Tide v1 records, 25 to a page
        When she turns to the next page
        Then she sees records 26 to 50 of 9565
        And the first is the tide at BLACK_ROCK_SANDS on 7 Mar 2027 at 14:04
