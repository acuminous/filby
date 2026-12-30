Feature: Entities

Scenario: The aggregate shows the whole record at a change set

  Given I open /park-db-staging/entities/Park/v1/change-sets/8?code=RI
  Then the heading is Park
  And the table has 1 row
  And the table has a row with RI | Skegness | Richmond Drive | Lincolnshire | PE25 2SE

Scenario: The delta shows what a change set wrote, with the value it replaced

  Given I open /park-db-staging/entities/Park/v1/change-sets/8?code=RI&fby_part=delta
  Then the table has a row with RI | Skegness | Richmond Drive
  And the table has a row with Richmond

Scenario: The Delta tab moves from the aggregate to the delta

  Given I open /park-db-staging/entities/Park/v1/change-sets/8?code=RI
  When I click the link Delta
  Then the address is /park-db-staging/entities/Park/v1/change-sets/8?code=RI&fby_part=delta
  And the table has a row with Richmond
