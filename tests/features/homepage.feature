Feature: Front page
  As a site administrator
  I want the front page to load correctly
  So that I know the site is up and rendering its layout

  # The front page of a Standard install is the content listing on 11.4 and
  # the administration welcome page from 11.5, which a visitor may not open.
  # An administrator reaches both, so these scenarios hold on every version.
  @critical
  Scenario: Front page renders and returns 200
    Given I am a logged in user with the "admin" user
    And I am on the homepage
    Then I should be on the front page
    And the page should return HTTP status 200

  Scenario: Front page renders correctly on mobile
    Given I am a logged in user with the "admin" user
    And I am on the homepage
    When I set the viewport to the "xs" breakpoint
    Then I should be on the front page
    And the page should return HTTP status 200
