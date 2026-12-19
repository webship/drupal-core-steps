Feature: Breadcrumb text
  As a site user
  I want the breadcrumb trail to name the pages above the current one
  So that I can tell where an administration or content page sits

  # The first link of the trail is "Home" in Claro and "Back to site" in
  # Default Admin: "the breadcrumb should start at the front page" reads where
  # it points, whatever the theme calls it.
  Scenario: The status report sits under Reports and Administration
    Given I am a logged in user with the "admin" user
    When I go to "/admin/reports/status"
    Then the breadcrumb should start at the front page
    And "Administration" should be in the breadcrumb
    And the breadcrumb should contain "Reports"
    And the breadcrumb should not contain "Status report"

  Scenario: The site information page sits under Configuration and System
    Given I am a logged in user with the "admin" user
    When I go to "/admin/config/system/site-information"
    Then the breadcrumb trail should start at the front page
    And the breadcrumb should contain "Configuration"
    And "System" should be in the breadcrumb
    And "Basic site settings" should not be in the breadcrumb
