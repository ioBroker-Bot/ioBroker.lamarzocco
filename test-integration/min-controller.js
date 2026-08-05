'use strict';

const path = require('node:path');
const { tests } = require('@iobroker/testing');

// The adapter declares js-controller >= 6.0.11. Testing only against "latest"
// would let a dependency on something newer slip through unnoticed.
tests.integration(path.join(__dirname, '..'), {
    controllerVersion: '6.0.11',
});
