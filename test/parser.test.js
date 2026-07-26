'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const Module = require('node:module');
const test = require('node:test');

class MockAdapter extends EventEmitter {
    constructor(options = {}) {
        super();
        this.config = options.config || {};
        this.namespace = 'lamarzocco.0';
        this.states = new Map();
        this.log = { debug() {}, error() {}, info() {}, warn() {} };
    }

    async setStateAsync(id, val, ack) {
        this.states.set(id, { val, ack });
    }
}

const originalLoad = Module._load;
let createAdapter;
try {
    Module._load = function loadWithAdapterMock(request, parent, isMain) {
        if (request === '@iobroker/adapter-core') {
            return {
                Adapter: MockAdapter,
                getAbsoluteInstanceDataDir() {
                    return '/tmp';
                },
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    createAdapter = require('../main');
} finally {
    Module._load = originalLoad;
}

function dashboardFixture(overrides = {}) {
    return {
        widgets: [
            { code: 'CMMachineStatus', output: { mode: 'BrewingMode', status: 'PoweredOn' } },
            { code: 'CMCoffeeBoiler', output: { enabled: true, status: 'Ready', targetTemperature: 93 } },
            { code: 'CMSteamBoilerLevel', output: { enabled: true, status: 'Ready', targetLevel: 'Level2' } },
            { code: 'CMNoWater', output: { allarm: false } },
        ],
        ...overrides,
    };
}

test('applyDashboard maps the production widget shape without erasing discovered metadata', async () => {
    const adapter = createAdapter();
    adapter.states.set('device.name', { val: 'Linea Micra', ack: true });
    adapter.states.set('device.model', { val: 'MICRA', ack: true });
    adapter.states.set('device.cloudConnected', { val: true, ack: true });

    await adapter.applyDashboard(dashboardFixture());

    assert.equal(adapter.states.get('control.power').val, true);
    assert.equal(adapter.states.get('control.steam').val, true);
    assert.equal(adapter.states.get('status.coffeeTargetTemperature').val, 93);
    assert.equal(adapter.states.get('status.waterEmpty').val, false);
    assert.equal(adapter.states.get('status.ready').val, true);
    assert.equal(adapter.states.get('device.name').val, 'Linea Micra');
    assert.equal(adapter.states.get('device.model').val, 'MICRA');
    assert.equal(adapter.states.get('device.cloudConnected').val, true);
});

test('applyDashboard rejects responses without all required widgets', async () => {
    const adapter = createAdapter();
    const dashboard = dashboardFixture();
    dashboard.widgets = dashboard.widgets.filter((widget) => widget.code !== 'CMCoffeeBoiler');

    await assert.rejects(
        adapter.applyDashboard(dashboard),
        /Pflicht-Widgets: CMCoffeeBoiler/,
    );
    assert.equal(adapter.states.has('control.power'), false);
});

test('applyDashboard normalizes explicit boolean strings and updates non-empty metadata', async () => {
    const adapter = createAdapter();
    const dashboard = dashboardFixture({
        name: 'Kitchen Micra',
        modelCode: 'MICRA',
        connected: 'false',
    });
    dashboard.widgets.find((widget) => widget.code === 'CMSteamBoilerLevel').output.enabled = 'false';
    dashboard.widgets.find((widget) => widget.code === 'CMNoWater').output.allarm = 'true';

    await adapter.applyDashboard(dashboard);

    assert.equal(adapter.states.get('control.steam').val, false);
    assert.equal(adapter.states.get('status.waterEmpty').val, true);
    assert.equal(adapter.states.get('status.ready').val, false);
    assert.equal(adapter.states.get('device.name').val, 'Kitchen Micra');
    assert.equal(adapter.states.get('device.model').val, 'MICRA');
    assert.equal(adapter.states.get('device.cloudConnected').val, false);
});

test('applyDashboard rejects ambiguous boolean values', async () => {
    const adapter = createAdapter();
    const dashboard = dashboardFixture();
    dashboard.widgets.find((widget) => widget.code === 'CMSteamBoilerLevel').output.enabled = 'off';

    await assert.rejects(
        adapter.applyDashboard(dashboard),
        /steam\.enabled erwartet einen booleschen Wert/,
    );
});

test('applyDashboard accepts the current Micra shape with CMNoWater in invalidWidgets', async () => {
    const adapter = createAdapter();
    const dashboard = dashboardFixture({
        invalidWidgets: [
            { code: 'CMNoWater', output: null },
        ],
    });
    dashboard.widgets = dashboard.widgets.filter((widget) => widget.code !== 'CMNoWater');

    await adapter.applyDashboard(dashboard);

    assert.equal(adapter.states.get('status.waterEmpty').val, false);
    assert.equal(adapter.states.get('status.ready').val, true);

    dashboard.invalidWidgets[0].output = { allarm: true };
    await adapter.applyDashboard(dashboard);
    assert.equal(adapter.states.get('status.waterEmpty').val, true);
});

test('applyDashboard recursively redacts credentials from rawDashboard', async () => {
    const adapter = createAdapter();
    const dashboard = dashboardFixture({
        bleAuthToken: 'ble-secret-value',
        nested: {
            accessToken: 'access-secret-value',
            children: [{
                password: 'password-secret-value',
                refreshToken: 'refresh-secret-value',
            }],
            harmless: 'kept',
        },
    });

    await adapter.applyDashboard(dashboard);

    const rawDashboard = adapter.states.get('status.rawDashboard').val;
    const persisted = JSON.parse(rawDashboard);
    assert.equal(persisted.bleAuthToken, '[REDACTED]');
    assert.equal(persisted.nested.accessToken, '[REDACTED]');
    assert.equal(persisted.nested.children[0].password, '[REDACTED]');
    assert.equal(persisted.nested.children[0].refreshToken, '[REDACTED]');
    assert.equal(persisted.nested.harmless, 'kept');
    assert.doesNotMatch(rawDashboard, /secret-value/);
});
