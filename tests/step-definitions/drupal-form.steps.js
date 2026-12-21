'use strict';

// Steps for the pieces of core's forms and admin UI that a scenario has to
// operate rather than merely see: the sections of a form (vertical tabs or
// collapsible details, whichever the theme renders), the time limit of a
// protected form, the AJAX throbber, confirmation forms, CKEditor 5's link balloon and the
// autocomplete suggestions of entity reference fields, plus the content a
// scenario creates and comes back to (view, edit, delete the item it made),
// and taxonomy terms and menu links, created and removed again.

const { Given, When, Then } = require('@cucumber/cucumber');
const {
  waitForPageLoad,
  smartSettle,
  waitBudget,
  waitOut,
  clickLocator,
  fillLocator,
  typeLocator,
  ifShown,
  pollPage,
  excerpt,
  OWN_LENGTH,
} = require('webship-js/tests/step-definitions/webship');
const {
  fail,
  VISIBLE_SUBMIT,
  pollUntil,
  supplied,
  budget,
  joinUrl,
  navigate,
  waitForState,
  assertPresence,
  messageSelector,
  submitInPage,
  resolveFieldId,
  currentNodeId,
} = require('./drupal-helpers');

/**
 * Escape a string for use in a RegExp.
 *
 * @param {string} s
 * @returns {string}
 */
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// Form sections (vertical tabs and details), protected forms, AJAX
// ---------------------------------------------------------------------------

/**
 * Runs inside the page (it is passed to `page.evaluate`) and changes nothing
 * there: find a section of a form by its title, as a vertical tab or as a
 * details element, and say where it is for Playwright to click.
 *
 * @param {{label: string}} input
 * @returns {{found: boolean, kind: string, titles: string[], index: number, open: boolean, direct: boolean}}
 */
function findFormSection({ label }) {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
  const visible = (el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  // The title of a vertical tab or of a summary, without the value summary
  // core appends to it ("Menu settings Not in menu", "URL alias (No alias)").
  const titleOf = (el) => {
    const own = el.querySelector('.vertical-tabs__menu-item-title, .vertical-tabs__menu-link-content > strong, strong');
    if (own && el.matches('.vertical-tabs__menu-item, .vertical-tabs__menu-item a, .vertical-tabs__menu-link')) return norm(own.textContent);
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.summary, .vertical-tabs__menu-item-summary, .vertical-tabs__menu-link-summary, .visually-hidden, .required-mark').forEach((n) => n.remove());
    return norm(clone.textContent).replace(/\s*\(.*\)\s*$/, '');
  };
  const titles = [];

  // 1. A vertical tab: the tab link is what a person clicks.
  const allTabs = [...document.querySelectorAll('.vertical-tabs__menu-item a, .vertical-tabs__menu-link')];
  const tabs = allTabs.filter(visible);
  for (const tab of tabs) titles.push(titleOf(tab));
  const tab = tabs.find((el) => same(titleOf(el), label))
    || tabs.find((el) => (el.getAttribute('href') || '') === `#${label}`)
    || tabs.find((el) => norm(el.textContent).toLowerCase().startsWith(label.toLowerCase()));
  if (tab) return { found: true, kind: 'vertical tab', titles, index: allTabs.indexOf(tab), open: true, direct: true };

  // 2. A details element, plain or in an accordion.
  const all = [...document.querySelectorAll('details')];
  const summaryOf = (d) => d.querySelector(':scope > summary') || d.querySelector('summary');
  for (const d of all) {
    const summary = summaryOf(d);
    if (summary && visible(summary)) titles.push(titleOf(summary));
  }
  let details = all.find((d) => d.id === label || d.getAttribute('data-drupal-selector') === label);
  if (!details) details = all.find((d) => summaryOf(d) && same(titleOf(summaryOf(d)), label));
  if (!details) details = all.find((d) => summaryOf(d) && norm(summaryOf(d).textContent).toLowerCase().startsWith(label.toLowerCase()));
  if (!details) details = all.find((d) => summaryOf(d) && norm(summaryOf(d).textContent).toLowerCase().includes(label.toLowerCase()));
  if (!details) return { found: false, kind: '', titles, index: -1, open: false, direct: false };
  return { found: true, kind: 'details', titles, index: all.indexOf(details), open: details.open, direct: Boolean(details.querySelector(':scope > summary')) };
}

/**
 * Open or close a section of a form by its title, however the theme renders
 * it. Core builds the side settings of a form ("Menu settings", "URL alias",
 * "Promotion options") as `details` elements; a theme then shows them as a
 * list of vertical tabs, as an accordion or as plain collapsible details
 * (the node form of Drupal 12 does the last). The section is looked up as a
 * vertical tab first, then as a details element by its id, its
 * `data-drupal-selector` or the text of its summary, and opened or closed
 * the way a person does: a click on the tab or on the summary.
 *
 * @param {object} world - The cucumber World.
 * @param {string} label - The section title, or the id of its details element.
 * @param {boolean} wantOpen
 * @returns {Promise<{found: boolean, kind: string, titles: string[]}>}
 */
async function toggleFormSection(world, label, wantOpen) {
  const page = world.page;
  // The form may still be drawing its sections: look again for the lookup
  // length before deciding the section is not there.
  const state = (await pollUntil(async () => {
    const found = await page.evaluate(findFormSection, { label });
    return found.found ? found : null;
  }, waitBudget(world, 'lookup'), page)) || await page.evaluate(findFormSection, { label });
  if (!state.found) return state;
  if (state.kind === 'vertical tab') {
    if (wantOpen) {
      await clickLocator(page, page.locator('.vertical-tabs__menu-item a, .vertical-tabs__menu-link').nth(state.index), label, { world });
    }
    return state;
  }
  if (state.open !== wantOpen) {
    const details = page.locator('details').nth(state.index);
    const summary = state.direct ? details.locator(':scope > summary') : details.locator('summary').first();
    await clickLocator(page, summary, label, { world });
    // The browser toggles the details on the click: wait until it shows the
    // state asked for.
    const toggled = await pollPage(page, ({ index, wantOpen }) => {
      const el = document.querySelectorAll('details')[index];
      return Boolean(el) && el.open === wantOpen;
    }, { index: state.index, wantOpen }, waitBudget(world, 'step'));
    if (!toggled) {
      throw fail(world, {
        message: `The "${label}" section of the form did not ${wantOpen ? 'open' : 'close'}.`,
        cause: `its summary was clicked and it is still ${wantOpen ? 'closed' : 'open'}`,
        hint: 'A script of the page may hold the section; check the browser console of the page.',
      });
    }
  }
  return state;
}

/**
 * Run `toggleFormSection` and fail with the sections the form does have when
 * the one asked for is not among them.
 *
 * @param {object} world - The cucumber World.
 * @param {string} label
 * @param {boolean} wantOpen
 * @returns {Promise<void>}
 */
async function operateFormSection(world, label, wantOpen) {
  const state = await toggleFormSection(world, label, wantOpen);
  if (!state.found) {
    throw fail(world, {
      message: `No "${label}" section was found in the form.`,
      cause: state.titles.length ? `the form has: ${[...new Set(state.titles.filter(Boolean))].join(', ')}` : 'the page has no vertical tab and no details element',
      hint: 'Pass the title as the form shows it (without the value printed next to it), or the id of the details element.',
    });
  }
  await waitForPageLoad(world.page, budget(world));
}

/**
 * Open or close a section of a form ("Menu settings", "Promotion options",
 * "URL alias", "Revision information") by its title, whether the theme shows
 * the sections as vertical tabs, as an accordion or as plain collapsible
 * details. A field inside a closed section is not visible to a fill, so open
 * its section first. This is the phrasing to prefer: a scenario written with
 * it runs unchanged on Drupal 11 and Drupal 12 and under any administration
 * theme.
 *
 * Example #1: When I open the "Menu settings" form section
 * Example #2: And I open the "URL alias" section of the form
 * Example #3: When we open the "Promotion options" form section
 * Example #4: And I close the "Menu settings" form section
 * Example #5: When I open the "Publishing options" section of the form
 *
 */
When(/^(I |we )*(open|close|expand|collapse) the "([^"]*)" (?:form section|section of the form)$/, async function (pronounCase, action, label) {
  await operateFormSection(this, label, action === 'open' || action === 'expand');
});

/**
 * Open or close a collapsible details element of a form ("Menu settings",
 * "Promotion options", "URL alias", "Revision information"), by the text of
 * its summary or by its id. When the theme shows that section as a vertical
 * tab instead, the tab is opened: the step does what the sentence means on
 * either rendering.
 *
 * Example #1: When I expand the "Menu settings" details
 * Example #2: And I expand the "URL alias" details
 * Example #3: When we expand the "Promotion options" details
 * Example #4: And I collapse the "Menu settings" details
 * Example #5: When I expand the "edit-path-0" details
 *
 */
When(/^(I |we )*(expand|collapse|open|close) the "([^"]*)" details$/, async function (pronounCase, action, label) {
  await operateFormSection(this, label, action === 'expand' || action === 'open');
});

/**
 * Switch to a vertical tab of a form by its title ("Publishing options",
 * "Display settings", "Menu settings" on the content type form). When the
 * theme shows that section as collapsible details instead, as the node form
 * of Drupal 12 does, the details element is opened: the step does what the
 * sentence means on either rendering.
 *
 * Example #1: When I open the "Promotion options" vertical tab
 * Example #2: And I open the "Authoring information" vertical tab
 * Example #3: When we open the "Menu settings" vertical tab
 * Example #4: And I open the "URL alias" vertical tab
 * Example #5: When I open the "Revision information" vertical tab
 *
 */
When(/^(I |we )*open the "([^"]*)" vertical tab$/, async function (pronounCase, title) {
  await operateFormSection(this, title, true);
});

/**
 * Wait out the time limit a form protection sets before it accepts a
 * submission. A module such as Honeypot refuses a form sent sooner than its
 * time limit after the page was served, which is how fast a browser test
 * fills it. The step waits `worldParameters.formWait` milliseconds
 * (`DRUPAL_FORM_WAIT`), or the number of seconds the step names.
 *
 * This is a real wait, on purpose, and the only kind this pack makes: a
 * delay the site itself requires (webship-js `waitOut`). webship-js's "I wait
 * 5 seconds" is a budget for the page to settle and returns as soon as it
 * has, so it does not hold a form back. Use this step only in front of the
 * submit of a protected form. A length past the step timeout is waited in
 * full.
 *
 * Example #1: When I wait out the form time limit
 * Example #2: And I wait out the form time limit
 * Example #3: When we wait out the form time limit
 * Example #4: And I wait out the form time limit of 6 seconds
 * Example #5: When I wait out the form time limit of 1 second
 *
 */
When(/^(I |we )*wait out the form time limit(?: of (\d+) seconds?)?$/, OWN_LENGTH, async function (pronounCase, seconds) {
  const wait = supplied(seconds) ? parseInt(seconds, 10) * 1000 : Number(this.parameters && this.parameters.formWait);
  // A configured 0 means the site has no time limit: nothing to wait out.
  if (!supplied(seconds) && wait === 0) return;
  await waitOut(this, wait, supplied(seconds) ? `the form time limit of ${seconds} second(s)` : 'the form time limit (worldParameters.formWait)');
});

/**
 * Assert the page on screen has been open for at least a number of seconds,
 * by the browser's own clock for the page (`performance.now()`, the time
 * since the page began to load). It proves a wait in front of a protected
 * form was long enough for the form's time limit.
 *
 * Example #1: Then the page should have been open for at least 2 seconds
 * Example #2: And the page should have been open for at least 5 seconds
 * Example #3: Then the page should have been open for at least 1 second
 * Example #4: And the form should have been open for at least 6 seconds
 * Example #5: Then the form should have been open for at least 3 seconds
 *
 */
Then(/^the (?:page|form) should have been open for at least (\d+) seconds?$/, async function (seconds) {
  const elapsed = await this.page.evaluate(() => performance.now());
  const want = parseInt(seconds, 10) * 1000;
  if (elapsed < want) throw fail(this, {
    message: `Expected the page to have been open for at least ${seconds} second(s).`,
    cause: `it has been open for ${(elapsed / 1000).toFixed(1)} second(s)`,
    hint: 'Put "I wait out the form time limit" in front of the submit of a form that a time limit protects.',
  });
});

/**
 * Wait until core's AJAX throbber is gone and no AJAX request is in flight,
 * after an action that core handles with AJAX (a media library insert, a
 * Layout Builder change, an exposed filter with AJAX, an "Add another item"
 * button). webship-js settles the page after every step already; this one
 * waits specifically for core's own progress markers.
 *
 * Example #1: When I wait for the AJAX throbber to disappear
 * Example #2: And I wait for the AJAX throbber to disappear
 * Example #3: When we wait for the AJAX requests to finish
 * Example #4: And I wait for the AJAX requests to finish
 * Example #5: When I wait for the AJAX throbber to go away
 *
 */
When(/^(I |we )*wait for (?:the AJAX throbber to (?:disappear|go away)|the AJAX requests to finish)$/, async function (pronounCase) {
  await smartSettle(this.page, budget(this));
  const done = await pollPage(this.page,
    () => !document.querySelector('.ajax-progress, .ajax-progress-throbber, .ajax-progress-fullscreen')
      && (!window.jQuery || !window.jQuery.active),
    null,
    waitBudget(this, 'page'));
  if (!done) {
    throw fail(this, {
      message: 'Core\'s AJAX throbber never went away.',
      cause: `an AJAX request was still running after ${Math.round(waitBudget(this, 'page') / 1000)} seconds`,
      hint: 'Check the site log (/admin/reports/dblog) for an error of that request; a slow site needs a larger worldParameters.timeouts.page (WEBSHIP_WAIT_PAGE).',
    });
  }
});

/**
 * Submit the confirmation form on screen (a delete form, a cancel form, a
 * revert form: core's `confirmation` forms with their single primary
 * button), after a step navigated to it.
 *
 * Example #1: When I confirm the deletion
 * Example #2: And I confirm the deletion
 * Example #3: When we confirm the form
 * Example #4: And I confirm the action
 * Example #5: When I submit the confirmation form
 *
 */
When(/^(I |we )*(?:confirm the (?:deletion|form|action)|submit the confirmation form)$/, async function (pronounCase) {
  const form = this.page.locator('form.confirmation, form[id$="-confirm-form"], form[id$="-delete-form"], form[id$="confirm-form"], form[id$="-cancel-form"]').first();
  await waitForState(form, 'attached', 'Expected a confirmation form on the page.', {
    world: this,
    hint: 'Open a delete, cancel or revert form first (When I open the "Delete" link in the "..." row).',
  });
  const found = await submitInPage(this, 'form.confirmation #edit-submit, form[id$="-confirm-form"] #edit-submit, form[id$="-delete-form"] #edit-submit, form[id$="confirm-form"] #edit-submit, form[id$="-cancel-form"] #edit-submit', 'form.confirmation');
  if (!found) {
    throw fail(this, {
      message: 'The confirmation form has no submit button.',
      hint: 'Open a delete, cancel or revert form first (When I open the "Delete" link in the "..." row).',
    });
  }
});

// ---------------------------------------------------------------------------
// CKEditor 5: links and autocomplete
// ---------------------------------------------------------------------------

/**
 * Type a URL into the link balloon CKEditor 5 opens after the "Link" toolbar
 * button, key by key as a person types (webship-js `typeLocator`), so an
 * autocomplete (core's, or the one a link module adds) fires; follow with
 * "I click on the save button in ..." to apply it, or with "I choose the ...
 * autocomplete suggestion".
 *
 * Example #1: When I fill in the link URL "https://example.com"
 * Example #2: And I fill in the link URL "/node/1"
 * Example #3: When we fill in the link URL "mailto:hello@example.com"
 * Example #4: And I fill in the link URL "Sample"
 * Example #5: When I fill in the link URL "https://www.example.org/docs"
 *
 */
When(/^(I |we )*fill in the link URL "([^"]*)"$/, async function (pronounCase, url) {
  const anyField = this.page
    .locator('.ck-balloon-panel .ck-link-form input, .ck-balloon-panel .ck-labeled-field-view input, .ck-balloon-panel input[type="text"]')
    .first();
  await waitForState(anyField, 'visible', 'No link balloon is open in the rich text editor.', {
    world: this,
    timeout: waitBudget(this, 'step'),
    hint: 'Press the "Link" command button of the editor first (When I click on "Link" command button in the rich text editor field "Body").',
  });
  // Newer editors put a "Displayed text" field before the "Link URL" one;
  // the URL goes into the input whose label says so, else the only input.
  const urlId = await this.page.evaluate(() => {
    const labels = [...document.querySelectorAll('.ck-balloon-panel label')];
    const label = labels.find((l) => /^(link )?url$/i.test((l.textContent || '').trim()));
    return label ? label.getAttribute('for') : null;
  });
  const field = urlId ? this.page.locator(`#${urlId}`).first() : anyField;
  await typeLocator(this.page, field, url, { world: this, name: 'Link URL', leave: null });
  await waitForPageLoad(this.page, budget(this));
});

/**
 * Pick an entry of the autocomplete list that core shows under an entity
 * reference field (a "Tags" field, a link field, the link balloon of the
 * rich text editor) by its text, after the field was typed into.
 *
 * Example #1: When I choose the "Sample article" autocomplete suggestion
 * Example #2: And I choose the "Getting started" autocomplete suggestion
 * Example #3: When we choose the "editor" autocomplete suggestion
 * Example #4: And I pick the "Sample image" autocomplete suggestion
 * Example #5: When I choose the "About us" autocomplete suggestion
 *
 */
When(/^(I |we )*(?:choose|pick) the "([^"]*)" autocomplete suggestion$/, async function (pronounCase, text) {
  const item = this.page.locator('ul.ui-autocomplete li, .ui-autocomplete .ui-menu-item, [role="listbox"] [role="option"]')
    .filter({ hasText: new RegExp(escapeRe(text), 'i') })
    .first();
  if (!(await ifShown(item, waitBudget(this, 'step')))) {
    const seen = await this.page.locator('ul.ui-autocomplete li, [role="listbox"] [role="option"]').allTextContents();
    throw fail(this, {
      message: `No "${text}" autocomplete suggestion is offered.`,
      cause: seen.length ? `the suggestions are: ${seen.map((s) => excerpt(s, 80)).join(', ')}` : 'no suggestion list is open',
      hint: 'Type into the field first; suggestions appear after the first characters.',
    });
  }
  await clickLocator(this.page, item, `${text}" autocomplete suggestion`, { world: this });
  await waitForPageLoad(this.page, budget(this));
});

/**
 * Assert what a CKEditor 5 field holds, through the editor's own data (the
 * HTML it would save), so a link, a heading or an inserted media are
 * checked where they live rather than on the rendered page.
 *
 * Example #1: Then the rich text editor field "Body" should contain "Hello"
 * Example #2: And the rich text editor field "Body" should contain "href=\"https://example.com\""
 * Example #3: Then the rich text editor field "Body" should not contain "<h1>"
 * Example #4: And the rich text editor field "edit-body-0-value" should contain "<p>"
 * Example #5: Then the rich text editor field "Content" should not contain "Draft"
 *
 */
Then(/^the rich text editor field "([^"]*)" should( not)* contain "(.*)"$/, async function (field, notCase, expected) {
  const text = expected.replace(/\\"/g, '"');
  const fieldId = await resolveFieldId(this.page, field);
  if (!fieldId) {
    throw fail(this, {
      message: `Could not find a field "${field}" on the page.`,
      hint: 'Pass the field label, name, id or selector of a text field whose format uses CKEditor 5.',
    });
  }
  let data = null;
  const holds = await pollPage(this.page, ({ id, text, negated }) => {
    const el = document.getElementById(id);
    const instance = el && window.Drupal && Drupal.CKEditor5Instances && Drupal.CKEditor5Instances.get(el.dataset.ckeditor5Id);
    if (!instance) return false;
    const has = instance.getData().includes(text);
    return negated ? !has : has;
  }, { id: fieldId, text, negated: Boolean(notCase) }, notCase ? budget(this) : waitBudget(this, 'step'));
  if (!holds) {
    data = await this.page.evaluate((id) => {
      const el = document.getElementById(id);
      const instance = el && window.Drupal && Drupal.CKEditor5Instances && Drupal.CKEditor5Instances.get(el.dataset.ckeditor5Id);
      return instance ? instance.getData() : null;
    }, fieldId);
    throw fail(this, {
      message: notCase
        ? `Expected the "${field}" rich text editor not to contain "${text}".`
        : `Expected the "${field}" rich text editor to contain "${text}".`,
      cause: data === null ? 'no CKEditor 5 instance is attached to the field' : `its data is: ${data.slice(0, 500)}`,
      hint: 'Fill the editor first (When I fill in the rich text editor field "Body" with "..."); the text is matched in the HTML the editor would save.',
    });
  }
});

/**
 * Assert the toolbar of the rich text editor offers, or does not offer, a
 * command button, by its accessible label ("Bold", "Link", "Insert Media",
 * "Source"), which is how a text format's configured toolbar is checked.
 *
 * Example #1: Then the rich text editor toolbar should have the "Bold" button
 * Example #2: And the rich text editor toolbar should have the "Link" button
 * Example #3: Then the rich text editor toolbar should not have the "Source" button
 * Example #4: And the rich text editor toolbar should have the "Insert Media" button
 * Example #5: Then the rich text editor toolbar should not have the "Code Block" button
 *
 */
Then(/^the rich text editor toolbar should( not)* have the "([^"]*)" button$/, async function (notCase, label) {
  const toolbar = this.page.locator('.ck-toolbar').first();
  await assertPresence(toolbar, undefined, 'the rich text editor toolbar (".ck-toolbar")', { world: this, hint: 'Open a form with a rich text field first (Given I am adding an "article").' });
  const button = this.page.locator('.ck-toolbar button')
    .filter({ has: this.page.locator(`span.ck-button__label:text-is("${label}")`) })
    .or(this.page.locator(`.ck-toolbar button[aria-label="${label}"], .ck-toolbar button[data-cke-tooltip-text="${label}"]`))
    .first();
  await assertPresence(button, notCase, `a "${label}" button in the rich text editor toolbar`, { attached: true, world: this, hint: 'The toolbar is the one the text format configures (/admin/config/content/formats); use the button\'s tooltip text.' });
});

// ---------------------------------------------------------------------------
// The content item a scenario created
// ---------------------------------------------------------------------------

/**
 * Remember the content item on screen as "the content item I created" for
 * the steps below, so a scenario can come back to what it made without
 * knowing its id or alias.
 *
 * @param {object} world
 * @returns {Promise<void>}
 */
async function rememberCreated(world) {
  const nid = await currentNodeId(world.page);
  if (nid) {
    world._drupalCreated = { nid, url: world.page.url() };
  }
}

/**
 * Open the content item the scenario created with "I create a ... content
 * item titled ...", by its id, whatever page the scenario is on now.
 *
 * Example #1: When I view the content item I created
 * Example #2: And I view the content item I created
 * Example #3: When we view the content item we created
 * Example #4: And I view the node I created
 * Example #5: When I visit the content item I created
 *
 */
When(/^(I |we )*(?:view|visit) the (?:content item|node) (?:I|we) created$/, async function (pronounCase) {
  const created = this._drupalCreated;
  if (!created) {
    throw fail(this, {
      message: 'No content item was created in this scenario.',
      hint: 'Create one first with "I create an \\"article\\" content item titled \\"...\\"".',
    });
  }
  await navigate(this, `/node/${created.nid}`);
});

/**
 * Open the edit form of the content item the scenario created.
 *
 * Example #1: When I edit the content item I created
 * Example #2: And I edit the content item I created
 * Example #3: When we edit the content item we created
 * Example #4: And I edit the node I created
 * Example #5: When I open the edit form of the content item I created
 *
 */
When(/^(I |we )*(?:edit|open the edit form of) the (?:content item|node) (?:I|we) created$/, async function (pronounCase) {
  const created = this._drupalCreated;
  if (!created) {
    throw fail(this, {
      message: 'No content item was created in this scenario.',
      hint: 'Create one first with "I create an \\"article\\" content item titled \\"...\\"".',
    });
  }
  await navigate(this, `/node/${created.nid}/edit`);
  await waitForState(this.page.locator('form.node-form, #edit-title-0-value').first(), 'attached', `Expected the edit form of node ${created.nid}.`, {
    world: this,
    hint: 'Log in as a user who may edit this content item first.',
  });
});

/**
 * Delete the content item the scenario created, through its delete form,
 * so a scenario leaves the site as it found it.
 *
 * Example #1: When I delete the content item I created
 * Example #2: And I delete the content item I created
 * Example #3: When we delete the content item we created
 * Example #4: And I delete the node I created
 * Example #5: Then I delete the content item I created
 *
 */
When(/^(I |we )*delete the (?:content item|node) (?:I|we) created$/, async function (pronounCase) {
  const created = this._drupalCreated;
  if (!created) {
    throw fail(this, {
      message: 'No content item was created in this scenario.',
      hint: 'Create one first with "I create an \\"article\\" content item titled \\"...\\"".',
    });
  }
  await navigate(this, `/node/${created.nid}/delete`);
  const confirm = this.page.locator('form.node-confirm-form #edit-submit, form.confirmation #edit-submit, ' + VISIBLE_SUBMIT).first();
  await waitForState(confirm, 'visible', `Expected the delete confirmation form on /node/${created.nid}/delete.`, {
    world: this,
    hint: 'Log in as a user who may delete this content item first.',
  });
  await submitInPage(this, 'form.node-confirm-form #edit-submit, form.confirmation #edit-submit, #edit-submit', 'form.node-confirm-form, form.confirmation');
  this._drupalCreated = null;
});

// ---------------------------------------------------------------------------
// Taxonomy terms and menu links
// ---------------------------------------------------------------------------

/**
 * Create a taxonomy term in a vocabulary, by the vocabulary's machine name
 * ("tags"), through its add form (`/admin/structure/taxonomy/manage/<vocabulary>/add`).
 *
 * Example #1: When I create a "tags" taxonomy term named "Playwright"
 * Example #2: And I create a "tags" taxonomy term named "Cucumber"
 * Example #3: When we create a "topics" taxonomy term named "Testing"
 * Example #4: And I create a "tags" term named "Release"
 * Example #5: When I create a "categories" taxonomy term named "News"
 *
 */
When(/^(I |we )*create an? "([^"]*)" (?:taxonomy )?term named "([^"]*)"$/, async function (pronounCase, vocabulary, name) {
  await navigate(this, `/admin/structure/taxonomy/manage/${vocabulary}/add`);
  const field = this.page.locator('#edit-name-0-value').first();
  await waitForState(field, 'visible', `Expected the term add form of the "${vocabulary}" vocabulary.`, {
    world: this,
    hint: 'Pass the machine name of a vocabulary (/admin/structure/taxonomy), and log in as a user who may create its terms.',
  });
  await fillLocator(this.page, field, name, 'Name');
  await submitInPage(this, 'form.taxonomy-term-form #edit-submit, #edit-submit', 'form.taxonomy-term-form');
  // submitInPage has waited for the page the save led to: an error message
  // shows on it within the settle length, or not at all.
  await ifShown(this.page.locator(messageSelector(this, 'error')), budget(this), async (error) => {
    throw fail(this, {
      message: `Creating the "${name}" term failed.`,
      cause: excerpt(await error.textContent()),
      hint: 'The site says what it refused; log in as a user who may create terms of this vocabulary.',
    });
  });
});

/**
 * Add a link to a menu through the menu's add-link form
 * (`/admin/structure/menu/manage/<menu>/add`), by the menu's machine name
 * ("main", "footer"), with a title and a path or URL.
 *
 * Example #1: When I add a menu link titled "Sample" to "/sample-article" in the "main" menu
 * Example #2: And I add a menu link titled "Home" to "/" in the "main" menu
 * Example #3: When we add a menu link titled "Documentation" to "https://www.example.org/docs" in the "footer" menu
 * Example #4: And I add a menu link titled "Log in" to "/user/login" in the "account" menu
 * Example #5: When I add a menu link titled "Node one" to "/node/1" in the "main" menu
 *
 */
When(/^(I |we )*add a menu link titled "([^"]*)" to "([^"]*)" in the "([^"]*)" menu$/, async function (pronounCase, title, target, menu) {
  await navigate(this, `/admin/structure/menu/manage/${menu}/add`);
  const titleField = this.page.locator('#edit-title-0-value').first();
  await waitForState(titleField, 'visible', `Expected the add-link form of the "${menu}" menu.`, {
    world: this,
    hint: 'Pass the machine name of a menu (/admin/structure/menu), and log in as a user who may administer menus.',
  });
  await fillLocator(this.page, titleField, title, 'Menu link title');
  await fillLocator(this.page, this.page.locator('#edit-link-0-uri').first(), target, 'Link');
  await submitInPage(this, 'form.menu-link-content-form #edit-submit, form.menu-link-content-menu-link-content-form #edit-submit, #edit-submit', 'form.menu-link-content-form');
  // submitInPage has waited for the page the save led to: an error message
  // shows on it within the settle length, or not at all.
  await ifShown(this.page.locator(messageSelector(this, 'error')), budget(this), async (error) => {
    throw fail(this, {
      message: `Adding the "${title}" link to the "${menu}" menu failed.`,
      cause: excerpt(await error.textContent()),
      hint: 'The link must be a path of the site ("/node/1") or a full URL; the site says what it refused.',
    });
  });
});

/**
 * The delete links of the rows of an administration listing whose title is
 * the given text, read with the current session without leaving the page.
 *
 * @param {object} world - The cucumber World.
 * @param {string} path - The listing.
 * @param {string} title - The exact title of the row's link.
 * @param {RegExp} pattern - What the row's own link looks like, with the id as group 1.
 * @returns {Promise<string[]>} The ids found.
 */
async function listedIds(world, path, title, pattern) {
  const url = joinUrl(world.launchUrl, path);
  const response = await world.page.request.get(url, { failOnStatusCode: false });
  if (response.status() !== 200) {
    const denied = response.status() === 403;
    throw fail(world, {
      message: denied ? `This account may not open ${path}, so nothing was deleted.` : `Could not read ${path}.`,
      cause: `${url} answered ${response.status()}`,
      hint: denied
        ? 'An account that may create an item is not always allowed to list or delete it: on Drupal 11 the Content editor role of the Standard profile creates and edits Tags terms, and has neither "Access the taxonomy vocabulary overview page" nor "Delete terms". Log in as an administrator for the cleanup step.'
        : 'Log in first as a user who may administer the site, and check the machine name in the step.',
    });
  }
  const html = await response.text();
  return world.page.evaluate(({ html, title, source }) => {
    const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const pattern = new RegExp(source);
    const ids = [];
    for (const row of doc.querySelectorAll('tr')) {
      const links = [...row.querySelectorAll('a[href]')];
      if (!links.some((a) => norm(a.textContent) === title)) continue;
      for (const a of links) {
        const match = (a.getAttribute('href') || '').match(pattern);
        if (match && !ids.includes(match[1])) ids.push(match[1]);
      }
    }
    return ids;
  }, { html, title, source: pattern.source });
}

/**
 * Delete the taxonomy terms with a given name from a vocabulary, through
 * each term's delete form, so a scenario that created a term leaves the site
 * as it found it. Passes when no such term exists. The account needs the
 * vocabulary overview and the right to delete its terms: on Drupal 11 the
 * Content editor role of the Standard profile may create a Tags term and may
 * not delete it, so log in as an administrator for the cleanup.
 *
 * Example #1: When I delete the "tags" taxonomy term named "Playwright"
 * Example #2: And I delete the "tags" taxonomy term named "Cucumber"
 * Example #3: When we delete the "topics" taxonomy term named "Testing"
 * Example #4: And I delete the "tags" term named "Release"
 * Example #5: When I delete the "categories" taxonomy terms named "News"
 *
 */
When(/^(I |we )*delete the "([^"]*)" (?:taxonomy )?terms? named "([^"]*)"$/, async function (pronounCase, vocabulary, name) {
  const ids = await listedIds(this, `/admin/structure/taxonomy/manage/${vocabulary}/overview`, name, /\/taxonomy\/term\/(\d+)(?:\/|\?|$)/);
  for (const id of ids) {
    await navigate(this, `/taxonomy/term/${id}/delete`);
    await waitForState(this.page.locator('form.confirmation, form[id$="-delete-form"]').first(), 'attached', `Expected the delete form of term ${id}.`, {
      world: this,
      hint: 'Log in as an administrator for the cleanup step.',
    });
    await submitInPage(this, 'form.confirmation [data-drupal-selector="edit-submit"], form[id$="-delete-form"] [data-drupal-selector="edit-submit"], #edit-submit', 'form.confirmation');
  }
  this.attach(`taxonomy terms named "${name}" removed: ${ids.length}`);
});

/**
 * Delete the links with a given title from a menu, through each link's
 * delete form, so a scenario that added a menu link leaves the site as it
 * found it. Only links created on the site are removed (the links a module
 * defines cannot be deleted). Passes when no such link exists.
 *
 * Example #1: When I delete the menu link titled "Sample" from the "main" menu
 * Example #2: And I delete the menu link titled "Home page" from the "main" menu
 * Example #3: When we delete the menu link titled "Documentation" from the "footer" menu
 * Example #4: And I delete the menu links titled "Log in" from the "account" menu
 * Example #5: When I delete the menu links titled "Node one" from the "main" menu
 *
 */
When(/^(I |we )*delete the menu links? titled "([^"]*)" from the "([^"]*)" menu$/, async function (pronounCase, title, menu) {
  const ids = await listedIds(this, `/admin/structure/menu/manage/${menu}`, title, /\/admin\/structure\/menu\/item\/(\d+)\/(?:edit|delete)/);
  for (const id of ids) {
    await navigate(this, `/admin/structure/menu/item/${id}/delete`);
    await waitForState(this.page.locator('form.confirmation, form[id$="-delete-form"]').first(), 'attached', `Expected the delete form of menu link ${id}.`, {
      world: this,
      hint: 'Log in as an administrator for the cleanup step.',
    });
    await submitInPage(this, 'form.confirmation [data-drupal-selector="edit-submit"], form[id$="-delete-form"] [data-drupal-selector="edit-submit"], #edit-submit', 'form.confirmation');
  }
  this.attach(`menu links titled "${title}" removed: ${ids.length}`);
});

module.exports = { rememberCreated, toggleFormSection, operateFormSection };
