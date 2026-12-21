'use strict';

// Shared helpers for the Drupal step packs.
//
// Not a step file: it registers no step definitions and no hooks. It holds the
// plumbing `drupal-core.steps.js` uses and that downstream packs (for example
// `@webship-js/drupal-cms-steps`) can require instead of copying: optional
// argument handling, presence and text assertions, the named selectors of the
// preset, what a page says about itself (`drupalSettings`, the document
// title, its messages), the users registry, the robust in-page form submit
// used to log in, Form API field resolution, CKEditor 5 data writing, checkbox
// state lookups and a session-aware status probe.
//
// How the steps find things, in this order:
//
//   1. what core states regardless of the theme: `drupalSettings`, ARIA roles
//      and labels, `data-drupal-*` attributes, Form API ids, the HTTP answer;
//   2. the class names core's own themes print (`.messages--status`,
//      `body.path-frontpage`, `h1.page-title`), as a fallback;
//   3. a named selector of `tests/selectors/drupal-core.json`, which a project
//      overrides in `worldParameters.selectors` when its theme prints
//      something else.
//
// Everything here builds on webship-js's own helpers (`gotoUrl`, `smartSettle`,
// `waitBudget`, `eventually`, `clickLocator`, `fillLocator`, `failure`) so the
// steps wait, click, fill and fail like the core webship-js steps. Every wait
// length comes from the configuration, never from a literal:
//
//   - `waitBudget(world, 'lookup' | 'step' | 'page')`: an element about to be
//     acted on, what a step waits to see, a page to load
//     (`worldParameters.timeouts`, `WEBSHIP_WAIT_LOOKUP` / `_STEP` / `_PAGE`);
//   - `budget(world)`: how long a page gets to settle after a navigation
//     (`worldParameters.minWaitTime.page`);
//   - `worldParameters.loginWait` and `formWait`: the delays a protected form
//     requires, the only wall-clock waits (`waitOut`).

const {
  gotoUrl,
  waitForPageLoad,
  smartSettle,
  failure,
  humanize,
  isTimeout,
  waitBudget,
  eventually,
  waitOut,
  clickLocator,
  fillLocator,
  pollPage,
  resolveUser,
} = require('webship-js/tests/step-definitions/webship');

// The default length of a page wait: `waitBudget(world, 'page')` without a
// World (30 seconds, `WEBSHIP_WAIT_PAGE`), kept below webship-js's step
// timeout. Kept for the packs that import it; the steps of this pack ask
// `waitBudget` with their World.
const WAIT_TIMEOUT = waitBudget(undefined, 'page');

// `#edit-submit` is not unique on a Drupal page: a search block, an exposed
// Views filter or a second form rendered from the anonymous page cache can each
// carry the same id, because blocks assembled from separate render caches do
// not share core's HTML-id dedup registry. Every submit click goes through the
// visible one.
const VISIBLE_SUBMIT = '#edit-submit:visible';

// The login form, by the selector Form API states for it whatever the theme,
// then by the id and class core derives from the form's machine name.
const LOGIN_FORM = 'form[data-drupal-selector="user-login-form"], #user-login-form, form.user-login-form';

/**
 * Whether an optional step argument was actually supplied.
 *
 * A regex group that did not participate in the match reaches the step body as
 * `undefined` from cucumber-js and as `null` once an argument transform has
 * run, so every optional argument is tested through this rather than against
 * one of the two.
 *
 * @param {*} value
 * @returns {boolean}
 */
function supplied(value) {
  return value !== undefined && value !== null;
}

/**
 * How long a page gets to settle after a navigation or an action:
 * `worldParameters.minWaitTime.page`, else the lookup length of
 * `waitBudget`.
 *
 * @param {object} world
 * @returns {number}
 */
function budget(world) {
  return (world && world.minWaitTime && Number(world.minWaitTime.page) > 0)
    ? Number(world.minWaitTime.page)
    : waitBudget(world, 'lookup');
}

/**
 * The page behind a World, a Page or a Locator, for a failure's `Page:` line.
 *
 * @param {object} scope
 * @returns {import('playwright').Page|null}
 */
function pageOf(scope) {
  if (!scope) return null;
  if (typeof scope.page === 'function') return scope.page();
  if (scope.page && typeof scope.page.url === 'function') return scope.page;
  if (typeof scope.url === 'function') return scope;
  return null;
}

/**
 * A tester-facing failure of this pack, through webship-js's `failure()`:
 * what was expected, what the page shows instead (`Found:`), the page
 * (`Page:`) and what to do next (`Hint:`), with no call log and no stack.
 *
 * Takes the same input as webship-js's `friendly()`: a message with an
 * optional cause, or `{ message, cause, hint }`. A cause that is an error is
 * put in plain words (`humanize`).
 *
 * @param {object} scope - The World, the Page or a Locator of the page.
 * @param {string|{message: string, cause?: (string|Error), hint?: string}} input
 * @param {string|Error} [cause]
 * @returns {Error}
 */
function fail(scope, input, cause) {
  const o = typeof input === 'string' ? { message: input, cause } : (input || {});
  const why = o.cause === undefined || o.cause === null || o.cause === ''
    ? undefined
    : (typeof o.cause === 'string' ? o.cause : humanize(o.cause));
  return failure(pageOf(scope), o.message, { found: why, hint: o.hint });
}

/**
 * Join the launch URL and a path with exactly one slash, so a path with or
 * without a leading slash resolves the same. Absolute URLs pass through.
 *
 * @param {string} launchUrl
 * @param {string} url
 * @returns {string}
 */
function joinUrl(launchUrl, url) {
  if (!url) return launchUrl;
  if (/^https?:\/\//i.test(url)) return url;
  return String(launchUrl).replace(/\/+$/, '') + '/' + String(url).replace(/^\/+/, '');
}

/**
 * Open a path on the site under test and wait for the page to settle.
 *
 * @param {object} world - The cucumber World (`this` inside a step).
 * @param {string} url - A path such as `/user/login`, or an absolute URL.
 * @returns {Promise<void>}
 */
async function navigate(world, url) {
  await gotoUrl(world.page, joinUrl(world.launchUrl, url));
  await world.page.waitForSelector('body', { state: 'attached', timeout: waitBudget(world, 'page') });
  await waitForPageLoad(world.page, budget(world));
}

// What to do when an element did not reach the state a step waited for.
const STATE_HINTS = {
  attached: 'it is there once the step that opens it has run; a theme that prints other markup needs a named selector in worldParameters.selectors.css.',
  visible: 'it shows once the step that opens it has run; a theme that prints other markup needs a named selector in worldParameters.selectors.css.',
  detached: 'it goes once the step that removes it has run.',
  hidden: 'it hides once the step that closes it has run.',
};

/**
 * Wait for a locator to reach a state, reporting the authored message (plus a
 * humanized cause, the page and a hint) instead of a raw Playwright timeout.
 * The length is the page length of the configuration
 * (`waitBudget(world, 'page')`).
 *
 * @param {import('playwright').Locator} locator
 * @param {'attached'|'detached'|'visible'|'hidden'} state
 * @param {string} message
 * @param {object|{world?: object, hint?: string, timeout?: number}} [options] - The World, or options.
 * @returns {Promise<void>}
 */
async function waitForState(locator, state, message, options) {
  const o = options && (options.page || options.parameters) ? { world: options } : (options || {});
  try {
    await locator.waitFor({ state, timeout: o.timeout || waitBudget(o.world, 'page') });
  } catch (error) {
    throw fail(locator, { message, cause: error, hint: o.hint || STATE_HINTS[state] });
  }
}

/**
 * Assert an element is present or, when the step said "not", absent.
 *
 * A single `( not)*` group in a step regex covers both polarities through this
 * rather than a second step definition for the negative phrasing.
 *
 * `attached` picks presence-in-DOM over visibility, for markup core renders but
 * scripts may keep hidden for a moment (body classes, the admin toolbar's
 * anti-flicker phase, a results list inside a collapsed region).
 *
 * @param {import('playwright').Locator} locator
 * @param {string|null|undefined} negated - The captured " not" group, if any.
 * @param {string} label - Human description, e.g. 'the breadcrumb (".breadcrumb")'.
 * @param {{attached?: boolean}} [options]
 * @returns {Promise<void>}
 */
async function assertPresence(locator, negated, label, options = {}) {
  const present = options.attached ? 'attached' : 'visible';
  const absent = options.attached ? 'detached' : 'hidden';
  await waitForState(
    locator,
    negated ? absent : present,
    negated ? `Expected ${label} to be absent.` : `Expected ${label} to be present.`,
    { world: options.world, hint: options.hint }
  );
}

/**
 * Assert a locator's text contains, or with `negated` does not contain, an
 * expected substring, when the step supplied one. Steps that take an optional
 * `"..."` argument share this so the "is it there" and "does it say the right
 * thing" halves stay one step.
 *
 * The assertion is the wait: the locator is narrowed to the elements whose
 * text contains the substring and Playwright polls for that narrowed set to
 * exist (or to be gone), so text that arrives a moment after the element does
 * still passes, and a miss fails through the authored message.
 *
 * @param {import('playwright').Locator} locator
 * @param {string|null|undefined} expectedText
 * @param {string} label
 * @param {{negated?: boolean, timeout?: number, world?: object}} [options]
 * @returns {Promise<void>}
 */
async function assertContainsText(locator, expectedText, label, options = {}) {
  if (!supplied(expectedText)) return;
  const negated = Boolean(options.negated);
  // Whitespace-collapsed, case-sensitive substring match, as a regex so
  // Playwright's `hasText` keeps the case.
  const pattern = new RegExp(
    expectedText.trim().split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  );
  const withText = locator.filter({ hasText: pattern });
  try {
    await withText.waitFor({ state: negated ? 'detached' : 'attached', timeout: options.timeout || waitBudget(options.world, 'page') });
  } catch (error) {
    if (!isTimeout(error)) throw fail(locator, { message: `Could not read ${label}.`, cause: error, hint: 'the page changed or closed while it was read; wait for the page first.' });
    // Only for the message: what the element reads now, if it is there.
    const text = ((await locator.textContent({ timeout: waitBudget(options.world, 'lookup') }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    throw fail(locator, {
      message: negated
        ? `Expected ${label} not to contain "${expectedText}".`
        : `Expected ${label} to contain "${expectedText}".`,
      cause: `it reads "${text}"`,
      hint: 'Text is matched as a substring, whitespace-collapsed but case-sensitive.',
    });
  }
}

// ---------------------------------------------------------------------------
// Named selectors and what the page says about itself
// ---------------------------------------------------------------------------

/**
 * The CSS selector a name of the selector registry stands for: the project's
 * own value when it set one (`worldParameters.selectors.css` or a selectors
 * file), else the pack's preset, else the fallback given here. This is how a
 * theme that prints other markup than core's themes is taught to the steps
 * without touching them.
 *
 * @param {object} world - The cucumber World.
 * @param {string} name - A registry name, for example "status message".
 * @param {string} fallback - The selector to use when the name is not set.
 * @returns {string}
 */
function namedSelector(world, name, fallback) {
  const css = world && world.__selectorsCss && world.__selectorsCss[name];
  return (typeof css === 'string' && css.trim()) ? css : fallback;
}

/**
 * Read a check again until it returns a truthy value or the time is up,
 * through webship-js's `eventually` (no sleep, no deadline loop of its own).
 * Unlike `eventually` it does not fail on a miss: it returns the last value,
 * and the step reports what it saw. An error the check throws is thrown.
 *
 * @param {function(): Promise<*>} check
 * @param {number} timeout - Milliseconds, from the configuration.
 * @param {import('playwright').Page} page
 * @returns {Promise<*>} The last value the check returned.
 */
async function pollUntil(check, timeout, page) {
  let last;
  let thrown = null;
  const read = async () => {
    try {
      last = await check();
    } catch (error) {
      thrown = error;
    }
    return last;
  };
  try {
    await eventually({ page }, read, (value) => thrown !== null || Boolean(value), { timeout });
  } catch (error) {
    // A miss: the step reports the last value it read.
  }
  if (thrown) throw thrown;
  return last;
}

/**
 * What the page says about itself, read in one pass: core's settings payload
 * (`drupalSettings.path`, also when the script that builds the object never
 * ran: the JSON of the `drupal-settings-json` tag is parsed directly), the
 * document title, the body classes, the visible headings and the path.
 *
 * @param {import('playwright').Page} page
 * @param {string} [titleSelector] - The "page title" selector.
 * @returns {Promise<{path: object|null, uid: number|null, title: string, bodyClasses: string[], headings: string[], pathname: string}>}
 */
async function pageFacts(page, titleSelector) {
  return page.evaluate((titleSelector) => {
    const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const visible = (el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    let settings = (typeof window.drupalSettings === 'object' && window.drupalSettings) || null;
    if (!settings) {
      const tag = document.querySelector('script[data-drupal-selector="drupal-settings-json"]');
      try { settings = tag ? JSON.parse(tag.textContent) : null; } catch (e) { settings = null; }
    }
    let headings = [];
    try {
      const all = [...document.querySelectorAll(titleSelector || 'h1')].filter(visible);
      // The heading of the main region comes first: a theme may print the
      // site name as an <h1> in its header.
      const main = all.filter((el) => el.closest('main, [role="main"], #main-content, #content'));
      headings = [...main, ...all.filter((el) => !main.includes(el))].map((el) => norm(el.innerText || el.textContent));
    } catch (e) {
      headings = [];
    }
    return {
      path: (settings && settings.path) || null,
      uid: settings && settings.user ? Number(settings.user.uid) : null,
      title: norm(document.title),
      bodyClasses: document.body ? [...document.body.classList] : [],
      headings,
      pathname: window.location.pathname,
    };
  }, titleSelector || null);
}

// The three kinds of message core renders, with the registry name of each and
// the heading core's template gives it (the `aria-label` of the message).
const MESSAGE_TYPES = {
  status: {
    name: 'status message',
    label: 'Status message',
    fallback: '[aria-label="Status message"], [data-drupal-messages] [role="status"], .messages--status, [data-drupal-messages] .uk-alert-success',
  },
  warning: {
    name: 'warning message',
    label: 'Warning message',
    fallback: '[aria-label="Warning message"], .messages--warning, [data-drupal-messages] .uk-alert-warning',
  },
  error: {
    name: 'error message',
    label: 'Error message',
    // Core's Default Admin theme (Drupal 12) and core's JavaScript messages
    // give warnings role="alert" too: a warning is not an error.
    fallback: '[aria-label="Error message"], [data-drupal-messages] [role="alert"]:not(.messages--warning):not(.messages--status), .messages--error, [data-drupal-messages] .uk-alert-danger',
  },
};

/**
 * The selector of one kind of message.
 *
 * @param {object} world - The cucumber World.
 * @param {'status'|'warning'|'error'} type
 * @returns {string}
 */
function messageSelector(world, type) {
  return namedSelector(world, MESSAGE_TYPES[type].name, MESSAGE_TYPES[type].fallback);
}

/**
 * The messages on screen. `typed` holds the text of every visible message of
 * the asked kind; `untyped` holds the text of a messages region
 * (`[data-drupal-messages]`) whose theme prints nothing that tells the kinds
 * apart, so a step can still find a message by its text there; `others`
 * names the other kinds on screen, for the error a failing step reports.
 *
 * @param {object} world - The cucumber World.
 * @param {'status'|'warning'|'error'} type
 * @returns {Promise<{typed: string[], untyped: string[], others: string[]}>}
 */
async function readMessages(world, type) {
  const selectors = {};
  for (const key of Object.keys(MESSAGE_TYPES)) selectors[key] = messageSelector(world, key);
  const region = namedSelector(world, 'messages', '[data-drupal-messages], .messages');
  return world.page.evaluate(({ type, selectors, region }) => {
    const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const visible = (el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const all = (selector) => {
      try { return [...document.querySelectorAll(selector)].filter(visible); } catch (e) { return []; }
    };
    const typed = all(selectors[type]).map((el) => norm(el.innerText || el.textContent)).filter(Boolean);
    const others = [];
    for (const key of Object.keys(selectors)) {
      if (key !== type && all(selectors[key]).length) others.push(key);
    }
    const anyTyped = Object.keys(selectors).map((key) => selectors[key]).join(', ');
    const untyped = all(region)
      .filter((el) => {
        try { return !el.matches(anyTyped) && !el.querySelector(anyTyped); } catch (e) { return true; }
      })
      .map((el) => norm(el.innerText || el.textContent))
      .filter(Boolean);
    return { typed, untyped, others };
  }, { type, selectors, region });
}

/**
 * Assert a message of one kind is, or is not, on screen, optionally with a
 * text it must contain (whitespace-collapsed, case-sensitive).
 *
 * The message is found by what core states for it (the `aria-label` of
 * core's message template, the `status` and `alert` roles inside the
 * `data-drupal-messages` region), then by the classes of core's themes, or by
 * the "status message", "warning message" and "error message" named
 * selectors when the project set them. In a messages region that tells no
 * kinds apart, a message is still found by its text.
 *
 * @param {object} world - The cucumber World.
 * @param {'status'|'warning'|'error'} type
 * @param {string|null|undefined} negated - The captured " not" group, if any.
 * @param {string|null|undefined} expectedText
 * @returns {Promise<void>}
 */
async function assertMessage(world, type, negated, expectedText) {
  const hasText = supplied(expectedText) && expectedText.trim() !== '';
  const wanted = hasText ? expectedText.replace(/\s+/g, ' ').trim() : '';
  let seen = { typed: [], untyped: [], others: [] };
  const check = async () => {
    seen = await readMessages(world, type).catch(() => ({ typed: [], untyped: [], others: [] }));
    const shown = hasText
      ? seen.typed.some((text) => text.includes(wanted)) || seen.untyped.some((text) => text.includes(wanted))
      : seen.typed.length > 0;
    return negated ? !shown : shown;
  };
  // A message that should be there gets the page length; one that should not
  // is judged once the page has settled.
  if (await pollUntil(check, negated ? budget(world) : waitBudget(world, 'page'), world.page)) return;
  const kind = type === 'error' ? 'an error message' : `a ${type} message`;
  const shown = seen.typed.length
    ? `the ${type} message${seen.typed.length > 1 ? 's read' : ' reads'}: ${seen.typed.map((text) => `"${text.slice(0, 200)}"`).join(' | ')}`
    : (seen.untyped.length
      ? `the messages region reads "${seen.untyped.join(' | ').slice(0, 300)}" and nothing in it tells a ${type} message apart`
      : `the page shows no ${type} message${seen.others.length ? ` (it shows: ${seen.others.join(', ')})` : ''}`);
  throw fail(world, {
    message: negated
      ? `Expected ${hasText ? `no ${type} message containing "${wanted}"` : `no ${type} message`}.`
      : `Expected ${kind}${hasText ? ` containing "${wanted}"` : ''}.`,
    cause: shown,
    hint: `A message is found by its aria-label ("${MESSAGE_TYPES[type].label}"), its role inside [data-drupal-messages] or the classes of core's themes. For a theme that prints something else, set the "${MESSAGE_TYPES[type].name}" named selector in worldParameters.selectors.css.`,
  });
}

/**
 * The text of the first visible error on screen (a field error or an error
 * message), or an empty string. For the cause a failing step reports.
 *
 * @param {object} world - The cucumber World.
 * @returns {Promise<string>}
 */
async function firstErrorText(world) {
  const selector = `.form-item--error-message, ${messageSelector(world, 'error')}`;
  return world.page.evaluate((selector) => {
    const visible = (el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    let found = [];
    try { found = [...document.querySelectorAll(selector)].filter(visible); } catch (e) { found = []; }
    return found.length ? (found[0].innerText || found[0].textContent || '').replace(/\s+/g, ' ').trim() : '';
  }, selector).catch(() => '');
}

// ---------------------------------------------------------------------------
// Users registry
// ---------------------------------------------------------------------------

// `resolveUser(world, handle)` is webship-js's own (re-exported below): the
// account a handle of `worldParameters.users` names, `{ handle, username,
// password, ...the entry's other keys }`. `WEBSHIP_USER_<HANDLE>_USERNAME`
// and `_PASSWORD` win over the entry; an unknown handle fails with the
// handles there are and a near match, never with a password.

// ---------------------------------------------------------------------------
// Form submission
// ---------------------------------------------------------------------------

/**
 * Runs inside the page (it is passed to `page.evaluate`, so it uses nothing
 * from this module) and changes nothing there: find the submit control a
 * selector list means, and the fields that block its form.
 *
 * `#edit-submit` is not unique on a Drupal page, so the control is chosen
 * with care. The selector list is read in the order it is written, most
 * specific first: the first selector with a visible match wins, and among
 * its matches one inside the main region wins over one in the header or a
 * sidebar (a search block there has an `#edit-submit` of its own). Only when
 * nothing is visible is a hidden match taken, which the click then reports
 * as hidden.
 *
 * The control is returned as the selector it matched and its position among
 * that selector's matches, for Playwright to click.
 *
 * @param {{selector: string}} input
 * @returns {{found: boolean, part: (string|null), index: number, name: string, blocked: Array<{label: string, name: string, message: string}>}}
 */
function submitControlInPage(input) {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const inMain = (el) => Boolean(el.closest('main, [role="main"], #main-content, .layout-content, [role="dialog"], dialog, #drupal-off-canvas'))
    || Boolean(el.form && el.form.closest('main, [role="main"], #main-content, .layout-content'));
  // Split the list on its top-level commas.
  const parts = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const ch of String(input.selector || '')) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(' || ch === '[') {
      depth += 1;
    } else if (ch === ')' || ch === ']') {
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  const matches = (part) => {
    try { return [...document.querySelectorAll(part)]; } catch (e) { return []; }
  };
  let button = null;
  let chosen = { part: null, index: -1 };
  for (const part of parts) {
    const all = matches(part);
    const shown = all.filter(visible);
    if (shown.length) {
      button = shown.find(inMain) || shown[0];
      chosen = { part, index: all.indexOf(button) };
      break;
    }
  }
  if (!button) {
    for (const part of parts) {
      const all = matches(part);
      if (all.length) {
        button = all[0];
        chosen = { part, index: 0 };
        break;
      }
    }
  }
  let blocked = [];
  const form = (button && button.form) || null;
  if (button && form && !form.noValidate && !button.formNoValidate) {
    blocked = [...form.elements]
      .filter((el) => el.willValidate && !el.checkValidity())
      .map((el) => {
        const label = el.id ? document.querySelector(`label[for="${el.id}"]`) : null;
        return {
          label: norm(label ? label.textContent : (el.getAttribute('aria-label') || el.name || el.id)),
          name: el.name || el.id || '',
          message: el.validationMessage,
        };
      });
  }
  const name = button ? norm(button.value || button.textContent || button.getAttribute('aria-label') || button.id) : '';
  return { found: Boolean(button), part: chosen.part, index: chosen.index, name, blocked };
}

/**
 * The fields that stop the browser from submitting a form: every control of
 * the form the submit button belongs to that fails HTML5 constraint
 * validation (an empty required field, a malformed email address), with its
 * label and the browser's own message. Empty when the form, or the button,
 * opts out of validation (`novalidate`, `formnovalidate`).
 *
 * @param {import('playwright').Page} page
 * @param {string} selector - CSS selector(s) for the submit control.
 * @returns {Promise<Array<{label: string, name: string, message: string}>>}
 */
async function blockingFields(page, selector) {
  const state = await page.evaluate(submitControlInPage, { selector }).catch(() => null);
  return state ? state.blocked : [];
}

/**
 * Submit a form through its submit button, the way a person does: a
 * Playwright click (visible, enabled, not covered), then the navigation it
 * causes, then the page settles.
 *
 * `selector` may list several candidates, most specific first: the first
 * selector with a visible match is used, and a match in the main region is
 * preferred to one in the header or a sidebar (see `submitControlInPage`).
 * The click goes through webship-js's `clickLocator`: when something covers
 * the button (a sticky bar, a chat widget, a cookie banner), the step says
 * what is on top of it instead of clicking underneath it.
 *
 * When the browser will refuse the submit (a required field is empty), no
 * navigation can follow: the button is still clicked, so the browser shows
 * its own message, but nothing is waited for. The blocking fields are kept
 * on `world._drupalSubmitBlocked` (an empty list after a submit that went
 * through) for the step to report or to assert on.
 *
 * @param {object} world - The cucumber World.
 * @param {string} selector - CSS selector(s) for the submit control.
 * @param {string} [formSelector] - The form, named in the failure when no button matches.
 * @returns {Promise<boolean>} Whether a submit button was found (and clicked).
 */
async function submitInPage(world, selector, formSelector) {
  const page = world.page;
  const pick = await page.evaluate(submitControlInPage, { selector }).catch(() => null);
  world._drupalSubmitBlocked = (pick && pick.blocked) || [];
  if (!pick || !pick.found) return false;
  const button = page.locator(pick.part).nth(pick.index);
  const name = pick.name || (formSelector ? `the submit button of ${formSelector}` : 'the submit button');
  if (world._drupalSubmitBlocked.length) {
    await clickLocator(page, button, name, { world });
    return true;
  }
  // Armed before the click, so a fast redirect is not missed. A submit
  // handled by AJAX does not navigate: the wait then ends at its length
  // and the page settles all the same.
  const navigated = page.waitForEvent('framenavigated', {
    predicate: (frame) => frame === page.mainFrame(),
    timeout: waitBudget(world, 'page'),
  }).then(() => true, () => false);
  await clickLocator(page, button, name, { world });
  if (await navigated) await page.waitForLoadState('domcontentloaded', { timeout: waitBudget(world, 'page') });
  await smartSettle(page, budget(world));
  return true;
}

/**
 * Fail with the browser's own validation message when the last
 * `submitInPage` was refused by the browser, naming each blocking field.
 *
 * @param {object} world - The cucumber World.
 * @param {string} what - The form, for the message ("the node form").
 * @returns {void}
 */
function failIfSubmitBlocked(world, what) {
  const blocked = world._drupalSubmitBlocked || [];
  if (!blocked.length) return;
  throw fail(world, {
    message: `The browser refused to submit ${what}.`,
    cause: blocked.map((field) => `"${field.label}": ${field.message}`).join(' | '),
    hint: 'Fill the fields named above first. A scenario that expects the refusal uses "I try to save the content" and then "the \\"...\\" field should block submission as required".',
  });
}

/**
 * Log in through core's login form (`/user/login`, `#edit-name`,
 * `#edit-pass`, `#edit-submit`): fill both fields, wait out the form's time
 * limit when the site has one (`worldParameters.loginWait`), press "Log in",
 * then prove the session is open from what the page shows.
 *
 * @param {object} world - The cucumber World.
 * @param {string} username
 * @param {string} password
 * @returns {Promise<void>}
 */
async function loginWithForm(world, username, password) {
  const page = world.page;
  // Start from a fresh session: an authenticated visitor is redirected away
  // from /user/login to their profile and would never see the form.
  await world.context.clearCookies();
  await navigate(world, '/user/login');
  await waitForState(
    page.locator('#edit-name').first(),
    'visible',
    'Expected the login form\'s username field ("#edit-name") on /user/login.',
    { world, hint: 'Open the login page (Given I am on the login page); a site that moved its login form needs its own path.' }
  );
  await fillLocator(page, page.locator('#edit-name').first(), username, 'Username');
  await fillLocator(page, page.locator('#edit-pass').first(), password, 'Password');
  // A site that protects the login form with Honeypot refuses a form sent
  // within its time limit (2 seconds by default): `worldParameters.loginWait`
  // (milliseconds) holds the submit back for that long. The one wall-clock
  // wait of a login, which the site itself requires (rule 1.8).
  const loginWait = Number(world.parameters && world.parameters.loginWait) || 0;
  if (loginWait > 0) await waitOut(world, loginWait, 'the time limit of the login form (worldParameters.loginWait)');
  const found = await submitInPage(world, `${LOGIN_FORM.split(', ').map((form) => `${form} [data-drupal-selector="edit-submit"]`).join(', ')}, #user-login-form #edit-submit, #edit-submit`, LOGIN_FORM);
  if (!found) {
    throw fail(world, {
      message: 'The login form has no "Log in" button.',
      hint: 'Open the login page (Given I am on the login page) and check that it shows core\'s login form.',
    });
  }
  if (await waitForAuthenticated(world, waitBudget(world, 'lookup'))) return;
  // Report a refused login as what it is, instead of leaving the next step
  // to fail on a page that is still the login form.
  const form = page.locator(LOGIN_FORM).first();
  if (await form.isVisible()) {
    const text = (await firstErrorText(world)) || 'the login form is still shown';
    // Honeypot's refusal: "There was a problem with your form submission.
    // Please wait 6 seconds and try again." Its time limit grows after each
    // refused form from the same address, so the wait must come before the
    // first login of the run.
    if (/problem with your form submission|please wait \d+ seconds? and try again/i.test(text)) {
      throw fail(world, {
        message: `Logging in as "${username}" was refused by the form's time limit (the login waited ${loginWait} ms before it was sent).`,
        cause: text,
        hint: 'The login form is protected by a time limit (the Honeypot module). Set DRUPAL_LOGIN_WAIT (worldParameters.loginWait, in milliseconds) above that limit: 3000 on a Webship site. Honeypot lengthens its limit after each refused form from the same address, so wait for it to cool down (or clear its flood table) before the next run.',
      });
    }
    throw fail(world, {
      message: `Logging in as "${username}" was refused.`,
      cause: text,
      hint: 'Accounts are part of the site\'s build: check that this one exists on the site under test and that worldParameters.users in cucumber.js names it with its current password.',
    });
  }
  if (await waitForAuthenticated(world, waitBudget(world, 'page'))) return;
  throw fail(world, {
    message: `Expected an authenticated session after logging in as "${username}".`,
    cause: 'The page shows no sign of a session (the "user-logged-in" body class, drupalSettings.user.uid, a logout link) and /user/login still serves the form.',
    hint: 'Accounts are part of the site\'s build: check that this one exists on the site under test and that worldParameters.users in cucumber.js names it with its current password.',
  });
}

/**
 * Whether the page in front of us belongs to an authenticated session, from
 * what the page itself shows: core's themes put `user-logged-in` on the body,
 * but a theme may render the body without its attributes (UIkit Admin does),
 * so the `drupalSettings.user.uid` every page carries and the logout link of
 * the user menu count as well.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<boolean>}
 */
async function authenticatedOnPage(page) {
  return page.evaluate(() => {
    const body = document.body;
    if (body && body.classList && body.classList.contains('user-logged-in')) return true;
    const settings = window.drupalSettings;
    if (settings && settings.user && Number(settings.user.uid) > 0) return true;
    return Boolean(document.querySelector('a[href*="/user/logout"]'));
  }).catch(() => false);
}

/**
 * Whether the current session is authenticated. The page's own signals
 * first; when it shows none of them, the site is asked: an authenticated
 * visitor requesting `/user/login` is redirected to their account page
 * (`/user/<uid>`), an anonymous one gets the login form. The request runs in
 * the browser context, with its cookies, and never changes the page.
 *
 * @param {object} world - The cucumber World.
 * @returns {Promise<boolean>}
 */
async function isAuthenticated(world) {
  if (await authenticatedOnPage(world.page)) return true;
  try {
    const response = await world.page.request.get(joinUrl(world.launchUrl, '/user/login'), { failOnStatusCode: false });
    return /\/user\/\d+(?:[/?#]|$)/.test(response.url());
  } catch (error) {
    return false;
  }
}

/**
 * Wait until the session is authenticated (or, with `expected` false, until
 * it is anonymous), reading `isAuthenticated` again through `eventually`.
 *
 * @param {object} world - The cucumber World.
 * @param {number} timeout - Milliseconds to keep trying, from the configuration.
 * @param {boolean} [expected=true]
 * @returns {Promise<boolean>} Whether the expected state was reached in time.
 */
async function waitForAuthenticated(world, timeout, expected = true) {
  return Boolean(await pollUntil(async () => (await isAuthenticated(world)) === expected, timeout, world.page));
}

/**
 * @deprecated since 2.3.3: this pack clicks through webship-js's
 * `clickLocator` (and checks through `setChecked`), which says why a click
 * cannot happen instead of clicking underneath what covers the element. Kept
 * unchanged for the packs that still import it; it goes in the next minor.
 *
 * Click a locator robustly: a normal pointer click first, then an in-page
 * dispatch of the full mousedown/mouseup/click sequence when the pointer click
 * is not possible (an overlay covers the element, or it is a sticky clone the
 * browser will not point-click). `mousedown` is included because core's
 * ajax.js binds AJAX buttons to it, so a bare `click()` would not trigger them.
 * A missing or disabled element still fails.
 *
 * @param {import('playwright').Locator} locator
 * @returns {Promise<void>}
 */
async function robustClick(locator) {
  try {
    await locator.click({ timeout: waitBudget(undefined, 'lookup') });
    return;
  } catch {
    // Fall through to the in-page dispatch.
  }
  // Deprecated (see above): the synthetic events stay only for the packs
  // that still call robustClick.
  await locator.scrollIntoViewIfNeeded().catch(() => false);
  await locator.evaluate((el) => {
    for (const type of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  });
}

// ---------------------------------------------------------------------------
// Form API fields
// ---------------------------------------------------------------------------

/**
 * Resolve a form field's DOM id from a label, a name, an id or a CSS selector.
 *
 * Label matching tolerates what core appends to a label: the "(Edit summary)"
 * suffix of a text field with a summary, and the trailing "*" of a required
 * field, so "Body" resolves the "Body (Edit summary)" field.
 *
 * @param {import('playwright').Page} page
 * @param {string} locator
 * @returns {Promise<string|null>}
 */
async function resolveFieldId(page, locator) {
  return page.evaluate((locator) => {
    if (document.getElementById(locator)) return locator;
    const norm = (s) => s.trim().replace(/\s*\(Edit summary\)\s*$/i, '').replace(/\s*\*\s*$/, '').trim();
    let label = [...document.querySelectorAll('label')].find((l) => l.textContent.trim() === locator);
    if (!label) label = [...document.querySelectorAll('label')].find((l) => norm(l.textContent) === locator);
    if (label && label.getAttribute('for')) return label.getAttribute('for');
    const byName = document.querySelector(`[name="${locator}"]`);
    if (byName && byName.id) return byName.id;
    try {
      const el = document.querySelector(locator);
      if (el && el.id) return el.id;
    } catch {
      // Not a selector.
    }
    return null;
  }, locator);
}

/**
 * Write into a CKEditor 5 field through its editor instance.
 *
 * Resolves the field (label, name, id or selector), waits for the editor to
 * register in `Drupal.CKEditor5Instances` (it boots asynchronously after
 * `Drupal.attachBehaviors`), then calls `setData()` and writes the result
 * straight back to the source `<textarea>` with `updateSourceElement()`, so the
 * value is posted however the form is later submitted.
 *
 * @param {import('playwright').Page} page
 * @param {string} locator
 * @param {string} value - HTML or plain text.
 * @param {'set'|'append'} mode
 * @param {number} [timeout] - How long the editor gets to register; default `waitBudget(undefined, 'step')`.
 * @returns {Promise<boolean>} Whether an editor instance was found and written.
 */
async function setCkeditorData(page, locator, value, mode, timeout) {
  const fieldId = await resolveFieldId(page, locator);
  if (!fieldId) return false;
  // The editor registers after Drupal.attachBehaviors; when it never does,
  // the write below returns false and the step reports it.
  await pollPage(page, (id) => {
    const el = document.getElementById(id);
    return !!(el && window.Drupal && Drupal.CKEditor5Instances
      && Drupal.CKEditor5Instances.get(el.dataset.ckeditor5Id));
  }, fieldId, timeout || waitBudget(undefined, 'step'));
  // The editor's own API (rule 3.6), never the DOM.
  return page.evaluate(({ fieldId, value, mode }) => {
    const el = document.getElementById(fieldId);
    if (!el || !window.Drupal || !Drupal.CKEditor5Instances) return false;
    const instance = Drupal.CKEditor5Instances.get(el.dataset.ckeditor5Id);
    if (!instance) return false;
    instance.setData(mode === 'append' ? instance.getData() + value : value);
    if (typeof instance.updateSourceElement === 'function') {
      instance.updateSourceElement();
    }
    return true;
  }, { fieldId, value, mode });
}

/**
 * Read a checkbox's checked state by its visible label text. Handles
 * `label[for]`, a wrapping label and a sibling label.
 *
 * @param {import('playwright').Page} page
 * @param {string} label
 * @returns {Promise<boolean|null>} `null` when no such checkbox exists.
 */
async function checkboxStateByLabel(page, label) {
  return page.evaluate((labelText) => {
    const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const labels = [...document.querySelectorAll('label')]
      .filter((l) => norm(l.textContent).includes(norm(labelText)));
    for (const l of labels) {
      const forId = l.getAttribute('for');
      if (forId) {
        const byFor = document.getElementById(forId);
        if (byFor && byFor.type === 'checkbox') return byFor.checked;
      }
      const inner = l.querySelector('input[type="checkbox"]');
      if (inner) return inner.checked;
      const prev = l.previousElementSibling;
      if (prev && prev.matches && prev.matches('input[type="checkbox"]')) return prev.checked;
      const next = l.nextElementSibling;
      if (next && next.matches && next.matches('input[type="checkbox"]')) return next.checked;
    }
    return null;
  }, label);
}

/**
 * Read a checkbox's checked state by a machine handle: a DOM id, a
 * `data-drupal-selector` or a `name` attribute.
 *
 * @param {import('playwright').Page} page
 * @param {string} handle
 * @returns {Promise<boolean|null>} `null` when no such checkbox exists.
 */
async function checkboxStateByHandle(page, handle) {
  return page.evaluate((h) => {
    const el =
      document.getElementById(h) ||
      document.querySelector(`[data-drupal-selector="${h}"]`) ||
      document.querySelector(`input[name="${h}"]`) ||
      document.querySelector(`input[name="${h}[value]"]`);
    if (!el) return null;
    return !!el.checked;
  }, handle);
}

/**
 * Wait until at least one element matches the selector, or the budget runs
 * out. Web-first: Playwright polls the locator itself, no fixed sleeps.
 *
 * @param {import('playwright').Page} page
 * @param {string} selector
 * @param {number} timeout
 * @returns {Promise<boolean>}
 */
async function waitForMatch(page, selector, timeout) {
  try {
    await page.locator(selector).first().waitFor({ state: 'attached', timeout });
    return true;
  } catch {
    return false;
  }
}

/**
 * The id of the content item on screen, read from core's settings payload
 * (`drupalSettings.path.currentPath`), the `page-node-<nid>` body class, the
 * shortlink or any `/node/<nid>` link on the page; null on other pages.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<string|null>}
 */
async function currentNodeId(page) {
  return page.evaluate(() => {
    const settings = window.drupalSettings && window.drupalSettings.path;
    const fromPath = settings && typeof settings.currentPath === 'string' && (settings.currentPath.match(/^node\/(\d+)$/) || [])[1];
    if (fromPath) return fromPath;
    const fromBody = (document.body.className.match(/page-node-(\d+)/) || [])[1];
    if (fromBody) return fromBody;
    const fromShortlink = document.querySelector('link[rel="shortlink"][href*="/node/"]');
    const fromLink = fromShortlink && (fromShortlink.getAttribute('href').match(/\/node\/(\d+)/) || [])[1];
    if (fromLink) return fromLink;
    for (const a of document.querySelectorAll('a[href*="/node/"]')) {
      const match = (a.getAttribute('href') || '').match(/\/node\/(\d+)(\/|$|\?)/);
      if (match) return match[1];
    }
    return null;
  });
}

/**
 * Request a URL through the browser context's own cookie jar and return the
 * HTTP status the current session gets.
 *
 * webship-js's "response status code" step re-requests the URL without the
 * session cookies, so it always answers as an anonymous visitor; this is the
 * session-aware counterpart.
 *
 * @param {import('playwright').Page} page
 * @param {string} url
 * @returns {Promise<number>}
 */
async function sessionStatus(page, url) {
  const response = await page.request.get(url, { failOnStatusCode: false, maxRedirects: 0 });
  return response.status();
}

/**
 * Request a URL as a visitor with no session at all (a request context of its
 * own, with none of the browser's cookies) and return the HTTP status. For
 * the questions only the site can answer for a visitor: is this item
 * published, is this page public.
 *
 * @param {string} url - An absolute URL.
 * @returns {Promise<number>}
 */
async function visitorStatus(url) {
  const { request } = require('playwright');
  const context = await request.newContext({ ignoreHTTPSErrors: true });
  try {
    const response = await context.get(url, { failOnStatusCode: false });
    return response.status();
  } finally {
    await context.dispose();
  }
}

module.exports = {
  WAIT_TIMEOUT,
  STATE_HINTS,
  fail,
  pageOf,
  VISIBLE_SUBMIT,
  LOGIN_FORM,
  MESSAGE_TYPES,
  supplied,
  namedSelector,
  pollUntil,
  pageFacts,
  messageSelector,
  readMessages,
  assertMessage,
  firstErrorText,
  budget,
  joinUrl,
  navigate,
  waitForState,
  assertPresence,
  assertContainsText,
  resolveUser,
  blockingFields,
  submitInPage,
  failIfSubmitBlocked,
  loginWithForm,
  isAuthenticated,
  waitForAuthenticated,
  robustClick,
  resolveFieldId,
  setCkeditorData,
  checkboxStateByLabel,
  checkboxStateByHandle,
  waitForMatch,
  sessionStatus,
  visitorStatus,
  currentNodeId,
};
