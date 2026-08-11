'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildCatalog } = require('../../tools/make-repo-json');

const adapterDir = path.join(__dirname, '..', '..');
const ioPackage = require('../../io-package.json');

function readCatalog() {
    return JSON.parse(fs.readFileSync(path.join(adapterDir, 'iobroker-repo.json'), 'utf8'));
}

test('the repository catalog is in sync with io-package.json', () => {
    // Regenerate with tools/make-repo-json.js after changing io-package.json.
    assert.deepEqual(readCatalog(), buildCatalog(ioPackage));
});

test('the catalog entry carries the metadata Admin displays', () => {
    const entry = readCatalog()[ioPackage.common.name];

    // Without these, Admin renders the card as "nicht gewartet" with no title,
    // description or icon, because it does not fall back to the linked meta.
    assert.equal(entry.version, ioPackage.common.version);
    assert.deepEqual(entry.titleLang, ioPackage.common.titleLang);
    assert.deepEqual(entry.desc, ioPackage.common.desc);
    assert.equal(entry.type, ioPackage.common.type);

    for (const url of [entry.icon, entry.extIcon, entry.meta]) {
        assert.match(url, /^https:\/\/raw\.githubusercontent\.com\//, `${url} must be absolute`);
    }
    assert.ok(entry.icon.endsWith(`/admin/${ioPackage.common.icon}`));
    assert.ok(entry.meta.endsWith('/io-package.json'));
});
