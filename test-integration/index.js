'use strict';

const path = require('node:path');
const { tests } = require('@iobroker/testing');

// Deliberately the defaults: this is the standard integration test the ioBroker
// tooling expects to find. The declared minimum js-controller is covered by
// min-controller.js in its own job.
tests.integration(path.join(__dirname, '..'));
