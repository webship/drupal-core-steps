@must-fail
Feature: Session steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  page and a hint.

  Scenario: An account the users registry does not name
    Fails with: There is no account "nobody" in worldParameters.users.
    Given I am on the login page
    Given I am a logged in user with the "nobody" user

  Scenario: A visitor is not logged in
    Fails with: Expected an authenticated session.
    Given I am not logged in
    Then I should be logged in

  Scenario: A wrong password leaves the session anonymous
    Fails with: Expected an authenticated session.
    Given I am on the login page
    When I log in as "admin" with password "not-the-password"
    Then I should be logged in

  Scenario: The administrator may open the content overview
    Fails with: to be access restricted for the current session.
    Given I am a logged in user with the "admin" user
    And I am on the content overview page
    Then I should be denied access
