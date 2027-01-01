Feature: Keyboard shortcuts

She works in the sheet from the keyboard, and the keys differ between a Mac and a Windows PC.
She looks them up in one place, written as her own keyboard writes them.

Background:

    Given Rose is using the Staging environment of Park DB
    And she has signed in
    And she has started a workbook that takes effect on 1 June 2027
    And she has added Park

Rule: The shortcuts open from the bar below the sheet or with a key, and close back to the cell she was on

    Scenario: She asks for them from the bar below the sheet, and closes them

        Given she has selected the name of DC
        When she asks for the keyboard shortcuts
        Then she is shown the keyboard shortcuts
        When she closes the keyboard shortcuts
        Then the keyboard shortcuts have closed
        And she is on the name of DC

    Scenario: On [Computer], [Keys] opens them and Escape closes them

        Given her computer is [Computer]
        And she has selected the name of DC
        When she presses [Keys]
        Then she is shown the keyboard shortcuts
        When she presses Escape
        Then the keyboard shortcuts have closed
        And she is on the name of DC

        Where:
            Computer     | Keys
            a Mac        | Command with /
            a Windows PC | Ctrl with /

    Scenario: The keys of another kind of computer do not open them

        Given her computer is a Mac
        And she has selected the name of DC
        When she presses Ctrl with /
        Then nothing is being edited
        And she is on the name of DC

    Scenario: A window 720 pixels high holds them, and she can scroll to the last

        Given her window is 1280 by 720
        When she asks for the keyboard shortcuts
        Then she can reach the last of them, and the way to close them

Rule: Each shortcut is written with the keys of her computer

    Scenario: On a Mac they are the symbols on its keys

        Given her computer is a Mac
        When she asks for the keyboard shortcuts
        Then they include
        ------------------------------------
        Shortcut           | Keys
        Edge of the data   | ⌘ ↑ ↓ ← →
        Undo               | ⌘ Z
        Redo               | ⇧ ⌘ Z or ⌘ Y
        Clear              | Delete
        Revert             | ⌥ Delete
        Paste              | ⌘ V
        New line           | ⌥ Return
        Replace with       | ⇧ ⌘ H
        Columns            | ⌥ ↓
        Match case         | ⌃ C
        Regular expression | ⌃ R
        ------------------------------------

    Scenario: On a Windows PC they are the words on its keys

        Given her computer is a Windows PC
        When she asks for the keyboard shortcuts
        Then they include
        -------------------------------------------------
        Shortcut           | Keys
        Edge of the data   | Ctrl ↑ ↓ ← →
        Undo               | Ctrl Z
        Redo               | Ctrl Y or Ctrl Shift Z
        Clear              | Del or Backspace
        Revert             | Alt Del or Alt Backspace
        Paste              | Ctrl V
        New line           | Alt Enter
        Replace with       | Ctrl H
        Columns            | Alt ↓
        Match case         | Alt C
        Regular expression | Alt R
        -------------------------------------------------

Rule: The key for Revert puts back what she has selected

    Background:

        Given she has changed the name of DC to Devon Cliffs Resort

    Scenario: On [Computer], [Keys] puts back a changed cell

        Given her computer is [Computer]
        When she selects the name of DC
        And she presses [Keys]
        Then the name of DC reads Devon Cliffs
        And the name of DC is grey
        And the row of DC is not marked

        Where:
            Computer     | Keys
            a Mac        | Option with Delete
            a Windows PC | Alt with Delete

    Scenario: Delete alone clears the cell and reverts nothing

        When she selects the name of DC
        And she presses Delete
        Then the name of DC is blank
        And the row of DC is marked as changed
