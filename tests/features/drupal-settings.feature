Feature: Core JavaScript delivery
  As a site owner
  I want core's settings payload to reach the browser and initialize
  So that a broken asset pipeline fails a test instead of a visitor's page

  # "I am not logged in" opens the login page, where "I am an anonymous user"
  # opens the front page: from 11.5 that page answers a visitor 403, and the
  # browser logs the refused request as a console error.
  Scenario: A content page initializes the core JavaScript settings
    Given I am not logged in
    And I am on "/sample-article"
    Then the core JavaScript settings should be initialized
    And there should be no JavaScript errors

  Scenario: The login screen initializes the core JavaScript settings
    Given I am an anonymous user
    And I am on the login page
    Then the core JavaScript settings should be initialized
    And I should see the login form

  Scenario: Administration pages initialize the core JavaScript settings
    Given I am a logged in user with the "admin" user
    And I go to "/admin/content"
    Then the core JavaScript settings should be initialized
    And there should be no JavaScript errors
