@must-fail
Feature: Page steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  page and a hint.

  Scenario: A page title the page does not have
    Fails with: Expected the page title to contain "No such title".
    Given I am on the login page
    Then I should see the page title "No such title"

  Scenario: A generator the site does not report
    Fails with: Expected the site to report "Static Site 1" as its generator.
    Given I am on the login page
    Then the site generator should be "Static Site 1"

  Scenario: A status message on a page that shows none
    Fails with: Expected a status message containing "Saved".
    Given I am on the login page
    Then I should see a status message "Saved"

  Scenario: The login page is not an error page
    Fails with: Expected the "Page not found" error page
    Given I am on the login page
    Then I should be on the 404 page

  Scenario: A form the page does not show
    Fails with: Expected the password form
    Given I am on the login page
    Then I should see the password reset form
