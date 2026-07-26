'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const Module = require('node:module');
const test = require('node:test');

class MockAdapter extends EventEmitter {
    constructor(options = {}) {
        super();
        this.config = options.config || {};
        this.namespace = 'lamarzocco.0';
        this.states = new Map();
        this.stateWrites = [];
        this.objectExtensions = [];
        this.operations = [];
        this.subscriptions = [];
        this.intervals = [];
        this.timeouts = [];
        this.logMessages = { debug: [], error: [], info: [], warn: [] };
        this.log = {
            debug: (message) => this.logMessages.debug.push(message),
            error: (message) => this.logMessages.error.push(message),
            info: (message) => this.logMessages.info.push(message),
            warn: (message) => this.logMessages.warn.push(message),
        };
    }

    async setStateAsync(id, val, ack) {
        this.states.set(id, { val, ack });
        this.stateWrites.push({ id, val, ack });
        this.operations.push({ id, type: 'state' });
    }

    async getStateAsync(id) {
        return this.states.get(id) || null;
    }

    async extendObjectAsync(id, object) {
        this.objectExtensions.push({ id, object });
        this.operations.push({ id, type: 'object' });
    }

    async subscribeStatesAsync(pattern) {
        this.subscriptions.push(pattern);
    }

    setInterval(callback, delay) {
        const handle = { callback, cleared: false, delay, type: 'interval' };
        this.intervals.push(handle);
        return handle;
    }

    clearInterval(handle) {
        handle.cleared = true;
    }

    setTimeout(callback, delay) {
        const handle = { callback, cleared: false, delay, type: 'timeout' };
        this.timeouts.push(handle);
        return handle;
    }

    clearTimeout(handle) {
        handle.cleared = true;
    }
}

let clientFactory = () => {
    throw new Error('Test did not configure a LaMarzoccoClient stub.');
};

class ClientProxy {
    constructor(options) {
        return clientFactory(options);
    }
}

class MockLaMarzoccoError extends Error {
    constructor(message, status, responseBody) {
        super(message);
        this.status = status;
        this.responseBody = responseBody;
    }
}

const originalLoad = Module._load;
let createAdapter;
try {
    Module._load = function loadWithMainMocks(request, parent, isMain) {
        if (request === '@iobroker/adapter-core') {
            return {
                Adapter: MockAdapter,
                getAbsoluteInstanceDataDir() {
                    return '/tmp/lamarzocco-main-test';
                },
            };
        }
        if (request.endsWith('lamarzocco-client')) {
            return {
                LaMarzoccoClient: ClientProxy,
                LaMarzoccoError: MockLaMarzoccoError,
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    createAdapter = require('../main');
} finally {
    Module._load = originalLoad;
}

function validDashboard(overrides = {}) {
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

function configuredAdapter(config = {}) {
    return createAdapter({
        config: {
            disclaimerAccepted: true,
            username: 'user@example.com',
            password: 'secret',
            pollInterval: 30,
            httpEnabled: false,
            ...config,
        },
    });
}

test('an unconfirmed disclaimer keeps the adapter from reaching the cloud', async () => {
    let clientsCreated = 0;
    clientFactory = () => {
        clientsCreated += 1;
        return {};
    };
    const adapter = configuredAdapter({ disclaimerAccepted: false });

    await adapter.onReady();

    assert.equal(clientsCreated, 0, 'no cloud client may be constructed');
    assert.equal(adapter.client, null);
    assert.equal(adapter.reconnectTimer, null, 'a blocked start must not retry in a loop');
    assert.equal(adapter.pollTimer, null);
    assert.equal(adapter.states.get('info.connection').val, false);
    assert.match(adapter.states.get('info.lastError').val, /Haftungsausschluss/);

    // commands.refresh is the one path that can start a connection from the
    // outside, so it has to stay blocked as well.
    await adapter.onStateChange(`${adapter.namespace}.commands.refresh`, { val: true, ack: false });

    assert.equal(clientsCreated, 0);
    assert.equal(adapter.client, null);
});

test('every state is written only after its object exists', async () => {
    // js-controller warns about writing a state whose object is missing and
    // announces it as a future error, so the adapter must not depend on the
    // io-package instanceObjects having been created already.
    const client = {
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ connected: true, modelCode: 'MICRA', name: 'Kitchen Micra', serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter();

    await adapter.onReady();
    await adapter.onStateChange(`${adapter.namespace}.commands.refresh`, { val: true, ack: false });

    const created = new Set();
    const violations = [];
    for (const operation of adapter.operations) {
        if (operation.type === 'object') {
            created.add(operation.id);
        } else if (!created.has(operation.id)) {
            violations.push(operation.id);
        }
    }

    assert.deepEqual(violations, []);
    assert.ok(created.has('info.connection'));
    assert.ok(adapter.stateWrites.length > 10, 'the run has to cover the regular state writes');
});

test('repeated poll failures fall back to a full re-initialization', async () => {
    let dashboardCalls = 0;
    const client = {
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            dashboardCalls += 1;
            throw new Error('gateway timeout');
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter();
    await adapter.onReady();

    // onReady already consumed the first failure and scheduled a reconnect.
    adapter.clearReconnectTimer();
    adapter.consecutivePollFailures = 0;
    const callsBefore = dashboardCalls;

    for (let attempt = 1; attempt < 5; attempt += 1) {
        await adapter.pollDashboard();
        assert.equal(adapter.reconnectTimer, null, `poll ${attempt} must not trigger discovery yet`);
    }
    await adapter.pollDashboard();

    assert.equal(dashboardCalls - callsBefore, 5);
    assert.ok(adapter.reconnectTimer, 'the fifth consecutive failure repeats discovery');
    assert.equal(adapter.consecutivePollFailures, 0, 'the counter restarts after a retry was scheduled');
    assert.ok(adapter.logMessages.warn.some((message) => /failed 5 times in a row/.test(message)));
});

test('a control write without a connection is reported instead of silently dropped', async () => {
    const adapter = configuredAdapter();
    await adapter.ensureObjects();

    await adapter.onStateChange(`${adapter.namespace}.control.power`, { val: true, ack: false });

    assert.equal(adapter.client, null);
    assert.match(adapter.states.get('info.lastError').val, /keine Verbindung/);
    assert.ok(adapter.logMessages.warn.some((message) => /control\.power/.test(message)));
});

test('an HTTP API failure does not mark the cloud connection as broken', async () => {
    const client = {
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
        async setPower() {
            throw new Error('command rejected');
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter({ apiToken: 'x'.repeat(32) });
    await adapter.onReady();
    assert.equal(adapter.states.get('info.connection').val, true);

    const response = {
        headers: {},
        setHeader(name, value) {
            this.headers[name] = value;
        },
        end(body) {
            this.body = body;
        },
    };
    await adapter.handleHttpRequest(
        { headers: { authorization: `Bearer ${'x'.repeat(32)}` }, url: '/api/power/on' },
        response,
    );

    assert.equal(response.statusCode, 500);
    assert.equal(adapter.states.get('info.connection').val, true, 'the cloud connection is still up');
    assert.match(adapter.states.get('info.lastError').val, /command rejected/);
});

test('the published HTTP API URL is reachable instead of a wildcard address', async () => {
    const client = {
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter({
        apiToken: 'y'.repeat(32),
        httpBind: '0.0.0.0',
        httpEnabled: true,
        httpPort: 0,
    });

    await adapter.onReady();
    const url = adapter.states.get('info.httpApiUrl').val;
    await new Promise((resolve) => adapter.onUnload(resolve));

    assert.doesNotMatch(url, /0\.0\.0\.0/);
    assert.match(url, /^http:\/\/.+\/api$/);
});

test('the disclaimer gate only accepts an explicit true', async () => {
    for (const value of [undefined, null, '', 'false', 0, 'yes']) {
        const adapter = configuredAdapter({ disclaimerAccepted: value });
        assert.equal(adapter.isDisclaimerAccepted(), false, `${JSON.stringify(value)} must not unlock the adapter`);
    }
    for (const value of [true, 'true', 1, '1']) {
        const adapter = configuredAdapter({ disclaimerAccepted: value });
        assert.equal(adapter.isDisclaimerAccepted(), true, `${JSON.stringify(value)} should unlock the adapter`);
    }
});

test('ensureObjects creates complete bilingual names and suitable UI roles', async () => {
    const adapter = configuredAdapter();

    await adapter.ensureObjects();

    assert.equal(adapter.objectExtensions.length, 26);
    for (const { id, object } of adapter.objectExtensions) {
        assert.equal(typeof object.common.name, 'object', `${id} must have a translated name`);
        assert.ok(object.common.name.de, `${id} must have a German name`);
        assert.ok(object.common.name.en, `${id} must have an English name`);
    }

    const objects = new Map(adapter.objectExtensions.map(({ id, object }) => [id, object]));
    assert.equal(objects.get('device.cloudConnected').common.role, 'indicator.reachable');
    assert.equal(objects.get('status.coffeeTargetTemperature').common.role, 'value.temperature');
    assert.equal(objects.get('status.waterEmpty').common.role, 'indicator.maintenance');
    assert.equal(objects.get('status.heating').common.role, 'indicator.working');
    assert.equal(objects.get('info.httpApiUrl').common.role, 'text.url');
    assert.equal(objects.get('status.machineMode').common.name.de, 'Betriebsmodus');
    assert.equal(objects.get('status.ready').common.name.de, 'Bereit');
});

async function waitFor(predicate, description) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (predicate()) {
            return;
        }
        await new Promise((resolve) => setImmediate(resolve));
    }
    assert.fail(`Timed out waiting for ${description}.`);
}

test('onReady retries a transient initialization failure and reconnects', async () => {
    let registrationAttempts = 0;
    const client = {
        async registerClientIfNeeded() {
            registrationAttempts += 1;
            if (registrationAttempts === 1) {
                throw new Error('temporary outage');
            }
        },
        async ensureAccessToken() {},
        async listThings() {
            return [{
                connected: true,
                modelCode: 'MICRA',
                name: 'Kitchen Micra',
                serialNumber: 'MR123456',
                type: 'CoffeeMachine',
            }];
        },
        async getDashboard() {
            return validDashboard();
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter();

    await adapter.onReady();

    assert.equal(registrationAttempts, 1);
    assert.ok(adapter.reconnectTimer);
    assert.equal(adapter.reconnectTimer.delay, 15_000);
    assert.match(adapter.states.get('info.lastError').val, /temporary outage/);

    const reconnectTimer = adapter.reconnectTimer;
    reconnectTimer.callback();
    await waitFor(
        () => !adapter.initializationInProgress && adapter.states.get('info.connection')?.val === true,
        'successful retry',
    );

    assert.equal(registrationAttempts, 2);
    assert.equal(adapter.reconnectTimer, null);
    assert.ok(adapter.pollTimer);
    assert.equal(adapter.serialNumber, 'MR123456');
    assert.deepEqual(adapter.subscriptions, ['control.*', 'commands.*']);
});

test('discoverMachine rejects account entries without a usable serial number', async () => {
    const adapter = configuredAdapter();
    adapter.client = {
        async listThings() {
            return [
                { name: 'Missing serial', type: 'CoffeeMachine' },
                { serialNumber: 'OTHER', type: 'OtherThing' },
            ];
        },
    };

    await assert.rejects(
        adapter.discoverMachine(),
        /gültiger Seriennummer/,
    );
    assert.equal(adapter.serialNumber, null);
});

test('state commands normalize booleans and refresh only when requested with true', async () => {
    const powerCommands = [];
    const steamCommands = [];
    const adapter = configuredAdapter();
    adapter.serialNumber = 'MR123456';
    adapter.client = {
        async setPower(serialNumber, desired) {
            powerCommands.push({ desired, serialNumber });
        },
        async setSteam(serialNumber, desired) {
            steamCommands.push({ desired, serialNumber });
        },
    };

    await adapter.onStateChange('lamarzocco.0.control.power', { ack: false, val: 'false' });
    await adapter.onStateChange('lamarzocco.0.control.steam', { ack: false, val: 'TRUE' });

    assert.deepEqual(powerCommands, [{ desired: false, serialNumber: 'MR123456' }]);
    assert.deepEqual(steamCommands, [{ desired: true, serialNumber: 'MR123456' }]);
    assert.equal(adapter.states.get('control.power').val, false);
    assert.equal(adapter.states.get('control.steam').val, true);

    let refreshes = 0;
    adapter.pollDashboard = async () => {
        refreshes += 1;
        return true;
    };
    await adapter.onStateChange('lamarzocco.0.commands.refresh', { ack: false, val: false });
    await adapter.onStateChange('lamarzocco.0.commands.refresh', { ack: false, val: 'true' });

    assert.equal(refreshes, 1);
    assert.deepEqual(adapter.states.get('commands.refresh'), { ack: true, val: false });
});

test('a failed command keeps its diagnostic error after the recovery poll', async () => {
    const adapter = configuredAdapter();
    adapter.serialNumber = 'MR123456';
    adapter.client = {
        async getDashboard() {
            return validDashboard();
        },
        async setPower() {
            throw new Error('command rejected');
        },
    };

    await adapter.onStateChange('lamarzocco.0.control.power', { ack: false, val: true });

    assert.equal(adapter.states.get('info.connection').val, true);
    assert.match(adapter.states.get('info.lastError').val, /command rejected/);

    await adapter.pollDashboard();
    assert.equal(adapter.states.get('info.lastError').val, '');
});

test('overlapping polls queue exactly one follow-up poll', async () => {
    let releaseFirstPoll;
    const firstPoll = new Promise((resolve) => {
        releaseFirstPoll = resolve;
    });
    let dashboardCalls = 0;
    const adapter = configuredAdapter();
    adapter.serialNumber = 'MR123456';
    adapter.client = {
        async getDashboard() {
            dashboardCalls += 1;
            if (dashboardCalls === 1) {
                return firstPoll;
            }
            return validDashboard();
        },
    };

    const activePoll = adapter.pollDashboard();
    await waitFor(() => dashboardCalls === 1, 'first dashboard request');
    assert.equal(await adapter.pollDashboard(), false);
    assert.equal(await adapter.pollDashboard(), false);
    assert.equal(adapter.pollQueued, true);

    releaseFirstPoll(validDashboard());
    assert.equal(await activePoll, true);
    await waitFor(
        () => dashboardCalls === 2 && !adapter.pollInProgress,
        'queued dashboard request',
    );

    assert.equal(dashboardCalls, 2);
    assert.equal(adapter.pollQueued, false);
});

test('control commands are serialized so the last write wins locally', async () => {
    let releaseFirstCommand;
    const firstCommand = new Promise((resolve) => {
        releaseFirstCommand = resolve;
    });
    const commands = [];
    const adapter = configuredAdapter();
    adapter.serialNumber = 'MR123456';
    adapter.client = {
        async setPower(serialNumber, desired) {
            commands.push({ desired, serialNumber });
            if (commands.length === 1) {
                await firstCommand;
            }
        },
    };

    const turnOn = adapter.onStateChange('lamarzocco.0.control.power', { ack: false, val: true });
    await waitFor(() => commands.length === 1, 'first power command');
    const turnOff = adapter.onStateChange('lamarzocco.0.control.power', { ack: false, val: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(commands.map((command) => command.desired), [true]);

    releaseFirstCommand();
    await Promise.all([turnOn, turnOff]);

    assert.deepEqual(commands.map((command) => command.desired), [true, false]);
    assert.equal(adapter.states.get('control.power').val, false);
});

test('onUnload clears all timers and marks the connection as closed', async () => {
    const adapter = configuredAdapter();
    await adapter.setStateAsync('info.connection', true, true);
    adapter.schedulePolling();
    adapter.scheduleCommandRefresh();
    adapter.scheduleReconnect();

    const pollTimer = adapter.pollTimer;
    const commandRefreshTimer = adapter.commandRefreshTimer;
    const reconnectTimer = adapter.reconnectTimer;
    await new Promise((resolve) => adapter.onUnload(resolve));

    assert.equal(adapter.states.get('info.connection').val, false);
    assert.equal(adapter.pollTimer, null);
    assert.equal(adapter.commandRefreshTimer, null);
    assert.equal(adapter.reconnectTimer, null);
    assert.equal(pollTimer.cleared, true);
    assert.equal(commandRefreshTimer.cleared, true);
    assert.equal(reconnectTimer.cleared, true);
    assert.equal(adapter.stopping, true);
});

test('/api/status only reports states whose value is the boolean true', async () => {
    const token = 'a-secure-token-with-24-chars';
    const adapter = configuredAdapter({ apiToken: token, httpEnabled: true });
    adapter.client = {};
    adapter.serialNumber = 'MR123456';
    adapter.states.set('control.power', { val: 'false', ack: true });
    adapter.states.set('control.steam', { val: true, ack: true });
    adapter.states.set('status.ready', { val: 1, ack: true });
    adapter.states.set('status.heating', { val: false, ack: true });
    const response = {
        headers: {},
        statusCode: 200,
        body: '',
        setHeader(name, value) {
            this.headers[name] = value;
        },
        end(body) {
            this.body = body;
        },
    };

    await adapter.handleHttpRequest({
        headers: {
            authorization: `Bearer ${token}`,
            host: 'localhost',
        },
        url: '/api/status',
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), {
        heating: false,
        ok: true,
        power: false,
        ready: false,
        serialNumber: 'MR123456',
        steam: true,
    });
});

test('startHttpApi discards a server that fails to listen', async () => {
    const adapter = configuredAdapter({
        apiToken: 'a-secure-token-with-24-chars',
        httpBind: '127.0.0.1',
        httpEnabled: true,
        httpPort: 32123,
    });
    const server = new EventEmitter();
    server.listening = false;
    server.closed = false;
    server.listen = () => {
        queueMicrotask(() => {
            const error = new Error('address already in use');
            error.code = 'EADDRINUSE';
            server.emit('error', error);
        });
    };
    server.close = () => {
        server.closed = true;
    };
    const originalCreateServer = http.createServer;
    http.createServer = () => server;

    try {
        await assert.rejects(
            adapter.startHttpApi(),
            /address already in use/,
        );
    } finally {
        http.createServer = originalCreateServer;
    }

    assert.equal(server.closed, true);
    assert.equal(adapter.httpServer, null);
});
