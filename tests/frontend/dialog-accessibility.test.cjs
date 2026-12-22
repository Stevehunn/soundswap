const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/dialog-accessibility.js');

class FakeElement {
  constructor(document, { id = '', focusable = true, dismiss = false } = {}) {
    this.document = document;
    this.id = id;
    this.disabled = false;
    this.isConnected = true;
    this.attributes = {};
    this.classList = {
      values: new Set(['hidden']),
      add: value => this.classList.values.add(value),
      remove: value => this.classList.values.delete(value),
      contains: value => this.classList.values.has(value)
    };
    this.focusable = focusable;
    this.dismiss = dismiss;
    this.children = [];
    this.onClick = null;
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  append(child) { child.parentElement = this; this.children.push(child); }
  closest(selector) {
    const selectors = selector.split(',').map(value => value.trim());
    for (let element = this; element; element = element.parentElement) {
      if (selectors.some(value => {
        if (value === '.hidden') return element.classList.contains('hidden');
        if (value === '[hidden]') return element.getAttribute('hidden') !== null;
        if (value === '[aria-hidden="true"]') return element.getAttribute('aria-hidden') === 'true';
        if (value === '[inert]') return element.getAttribute('inert') !== null;
        return false;
      })) return element;
    }
    return null;
  }
  contains(element) {
    return this === element || this.children.some(child => child.contains(element));
  }
  closest() { return null; }
  focus() { this.document.activeElement = this; }
  click() { if (this.onClick) this.onClick(); }
  querySelectorAll() {
    return this.children.flatMap(child => [
      ...(child.focusable ? [child] : []),
      ...child.querySelectorAll()
    ]);
  }
  querySelector(selector) {
    if (selector === '[data-dialog-dismiss]') {
      return this.children.find(child => child.dismiss) || null;
    }
    if (selector === '[data-dialog-initial-focus]') return null;
    return null;
  }
}

function createContext() {
  const listeners = {};
  const elements = new Map();
  const document = {
    activeElement: null,
    addEventListener(type, callback) { listeners[type] = callback; },
    getElementById(id) { return elements.get(id) || null; }
  };
  const context = { document };
  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);
  return {
    context,
    document,
    elements,
    keydown(event) { listeners.keydown(event); }
  };
}

function keyEvent(key, shiftKey = false) {
  return {
    key,
    shiftKey,
    prevented: false,
    preventDefault() { this.prevented = true; }
  };
}

test('opens a dialog, applies dialog semantics, and moves focus to the requested control', () => {
  const { context, document, elements } = createContext();
  const opener = new FakeElement(document, { id: 'opener' });
  const dialog = new FakeElement(document, { id: 'dialog', focusable: false });
  const first = new FakeElement(document, { id: 'first' });
  const requested = new FakeElement(document, { id: 'requested' });
  dialog.append(first);
  dialog.append(requested);
  elements.set('dialog', dialog);
  elements.set('requested', requested);
  document.activeElement = opener;

  context.openAccessibleDialog('dialog', 'requested');

  assert.equal(dialog.classList.contains('hidden'), false);
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.equal(document.activeElement, requested);
});

test('traps forward and reverse Tab navigation inside the dialog', () => {
  const { context, document, elements, keydown } = createContext();
  const dialog = new FakeElement(document, { id: 'dialog', focusable: false });
  const first = new FakeElement(document, { id: 'first' });
  const last = new FakeElement(document, { id: 'last' });
  dialog.append(first);
  dialog.append(last);
  elements.set('dialog', dialog);
  context.openAccessibleDialog('dialog');

  document.activeElement = last;
  const forward = keyEvent('Tab');
  keydown(forward);
  assert.equal(forward.prevented, true);
  assert.equal(document.activeElement, first);

  document.activeElement = first;
  const backward = keyEvent('Tab', true);
  keydown(backward);
  assert.equal(backward.prevented, true);
  assert.equal(document.activeElement, last);
});

test('excludes controls inside hidden, aria-hidden, and inert ancestors from dialog navigation', () => {
  const { context, document, elements, keydown } = createContext();
  const dialog = new FakeElement(document, { id: 'dialog', focusable: false });
  const ariaHiddenContainer = new FakeElement(document, { focusable: false });
  ariaHiddenContainer.setAttribute('aria-hidden', 'true');
  const ariaHiddenButton = new FakeElement(document, { id: 'aria-hidden-button' });
  ariaHiddenContainer.append(ariaHiddenButton);
  const hiddenContainer = new FakeElement(document, { focusable: false });
  hiddenContainer.setAttribute('hidden', '');
  const hiddenButton = new FakeElement(document, { id: 'hidden-button' });
  hiddenContainer.append(hiddenButton);
  const inertContainer = new FakeElement(document, { focusable: false });
  inertContainer.setAttribute('inert', '');
  const inertButton = new FakeElement(document, { id: 'inert-button' });
  inertContainer.append(inertButton);
  const visible = new FakeElement(document, { id: 'visible' });
  dialog.append(ariaHiddenContainer);
  dialog.append(hiddenContainer);
  dialog.append(inertContainer);
  dialog.append(visible);
  elements.set('dialog', dialog);

  context.openAccessibleDialog('dialog');
  assert.equal(document.activeElement, visible);

  const forward = keyEvent('Tab');
  keydown(forward);
  assert.equal(forward.prevented, true);
  assert.equal(document.activeElement, visible);
});

test('Escape activates the dismiss control and restores focus to the opener', () => {
  const { context, document, elements, keydown } = createContext();
  const opener = new FakeElement(document, { id: 'opener' });
  const dialog = new FakeElement(document, { id: 'dialog', focusable: false });
  const dismiss = new FakeElement(document, { id: 'dismiss', dismiss: true });
  dialog.append(dismiss);
  dismiss.onClick = () => context.closeAccessibleDialog('dialog');
  elements.set('dialog', dialog);
  document.activeElement = opener;
  context.openAccessibleDialog('dialog');

  const escape = keyEvent('Escape');
  keydown(escape);

  assert.equal(escape.prevented, true);
  assert.equal(dialog.classList.contains('hidden'), true);
  assert.equal(document.activeElement, opener);
});

test('uses a stable fallback when the dialog opener was replaced', () => {
  const { context, document, elements } = createContext();
  const opener = new FakeElement(document, { id: 'opener' });
  const fallback = new FakeElement(document, { id: 'fallback' });
  const dialog = new FakeElement(document, { id: 'dialog', focusable: false });
  dialog.setAttribute('data-dialog-return-focus', 'fallback');
  elements.set('dialog', dialog);
  elements.set('fallback', fallback);
  document.activeElement = opener;

  context.openAccessibleDialog('dialog');
  opener.isConnected = false;
  context.closeAccessibleDialog('dialog');

  assert.equal(document.activeElement, fallback);
});

test('does not close a dialog when a child control already handled Escape', () => {
  const { context, document, elements, keydown } = createContext();
  const opener = new FakeElement(document, { id: 'opener' });
  const dialog = new FakeElement(document, { id: 'dialog', focusable: false });
  const dismiss = new FakeElement(document, { id: 'dismiss', dismiss: true });
  dialog.append(dismiss);
  let dismissCount = 0;
  dismiss.onClick = () => { dismissCount += 1; };
  elements.set('dialog', dialog);
  document.activeElement = opener;
  context.openAccessibleDialog('dialog');

  const escape = keyEvent('Escape');
  escape.defaultPrevented = true;
  keydown(escape);

  assert.equal(dismissCount, 0);
  assert.equal(dialog.classList.contains('hidden'), false);
});

test('closing a nested dialog restores focus to its opener in the parent dialog', () => {
  const { context, document, elements } = createContext();
  const outer = new FakeElement(document, { id: 'outer', focusable: false });
  const innerOpener = new FakeElement(document, { id: 'inner-opener' });
  const inner = new FakeElement(document, { id: 'inner', focusable: false });
  outer.append(innerOpener);
  elements.set('outer', outer);
  elements.set('inner', inner);

  context.openAccessibleDialog('outer');
  document.activeElement = innerOpener;
  context.openAccessibleDialog('inner');
  context.closeAccessibleDialog('inner');

  assert.equal(document.activeElement, innerOpener);
  assert.equal(outer.classList.contains('hidden'), false);
});
