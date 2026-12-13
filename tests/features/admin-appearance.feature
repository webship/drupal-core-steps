Feature: Appearance page
  As a site administrator
  I want the appearance page to list the themes core ships
  So that I know the theme system is registered correctly

  Background:
    Given I am a logged in user with the "admin" user

  # Which themes those are depends on the install (Olivero and Claro on 11.4,
  # Default Admin for both from 11.5): the page marks them either way.
  Scenario: The appearance page lists the default and admin themes
    Given I am on the appearance page
    Then I should be on an admin page
    And I should see the page title "Appearance"
    And I should see "default theme"
    And I should see "administration theme"

  Scenario: The appearance page reports no error
    Given I am on the appearance page
    Then I should not see an error message
