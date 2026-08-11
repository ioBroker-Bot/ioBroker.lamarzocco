'use strict';

const path = require('node:path');
const { tests } = require('@iobroker/testing');

// Validates package.json and io-package.json against the ioBroker requirements.
// Runs under mocha, unlike the node:test suites in this directory.
tests.packageFiles(path.join(__dirname, '..'));
