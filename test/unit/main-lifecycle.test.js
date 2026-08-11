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
        this.objects = new Map();
        this.deletedObjects = [];
        this.sentMessages = [];
        this.replies = [];
        this.sendToShouldFail = false;
        this.operations = [];
        this.subscriptions = [];
        this.intervals = [];
        this.timeouts = [];
        this.logMessages = { debug: [], error: [], info: [], warn: [] };
        this.log = {
            debug: message => this.logMessages.debug.push(message),
            error: message => this.logMessages.error.push(message),
            info: message => this.logMessages.info.push(message),
            warn: message => this.logMessages.warn.push(message),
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
        this.objects.set(id, object);
        this.operations.push({ id, type: 'object' });
    }

    async getObjectAsync(id) {
        return this.objects.get(id) || null;
    }

    async delObjectAsync(id) {
        this.deletedObjects.push(id);
        this.objects.delete(id);
    }

    sendTo(instance, command, message, callback) {
        this.replies.push({ instance, command, message });
        if (typeof callback === 'function') {
            callback(message);
        }
    }

    async sendToAsync(instance, commandOrMessage, message) {
        this.sentMessages.push({ instance, commandOrMessage, message });
        if (this.sendToShouldFail) {
            throw new Error('messenger offline');
        }
        return { result: 'ok' };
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
    createAdapter = require('../../main');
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
            return [
                {
                    connected: true,
                    modelCode: 'MICRA',
                    name: 'Kitchen Micra',
                    serialNumber: 'MR123456',
                    type: 'CoffeeMachine',
                },
            ];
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
    assert.ok(adapter.logMessages.warn.some(message => /failed 5 times in a row/.test(message)));
});

test('a control write without a connection is reported instead of silently dropped', async () => {
    const adapter = configuredAdapter();
    await adapter.ensureObjects();

    await adapter.onStateChange(`${adapter.namespace}.control.power`, { val: true, ack: false });

    assert.equal(adapter.client, null);
    assert.match(adapter.states.get('info.lastError').val, /keine Verbindung/);
    assert.ok(adapter.logMessages.warn.some(message => /control\.power/.test(message)));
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
        { method: 'POST', headers: { authorization: `Bearer ${'x'.repeat(32)}` }, url: '/api/power/on' },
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
        httpPort: 32130,
    });
    const server = new EventEmitter();
    server.listening = false;
    server.listen = (port, bind, callback) => {
        server.port = port;
        server.bind = bind;
        server.listening = true;
        callback();
    };
    server.close = callback => {
        server.listening = false;
        callback?.();
    };
    const originalCreateServer = http.createServer;
    http.createServer = () => server;
    try {
        await adapter.onReady();
        const url = adapter.states.get('info.httpApiUrl').val;

        assert.equal(server.bind, '0.0.0.0', 'the wildcard remains the actual bind address');
        assert.equal(server.port, 32130);
        assert.doesNotMatch(url, /0\.0\.0\.0/);
        assert.match(url, /^http:\/\/.+\/api$/);
        assert.doesNotThrow(() => new URL(url));
    } finally {
        await new Promise(resolve => adapter.onUnload(resolve));
        http.createServer = originalCreateServer;
    }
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

    // 26 base objects plus the statistics tree; indexed slots only exist
    // when statistics are enabled, which they are not in this fixture.
    assert.equal(adapter.objectExtensions.length, 56);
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
        await new Promise(resolve => setImmediate(resolve));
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
            return [
                {
                    connected: true,
                    modelCode: 'MICRA',
                    name: 'Kitchen Micra',
                    serialNumber: 'MR123456',
                    type: 'CoffeeMachine',
                },
            ];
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

test('a first object creation failure is logged without writing an unknown error state', async () => {
    let clientsCreated = 0;
    clientFactory = () => {
        clientsCreated += 1;
        return {};
    };
    const adapter = configuredAdapter();
    const extendObject = adapter.extendObjectAsync.bind(adapter);
    adapter.extendObjectAsync = async (id, object) => {
        if (adapter.objectExtensions.length === 0) {
            throw new Error('objects database unavailable');
        }
        await extendObject(id, object);
    };

    await adapter.onReady();

    assert.equal(adapter.objectsReady, false);
    assert.equal(clientsCreated, 0, 'cloud initialization must not start');
    assert.equal(adapter.states.has('info.lastError'), false, 'the object is not known to exist');
    assert.ok(adapter.logMessages.error.some(message => /objects database unavailable/.test(message)));
    assert.ok(adapter.reconnectTimer, 'object creation itself is retried');
});

test('a full initialization retry rebuilds objects before entering the cloud', async () => {
    const phases = [];
    const client = {
        async registerClientIfNeeded() {
            phases.push({ phase: 'cloud', objectsReady: adapter.objectsReady });
        },
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter();
    const extendObject = adapter.extendObjectAsync.bind(adapter);
    let failed = false;
    adapter.extendObjectAsync = async (id, object) => {
        phases.push({ id, phase: 'object' });
        if (!failed && id === 'status.machineStatus') {
            failed = true;
            throw new Error('middle object failed');
        }
        await extendObject(id, object);
    };

    await adapter.onReady();

    assert.equal(adapter.objectsReady, false);
    assert.equal(
        phases.some(entry => entry.phase === 'cloud'),
        false,
    );
    const retry = adapter.reconnectTimer;
    assert.ok(retry);
    retry.callback();
    await waitFor(
        () => !adapter.initializationInProgress && adapter.states.get('info.connection')?.val === true,
        'the complete initialization retry',
    );

    const cloudPhase = phases.find(entry => entry.phase === 'cloud');
    assert.equal(cloudPhase.objectsReady, true);
    assert.equal(adapter.objectsReady, true);
    assert.ok(adapter.objects.has('status.machineStatus'));
    assert.ok(adapter.pollTimer);
});

test('parallel initialization callers share the complete startup attempt', async () => {
    let releaseFirstObject;
    const firstObjectGate = new Promise(resolve => {
        releaseFirstObject = resolve;
    });
    let registrations = 0;
    clientFactory = () => ({
        async registerClientIfNeeded() {
            registrations += 1;
        },
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
    });
    const adapter = configuredAdapter();
    const extendObject = adapter.extendObjectAsync.bind(adapter);
    let firstObject = true;
    adapter.extendObjectAsync = async (id, object) => {
        if (firstObject) {
            firstObject = false;
            await firstObjectGate;
        }
        await extendObject(id, object);
    };

    const first = adapter.initializeConnection();
    const second = adapter.initializeConnection();
    assert.equal(first, second, 'the in-flight promise is published synchronously');
    releaseFirstObject();
    assert.equal(await first, true);

    assert.equal(registrations, 1);
    assert.equal(adapter.objectsReady, true);
});

test('parallel initialization failures arm only one retry timer', async () => {
    let registrationAttempts = 0;
    clientFactory = () => ({
        async registerClientIfNeeded() {
            registrationAttempts += 1;
            throw new Error('temporary startup failure');
        },
    });
    const adapter = configuredAdapter();

    const first = adapter.initializeConnection();
    const second = adapter.initializeConnection();
    await Promise.all([first, second]);

    assert.equal(registrationAttempts, 1);
    assert.equal(adapter.timeouts.filter(timer => !timer.cleared).length, 1);
    assert.equal(
        adapter.reconnectTimer,
        adapter.timeouts.find(timer => !timer.cleared),
    );
});

test('object creation retries even before credentials have been configured', async () => {
    clientFactory = () => {
        assert.fail('the cloud client must not be constructed');
    };
    const adapter = configuredAdapter({ password: '', username: '' });
    adapter.extendObjectAsync = async () => {
        throw new Error('objects database unavailable');
    };

    await adapter.onReady();

    assert.ok(adapter.reconnectTimer);
    assert.equal(adapter.objectsReady, false);
});

test('unload cancels an object retry and prevents a later cloud start', async () => {
    let cloudStarts = 0;
    clientFactory = () => {
        cloudStarts += 1;
        return {};
    };
    const adapter = configuredAdapter();
    adapter.extendObjectAsync = async () => {
        throw new Error('objects database unavailable');
    };
    await adapter.onReady();
    const retry = adapter.reconnectTimer;
    assert.ok(retry);

    await new Promise(resolve => adapter.onUnload(resolve));
    retry.callback();
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(retry.cleared, true);
    assert.equal(adapter.reconnectTimer, null);
    assert.equal(cloudStarts, 0);
    assert.equal(adapter.stopping, true);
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

    await assert.rejects(adapter.discoverMachine(), /gültiger Seriennummer/);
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
    // Acceptance is not execution: the control states keep reporting what the
    // machine last said until a dashboard confirms the new value.
    assert.match(adapter.states.get('commands.lastResult').val, /angenommen/);
    assert.equal(adapter.pendingCommand.control, 'steam');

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
    await adapter.ensureObjects();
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
    const firstPoll = new Promise(resolve => {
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
    await waitFor(() => dashboardCalls === 2 && !adapter.pollInProgress, 'queued dashboard request');

    assert.equal(dashboardCalls, 2);
    assert.equal(adapter.pollQueued, false);
});

test('control commands are serialized so the last write wins locally', async () => {
    let releaseFirstCommand;
    const firstCommand = new Promise(resolve => {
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
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(
        commands.map(command => command.desired),
        [true],
    );

    releaseFirstCommand();
    await Promise.all([turnOn, turnOff]);

    assert.deepEqual(
        commands.map(command => command.desired),
        [true, false],
    );
    assert.equal(adapter.pendingCommand.desired, false, 'the later command is the one awaiting confirmation');
});

test('onUnload clears all timers and marks the connection as closed', async () => {
    const adapter = configuredAdapter();
    await adapter.ensureObjects();
    await adapter.setStateAsync('info.connection', true, true);
    adapter.schedulePolling();
    adapter.scheduleCommandRefresh();
    adapter.scheduleReconnect();

    const pollTimer = adapter.pollTimer;
    const commandRefreshTimer = adapter.commandRefreshTimer;
    const reconnectTimer = adapter.reconnectTimer;
    await new Promise(resolve => adapter.onUnload(resolve));

    assert.equal(adapter.states.get('info.connection').val, false);
    assert.equal(adapter.pollTimer, null);
    assert.equal(adapter.commandRefreshTimer, null);
    assert.equal(adapter.reconnectTimer, null);
    assert.equal(pollTimer.cleared, true);
    assert.equal(commandRefreshTimer.cleared, true);
    assert.equal(reconnectTimer.cleared, true);
    assert.equal(adapter.stopping, true);
});

test('a recovered dashboard poll cancels a stale reconnect', async () => {
    const adapter = configuredAdapter();
    await adapter.ensureObjects();
    adapter.serialNumber = 'MR123456';
    adapter.client = {
        async getDashboard() {
            return validDashboard();
        },
    };
    adapter.scheduleReconnect();
    const reconnect = adapter.reconnectTimer;

    assert.equal(await adapter.pollDashboard(), true);

    assert.equal(reconnect.cleared, true);
    assert.equal(adapter.reconnectTimer, null);
});

test('an ioBroker state failure cannot escape the polling recovery path', async () => {
    const adapter = configuredAdapter();
    await adapter.ensureObjects();
    adapter.serialNumber = 'MR123456';
    adapter.consecutivePollFailures = 4;
    adapter.client = {
        async getDashboard() {
            throw new Error('cloud unavailable');
        },
    };
    const setState = adapter.setStateAsync.bind(adapter);
    adapter.setStateAsync = async (id, value, ack) => {
        if (id === 'info.connection' || id === 'info.lastError') {
            throw new Error('states database unavailable');
        }
        await setState(id, value, ack);
    };

    assert.equal(await adapter.pollDashboard(), false);

    assert.ok(adapter.reconnectTimer, 'the rediscovery threshold is still evaluated');
    assert.ok(adapter.logMessages.warn.some(message => /states database unavailable/.test(message)));
});

test('unload stops startup after an in-flight object write returns', async () => {
    let releaseObject;
    const objectGate = new Promise(resolve => {
        releaseObject = resolve;
    });
    let cloudStarts = 0;
    clientFactory = () => {
        cloudStarts += 1;
        return {};
    };
    const adapter = configuredAdapter();
    const extendObject = adapter.extendObjectAsync.bind(adapter);
    let objectWrites = 0;
    adapter.extendObjectAsync = async (id, object) => {
        objectWrites += 1;
        if (objectWrites === 1) {
            await objectGate;
        }
        await extendObject(id, object);
    };

    const ready = adapter.onReady();
    await waitFor(() => objectWrites === 1, 'the first object write');
    await new Promise(resolve => adapter.onUnload(resolve));
    releaseObject();
    await ready;

    assert.equal(objectWrites, 1, 'no further object is written after unload');
    assert.equal(adapter.stateWrites.length, 0);
    assert.equal(cloudStarts, 0);
    assert.equal(adapter.objectsReady, false);
});

test('unload during the initial dashboard poll cannot start later services', async () => {
    let releaseDashboard;
    const dashboardGate = new Promise(resolve => {
        releaseDashboard = resolve;
    });
    let dashboardStarted = false;
    modeClient({
        async getDashboard() {
            dashboardStarted = true;
            await dashboardGate;
            return validDashboard();
        },
    });
    const adapter = configuredAdapter();
    let httpStarts = 0;
    adapter.startHttpApiResilient = async () => {
        httpStarts += 1;
        return true;
    };

    const ready = adapter.onReady();
    await waitFor(() => dashboardStarted, 'the initial dashboard poll');
    await new Promise(resolve => adapter.onUnload(resolve));
    releaseDashboard();
    await ready;

    assert.equal(httpStarts, 0);
    assert.equal(adapter.pollTimer, null);
    assert.equal(adapter.statisticsTimer, null);
});

test('a cloud command completing after unload writes no state and arms no refresh timer', async () => {
    let releaseCommand;
    const commandGate = new Promise(resolve => {
        releaseCommand = resolve;
    });
    let commandStarted = false;
    const adapter = configuredAdapter();
    await adapter.ensureObjects();
    adapter.serialNumber = 'MR123456';
    adapter.client = {
        async setPower() {
            commandStarted = true;
            await commandGate;
        },
    };
    adapter.stateWrites.length = 0;

    const command = adapter.executeControlCommand('power', true);
    await waitFor(() => commandStarted, 'the in-flight power command');
    await new Promise(resolve => adapter.onUnload(resolve));
    releaseCommand();

    await assert.rejects(command, /Adapter wird beendet/);
    assert.equal(
        adapter.stateWrites.some(entry => entry.id === 'control.power'),
        false,
    );
    assert.equal(adapter.commandRefreshTimer, null);
    assert.equal(
        adapter.timeouts.some(timer => timer.delay === 2_500 && !timer.cleared),
        false,
    );
});

test('unload closes HTTP and has a native deadline when the state database hangs', async () => {
    const adapter = configuredAdapter();
    adapter.objectsReady = true;
    adapter.setStateAsync = async () => new Promise(() => {});
    const server = {
        listening: true,
        closed: false,
        close(callback) {
            this.closed = true;
            this.listening = false;
            callback();
        },
        closeAllConnections() {},
    };
    adapter.httpServer = server;
    let callbacks = 0;
    let deadline;
    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = (callback, delay) => {
        deadline = {
            callback,
            cleared: false,
            delay,
            unref() {},
        };
        return deadline;
    };
    globalThis.clearTimeout = handle => {
        handle.cleared = true;
    };

    try {
        adapter.onUnload(() => {
            callbacks += 1;
        });
        await new Promise(resolve => setImmediate(resolve));

        assert.equal(server.closed, true, 'HTTP closes independently of the state write');
        assert.equal(deadline.delay, 2_000);
        assert.equal(
            adapter.timeouts.some(timer => timer.delay === 2_000),
            false,
        );
        assert.equal(callbacks, 0);
        deadline.callback();
        deadline.callback();
        assert.equal(callbacks, 1, 'the unload callback stays exactly-once');
        assert.equal(deadline.cleared, true);
    } finally {
        globalThis.setTimeout = originalSetTimeout;
        globalThis.clearTimeout = originalClearTimeout;
    }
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

    await adapter.handleHttpRequest(
        {
            method: 'GET',
            headers: {
                authorization: `Bearer ${token}`,
                host: 'localhost',
            },
            url: '/api/status',
        },
        response,
    );

    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), {
        heating: false,
        ok: true,
        power: false,
        ready: false,
        serialNumber: 'MR123456',
        steam: true,
        steamRestorePending: false,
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
        await assert.rejects(adapter.startHttpApi(), /address already in use/);
    } finally {
        http.createServer = originalCreateServer;
    }

    assert.equal(server.closed, true);
    assert.equal(adapter.httpServer, null);
});

// ---------------------------------------------------------------------------
// Statistics (0.2.0)
// ---------------------------------------------------------------------------

const STATS_TIME = 1785143220000;

function statisticsClient(overrides = {}) {
    const calls = { counter: 0, recent: 0 };
    const client = {
        calls,
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
        async getCoffeeAndFlushCounter() {
            calls.counter += 1;
            return { totalCoffee: 440, totalFlush: 437 };
        },
        async getLastCoffee() {
            calls.recent += 1;
            return {
                lastCoffees: [
                    {
                        time: STATS_TIME - 60_000,
                        extractionSeconds: 31,
                        doseMode: 'Continuous',
                        doseIndex: 'Continuous',
                    },
                    {
                        time: STATS_TIME,
                        extractionSeconds: 38,
                        doseMode: 'Continuous',
                        doseIndex: 'Continuous',
                        doseValueNumerator: null,
                    },
                ],
            };
        },
        ...overrides,
    };
    clientFactory = () => client;
    return client;
}

function statisticsAdapter(config = {}) {
    return configuredAdapter({
        statisticsEnabled: true,
        statisticsInterval: 300,
        statisticsDays: 7,
        statisticsMaxEntries: 3,
        ...config,
    });
}

test('disabled statistics never reach the statistics endpoints', async () => {
    const client = statisticsClient();
    const adapter = statisticsAdapter({ statisticsEnabled: false });

    await adapter.onReady();
    await adapter.onStateChange(`${adapter.namespace}.commands.refreshStatistics`, { val: true, ack: false });

    assert.deepEqual(client.calls, { counter: 0, recent: 0 });
    assert.equal(adapter.statisticsTimer, null, 'no statistics timer is armed');
    assert.equal(adapter.states.get('info.connection').val, true, 'the machine still works normally');
    assert.equal(adapter.states.get('commands.refreshStatistics').val, false);
    assert.ok(adapter.logMessages.warn.some(message => /statistics are disabled/.test(message)));
});

test('enabled statistics fetch once on startup and publish the parsed values', async () => {
    const client = statisticsClient();
    const adapter = statisticsAdapter();

    await adapter.onReady();

    assert.equal(client.calls.counter, 1);
    assert.equal(client.calls.recent, 1);

    assert.equal(adapter.states.get('statistics.available').val, true);
    assert.equal(adapter.states.get('statistics.counterAvailable').val, true);
    assert.equal(adapter.states.get('statistics.recentAvailable').val, true);
    assert.equal(adapter.states.get('statistics.totalCoffee').val, 440);
    assert.equal(adapter.states.get('statistics.totalFlush').val, 437);
    assert.equal(adapter.states.get('statistics.recent.count').val, 2);
    assert.equal(adapter.states.get('statistics.recent.slotCount').val, 3);
    assert.equal(adapter.states.get('statistics.lastError').val, '');
    assert.ok(adapter.states.get('statistics.lastAttempt').val > 0);
    assert.ok(adapter.states.get('statistics.lastUpdate').val > 0);
    assert.ok(adapter.statisticsTimer, 'the recurring statistics timer is armed');

    // recent.json carries only the whitelisted fields.
    const recent = JSON.parse(adapter.states.get('statistics.recent.json').val);
    assert.equal(recent.length, 2);
    assert.deepEqual(Object.keys(recent[0]).sort(), [
        'doseIndex',
        'doseMode',
        'doseValueNumerator',
        'extractionSeconds',
        'time',
        'timeIso',
    ]);
    assert.equal(recent[0].time, STATS_TIME, 'newest first');
});

test('lastEspresso mirrors the newest entry and unused slots are emptied', async () => {
    statisticsClient();
    const adapter = statisticsAdapter();

    await adapter.onReady();

    assert.equal(adapter.states.get('statistics.lastEspresso.valid').val, true);
    assert.equal(adapter.states.get('statistics.lastEspresso.time').val, STATS_TIME);
    assert.equal(adapter.states.get('statistics.lastEspresso.extractionSeconds').val, 38);
    assert.equal(adapter.states.get('statistics.lastEspresso.timeIso').val, new Date(STATS_TIME).toISOString());
    assert.equal(adapter.states.get('statistics.lastEspresso.doseValueNumerator').val, '');

    // Two entries, three configured slots.
    assert.equal(adapter.states.get('statistics.recent.espresso01.valid').val, true);
    assert.equal(adapter.states.get('statistics.recent.espresso01.time').val, STATS_TIME);
    assert.equal(adapter.states.get('statistics.recent.espresso02.valid').val, true);
    assert.equal(adapter.states.get('statistics.recent.espresso02.extractionSeconds').val, 31);
    assert.equal(adapter.states.get('statistics.recent.espresso03.valid').val, false);
    assert.equal(adapter.states.get('statistics.recent.espresso03.time').val, 0);
    assert.equal(adapter.states.get('statistics.recent.espresso03.timeIso').val, '');
    assert.equal(adapter.states.get('statistics.recent.espresso03.doseMode').val, '');
});

test('an empty extraction list is not an error', async () => {
    statisticsClient({
        async getLastCoffee() {
            return { lastCoffees: [] };
        },
    });
    const adapter = statisticsAdapter();

    await adapter.onReady();

    assert.equal(adapter.states.get('statistics.available').val, true);
    assert.equal(adapter.states.get('statistics.recent.count').val, 0);
    assert.equal(adapter.states.get('statistics.lastEspresso.valid').val, false);
    assert.equal(adapter.states.get('statistics.lastError').val, '');
});

test('a statistics failure never marks the cloud connection as broken', async () => {
    statisticsClient({
        async getCoffeeAndFlushCounter() {
            throw new Error('stats gateway timeout');
        },
        async getLastCoffee() {
            throw new Error('stats gateway timeout');
        },
    });
    const adapter = statisticsAdapter();

    await adapter.onReady();

    assert.equal(adapter.states.get('info.connection').val, true, 'the dashboard poll succeeded');
    assert.equal(adapter.states.get('statistics.available').val, false);
    assert.match(adapter.states.get('statistics.lastError').val, /gateway timeout/);
    assert.equal(adapter.states.get('statistics.lastUpdate'), undefined, 'no successful update recorded');
    assert.ok(adapter.states.get('statistics.lastAttempt').val > 0, 'the attempt is still recorded');
});

test('a counter failure keeps the successfully fetched extractions', async () => {
    statisticsClient({
        async getCoffeeAndFlushCounter() {
            throw new Error('counter unavailable');
        },
    });
    const adapter = statisticsAdapter();

    await adapter.onReady();

    assert.equal(adapter.states.get('statistics.counterAvailable').val, false);
    assert.equal(adapter.states.get('statistics.recentAvailable').val, true);
    assert.equal(adapter.states.get('statistics.available').val, false);
    assert.equal(adapter.states.get('statistics.recent.count').val, 2);
    assert.equal(adapter.states.get('statistics.totalCoffee'), undefined, 'no zero overwrite');
    assert.match(adapter.states.get('statistics.lastError').val, /counter unavailable/);
});

test('a recent failure keeps the successfully fetched counters', async () => {
    statisticsClient({
        async getLastCoffee() {
            throw new Error('recent unavailable');
        },
    });
    const adapter = statisticsAdapter();

    await adapter.onReady();

    assert.equal(adapter.states.get('statistics.counterAvailable').val, true);
    assert.equal(adapter.states.get('statistics.recentAvailable').val, false);
    assert.equal(adapter.states.get('statistics.totalCoffee').val, 440);
    assert.equal(adapter.states.get('statistics.recent.count'), undefined, 'previous list untouched');
    assert.match(adapter.states.get('statistics.lastError').val, /recent unavailable/);
});

test('concurrent refreshes never run two cloud rounds in parallel', async () => {
    let concurrent = 0;
    let maximumConcurrent = 0;
    let release = null;
    const gate = new Promise(resolve => {
        release = resolve;
    });
    const client = statisticsClient({
        async getCoffeeAndFlushCounter() {
            client.calls.counter += 1;
            concurrent += 1;
            maximumConcurrent = Math.max(maximumConcurrent, concurrent);
            await gate;
            concurrent -= 1;
            return { totalCoffee: 440, totalFlush: 437 };
        },
    });
    const adapter = statisticsAdapter();
    adapter.client = client;
    adapter.serialNumber = 'MR123456';
    await adapter.ensureObjects();

    const first = adapter.refreshStatistics({ reason: 'manual' });
    const second = adapter.refreshStatistics({ reason: 'manual' });
    release();
    await Promise.all([first, second]);
    await waitFor(() => !adapter.statisticsInProgress, 'the queued follow-up run to finish');

    assert.equal(maximumConcurrent, 1, 'never two parallel statistics rounds');
    assert.equal(client.calls.counter, 2, 'the second request is queued, not dropped or duplicated');
});

test('the manual refresh button resets itself and triggers exactly one run', async () => {
    const client = statisticsClient();
    const adapter = statisticsAdapter();
    await adapter.onReady();
    const before = client.calls.counter;

    await adapter.onStateChange(`${adapter.namespace}.commands.refreshStatistics`, { val: true, ack: false });

    assert.equal(client.calls.counter, before + 1);
    const write = adapter.stateWrites.filter(entry => entry.id === 'commands.refreshStatistics').pop();
    assert.deepEqual(write, { id: 'commands.refreshStatistics', val: false, ack: true });

    // A written false must not trigger another cloud round.
    await adapter.onStateChange(`${adapter.namespace}.commands.refreshStatistics`, { val: false, ack: false });
    assert.equal(client.calls.counter, before + 1);
});

test('a finished extraction schedules a post-brew refresh that onUnload clears', async () => {
    const client = statisticsClient();
    const adapter = statisticsAdapter();
    await adapter.onReady();
    const before = client.calls.counter;

    await adapter.applyDashboard(
        validDashboard({
            widgets: [
                { code: 'CMMachineStatus', output: { mode: 'BrewingMode', status: 'Brewing' } },
                { code: 'CMCoffeeBoiler', output: { enabled: true, status: 'Ready', targetTemperature: 93 } },
                { code: 'CMSteamBoilerLevel', output: { enabled: true, status: 'Ready', targetLevel: 'Level2' } },
            ],
        }),
    );
    assert.equal(adapter.postBrewTimer, null, 'still brewing, nothing scheduled yet');

    await adapter.applyDashboard(validDashboard());
    assert.ok(adapter.postBrewTimer, 'leaving Brewing schedules a refresh');

    await adapter.postBrewTimer.callback();
    await waitFor(() => client.calls.counter > before, 'the post-brew refresh to run');

    await adapter.applyDashboard(
        validDashboard({
            widgets: [
                { code: 'CMMachineStatus', output: { mode: 'BrewingMode', status: 'Brewing' } },
                { code: 'CMCoffeeBoiler', output: { enabled: true, status: 'Ready', targetTemperature: 93 } },
                { code: 'CMSteamBoilerLevel', output: { enabled: true, status: 'Ready', targetLevel: 'Level2' } },
            ],
        }),
    );
    await adapter.applyDashboard(validDashboard());
    const pending = adapter.postBrewTimer;
    assert.ok(pending);

    await new Promise(resolve => adapter.onUnload(resolve));
    assert.equal(adapter.statisticsTimer, null);
    assert.equal(adapter.postBrewTimer, null);
    assert.equal(pending.cleared, true, 'the post-brew timer is cleared on unload');
});

test('the statistics timer is recursive and stops after unload', async () => {
    const client = statisticsClient();
    const adapter = statisticsAdapter();
    await adapter.onReady();

    const firstTimer = adapter.statisticsTimer;
    assert.equal(firstTimer.delay, 300_000, 'uses the configured interval');
    const before = client.calls.counter;

    await firstTimer.callback();
    await waitFor(() => client.calls.counter > before, 'the scheduled statistics run');
    await waitFor(() => adapter.statisticsTimer !== null, 'the next run to be armed again');

    const armed = adapter.statisticsTimer;
    await new Promise(resolve => adapter.onUnload(resolve));
    assert.equal(armed.cleared, true);
    assert.equal(adapter.statisticsTimer, null);

    const afterUnload = client.calls.counter;
    await adapter.refreshStatistics({ reason: 'manual' });
    assert.equal(client.calls.counter, afterUnload, 'no statistics requests after the adapter stopped');
});

test('an in-flight statistics round performs no follow-up writes after unload', async () => {
    let releaseRequests;
    const requestGate = new Promise(resolve => {
        releaseRequests = resolve;
    });
    let counterStarted = false;
    let recentStarted = false;
    const client = statisticsClient({
        async getCoffeeAndFlushCounter() {
            counterStarted = true;
            await requestGate;
            return { totalCoffee: 440, totalFlush: 437 };
        },
        async getLastCoffee() {
            recentStarted = true;
            await requestGate;
            return { lastCoffees: [] };
        },
    });
    const adapter = statisticsAdapter();
    adapter.client = client;
    adapter.serialNumber = 'MR123456';
    await adapter.ensureObjects();
    adapter.stateWrites.length = 0;

    const refresh = adapter.refreshStatistics({ reason: 'manual' });
    await waitFor(() => counterStarted && recentStarted, 'both statistics requests');
    await new Promise(resolve => adapter.onUnload(resolve));
    const writesAfterUnload = adapter.stateWrites.length;
    releaseRequests();

    assert.equal(await refresh, false);
    assert.equal(adapter.stateWrites.length, writesAfterUnload);
    assert.equal(adapter.statisticsInProgress, false);
});

test('unload during statistics availability writes prevents recent data and notifications', async () => {
    const adapter = statisticsAdapter({ notificationsEnabled: true });
    await adapter.ensureObjects();
    adapter.lastNotifiedExtraction = STATS_TIME - 120_000;
    let releaseAvailability;
    const availabilityGate = new Promise(resolve => {
        releaseAvailability = resolve;
    });
    let availabilityStarted = false;
    const setState = adapter.setStateAsync.bind(adapter);
    adapter.setStateAsync = async (id, value, ack) => {
        if (id === 'statistics.available') {
            availabilityStarted = true;
            await availabilityGate;
        }
        await setState(id, value, ack);
    };
    let notifications = 0;
    adapter.sendNotification = async () => {
        notifications += 1;
        return true;
    };
    const recent = [
        {
            time: STATS_TIME,
            timeIso: new Date(STATS_TIME).toISOString(),
            extractionSeconds: 38,
            doseMode: 'Continuous',
            doseIndex: 'Continuous',
            doseValueNumerator: null,
        },
    ];

    const apply = adapter.applyStatistics({
        counter: { totalCoffee: 440, totalFlush: 437 },
        recent,
    });
    await waitFor(() => availabilityStarted, 'the availability state write');
    await new Promise(resolve => adapter.onUnload(resolve));
    releaseAvailability();

    assert.equal(await apply, false);
    assert.equal(notifications, 0);
    assert.equal(
        adapter.stateWrites.some(entry => entry.id === 'statistics.recent.count'),
        false,
    );
});

test('unload during the statistics error-state write prevents a later update timestamp', async () => {
    const client = statisticsClient();
    const adapter = statisticsAdapter();
    adapter.client = client;
    adapter.serialNumber = 'MR123456';
    await adapter.ensureObjects();
    adapter.stateWrites.length = 0;
    let releaseLastError;
    const lastErrorGate = new Promise(resolve => {
        releaseLastError = resolve;
    });
    let lastErrorStarted = false;
    const setState = adapter.setStateAsync.bind(adapter);
    adapter.setStateAsync = async (id, value, ack) => {
        if (id === 'statistics.lastError') {
            lastErrorStarted = true;
            await lastErrorGate;
        }
        await setState(id, value, ack);
    };

    const refresh = adapter.refreshStatistics({ reason: 'manual' });
    await waitFor(() => lastErrorStarted, 'the statistics lastError write');
    await new Promise(resolve => adapter.onUnload(resolve));
    releaseLastError();

    assert.equal(await refresh, false);
    assert.equal(
        adapter.stateWrites.some(entry => entry.id === 'statistics.lastUpdate'),
        false,
    );
});

test('rescheduling during a running statistics tick cannot arm a duplicate timer', async () => {
    let releaseCounter;
    const counterGate = new Promise(resolve => {
        releaseCounter = resolve;
    });
    let counterStarted = false;
    const client = statisticsClient({
        async getCoffeeAndFlushCounter() {
            counterStarted = true;
            await counterGate;
            return { totalCoffee: 440, totalFlush: 437 };
        },
    });
    const adapter = statisticsAdapter();
    adapter.client = client;
    adapter.serialNumber = 'MR123456';
    await adapter.ensureObjects();
    adapter.scheduleStatisticsPolling();
    const oldTimer = adapter.statisticsTimer;

    oldTimer.callback();
    await waitFor(() => counterStarted && adapter.statisticsInProgress, 'the old statistics tick');
    adapter.scheduleStatisticsPolling();
    const replacement = adapter.statisticsTimer;
    const timersBeforeCompletion = adapter.timeouts.length;

    releaseCounter();
    await waitFor(() => !adapter.statisticsInProgress, 'the old statistics tick to finish');
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(adapter.statisticsTimer, replacement);
    assert.equal(adapter.timeouts.length, timersBeforeCompletion, 'the stale run must not append another timer');
    assert.equal(replacement.cleared, false);
});

test('statistics writes use ack true and never precede their objects', async () => {
    statisticsClient();
    const adapter = statisticsAdapter();

    await adapter.onReady();

    const statisticsWrites = adapter.stateWrites.filter(entry => entry.id.startsWith('statistics.'));
    assert.ok(statisticsWrites.length > 20, 'the run covers the statistics states');
    for (const write of statisticsWrites) {
        assert.equal(write.ack, true, `${write.id} must be acknowledged`);
    }

    const created = new Set();
    for (const operation of adapter.operations) {
        if (operation.type === 'object') {
            created.add(operation.id);
        } else {
            assert.ok(created.has(operation.id), `${operation.id} was written before its object existed`);
        }
    }
});

test('the regular dashboard poll keeps running independently of statistics', async () => {
    let dashboardPolls = 0;
    const client = statisticsClient({
        async getDashboard() {
            dashboardPolls += 1;
            return validDashboard();
        },
        async getCoffeeAndFlushCounter() {
            throw new Error('counter unavailable');
        },
    });
    const adapter = statisticsAdapter();
    await adapter.onReady();

    assert.equal(dashboardPolls, 1);
    assert.ok(adapter.pollTimer, 'the dashboard timer is independent of statistics');

    await adapter.pollDashboard();
    assert.equal(dashboardPolls, 2);
    assert.equal(adapter.states.get('info.connection').val, true);
    assert.equal(client.calls.recent, 1, 'a dashboard poll does not trigger statistics');
});

test('repeated identical statistics failures are logged only once', async () => {
    statisticsClient({
        async getCoffeeAndFlushCounter() {
            throw new Error('counter unavailable');
        },
    });
    const adapter = statisticsAdapter();
    await adapter.onReady();

    const afterFirst = adapter.logMessages.warn.filter(message => /counter unavailable/.test(message)).length;
    await adapter.refreshStatistics({ reason: 'manual' });
    const afterSecond = adapter.logMessages.warn.filter(message => /counter unavailable/.test(message)).length;

    assert.equal(afterFirst, 1);
    assert.equal(afterSecond, 1, 'the identical failure is not repeated in the log');
    assert.match(adapter.states.get('statistics.lastError').val, /counter unavailable/);
});

test('statistics errors never expose the serial number or a response body', async () => {
    statisticsClient({
        async getCoffeeAndFlushCounter() {
            const error = new Error('La Marzocco API returned HTTP 500 for MR123456');
            error.responseBody = { accessToken: 'must-not-leak' };
            throw error;
        },
    });
    const adapter = statisticsAdapter();

    await adapter.onReady();

    const lastError = adapter.states.get('statistics.lastError').val;
    assert.doesNotMatch(lastError, /MR123456/);
    assert.doesNotMatch(lastError, /must-not-leak/);
    assert.match(lastError, /<serial>/);
});

// ---------------------------------------------------------------------------
// Modes and notifications (0.3.0)
// ---------------------------------------------------------------------------

function modeClient(overrides = {}) {
    const commands = [];
    const client = {
        commands,
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
        async setPower(serial, enabled) {
            commands.push({ command: 'power', enabled });
        },
        async setSteam(serial, enabled) {
            commands.push({ command: 'steam', enabled });
        },
        ...overrides,
    };
    clientFactory = () => client;
    return client;
}

// While a restore is pending the steam boiler is off - that is what the
// espresso mode did. steamEnabled true models the machine after the restore
// actually took effect, which is the evidence that clears the marker.
function standbyDashboard({ steamEnabled = false } = {}) {
    return validDashboard({
        widgets: [
            { code: 'CMMachineStatus', output: { mode: 'StandBy', status: 'StandBy' } },
            { code: 'CMCoffeeBoiler', output: { enabled: true, status: 'StandBy', targetTemperature: 93 } },
            { code: 'CMSteamBoilerLevel', output: { enabled: steamEnabled, status: 'StandBy', targetLevel: 'Level2' } },
        ],
    });
}

test('espresso mode switches on without steam and arms the restore', async () => {
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

    await adapter.onStateChange(`${adapter.namespace}.commands.modeEspresso`, { val: true, ack: false });

    assert.deepEqual(
        client.commands,
        [
            { command: 'power', enabled: true },
            { command: 'steam', enabled: false },
        ],
        'power first, then steam off',
    );
    assert.equal(adapter.steamRestorePending, true);
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);
    const button = adapter.stateWrites.filter(entry => entry.id === 'commands.modeEspresso').pop();
    assert.deepEqual(button, { id: 'commands.modeEspresso', val: false, ack: true });
});

test('espresso persists the restore marker before switching steam off', async () => {
    const events = [];
    modeClient({
        async setPower(serial, enabled) {
            events.push(`power:${enabled}`);
        },
        async setSteam(serial, enabled) {
            events.push(`steam:${enabled}`);
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    events.length = 0;
    const setState = adapter.setStateAsync.bind(adapter);
    adapter.setStateAsync = async (id, value, ack) => {
        if (id === 'control.steamRestorePending' && value === true) {
            events.push('restore-marker:true');
        }
        await setState(id, value, ack);
    };

    await adapter.activateMode('espresso');

    assert.deepEqual(events, ['power:true', 'restore-marker:true', 'steam:false']);
});

test('espresso leaves steam untouched when the restore marker cannot be persisted', async () => {
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;
    const setState = adapter.setStateAsync.bind(adapter);
    adapter.setStateAsync = async (id, value, ack) => {
        if (id === 'control.steamRestorePending' && value === true) {
            throw new Error('states database unavailable');
        }
        await setState(id, value, ack);
    };

    await assert.rejects(adapter.activateMode('espresso'), /states database unavailable/);

    assert.deepEqual(client.commands, [{ command: 'power', enabled: true }]);
    assert.equal(adapter.steamRestorePending, false);
    assert.equal(adapter.steamRestoreWaitsForPowerOn, false);
});

test('espresso keeps the persisted restore marker when switching steam off fails', async () => {
    const client = modeClient({
        async setSteam(serial, enabled) {
            client.commands.push({ command: 'steam', enabled });
            if (!enabled) {
                throw new Error('steam command unavailable');
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

    await assert.rejects(adapter.activateMode('espresso'), /steam command unavailable/);

    assert.deepEqual(client.commands, [
        { command: 'power', enabled: true },
        { command: 'steam', enabled: false },
    ]);
    assert.equal(adapter.steamRestorePending, true);
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);
});

test('cappuccino mode switches on with steam and disarms the restore', async () => {
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    await adapter.onStateChange(`${adapter.namespace}.commands.modeEspresso`, { val: true, ack: false });
    client.commands.length = 0;

    await adapter.onStateChange(`${adapter.namespace}.commands.modeCappuccino`, { val: true, ack: false });

    assert.deepEqual(client.commands, [
        { command: 'power', enabled: true },
        { command: 'steam', enabled: true },
    ]);
    assert.equal(adapter.steamRestorePending, false, 'cappuccino cancels a pending restore');
});

test('concurrent mode changes keep the complete transaction order', async () => {
    let releaseCappuccinoSteam;
    const cappuccinoSteamGate = new Promise(resolve => {
        releaseCappuccinoSteam = resolve;
    });
    let cappuccinoSteamStarted = false;
    const client = modeClient({
        async setSteam(serial, enabled) {
            client.commands.push({ command: 'steam', enabled });
            if (enabled && !cappuccinoSteamStarted) {
                cappuccinoSteamStarted = true;
                await cappuccinoSteamGate;
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

    const cappuccinoMode = adapter.activateMode('cappuccino');
    const espressoMode = adapter.activateMode('espresso');
    await waitFor(() => cappuccinoSteamStarted, 'the first mode steam command');
    await new Promise(setImmediate);
    releaseCappuccinoSteam();
    await Promise.all([cappuccinoMode, espressoMode]);

    assert.deepEqual(client.commands, [
        { command: 'power', enabled: true },
        { command: 'steam', enabled: true },
        { command: 'power', enabled: true },
        { command: 'steam', enabled: false },
    ]);
    assert.equal(adapter.steamRestorePending, true, 'the later espresso mode owns the final marker');
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);
});

test('the steam boiler comes back on when the machine reaches standby', async () => {
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    await adapter.onStateChange(`${adapter.namespace}.commands.modeEspresso`, { val: true, ack: false });
    client.commands.length = 0;

    // Still running: nothing happens yet.
    await adapter.applyDashboard(validDashboard());
    assert.deepEqual(client.commands, []);
    assert.equal(adapter.steamRestorePending, true);

    await adapter.applyDashboard(standbyDashboard());

    assert.deepEqual(client.commands, [{ command: 'steam', enabled: true }]);
    // The cloud accepted the command; that is not evidence that the machine
    // carried it out, so the marker stays armed.
    assert.equal(adapter.steamRestorePending, true, 'acceptance alone must not clear the marker');
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);

    // The next dashboard reports steam as enabled - that is the evidence.
    await adapter.applyDashboard(standbyDashboard({ steamEnabled: true }));
    assert.equal(adapter.steamRestorePending, false);
    assert.equal(adapter.states.get('control.steamRestorePending').val, false);

    // A second standby must not switch steam again.
    await adapter.applyDashboard(validDashboard());
    await adapter.applyDashboard(standbyDashboard());
    assert.equal(client.commands.length, 1);
});

test('a fresh espresso marker ignores stale standby until power-on was observed', async () => {
    const client = modeClient({
        async getDashboard() {
            return standbyDashboard();
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    assert.equal(adapter.lastPowerState, false);
    client.commands.length = 0;

    await adapter.activateMode('espresso');
    client.commands.length = 0;
    assert.equal(adapter.steamRestoreWaitsForPowerOn, true);

    await adapter.applyDashboard(standbyDashboard());
    assert.deepEqual(client.commands, [], 'the stale standby result must not undo espresso mode');
    assert.equal(adapter.steamRestorePending, true);

    await adapter.applyDashboard(validDashboard());
    assert.equal(adapter.steamRestoreWaitsForPowerOn, false);
    await adapter.applyDashboard(standbyDashboard());

    assert.deepEqual(client.commands, [{ command: 'steam', enabled: true }]);
    assert.equal(adapter.steamRestorePending, true, 'accepted, not yet confirmed');
    await adapter.applyDashboard(standbyDashboard({ steamEnabled: true }));
    assert.equal(adapter.steamRestorePending, false);
});

test('a reconnect preserves the fresh espresso wait-for-power phase', async () => {
    const client = modeClient({
        async getDashboard() {
            return standbyDashboard();
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    assert.equal(adapter.persistedFlagsRestored, true);

    await adapter.activateMode('espresso');
    client.commands.length = 0;
    assert.equal(adapter.steamRestoreWaitsForPowerOn, true);

    await adapter.initializeConnection();

    assert.deepEqual(client.commands, [], 'a reconnect standby must not undo fresh espresso mode');
    assert.equal(adapter.steamRestorePending, true);
    assert.equal(adapter.steamRestoreWaitsForPowerOn, true);

    await adapter.applyDashboard(validDashboard());
    await adapter.applyDashboard(standbyDashboard());
    assert.deepEqual(client.commands, [{ command: 'steam', enabled: true }]);
    assert.equal(adapter.steamRestorePending, true, 'accepted, not yet confirmed');
    await adapter.applyDashboard(standbyDashboard({ steamEnabled: true }));
    assert.equal(adapter.steamRestorePending, false);
});

test('without a pending espresso session standby changes nothing', async () => {
    const client = modeClient();
    const adapter = configuredAdapter();
    await adapter.onReady();
    client.commands.length = 0;

    await adapter.applyDashboard(standbyDashboard());

    assert.deepEqual(client.commands, []);
});

test('the restore option can be switched off', async () => {
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: false });
    await adapter.onReady();

    await adapter.onStateChange(`${adapter.namespace}.commands.modeEspresso`, { val: true, ack: false });
    assert.equal(adapter.steamRestorePending, false);

    client.commands.length = 0;
    await adapter.applyDashboard(standbyDashboard());
    assert.deepEqual(client.commands, [], 'steam stays off across standby');
});

test('a pending restore survives an adapter restart', async () => {
    modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    await adapter.onStateChange(`${adapter.namespace}.commands.modeEspresso`, { val: true, ack: false });
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);

    // A fresh adapter reads the persisted flag back.
    const restarted = configuredAdapter({ espressoRestoreSteam: true });
    restarted.states.set('control.steamRestorePending', { val: true, ack: true });
    await restarted.restorePersistedFlags();
    assert.equal(restarted.steamRestorePending, true);
});

test('a restart with a pending restore acts on an initial standby observation', async () => {
    const client = modeClient({
        async getDashboard() {
            return standbyDashboard();
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    adapter.states.set('control.steamRestorePending', { val: true, ack: true });

    await adapter.onReady();

    assert.deepEqual(client.commands, [{ command: 'steam', enabled: true }]);
    assert.equal(adapter.steamRestorePending, true, 'the marker waits for a confirming dashboard');

    await adapter.applyDashboard(standbyDashboard({ steamEnabled: true }));
    assert.equal(adapter.steamRestorePending, false);
    assert.equal(adapter.states.get('control.steamRestorePending').val, false);
});

test('a restart with a pending restore waits while the machine is still on', async () => {
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    adapter.states.set('control.steamRestorePending', { val: true, ack: true });

    await adapter.onReady();

    assert.deepEqual(client.commands, []);
    assert.equal(adapter.steamRestorePending, true);
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);
});

test('a failed standby restore is retried by the next identical standby status', async () => {
    let restoreAttempts = 0;
    const client = modeClient({
        async setSteam(serial, enabled) {
            client.commands.push({ command: 'steam', enabled });
            if (enabled) {
                restoreAttempts += 1;
                if (restoreAttempts === 1) {
                    throw new Error('temporary steam outage');
                }
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;
    await adapter.setSteamRestorePending(true);

    await adapter.applyDashboard(standbyDashboard());
    assert.equal(restoreAttempts, 1);
    assert.equal(adapter.steamRestorePending, true, 'failure keeps the marker');
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);

    await adapter.applyDashboard(standbyDashboard());
    assert.equal(restoreAttempts, 2);
    assert.equal(adapter.steamRestorePending, true, 'still unconfirmed after the accepted retry');

    await adapter.applyDashboard(standbyDashboard({ steamEnabled: true }));
    assert.equal(adapter.steamRestorePending, false);
    assert.equal(adapter.states.get('control.steamRestorePending').val, false);

    await adapter.applyDashboard(standbyDashboard());
    assert.equal(restoreAttempts, 2, 'a confirmed restore prevents a duplicate command');
});

test('nearly simultaneous standby observations share one steam restore', async () => {
    let releaseRestore;
    const restoreGate = new Promise(resolve => {
        releaseRestore = resolve;
    });
    let restoreCalls = 0;
    modeClient({
        async setSteam(serial, enabled) {
            if (enabled) {
                restoreCalls += 1;
                await restoreGate;
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    await adapter.setSteamRestorePending(true);

    const first = adapter.applyDashboard(standbyDashboard());
    const second = adapter.applyDashboard(standbyDashboard());
    await waitFor(() => restoreCalls === 1, 'the shared steam restore to start');
    assert.equal(adapter.steamRestorePending, true, 'the marker stays set until the API call succeeds');

    releaseRestore();
    await Promise.all([first, second]);

    assert.equal(restoreCalls, 1);
    assert.equal(adapter.steamRestorePending, true, 'one accepted command, still unconfirmed');

    await adapter.applyDashboard(standbyDashboard({ steamEnabled: true }));
    assert.equal(adapter.steamRestorePending, false);
    assert.equal(adapter.states.get('control.steamRestorePending').val, false);
});

test('a stale standby restore cannot clear a marker armed by a concurrent espresso mode', async () => {
    // Both share the command queue now, and the restore decides inside its own
    // queue slot. By the time it gets there the espresso transaction has taken
    // over the steam state, so the stale restore does not fire at all - which
    // is stronger than the previous behaviour, where it fired and was only
    // prevented from clearing the newer marker.
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;
    await adapter.setSteamRestorePending(true);

    const staleRestore = adapter.restoreSteamAfterStandby();
    const espressoMode = adapter.activateMode('espresso');
    const [restored] = await Promise.all([staleRestore, espressoMode]);

    assert.equal(restored, false, 'the superseded restore reports that it did nothing');
    assert.deepEqual(
        client.commands,
        [
            { command: 'power', enabled: true },
            { command: 'steam', enabled: false },
        ],
        'no steam-on may undo the fresh espresso session',
    );
    assert.equal(adapter.steamRestorePending, true, 'the new espresso session still needs its restore');
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);
});

test('standby observed during espresso activation cannot overtake its steam-off command', async () => {
    let releaseSteamOff;
    const steamOffGate = new Promise(resolve => {
        releaseSteamOff = resolve;
    });
    let steamOffStarted = false;
    const client = modeClient({
        async setSteam(serial, enabled) {
            client.commands.push({ command: 'steam', enabled });
            if (!enabled && !steamOffStarted) {
                steamOffStarted = true;
                await steamOffGate;
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

    const espressoMode = adapter.activateMode('espresso');
    await waitFor(
        () => steamOffStarted && adapter.states.get('control.steamRestorePending')?.val === true,
        'the persisted marker and pending steam-off command',
    );
    const staleStandby = adapter.applyDashboard(standbyDashboard());

    releaseSteamOff();
    await Promise.all([espressoMode, staleStandby]);

    assert.deepEqual(client.commands, [
        { command: 'power', enabled: true },
        { command: 'steam', enabled: false },
    ]);
    assert.equal(adapter.steamRestorePending, true);
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);
});

test('the mode endpoints are reachable over the HTTP API', async () => {
    const client = modeClient();
    const token = 'z'.repeat(32);
    const adapter = configuredAdapter({ apiToken: token, espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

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
        { method: 'POST', headers: { authorization: `Bearer ${token}` }, url: '/api/mode/espresso' },
        response,
    );

    assert.deepEqual(JSON.parse(response.body), { ok: true, mode: 'espresso', power: true, steam: false });
    assert.deepEqual(client.commands, [
        { command: 'power', enabled: true },
        { command: 'steam', enabled: false },
    ]);
    assert.equal(adapter.steamRestorePending, true);
});

test('a new extraction triggers exactly one push message', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({
        notificationsEnabled: true,
        notificationService: 'telegram',
        notificationInstance: 'telegram.0',
        notificationRecipient: 'andre',
        notificationTemplate: 'Espresso: {seconds} s',
    });

    // First run only remembers the position, it must not announce old shots.
    await adapter.onReady();
    assert.deepEqual(adapter.sentMessages, [], 'no message for an extraction that already existed');
    assert.equal(adapter.states.get('notifications.lastNotified').val, STATS_TIME);

    // A newer extraction arrives.
    clientFactory().getLastCoffee = async () => ({
        lastCoffees: [
            { time: STATS_TIME + 600_000, extractionSeconds: 31.4, doseMode: 'Continuous', doseIndex: 'Continuous' },
        ],
    });
    await adapter.refreshStatistics({ reason: 'manual' });

    assert.equal(adapter.sentMessages.length, 1);
    assert.deepEqual(adapter.sentMessages[0], {
        instance: 'telegram.0',
        commandOrMessage: { text: 'Espresso: 31.4 s', user: 'andre' },
        message: undefined,
    });
    assert.equal(adapter.states.get('notifications.lastMessage').val, 'Espresso: 31.4 s');

    // The same extraction must not be announced twice.
    await adapter.refreshStatistics({ reason: 'manual' });
    assert.equal(adapter.sentMessages.length, 1);
});

test('disabled notifications send nothing', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({ notificationsEnabled: false });
    await adapter.onReady();

    clientFactory().getLastCoffee = async () => ({
        lastCoffees: [
            { time: STATS_TIME + 600_000, extractionSeconds: 31, doseMode: 'Continuous', doseIndex: 'Continuous' },
        ],
    });
    await adapter.refreshStatistics({ reason: 'manual' });

    assert.deepEqual(adapter.sentMessages, []);
});

test('a messenger failure is reported but breaks nothing else', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({
        notificationsEnabled: true,
        notificationInstance: 'telegram.0',
    });
    await adapter.onReady();
    adapter.sendToShouldFail = true;

    clientFactory().getLastCoffee = async () => ({
        lastCoffees: [
            { time: STATS_TIME + 600_000, extractionSeconds: 31, doseMode: 'Continuous', doseIndex: 'Continuous' },
        ],
    });
    await adapter.refreshStatistics({ reason: 'manual' });

    assert.match(adapter.states.get('notifications.lastError').val, /messenger offline/);
    assert.equal(adapter.states.get('statistics.available').val, true, 'statistics still succeeded');
    assert.equal(adapter.states.get('info.connection').val, true, 'the cloud connection is untouched');
    assert.equal(adapter.states.get('statistics.recent.count').val, 1, 'the extraction was still stored');
});

test('the test button sends a message without touching the real notification state', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({
        notificationsEnabled: true,
        notificationInstance: 'telegram.0',
        notificationTemplate: 'Espresso: {seconds} s',
    });
    await adapter.onReady();
    const notifiedBefore = adapter.states.get('notifications.lastNotified').val;

    await adapter.onStateChange(`${adapter.namespace}.commands.testNotification`, { val: true, ack: false });

    assert.equal(adapter.sentMessages.length, 1);
    assert.equal(adapter.sentMessages[0].instance, 'telegram.0');
    assert.match(adapter.sentMessages[0].commandOrMessage.text, /^\[Test\] Espresso: 38 s$/);

    // The button must not shift the real position, otherwise the next genuine
    // extraction would be swallowed.
    assert.equal(adapter.states.get('notifications.lastNotified').val, notifiedBefore);
    const write = adapter.stateWrites.filter(entry => entry.id === 'commands.testNotification').pop();
    assert.deepEqual(write, { id: 'commands.testNotification', val: false, ack: true });
});

test('the test button works before the first real extraction', async () => {
    statisticsClient({
        async getLastCoffee() {
            return { lastCoffees: [] };
        },
    });
    const adapter = statisticsAdapter({
        notificationsEnabled: true,
        notificationInstance: 'telegram.0',
        notificationTemplate: '{seconds} s',
    });
    await adapter.onReady();

    await adapter.onStateChange(`${adapter.namespace}.commands.testNotification`, { val: true, ack: false });

    assert.equal(adapter.sentMessages.length, 1);
    assert.match(adapter.sentMessages[0].commandOrMessage.text, /^\[Test, Beispielwerte\] 25\.4 s$/);
});

test('the test button explains itself when notifications are switched off', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({ notificationsEnabled: false });
    await adapter.onReady();

    await adapter.onStateChange(`${adapter.namespace}.commands.testNotification`, { val: true, ack: false });

    assert.deepEqual(adapter.sentMessages, []);
    assert.match(adapter.states.get('notifications.lastError').val, /nicht aktiviert/);
    assert.ok(adapter.logMessages.warn.some(message => /notifications are disabled/.test(message)));
});

test('a failing test message is reported without breaking anything', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({ notificationsEnabled: true, notificationInstance: 'telegram.0' });
    await adapter.onReady();
    adapter.sendToShouldFail = true;

    await adapter.onStateChange(`${adapter.namespace}.commands.testNotification`, { val: true, ack: false });

    assert.match(adapter.states.get('notifications.lastError').val, /messenger offline/);
    assert.equal(adapter.states.get('info.connection').val, true);
});

test('the Admin test button reports success back to the configuration dialog', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({
        notificationsEnabled: true,
        notificationInstance: 'telegram.0',
        notificationTemplate: '{seconds} s',
    });
    await adapter.onReady();

    await adapter.onMessage({
        command: 'testNotification',
        from: 'system.adapter.admin.0',
        callback: { id: 1 },
        message: {},
    });
    const answer = adapter.replies.pop();

    assert.equal(adapter.sentMessages.length, 1);
    assert.match(adapter.sentMessages[0].commandOrMessage.text, /^\[Test\]/);
    assert.deepEqual(answer.message, { result: 'Testnachricht wurde gesendet.' });
    assert.equal(answer.instance, 'system.adapter.admin.0');
});

test('the Admin test button explains a missing target instance', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({ notificationsEnabled: true, notificationInstance: '   ' });
    await adapter.onReady();

    await adapter.onMessage({ command: 'testNotification', from: 'system.adapter.admin.0', callback: { id: 2 } });

    assert.deepEqual(adapter.sentMessages, []);
    assert.match(adapter.replies.pop().message.error, /Ziel-Instanz/);
});

test('the Admin test button reports a messenger failure with its reason', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({ notificationsEnabled: true, notificationInstance: 'telegram.0' });
    await adapter.onReady();
    adapter.sendToShouldFail = true;

    await adapter.onMessage({ command: 'testNotification', from: 'system.adapter.admin.0', callback: { id: 3 } });

    assert.match(adapter.replies.pop().message.error, /messenger offline/);
});

test('unrelated messages are ignored without a reply', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({ notificationsEnabled: true });
    await adapter.onReady();

    await adapter.onMessage({ command: 'somethingElse', from: 'system.adapter.admin.0', callback: { id: 4 } });
    await adapter.onMessage(null);

    assert.deepEqual(adapter.replies, []);
    assert.deepEqual(adapter.sentMessages, []);
});

test('no connection state is written before the objects exist', async () => {
    // js-controller warns about a state without an object. That happens while
    // an instance is being deleted and when object creation itself failed.
    clientFactory = () => ({});
    const adapter = configuredAdapter();
    assert.equal(adapter.objectsReady, false);

    await adapter.handleError(new Error('boom'), 'Initialisierung fehlgeschlagen');
    await new Promise(resolve => adapter.onUnload(resolve));

    assert.equal(adapter.states.has('info.connection'), false, 'nothing was written');
    assert.equal(adapter.states.has('info.lastError'), false, 'the error object is not known to exist yet');
    assert.ok(
        adapter.logMessages.error.some(message => /boom/.test(message)),
        'the error is still logged',
    );
});

test('once the objects exist the connection state is written again', async () => {
    clientFactory = () => ({});
    const adapter = configuredAdapter();
    await adapter.ensureObjects();
    assert.equal(adapter.objectsReady, true);

    await adapter.handleError(new Error('boom'), 'Initialisierung fehlgeschlagen');

    assert.equal(adapter.states.get('info.connection').val, false);
});

test('onUnload aborts pending cloud requests', async () => {
    let aborted = 0;
    const client = {
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
        abortPendingRequests() {
            aborted += 1;
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter();
    await adapter.onReady();

    await new Promise(resolve => adapter.onUnload(resolve));

    assert.equal(aborted, 1, 'a pending request must not keep the process alive');
});

test('an older client without the abort method does not break the shutdown', async () => {
    clientFactory = () => ({
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
    });
    const adapter = configuredAdapter();
    await adapter.onReady();

    await new Promise(resolve => adapter.onUnload(resolve));
    assert.equal(adapter.stopping, true);
});

test('the obsolete trend objects are removed from an existing installation', async () => {
    clientFactory = () => ({});
    const adapter = configuredAdapter();
    // Simulate an installation that still carries the 0.4.x trend objects.
    for (const id of [
        'statistics.trend',
        'statistics.trend.days',
        'statistics.trend.timezone',
        'statistics.trend.json',
        'statistics.trendAvailable',
    ]) {
        adapter.objects.set(id, { type: 'state', common: {}, native: {} });
    }

    await adapter.onReady();

    for (const id of [
        'statistics.trend',
        'statistics.trend.days',
        'statistics.trend.timezone',
        'statistics.trend.json',
        'statistics.trendAvailable',
    ]) {
        assert.equal(adapter.objects.has(id), false, `${id} should be gone`);
    }
    assert.ok(adapter.logMessages.info.some(message => /Removed obsolete object/.test(message)));
});

test('a fresh installation has nothing obsolete to remove', async () => {
    clientFactory = () => ({});
    const adapter = configuredAdapter();

    await adapter.onReady();

    assert.equal(adapter.deletedObjects.length, 0);
});

// ---------------------------------------------------------------------------
// Audit 0.6.0: local HTTP API and error sanitising
// ---------------------------------------------------------------------------

const API_TOKEN = 'q'.repeat(32);

function httpResponse() {
    return {
        headers: {},
        setHeader(name, value) {
            this.headers[name] = value;
        },
        end(body) {
            this.body = body;
        },
    };
}

async function httpAdapter(overrides = {}) {
    const commands = [];
    const client = {
        commands,
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
        async setPower(serial, enabled) {
            commands.push({ command: 'power', enabled });
        },
        async setSteam(serial, enabled) {
            commands.push({ command: 'steam', enabled });
        },
        ...overrides,
    };
    clientFactory = () => client;
    const adapter = configuredAdapter({ apiToken: API_TOKEN });
    await adapter.onReady();
    commands.length = 0;
    return { adapter, client };
}

function authorized(method, url, extraHeaders = {}) {
    return { method, url, headers: { authorization: `Bearer ${API_TOKEN}`, ...extraHeaders } };
}

test('switching endpoints reject GET and HEAD without acting', async () => {
    const { adapter, client } = await httpAdapter();

    for (const method of ['GET', 'HEAD']) {
        const response = httpResponse();
        await adapter.handleHttpRequest(authorized(method, '/api/power/on'), response);

        assert.equal(response.statusCode, 405, `${method} must not be accepted`);
        assert.equal(response.headers.Allow, 'POST');
        assert.deepEqual(JSON.parse(response.body), { ok: false, error: 'method_not_allowed' });
    }
    assert.deepEqual(client.commands, [], 'no command may be sent');
});

test('switching endpoints work with POST', async () => {
    const { adapter, client } = await httpAdapter();
    const response = httpResponse();

    await adapter.handleHttpRequest(authorized('POST', '/api/power/on'), response);

    assert.equal(response.statusCode ?? 200, 200);
    assert.deepEqual(client.commands, [{ command: 'power', enabled: true }]);
});

test('the status endpoint accepts GET and rejects POST', async () => {
    const { adapter } = await httpAdapter();

    const read = httpResponse();
    await adapter.handleHttpRequest(authorized('GET', '/api/status'), read);
    assert.equal(read.statusCode ?? 200, 200);
    assert.equal(JSON.parse(read.body).ok, true);

    const write = httpResponse();
    await adapter.handleHttpRequest(authorized('POST', '/api/status'), write);
    assert.equal(write.statusCode, 405);
    assert.equal(write.headers.Allow, 'GET');
});

test('a token in the query string is no longer accepted', async () => {
    const { adapter, client } = await httpAdapter();
    const response = httpResponse();

    await adapter.handleHttpRequest({ method: 'POST', url: `/api/power/on?token=${API_TOKEN}`, headers: {} }, response);

    assert.equal(response.statusCode, 401);
    assert.deepEqual(client.commands, [], 'a URL token must never switch the machine');
});

test('the token is accepted from Authorization and X-API-Token', async () => {
    const { adapter, client } = await httpAdapter();

    const bearer = httpResponse();
    await adapter.handleHttpRequest(authorized('POST', '/api/steam/on'), bearer);
    assert.equal(bearer.statusCode ?? 200, 200);

    const header = httpResponse();
    await adapter.handleHttpRequest(
        { method: 'POST', url: '/api/steam/off', headers: { 'x-api-token': API_TOKEN } },
        header,
    );
    assert.equal(header.statusCode ?? 200, 200);
    assert.deepEqual(client.commands, [
        { command: 'steam', enabled: true },
        { command: 'steam', enabled: false },
    ]);
});

test('a wrong token gives 401 and an unknown path gives 404', async () => {
    const { adapter, client } = await httpAdapter();

    const wrong = httpResponse();
    await adapter.handleHttpRequest(
        { method: 'POST', url: '/api/power/on', headers: { authorization: `Bearer ${'x'.repeat(32)}` } },
        wrong,
    );
    assert.equal(wrong.statusCode, 401);

    const unknown = httpResponse();
    await adapter.handleHttpRequest(authorized('POST', '/api/gibtsnicht'), unknown);
    assert.equal(unknown.statusCode, 404);
    assert.deepEqual(client.commands, []);
});

test('an internal failure is not echoed verbatim to the HTTP client', async () => {
    const { adapter } = await httpAdapter({
        async setPower() {
            const error = new Error('interner Pfad /opt/iobroker/secret MR123456 kaputt');
            error.responseBody = { accessToken: 'must-not-leak', refreshToken: 'must-not-leak' };
            throw error;
        },
    });
    const response = httpResponse();

    await adapter.handleHttpRequest(authorized('POST', '/api/power/on'), response);

    const body = response.body;
    assert.doesNotMatch(body, /must-not-leak/);
    assert.doesNotMatch(body, /opt\/iobroker/);
    assert.doesNotMatch(body, /MR123456/);
    assert.equal(JSON.parse(body).ok, false);
});

test('a cloud response body never reaches the log or info.lastError', async () => {
    clientFactory = () => ({});
    const adapter = configuredAdapter();
    await adapter.ensureObjects();

    const error = new MockLaMarzoccoError('La Marzocco API returned HTTP 500', 500, {
        accessToken: 'secret-access',
        refreshToken: 'secret-refresh',
        bleAuthToken: 'secret-ble',
        password: 'secret-password',
        apiKey: 'secret-api',
        sessionSecret: 'secret-session',
        privateKey: 'secret-private',
        error: 'internal_server_error',
    });
    await adapter.handleError(error, 'Statusabfrage fehlgeschlagen');

    const written = adapter.states.get('info.lastError').val;
    const logged = adapter.logMessages.error.join('\n');
    for (const secret of [
        'secret-access',
        'secret-refresh',
        'secret-ble',
        'secret-password',
        'secret-api',
        'secret-session',
        'secret-private',
    ]) {
        assert.doesNotMatch(written, new RegExp(secret), `${secret} must not reach info.lastError`);
        assert.doesNotMatch(logged, new RegExp(secret), `${secret} must not be logged`);
    }
    // The safe diagnostic parts may stay.
    assert.match(written, /HTTP 500/);
    assert.ok(written.length <= 300, 'the message stays bounded');
});

test('a failed steam restore keeps the pending flag for a later retry', async () => {
    let steamAttempts = 0;
    const client = {
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            return validDashboard();
        },
        async setPower() {},
        async setSteam(serial, enabled) {
            steamAttempts += 1;
            if (enabled && steamAttempts > 1) {
                throw new Error('cloud rejected the steam command');
            }
        },
    };
    clientFactory = () => client;
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    await adapter.onStateChange(`${adapter.namespace}.commands.modeEspresso`, { val: true, ack: false });
    assert.equal(adapter.steamRestorePending, true);

    // Standby arrives, but the restore command fails.
    await adapter.applyDashboard(
        validDashboard({
            widgets: [
                { code: 'CMMachineStatus', output: { mode: 'StandBy', status: 'StandBy' } },
                { code: 'CMCoffeeBoiler', output: { enabled: true, status: 'StandBy', targetTemperature: 93 } },
                { code: 'CMSteamBoilerLevel', output: { enabled: false, status: 'StandBy', targetLevel: 'Level2' } },
            ],
        }),
    );

    assert.equal(adapter.steamRestorePending, true, 'a failed restore must not lose the flag');
    assert.equal(adapter.states.get('control.steamRestorePending').val, true);
});

test('every new extraction is announced, not only the newest one', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({
        notificationsEnabled: true,
        notificationInstance: 'telegram.0',
        notificationTemplate: '{seconds} s',
    });
    await adapter.onReady();
    adapter.sentMessages.length = 0;

    // Two shots happened between two statistics runs, delivered newest first.
    clientFactory().getLastCoffee = async () => ({
        lastCoffees: [
            { time: STATS_TIME + 600_000, extractionSeconds: 31, doseMode: 'Continuous', doseIndex: 'Continuous' },
            { time: STATS_TIME + 300_000, extractionSeconds: 31, doseMode: 'Continuous', doseIndex: 'Continuous' },
        ],
    });
    await adapter.refreshStatistics({ reason: 'manual' });

    assert.equal(adapter.sentMessages.length, 2, 'both new extractions must be announced');
    // Identical durations must not deduplicate: only the timestamp decides.
    assert.equal(adapter.states.get('notifications.lastNotified').val, STATS_TIME + 600_000);
});

test('a failure in the middle keeps the unsent extractions for a later run', async () => {
    statisticsClient();
    const adapter = statisticsAdapter({
        notificationsEnabled: true,
        notificationInstance: 'telegram.0',
        notificationTemplate: '{seconds} s',
    });
    await adapter.onReady();
    adapter.sentMessages.length = 0;

    clientFactory().getLastCoffee = async () => ({
        lastCoffees: [
            { time: STATS_TIME + 900_000, extractionSeconds: 33, doseMode: 'Continuous', doseIndex: 'Continuous' },
            { time: STATS_TIME + 600_000, extractionSeconds: 32, doseMode: 'Continuous', doseIndex: 'Continuous' },
            { time: STATS_TIME + 300_000, extractionSeconds: 31, doseMode: 'Continuous', doseIndex: 'Continuous' },
        ],
    });

    let sent = 0;
    const original = adapter.sendToAsync.bind(adapter);
    adapter.sendToAsync = async (...args) => {
        sent += 1;
        if (sent === 2) {
            throw new Error('messenger offline');
        }
        return original(...args);
    };
    await adapter.refreshStatistics({ reason: 'manual' });

    // The oldest went out, the second failed: progress must stop there.
    assert.equal(
        adapter.states.get('notifications.lastNotified').val,
        STATS_TIME + 300_000,
        'the failed extraction must not be marked as announced',
    );
    assert.equal(
        adapter.states.get('statistics.available').val,
        true,
        'a messenger failure must not fail the statistics run',
    );
});

test('two coffee machines without a configured serial stop with a clear message', async () => {
    clientFactory = () => ({
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [
                { serialNumber: 'MR111111', name: 'Küche', modelCode: 'MICRA', type: 'CoffeeMachine' },
                { serialNumber: 'MR222222', name: 'Büro', modelCode: 'MICRA', type: 'CoffeeMachine' },
            ];
        },
        async getDashboard() {
            return validDashboard();
        },
    });
    const adapter = configuredAdapter();

    await adapter.onReady();

    assert.equal(adapter.serialNumber, null, 'no machine may be picked arbitrarily');
    assert.match(adapter.states.get('info.lastError').val, /Seriennummer/);
    // The full serials must not be dumped into the log.
    const log = adapter.logMessages.info.concat(adapter.logMessages.error, adapter.logMessages.warn).join('\n');
    assert.doesNotMatch(log, /MR111111/);
    assert.doesNotMatch(log, /MR222222/);
});

test('two machines with a configured serial select deterministically', async () => {
    clientFactory = () => ({
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [
                { serialNumber: 'MR111111', type: 'CoffeeMachine' },
                { serialNumber: 'MR222222', type: 'CoffeeMachine' },
            ];
        },
        async getDashboard() {
            return validDashboard();
        },
    });
    const adapter = configuredAdapter({ serialNumber: 'MR222222' });

    await adapter.onReady();

    assert.equal(adapter.serialNumber, 'MR222222');
});

test('a single coffee machine next to a grinder is still selected automatically', async () => {
    clientFactory = () => ({
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [
                { serialNumber: 'GR999999', type: 'Grinder' },
                { serialNumber: 'MR333333', type: 'CoffeeMachine' },
            ];
        },
        async getDashboard() {
            return validDashboard();
        },
    });
    const adapter = configuredAdapter();

    await adapter.onReady();

    assert.equal(adapter.serialNumber, 'MR333333');
});

test('no cloud answer is persisted as a diagnostic state any more', async () => {
    clientFactory = () => ({
        async registerClientIfNeeded() {},
        async ensureAccessToken() {},
        async listThings() {
            return [{ serialNumber: 'MR123456', type: 'CoffeeMachine' }];
        },
        async getDashboard() {
            // A future cloud version may add secrets the old negative list
            // never knew about.
            return validDashboard({ apiKey: 'secret-api', sessionSecret: 'secret-session', privateKey: 'secret-key' });
        },
    });
    const adapter = configuredAdapter();
    adapter.objects.set('status.rawDashboard', { type: 'state', common: {}, native: {} });

    await adapter.onReady();

    assert.equal(adapter.objects.has('status.rawDashboard'), false, 'the obsolete object is removed');
    const persisted = [...adapter.states.entries()]
        .map(([id, entry]) => `${id}=${JSON.stringify(entry.val)}`)
        .join('\n');
    const logged = Object.values(adapter.logMessages).flat().join('\n');
    for (const secret of ['secret-api', 'secret-session', 'secret-key']) {
        assert.doesNotMatch(persisted, new RegExp(secret), `${secret} must not reach any state`);
        assert.doesNotMatch(logged, new RegExp(secret), `${secret} must not be logged`);
    }
});

test('a direct command issued during a mode transaction wins the final state', async () => {
    // A mode is a transaction over power, marker and steam. A direct command
    // that arrives while the transaction waits for its power step must run
    // after it, not between its steps, or the older mode overwrites the newer
    // user intent.
    let releasePower;
    const powerGate = new Promise(resolve => {
        releasePower = resolve;
    });
    let powerStarted = false;
    const client = modeClient({
        async setPower(serial, enabled) {
            client.commands.push({ command: 'power', enabled });
            if (!powerStarted) {
                powerStarted = true;
                await powerGate;
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

    const cappuccino = adapter.activateMode('cappuccino');
    await waitFor(() => powerStarted, 'the mode power command');
    const directSteamOff = adapter.executeControlCommand('steam', false);
    await new Promise(setImmediate);
    releasePower();
    await Promise.all([cappuccino, directSteamOff]);

    assert.deepEqual(
        client.commands,
        [
            { command: 'power', enabled: true },
            { command: 'steam', enabled: true },
            { command: 'steam', enabled: false },
        ],
        'the direct command has to run after the complete transaction',
    );
    assert.equal(adapter.pendingCommand.desired, false, 'the newer user wish is the pending one');
});

test('a direct command during an espresso transaction does not resurrect the mode steam state', async () => {
    let releasePower;
    const powerGate = new Promise(resolve => {
        releasePower = resolve;
    });
    let powerStarted = false;
    const client = modeClient({
        async setPower(serial, enabled) {
            client.commands.push({ command: 'power', enabled });
            if (!powerStarted) {
                powerStarted = true;
                await powerGate;
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

    const espresso = adapter.activateMode('espresso');
    await waitFor(() => powerStarted, 'the mode power command');
    const directSteamOn = adapter.executeControlCommand('steam', true);
    await new Promise(setImmediate);
    releasePower();
    await Promise.all([espresso, directSteamOn]);

    assert.deepEqual(client.commands, [
        { command: 'power', enabled: true },
        { command: 'steam', enabled: false },
        { command: 'steam', enabled: true },
    ]);
    assert.equal(adapter.pendingCommand.desired, true);
});

test('a failing transaction step does not block the shared queue', async () => {
    let failNextPower = true;
    const client = modeClient({
        async setPower(serial, enabled) {
            client.commands.push({ command: 'power', enabled });
            if (failNextPower) {
                failNextPower = false;
                throw new Error('cloud rejected the power command');
            }
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: true });
    await adapter.onReady();
    client.commands.length = 0;

    await assert.rejects(adapter.activateMode('cappuccino'), /cloud rejected the power command/);
    // The queue has to keep running for everything that follows.
    await adapter.executeControlCommand('steam', false);
    await adapter.activateMode('cappuccino');

    assert.deepEqual(client.commands, [
        { command: 'power', enabled: true },
        { command: 'steam', enabled: false },
        { command: 'power', enabled: true },
        { command: 'steam', enabled: true },
    ]);
});

test('a persisted restore marker is discarded when the option is disabled', async () => {
    // Armed while the option was on, then the option was switched off and the
    // adapter restarted into a standby machine. No steam command may follow.
    const client = modeClient({
        async getDashboard() {
            return standbyDashboard();
        },
    });
    const adapter = configuredAdapter({ espressoRestoreSteam: false });
    adapter.states.set('control.steamRestorePending', { val: true, ack: true });

    await adapter.onReady();

    assert.deepEqual(client.commands, [], 'a disabled option must not send a restore command');
    assert.equal(adapter.steamRestorePending, false);
    // Cleared, not merely ignored: an ignored marker would fire the moment the
    // option is switched back on, long after that espresso session ended.
    assert.equal(adapter.states.get('control.steamRestorePending').val, false);
});

test('a signal-cmb batch is paced without delaying a single message', async () => {
    // The gap uses the adapter timer, so the test can observe the requested
    // delay and fire it immediately instead of really waiting a second.
    const requestedDelays = [];
    const adapter = configuredAdapter({
        notificationsEnabled: true,
        notificationService: 'signal-cmb',
        notificationInstance: 'signal-cmb.0',
        notificationRecipient: '+490000000',
        notificationTemplate: '{seconds}',
    });
    adapter.setTimeout = (handler, delay) => {
        requestedDelays.push(delay);
        return setImmediate(handler);
    };
    adapter.clearTimeout = handle => clearTimeout(handle);
    adapter.sendToAsync = async () => ({ result: 'ok' });
    adapter.lastNotifiedExtraction = 1_000;

    const single = [{ time: 2_000, extractionSeconds: 30, timeIso: '', doseMode: '', doseIndex: '' }];
    await adapter.notifyAboutNewExtractions(single, {});
    assert.deepEqual(requestedDelays, [], 'one message must not wait');

    const batch = [
        { time: 5_000, extractionSeconds: 30, timeIso: '', doseMode: '', doseIndex: '' },
        { time: 4_000, extractionSeconds: 31, timeIso: '', doseMode: '', doseIndex: '' },
        { time: 3_000, extractionSeconds: 32, timeIso: '', doseMode: '', doseIndex: '' },
    ];
    await adapter.notifyAboutNewExtractions(batch, {});
    assert.equal(requestedDelays.length, 2, 'gaps sit between messages, not before the first');
    assert.ok(requestedDelays.every(delay => delay >= 1000));
    assert.equal(adapter.states.get('notifications.lastNotified').val, 5_000);
});

test('an unload during state subscription prevents a new cloud client', async () => {
    // subscribeStatesAsync yields, and onUnload can win that race. A client
    // created afterwards would outlive the shutdown that already ran.
    let created = 0;
    clientFactory = () => {
        created += 1;
        return {};
    };
    const adapter = configuredAdapter();
    adapter.subscribeStatesAsync = async () => {
        adapter.stopping = true;
    };

    const started = await adapter.initializeConnection();

    assert.equal(started, false);
    assert.equal(created, 0, 'no cloud client may be built after unload started');
    assert.equal(adapter.client, null);
});

test('an implausible future extraction cannot freeze the notification cursor', async () => {
    // One entry dated years ahead would otherwise park lastNotified in the
    // future and silence every real extraction after it.
    const sent = [];
    const adapter = configuredAdapter({
        notificationsEnabled: true,
        notificationService: 'telegram',
        notificationInstance: 'telegram.0',
        notificationTemplate: '{seconds}',
    });
    adapter.sendToAsync = async (instance, command, payload) => {
        sent.push(payload);
        return { result: 'ok' };
    };
    adapter.lastNotifiedExtraction = Date.now() - 60_000;

    const future = Date.now() + 365 * 24 * 60 * 60 * 1000;
    const real = Date.now() - 1_000;
    await adapter.notifyAboutNewExtractions(
        [
            { time: future, extractionSeconds: 30, timeIso: '', doseMode: '', doseIndex: '' },
            { time: real, extractionSeconds: 31, timeIso: '', doseMode: '', doseIndex: '' },
        ],
        {},
    );

    assert.equal(sent.length, 1, 'only the plausible extraction is announced');
    assert.equal(adapter.lastNotifiedExtraction, real, 'the cursor must not jump into the future');
    assert.ok(adapter.states.get('notifications.lastNotified').val <= Date.now());
});

test('a stored cursor in the future is discarded on restart', async () => {
    const adapter = configuredAdapter();
    const future = Date.now() + 365 * 24 * 60 * 60 * 1000;
    adapter.states.set('notifications.lastNotified', { val: future, ack: true });

    await adapter.restorePersistedFlags();

    assert.equal(adapter.lastNotifiedExtraction, null, 're-anchor instead of staying blocked');
    assert.equal(adapter.states.get('notifications.lastNotified').val, 0);
});

test('a restore retry waits one poll interval instead of chasing the verification poll', async () => {
    // Observed in the field: a sent command schedules a quick verification
    // poll, that poll still saw steam off, and the retry fired three seconds
    // after the first command.
    const client = modeClient();
    const adapter = configuredAdapter({ espressoRestoreSteam: true, pollInterval: 30 });
    await adapter.onReady();
    client.commands.length = 0;
    await adapter.setSteamRestorePending(true);

    await adapter.applyDashboard(standbyDashboard());
    assert.equal(client.commands.length, 1, 'the first standby sends the restore');

    // The verification poll arrives seconds later and still shows steam off.
    await adapter.applyDashboard(standbyDashboard());
    await adapter.applyDashboard(standbyDashboard());
    assert.equal(client.commands.length, 1, 'no burst while the machine catches up');
    assert.equal(adapter.steamRestorePending, true);

    // One poll interval later a genuine retry is due.
    adapter.lastSteamRestoreAttempt -= 31_000;
    await adapter.applyDashboard(standbyDashboard());
    assert.equal(client.commands.length, 2, 'the retry happens once the interval has passed');

    // The confirmation is never delayed by the brake.
    await adapter.applyDashboard(standbyDashboard({ steamEnabled: true }));
    assert.equal(adapter.steamRestorePending, false);
    assert.equal(client.commands.length, 2);
});

test('a command the machine never carries out is reported instead of counting as success', async () => {
    // The machine is off at its main switch: the cloud accepts the command and
    // the dashboard keeps reporting standby.
    const client = modeClient({
        async getDashboard() {
            return standbyDashboard();
        },
    });
    const adapter = configuredAdapter();
    await adapter.onReady();
    client.commands.length = 0;

    await adapter.executeControlCommand('power', true);
    assert.deepEqual(client.commands, [{ command: 'power', enabled: true }]);
    // Accepted is not executed.
    assert.match(adapter.states.get('commands.lastResult').val, /angenommen/);
    assert.equal(adapter.states.get('control.power').val, false, 'the state keeps the observed truth');

    // Within the window the command may still be on its way.
    await adapter.applyDashboard(standbyDashboard());
    assert.match(adapter.states.get('commands.lastResult').val, /angenommen/);
    assert.equal(adapter.states.get('info.lastError').val, '');

    // Once the window has passed, an unchanged machine is a failed command.
    adapter.pendingCommand.sentAt -= 120_000;
    await adapter.applyDashboard(standbyDashboard());
    assert.match(adapter.states.get('commands.lastResult').val, /nicht ausgeführt/);
    assert.match(adapter.states.get('info.lastError').val, /nicht ausgeführt/);
    assert.equal(adapter.pendingCommand, null);
});

test('a command the machine carries out is confirmed by the next dashboard', async () => {
    const client = modeClient();
    const adapter = configuredAdapter();
    await adapter.onReady();
    client.commands.length = 0;

    await adapter.executeControlCommand('power', true);
    assert.match(adapter.states.get('commands.lastResult').val, /angenommen/);

    // validDashboard reports BrewingMode, which is what was asked for.
    await adapter.applyDashboard(validDashboard());

    assert.match(adapter.states.get('commands.lastResult').val, /bestätigt/);
    assert.equal(adapter.pendingCommand, null);
    assert.equal(adapter.states.get('control.power').val, true);
});

test('an answer without the requested reading is no evidence either way', async () => {
    const adapter = configuredAdapter();
    await adapter.onReady();
    await adapter.executeControlCommand('steam', true);
    adapter.pendingCommand.sentAt -= 120_000;

    // Standby without boiler telemetry: steam is simply not reported.
    await adapter.applyDashboard({
        connected: true,
        widgets: [{ code: 'CMMachineStatus', output: { mode: 'StandBy', status: 'StandBy' } }],
    });

    assert.ok(adapter.pendingCommand, 'a missing reading must not count as a failure');
    assert.match(adapter.states.get('commands.lastResult').val, /angenommen/);
});

test('a successful poll does not clear an HTTP configuration error', async () => {
    // The poll fixed nothing about the HTTP endpoint, so its error has to stay
    // visible until the configuration is corrected.
    modeClient();
    const adapter = configuredAdapter({ httpEnabled: true, httpBind: 'not a host', httpPort: 32123 });
    await adapter.onReady();

    const httpError = adapter.states.get('info.lastError').val;
    assert.match(httpError, /HTTP/);

    await adapter.pollDashboard();

    assert.equal(adapter.states.get('info.lastError').val, httpError, 'the HTTP error survives a good poll');

    // A cloud error, in contrast, is cleared by the next successful poll.
    await adapter.setError('Statusabfrage fehlgeschlagen: irgendwas', 'cloud');
    await adapter.pollDashboard();
    assert.equal(adapter.states.get('info.lastError').val, '');
});

test('statistics availability flags are corrected when statistics are switched off', async () => {
    modeClient();
    const adapter = configuredAdapter({ statisticsEnabled: false });
    adapter.states.set('statistics.available', { val: true, ack: true });
    adapter.states.set('statistics.counterAvailable', { val: true, ack: true });
    adapter.states.set('statistics.recentAvailable', { val: true, ack: true });
    adapter.states.set('statistics.totalCoffee', { val: 443, ack: true });

    await adapter.onReady();

    assert.equal(adapter.states.get('statistics.available').val, false);
    assert.equal(adapter.states.get('statistics.counterAvailable').val, false);
    assert.equal(adapter.states.get('statistics.recentAvailable').val, false);
    // The history itself is not a promise of freshness and stays.
    assert.equal(adapter.states.get('statistics.totalCoffee').val, 443);
});
