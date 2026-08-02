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

test('an unreachable machine is reported calmly instead of failing the poll', async () => {
    // What the cloud actually answers for a machine that is off at its main
    // switch: connected false, and the boiler telemetry arrives as an invalid
    // widget without an output.
    const adapter = createAdapter();
    adapter.states.set('control.power', { val: true, ack: true });
    adapter.states.set('status.machineMode', { val: 'BrewingMode', ack: true });
    adapter.states.set('device.cloudConnected', { val: true, ack: true });
    const messages = [];
    adapter.log.info = (message) => messages.push(message);

    const dashboard = {
        connected: false,
        widgets: [{ code: 'CMMachineStatus', output: { mode: 'StandBy', status: 'StandBy' } }],
        invalidWidgets: [
            { code: 'CMCoffeeBoiler', output: null },
            { code: 'CMSteamBoilerLevel', output: null },
        ],
    };

    await adapter.applyDashboard(dashboard);

    assert.equal(adapter.states.get('device.cloudConnected').val, false);
    assert.ok(adapter.states.get('status.lastUpdate').val > 0, 'the poll itself succeeded');
    // The last known values have to survive: an unreachable machine says
    // nothing about the state it was in.
    assert.equal(adapter.states.get('control.power').val, true);
    assert.equal(adapter.states.get('status.machineMode').val, 'BrewingMode');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /nicht über die Cloud erreichbar/);

    // A machine switched off overnight must not fill the log.
    await adapter.applyDashboard(dashboard);
    assert.equal(messages.length, 1);

    // Once it answers again, the next outage is reported afresh.
    await adapter.applyDashboard(dashboardFixture({ connected: true }));
    assert.equal(adapter.states.get('device.cloudConnected').val, true);
    await adapter.applyDashboard(dashboard);
    assert.equal(messages.length, 2);
});

test('missing widgets still fail when the cloud claims the machine is connected', async () => {
    // Only an unambiguous "not connected" takes the calm path. A changed cloud
    // format has to keep surfacing as an error.
    const adapter = createAdapter();
    for (const connected of [true, 'unknown', undefined]) {
        const dashboard = dashboardFixture();
        dashboard.widgets = dashboard.widgets.filter((widget) => widget.code !== 'CMCoffeeBoiler');
        if (connected !== undefined) {
            dashboard.connected = connected;
        }
        await assert.rejects(
            adapter.applyDashboard(dashboard),
            /Pflicht-Widgets: CMCoffeeBoiler/,
            `connected=${String(connected)} must not be treated as an outage`,
        );
    }
});
