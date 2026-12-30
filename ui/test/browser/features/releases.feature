Feature: Releases

Scenario: Nobody is signed in

  Given I open /park-db-staging/releases
  Then the heading is Releases
  And the table has a row with Shorten the webhook timeout | Sarah Jane Smith
  And the table has no row with Time out the health check

Scenario: A signed-in user sees the drafts and what they can do with each

  Given I open /park-db-staging/releases
  When I sign in as rose
  Then I am signed in as Rose Tyler
  And the table has a row with Time out the health check | Rose Tyler
  And the row for Time out the health check has a Propose button
  And the row for Log the response of a failed webhook has an Approve button
