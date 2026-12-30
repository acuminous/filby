Feature: Projections

Scenario: The index lists the projections

  Given I open /park-db-staging/projections
  Then the heading is Projections
  And the table has 8 rows
  And the table has a row with Parks (Minimal) v1 | Parks alone, for a list or a picker | Park v1

Scenario: A click on a projection's name opens the projection

  Given I open /park-db-staging/projections
  When I click Grades v1 in the row for Grades v1
  Then the address is /park-db-staging/projections/Grades/v1
  And the heading is Grades

Scenario: A click elsewhere in a projection's row opens the projection

  Given I open /park-db-staging/projections
  When I click The beaches the parks reach, with their surfaces in the row for Beaches v1
  Then the address is /park-db-staging/projections/Beaches/v1
  And the heading is Beaches

Scenario: A click on another link in a projection's row opens that link

  Given I open /park-db-staging/projections
  When I click Manufacturer v1 in the row for Catalogue v1
  Then the address is /park-db-staging/entities/Manufacturer/v1
  And the heading is Manufacturer

Scenario: The JSON view shows the request and its response

  Given I open /park-db-staging/projections/Grades/v1/change-sets/7?code=Gold&fby_view=json
  Then the heading is Grades
  And the request is GET /api/projections/Grades/v1?fby_change_set_id=7&code=Gold
  And the response contains "code": "Gold"
  And the response contains "attribute": "Double Glazing"
