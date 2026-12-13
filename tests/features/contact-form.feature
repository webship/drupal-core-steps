Feature: Contact form
  As a visitor
  I want to send the site a message through its contact form
  So that the site hears from me without an account

  Scenario: A visitor sends feedback through the site-wide contact form
    Given I am not logged in
    And I am on "/contact"
    Then I should see "Website feedback"
    When I submit the contact form with subject "A question" and message "Where are the docs?"
    Then I should see "Your message has been sent."

  # The browser refuses the form where it validates it; a form with HTML5
  # validation switched off goes to the server, which answers with an error.
  # The step accepts either.
  Scenario: An empty subject is refused
    Given I am not logged in
    And I am on "/contact"
    When I submit the contact form with subject "" and message ""
    Then the "Subject" field should be refused as required
