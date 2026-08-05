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

test('only an unusable machine status fails the poll', async () => {
    const adapter = createAdapter();
    const withoutStatus = dashboardFixture();
    withoutStatus.widgets = withoutStatus.widgets.filter((widget) => widget.code !== 'CMMachineStatus');

    await assert.rejects(
        adapter.applyDashboard(withoutStatus),
        /CMMachineStatus/,
    );
    assert.equal(adapter.states.has('control.power'), false);

    const malformedStatus = dashboardFixture();
    malformedStatus.widgets[0].output = { mode: 42, status: 'PoweredOn' };
    await assert.rejects(adapter.applyDashboard(malformedStatus), /CMMachineStatus/);

    // A widget that is present but unusable is a changed format, not an absent
    // reading, and has to keep surfacing.
    const malformedCoffee = dashboardFixture();
    malformedCoffee.widgets[1].output = { enabled: true, status: 42 };
    await assert.rejects(adapter.applyDashboard(malformedCoffee), /Kaffeeboiler/);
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

test('standby without boiler telemetry updates what is reported and keeps the rest', async () => {
    // The case observed in the field: the machine was in standby, reachable,
    // and the cloud simply did not deliver the boiler widgets.
    const adapter = createAdapter();
    adapter.states.set('status.coffeeBoilerStatus', { val: 'Ready', ack: true });
    adapter.states.set('status.coffeeTargetTemperature', { val: 93, ack: true });
    adapter.states.set('status.steamLevel', { val: 'Level2', ack: true });
    adapter.states.set('control.steam', { val: true, ack: true });
    const messages = [];
    adapter.log.info = (message) => messages.push(message);

    const standby = {
        connected: true,
        widgets: [{ code: 'CMMachineStatus', output: { mode: 'StandBy', status: 'StandBy' } }],
        invalidWidgets: [{ code: 'CMCoffeeBoiler', output: null }],
    };

    await adapter.applyDashboard(standby);

    // Reported values are applied.
    assert.equal(adapter.states.get('control.power').val, false);
    assert.equal(adapter.states.get('status.machineMode').val, 'StandBy');
    assert.equal(adapter.states.get('device.cloudConnected').val, true);
    // Standby settles these two on its own.
    assert.equal(adapter.states.get('status.heating').val, false);
    assert.equal(adapter.states.get('status.ready').val, false);
    // Unreported values keep their last reading instead of being zeroed.
    assert.equal(adapter.states.get('status.coffeeBoilerStatus').val, 'Ready');
    assert.equal(adapter.states.get('status.coffeeTargetTemperature').val, 93);
    assert.equal(adapter.states.get('status.steamLevel').val, 'Level2');
    assert.equal(adapter.states.get('control.steam').val, true);

    // One line per episode, and it names the widget codes that did arrive.
    assert.equal(messages.length, 1);
    assert.match(messages[0], /keine Boiler-Daten/);
    assert.match(messages[0], /CMMachineStatus/);
    await adapter.applyDashboard(standby);
    assert.equal(messages.length, 1);

    // A complete answer ends the episode, so the next gap is reported again.
    await adapter.applyDashboard(dashboardFixture());
    await adapter.applyDashboard(standby);
    assert.equal(messages.length, 2);
});

test('an unreachable machine is reported with its own wording', async () => {
    const adapter = createAdapter();
    adapter.states.set('status.coffeeBoilerStatus', { val: 'Ready', ack: true });
    const messages = [];
    adapter.log.info = (message) => messages.push(message);

    const offline = {
        connected: false,
        widgets: [{ code: 'CMMachineStatus', output: { mode: 'StandBy', status: 'StandBy' } }],
        invalidWidgets: [{ code: 'CMCoffeeBoiler', output: null }],
    };

    await adapter.applyDashboard(offline);

    assert.equal(adapter.states.get('device.cloudConnected').val, false);
    assert.equal(adapter.states.get('status.coffeeBoilerStatus').val, 'Ready');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /nicht über die Cloud erreichbar/);
    await adapter.applyDashboard(offline);
    assert.equal(messages.length, 1);
});

test('an answer without any usable machine status still fails when the cloud claims a connection', async () => {
    const adapter = createAdapter();
    for (const connected of [true, 'unknown', undefined]) {
        const dashboard = { widgets: [{ code: 'CMCoffeeBoiler', output: { status: 'Ready' } }] };
        if (connected !== undefined) {
            dashboard.connected = connected;
        }
        await assert.rejects(
            adapter.applyDashboard(dashboard),
            /CMMachineStatus/,
            `connected=${String(connected)} must not be treated as an outage`,
        );
    }

    // Only an unambiguous "not connected" takes the calm path.
    const adapterOffline = createAdapter();
    await adapterOffline.applyDashboard({ connected: false, widgets: [] });
    assert.equal(adapterOffline.states.get('device.cloudConnected').val, false);
});

test('unreported boiler target values keep their last reading', () => {
    // A partial answer must not invent a zero or an empty string: both would
    // look like a real measurement in the object list and in charts.
    const adapter = createAdapter();
    adapter.states.set('status.coffeeTargetTemperature', { val: 93, ack: true });
    adapter.states.set('status.steamLevel', { val: 'Level2', ack: true });

    return adapter.applyDashboard({
        widgets: [
            { code: 'CMMachineStatus', output: { mode: 'BrewingMode', status: 'PoweredOn' } },
            { code: 'CMCoffeeBoiler', output: { enabled: true, status: 'Ready' } },
            { code: 'CMSteamBoilerLevel', output: { enabled: true, status: 'Ready' } },
        ],
    }).then(() => {
        assert.equal(adapter.states.get('status.coffeeTargetTemperature').val, 93);
        assert.equal(adapter.states.get('status.steamLevel').val, 'Level2');
        // What the answer does contain is applied as usual.
        assert.equal(adapter.states.get('status.coffeeBoilerStatus').val, 'Ready');
    });
});

test('a present but unusable target temperature is an error, not a zero', async () => {
    const adapter = createAdapter();
    const dashboard = dashboardFixture();
    dashboard.widgets[1].output = { enabled: true, status: 'Ready', targetTemperature: 'warm' };

    await assert.rejects(adapter.applyDashboard(dashboard), /Kaffeeboiler/);
    assert.equal(adapter.states.has('status.coffeeTargetTemperature'), false);
});
