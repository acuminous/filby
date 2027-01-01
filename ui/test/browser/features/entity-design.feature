Feature: The design of an entity

The design of an entity shows its fields, and how it is tied to the other entities.
A park amenity is an amenity at a park, so Park Amenity refers to Park and to Amenity, and each of those is referred to by Park Amenity.

Background:

    Given Rose is using the Staging environment of Park DB

Rule: An entity shows the entities it refers to, with the field that refers and the key it names

    Scenario: Park Amenity v1 refers to a park and to an amenity

        When she looks at the design of the Park Amenity v1 entity
        Then she sees that it refers to
        ---------------------------------
        Entity     | Field        | Key
        Park v1    | park_code    | code
        Amenity v1 | amenity_code | code
        ---------------------------------

    Scenario: Park Offer v1 refers to a park model by its park and its model together

        When she looks at the design of the Park Offer v1 entity
        Then she sees that it refers to
        -----------------------------------------------------------
        Entity        | Field                | Key
        Park Model v1 | park_code model_code | park_code model_code
        -----------------------------------------------------------

    Scenario: Beach v1 refers to no entity

        When she looks at the design of the Beach v1 entity
        Then she sees that it refers to no entity

Rule: An entity shows the entities that refer to it

    Scenario: VAT Rate v1 is referred to by the amenities and the models that are charged at it

        When she looks at the design of the VAT Rate v1 entity
        Then she sees that it is referred to by
        -----------------------------
        Entity     | Field    | Key
        Amenity v1 | vat_code | code
        Model v1   | vat_code | code
        -----------------------------

    Scenario: Park Model v1 is referred to by the park and the model of a park offer together

        When she looks at the design of the Park Model v1 entity
        Then she sees that it is referred to by
        -----------------------------------------------------------
        Entity        | Field                | Key
        Park Offer v1 | park_code model_code | park_code model_code
        -----------------------------------------------------------

    Scenario: No entity refers to Park Offer v1

        When she looks at the design of the Park Offer v1 entity
        Then she sees that no entity refers to it

Rule: A field that refers to an entity names it beside its type

    Background:

        Given she is looking at the design of the Amenity v1 entity

    Scenario: The vat_code of an amenity refers to a VAT rate

        Then its vat_code field is a TEXT that refers to VAT Rate v1

    Scenario: The name of an amenity refers to nothing

        Then its name field is a TEXT that refers to no entity

Rule: Each entity named in a design leads to the design of that entity

    Scenario: From the entities that Park Amenity v1 refers to

        Given she is looking at the design of the Park Amenity v1 entity
        When she picks Amenity v1 from the entities it refers to
        Then she is shown the design of the Amenity v1 entity

    Scenario: From the entities that refer to VAT Rate v1

        Given she is looking at the design of the VAT Rate v1 entity
        When she picks Model v1 from the entities that refer to it
        Then she is shown the design of the Model v1 entity

    Scenario: From the type of a field

        Given she is looking at the design of the Amenity v1 entity
        When she picks VAT Rate v1 from beside the type of its vat_code field
        Then she is shown the design of the VAT Rate v1 entity
