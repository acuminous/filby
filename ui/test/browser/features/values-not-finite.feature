Feature: Values in force that are not finite

The temperature of a pool was stored as NaN before Filby refused such numbers.
She sees the value where the pool's records are shown, the workbook tells her that it fails as soon as she adds Pool, and she replaces it there.
Until she does, only a change to that pool is refused.

Background:

    Given Rose is using the Staging environment of Park DB
    And the temperature of LAGOON in Pool is NaN

Rule: The record is shown with the value

    Scenario: The lagoon as it stood when its temperature was stored

        When she looks at the Pool v1 record with the code LAGOON at change set 17
        Then she sees the record
        ----------------------------------
        code   | name       | temperature
        LAGOON | The Lagoon | NaN
        ----------------------------------

Rule: The value fails from the moment its entity is added to a workbook

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027

    Scenario: The temperature is marked before she touches it

        When she adds Pool
        Then the temperature of LAGOON reads NaN
        And the temperature of LAGOON is marked as failing
        And the sheet counts 1 failure
        And Pool is marked as failing

    Scenario: She is taken to the temperature and given the reason

        Given she has added Pool
        When she goes to the next failure
        Then she is on the temperature of LAGOON
        And she is on failure 1 of 1
        And the reason given is Value 'NaN' is not a finite value, which a REAL field needs

Rule: A change to another row is not held up by the value

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027
        And she has described the workbook as Pool names
        And she has added Pool

    Scenario: The other pool is renamed

        Given she has changed the name of SPLASH to Splash Bay
        When she asks for a change set
        Then she is shown what it will change
        ---------------------------------
        Entity | Added | Changed | Deleted
        Pool   | 0     | 1       | 0
        ---------------------------------

Rule: A change to the row that holds the value is refused until the value is replaced

    Background:

        Given she has signed in
        And she has started a workbook that takes effect on 1 June 2027
        And she has described the workbook as Pool names
        And she has added Pool

    Scenario: The lagoon is renamed

        Given she has changed the name of LAGOON to Blue Lagoon
        When she asks for a change set
        Then she is not shown what it will change
        And she is on the temperature of LAGOON
        And the reason given is Value 'NaN' is not a finite value, which a REAL field needs

    Scenario: A temperature is typed over the value

        When she changes the temperature of LAGOON to 28.5
        Then the temperature of LAGOON is not marked as failing
        And Pool is not marked as failing

    Scenario: The value is cleared

        Given she has selected the temperature of LAGOON
        When she deletes what the cell holds
        Then the temperature of LAGOON is blank
        And Pool is not marked as failing

    Scenario: The lagoon is renamed once it has a temperature

        Given she has changed the temperature of LAGOON to 28.5
        And she has changed the name of LAGOON to Blue Lagoon
        When she asks for a change set
        Then she is shown what it will change
        ---------------------------------
        Entity | Added | Changed | Deleted
        Pool   | 0     | 1       | 0
        ---------------------------------
