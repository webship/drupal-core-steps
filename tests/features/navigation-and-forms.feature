Feature: Navigation module and the node form
  As an editor on a core site that uses the Navigation module
  I want the sidebar, the top bar and the node form to answer to plain sentences
  So that the same scenarios run on plain core and on a distribution built on it

  Scenario: The navigation sidebar scopes the back end to the role
    Given I am a logged in user with the "admin" user
    Then the navigation sidebar should list "Content"
    And the navigation sidebar should list "Extend"
    And the navigation toolbar should not list "No such link"
    When I click "Content" in the navigation sidebar
    Then I should see the page title "Content"

  Scenario: The top bar offers the page actions on a content item
    Given I am a logged in user with the "admin" user
    And I am on "/sample-article"
    Then the top bar should offer the "Edit" action
    And the top bar should not offer the "No such action" action
    When I choose the "Edit" action in the top bar
    Then "#edit-title-0-value" should have value "Sample article"

  # The browser validates the node form on 11.x; Drupal 12 switches HTML5
  # validation off and lets the server answer. The step accepts either.
  Scenario: A node form with an empty title is refused
    Given I am a logged in user with the "admin" user
    And I am adding a "page"
    When I try to save the content
    Then the "Title" field should be refused as required
    And I should not see a status message

  Scenario: The node form saves through the Save button
    Given I am a logged in user with the "admin" user
    And I am adding a "page"
    When I fill in "Title" with "Saved through the Save button"
    And I save the content
    Then I should see a status message "has been created."
    And the "Article" content type should exist
    And the "No such type" content type should not exist
    When I delete the content item I am viewing
    Then I should see a status message "has been deleted."

  Scenario: The more actions menu of the top bar opens on a content item
    Given I am a logged in user with the "admin" user
    And I am on "/sample-article"
    When I open the top bar more actions menu
    Then I should see "Revisions" in the ".top-bar" element
    And the top bar should offer the "Delete" action

  # The Standard profile of Drupal 11.4 installs the Navigation module, not
  # the Toolbar module, and Drupal 12 has no Toolbar module in core.
  Scenario: The Standard profile shows the navigation sidebar, not the toolbar
    Given I am a logged in user with the "admin" user
    And I am on the content overview page
    Then I should see the navigation sidebar
    And I should not see the toolbar

  # The build creates the accounts in a fixed order: the reviewer is user 4.
  Scenario: An entity reference field takes a suggestion of its autocomplete
    Given I am a logged in user with the "admin" user
    And I am adding an "article"
    When I open the "Authoring information" form section
    And I fill in "Authored by" with "revi"
    And I choose the "reviewer_with_a_long_name" autocomplete suggestion
    Then "#edit-uid-0-target-id" should have value "reviewer_with_a_long_name (4)"

  # Vertical tabs on 11.x, collapsible details on Drupal 12: the step opens
  # the section either way.
  Scenario: A section of the node form opens by its title
    Given I am a logged in user with the "admin" user
    And I am adding an "article"
    When I open the "URL alias" vertical tab
    Then "#edit-path-0-alias" should be visible
    And the checkbox labeled "Published" should be checked
