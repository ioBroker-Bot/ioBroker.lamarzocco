'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const Ajv = require('ajv');

// Admin validates jsonConfig against this schema when the configuration
// dialog loads and rejects the whole file on any violation. Both 0.1.5
// (validatorErrorText as a translation object) and 0.1.6 (missing i18n
// declaration) shipped configurations this validation would have caught.
//
// The fixture is a vendored copy of
// https://raw.githubusercontent.com/ioBroker/ioBroker.admin/master/packages/jsonConfig/schemas/jsonConfig.json
// so the test works offline; refresh it when upgrading the Admin dependency.
test('admin/jsonConfig.json validates against the Admin jsonConfig schema', () => {
    const schema = JSON.parse(fs.readFileSync(
        path.join(__dirname, 'fixtures', 'admin-jsonConfig.schema.json'),
        'utf8',
    ));
    const config = JSON.parse(fs.readFileSync(
        path.join(__dirname, '..', 'admin', 'jsonConfig.json'),
        'utf8',
    ));

    const ajv = new Ajv({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    const valid = validate(config);

    assert.ok(valid, `jsonConfig violates the Admin schema:\n${JSON.stringify(validate.errors, null, 2)}`);
});
