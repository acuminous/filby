Feature: The design of a projection

The design of a projection shows what its documents are made from.
A projection can take its documents from a query written in SQL, and Filby UI then shows the columns of the query and the query itself.

Background:

    Given Rose is using the Staging environment of Park DB

Rule: A projection that takes its documents from a query shows the columns of the query, and the query as it was written

    Scenario: Each column of the query is listed with its type

        When she looks at the design of the Parks by Region v1 projection
        Then she sees its columns
        --------------------
        Column | Type
        region | park_region
        parks  | integer
        --------------------

    Scenario: The query is set out on the lines it was written on

        When she looks at the design of the Parks by Region v1 projection
        Then she sees its query
        ---------------------------------------------
        SELECT region, count(*)::integer AS parks
        FROM get_park_v1_aggregate(fby_change_set_id)
        GROUP BY region
        ORDER BY region
        ---------------------------------------------

Rule: A projection that is built from a root entity has no query to show

    Scenario: Beaches v1, which is built from Beach v1, shows neither columns nor a query

        When she looks at the design of the Beaches v1 projection
        Then she sees that it is built from Beach v1
        But she sees neither columns nor a query
