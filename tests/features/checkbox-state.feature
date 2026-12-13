Feature: Checkbox state
  As a test author
  I want to read a checkbox by its label or its machine handle
  So that a form's defaults are asserted the way an editor sees them

  # Which publishing options the article form shows depends on the version
  # (Promoted and Sticky are gone from the form on Drupal 12); Published and
  # the menu link are on it everywhere.
  Background:
    Given I am a logged in user with the "admin" user
    And I am adding an "article"

  Scenario: The article form's publishing defaults, by label
    Then the checkbox labeled "Published" should be checked
    And the checkbox labeled "Provide a menu link" should be unchecked

  Scenario: The same defaults, by Form API id
    Then the checkbox with the id "edit-status-value" should be checked
    And the checkbox with the id "edit-menu-enabled" should be unchecked
