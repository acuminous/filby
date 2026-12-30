Feature: Hooks

Scenario: The index lists the hooks

  Given I open /park-db-staging/hooks
  Then the heading is Hooks
  And the table has 3 rows
  And the table has a row with httpbin/add-change-set/parks-minimal-v1 | ADD_CHANGE_SET | Parks (Minimal)

Scenario: A click on a hook's name opens the hook

  Given I open /park-db-staging/hooks
  When I click httpbin/add-projection in the row for httpbin/add-projection
  Then the address is /park-db-staging/hooks/httpbin%2Fadd-projection
  And the heading is httpbin/add-projection

Scenario: A hook's page lists its notifications by projection

  Given I open /park-db-staging/hooks/httpbin%2Fadd-change-set%2Fparks-minimal-v1
  Then the heading is httpbin/add-change-set/parks-minimal-v1
  And the table has 1 row
  And the table has a row with Parks (Minimal) v1
