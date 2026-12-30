Feature: Hooks

A hook notifies an application when a projection it reads has changed.
Filby UI lists the hooks of an environment, and shows the projections each hook notifies of.

Background:

    Given Rose is using the Staging environment of Park DB

Scenario: Each hook is listed with the event that fires it and the projections it watches

    When she lists the hooks
    Then she sees the hooks
    --------------------------------------------------------------------------
    Hook                                    | Event          | Projections
    httpbin/add-change-set/*                | ADD_CHANGE_SET | *
    httpbin/add-change-set/parks-minimal-v1 | ADD_CHANGE_SET | Parks (Minimal)
    httpbin/add-projection                  | ADD_PROJECTION | *
    --------------------------------------------------------------------------

Scenario: A hook is opened by its name

    Given she has listed the hooks
    When she picks httpbin/add-projection
    Then she is shown the httpbin/add-projection hook, fired by ADD_PROJECTION

Scenario: A hook that watches one projection notifies of that projection alone

    When she looks at the httpbin/add-change-set/parks-minimal-v1 hook
    Then she sees that it notifies of Parks (Minimal) v1 alone

Scenario: A hook that watches every projection notifies of each version of each one

    When she looks at the httpbin/add-projection hook
    Then she sees that it notifies of 9 projections, including
    -------------------
    Parks (Detailed) v1
    Parks (Detailed) v2
    -------------------
