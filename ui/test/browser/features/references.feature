Feature: Checking what her rows name

Some of what she keeps names other things she keeps: every model names the manufacturer that makes it.
Check tells her when her changes would leave a row naming something that is not in force, before the environment refuses them.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027

Rule: A row may name only what is in force

    Background:

        Given she has added Model

    Scenario: A model made by a manufacturer that is in force

        Given she has changed the manufacturer_code of AMB to SWI
        When she checks the sheet
        Then the sheet reports no failures
        And nothing is marked as failing

    Scenario: A model made by a manufacturer that has never existed

        Given she has changed the manufacturer_code of AMB to ZEP
        When she checks the sheet
        Then the manufacturer_code of AMB is marked as failing
        And she is on failure 1 of 1
        And the reason given is Unknown Manufacturer Code 'ZEP'. No Manufacturer v1 record with this code exists.

    Scenario: Every model that names it is marked

        Given she has changed the manufacturer_code of AMB to ZEP
        And she has changed the manufacturer_code of RIO to ZEP
        When she checks the sheet
        Then the manufacturer_code of AMB is marked as failing
        And the manufacturer_code of RIO is marked as failing
        And she is on failure 1 of 2

Rule: What rows still name cannot be deleted

    Background:

        Given she has added Manufacturer
        And she has deleted the row of ATL

    Scenario: A manufacturer whose models are still in force

        When she checks the sheet
        Then the row of ATL is marked as failing
        And she is on failure 1 of 1
        And the reason given is Code 'ATL' is still referenced by 2 Model v1 records.

    Scenario: The mark goes when she brings the manufacturer back

        Given she has checked the sheet
        When she undoes her last change
        Then nothing is marked as failing

    Scenario: Check brings the deleted rows back into view to show the failure

        Given she has hidden the deleted rows
        When she checks the sheet
        Then no deleted row is hidden
        And the row of ATL is marked as failing

Rule: Check reads her changes on every sheet of the workbook

    Background:

        Given she has added Manufacturer and Model

    Scenario: A model made by a manufacturer she adds on another sheet

        Given she has turned to Manufacturer
        And she has added a row for ZEP beneath VIC
        And she has changed the name of ZEP to Zephyr
        And she has turned to Model
        And she has changed the manufacturer_code of AMB to ZEP
        When she checks the sheet
        Then the sheet reports no failures

    Scenario: A model made by a manufacturer she deletes on another sheet

        Given she has turned to Manufacturer
        And she has deleted the row of VIC
        And she has turned to Model
        And she has changed the manufacturer_code of AMB to VIC
        When she checks the sheet
        Then the manufacturer_code of AMB is marked as failing
        And the reason given is Manufacturer Code 'VIC' exists, but no Manufacturer v1 record with this code is in force on 31 May 2027 at 23:00 UTC.

    Scenario: A manufacturer deleted together with the models that name it

        Given she has turned to Model
        And she has deleted the row of MOO
        And she has deleted the row of FES
        And she has turned to Manufacturer
        And she has deleted the row of ATL
        When she checks the sheet
        Then the sheet reports no failures
