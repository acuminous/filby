Feature: The design of an entity

The design of an entity shows its fields, and how it is tied to the other entities.
A park amenity is an amenity at a park, so the park_code of Park Amenity refers to Park and its amenity_code refers to Amenity, and each of those is referred to by Park Amenity.

Background:

    Given Rose is using the Staging environment of Park DB

Rule: A field that refers to an entity shows the entity and the field of its key that it names

    Scenario: Park Amenity v1 refers to a park and to an amenity

        When she looks at the design of the Park Amenity v1 entity
        Then she sees that its fields refer to
        -----------------------------
        Field        | References
        park_code    | Park v1 code
        amenity_code | Amenity v1 code
        -----------------------------

    Scenario: Park Offer v1 refers to a park model by its park and its model together

        When she looks at the design of the Park Offer v1 entity
        Then she sees that its fields refer to
        ------------------------------------
        Field      | References
        park_code  | Park Model v1 park_code
        model_code | Park Model v1 model_code
        ------------------------------------

    Scenario: No field of Beach v1 refers to an entity

        When she looks at the design of the Beach v1 entity
        Then she sees that none of its fields refers to an entity

Rule: An entity shows the entities that refer to it, each with the field that refers

    Scenario: VAT Rate v1 is referred to by the amenities and the models that are charged at it

        When she looks at the design of the VAT Rate v1 entity
        Then she sees that it is referred to by
        ----------------------
        Entity     | Field
        Amenity v1 | vat_code
        Model v1   | vat_code
        ----------------------

    Scenario: Park Model v1 is referred to by the park and the model of a park offer together

        When she looks at the design of the Park Model v1 entity
        Then she sees that it is referred to by
        ------------------------------------
        Entity        | Field
        Park Offer v1 | park_code model_code
        ------------------------------------

    Scenario: No entity refers to Park Offer v1

        When she looks at the design of the Park Offer v1 entity
        Then she sees that no entity refers to it

Rule: Each field of the key is marked beside its name

    Scenario: A park offer is known by its park, its model and its year

        When she looks at the design of the Park Offer v1 entity
        Then she sees that its key is the fields park_code, model_code and year

Rule: A field added after the entity was declared shows the change set that added it

    Background:

        Given she is looking at the design of the Park v1 entity

    Scenario: The date a park opened was added by a later change set

        Then its opened field has been there since change set 13

    Scenario: The name of a park has been there from the start

        Then its name field has been there from the start

Rule: Each entity named in a design leads to the design of that entity

    Scenario: From the entity that a field refers to

        Given she is looking at the design of the Amenity v1 entity
        When she picks VAT Rate v1 from what its vat_code field refers to
        Then she is shown the design of the VAT Rate v1 entity

    Scenario: From the entities that refer to VAT Rate v1

        Given she is looking at the design of the VAT Rate v1 entity
        When she picks Model v1 from the entities that refer to it
        Then she is shown the design of the Model v1 entity
