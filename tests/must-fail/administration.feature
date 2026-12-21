@must-fail
Feature: Administration steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  page and a hint. They read and open forms; they save nothing.

  Scenario: An operation a row does not offer
    Fails with: The "Sample article" row does not offer the "Fly" operation.
    Given I am a logged in user with the "admin" user
    And I am on the content overview page
    Then I should see the "Fly" operation for the "Sample article" content

  Scenario: A link a row does not have
    Fails with: No "Fly" link was found in the "Sample article" row.
    Given I am a logged in user with the "admin" user
    And I am on the content overview page
    When I open the "Fly" link in the "Sample article" row

  Scenario: A section the node form does not have
    Fails with: No "No such section" section was found in the form.
    Given I am a logged in user with the "admin" user
    And I am adding an "article"
    When I open the "No such section" form section

  Scenario: A command the editor toolbar does not have
    Fails with: Could not click "No such command" command button of the rich text editor field "Body": nothing on the page matches it.
    Given I am a logged in user with the "admin" user
    And I am adding an "article"
    When I click on "No such command" command button in the rich text editor field "Body"

  Scenario: A moderation state on an item without a workflow
    Fails with: Expected the moderation state to be "Draft".
    Given I am a logged in user with the "admin" user
    And I am on "/sample-article"
    Then the moderation state should be "Draft"

  Scenario: A checkbox in the wrong state
    Fails with: Expected the "Published" checkbox to be unchecked.
    Given I am a logged in user with the "admin" user
    And I am on the content overview page
    When I open the "Edit" link in the "Sample article" row
    Then the checkbox labeled "Published" should be unchecked
