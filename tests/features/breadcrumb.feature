Feature: Breadcrumb trail
  As a site user
  I want a breadcrumb on interior pages and none where there is no trail
  So that navigation context matches where I actually am

  # Visitors see no breadcrumb under the Default Admin theme a Standard install
  # uses from 11.5, so these scenarios read the trail as an administrator.
  Scenario: An interior page renders a breadcrumb
    Given I am a logged in user with the "admin" user
    And I go to "/admin/config/system/site-information"
    Then I should see the breadcrumb
    And the breadcrumb should start at the front page

  Scenario: The front page renders no breadcrumb
    Given I am a logged in user with the "admin" user
    And I am on the homepage
    Then I should be on the front page
    And I should not see the breadcrumb

  Scenario: Administration pages render a breadcrumb
    Given I am a logged in user with the "admin" user
    And I go to "/admin/reports/status"
    Then I should be on an admin page
    And I should see the breadcrumb trail
