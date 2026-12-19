const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const sourcePath = path.join(__dirname, '../../src-tauri/frontend/js/configuration.js');
const context = {
  translations: {
    en: {},
    fr: {},
    es: {},
    de: {},
    it: {}
  }
};
vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), context);

test('keeps the language saved in the application configuration', () => {
  assert.equal(context.resolveStartupLanguage('de', 'fr-FR'), 'de');
  assert.equal(context.resolveStartupLanguage('es', 'fr-FR'), 'es');
  assert.equal(context.resolveStartupLanguage('it', 'de-DE'), 'it');
});

test('uses the operating system locale only when the saved language is unsupported', () => {
  assert.equal(context.resolveStartupLanguage('unsupported', 'fr-FR'), 'fr');
  assert.equal(context.resolveStartupLanguage('unsupported', 'de-DE'), 'de');
  assert.equal(context.resolveStartupLanguage('unsupported', 'pt-BR'), 'en');
  assert.equal(context.resolveStartupLanguage('', 'es-MX'), 'es');
});
