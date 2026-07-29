'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const test = require('node:test');

const API_TOKEN = 'http-hardening-token-'.padEnd(32, 'q');

class MockAdapter extends EventEmitter {
    constructor(options = {}) {
        super();
        this.config = options.config || {};
        this.namespace = 'lamarzocco.0';
        this.states = new Map();
        this.stateWrites = [];
        this.timeouts = [];
        this.intervals = [];
        this.setStateHook = null;
        this.logMessages = { debug: [], error: [], info: [], warn: [] };
        this.log = {
            debug: (message) => this.logMessages.debug.push(message),
            error: (message) => this.logMessages.error.push(message),
            info: (message) => this.logMessages.info.push(message),
            warn: (message) => this.logMessages.warn.push(message),
        };
    }

    async setStateAsync(id, val, ack) {
        if (this.setStateHook) {
            await this.setStateHook(id, val, ack);
        }
        this.states.set(id, { val, ack });
        this.stateWrites.push({ id, val, ack });
    }

    async getStateAsync(id) {
        return this.states.get(id) || null;
    }

    setTimeout(handler, delay) {
        const handle = { cleared: false, delay, handler, type: 'timeout' };
        this.timeouts.push(handle);
        return handle;
    }

    clearTimeout(handle) {
        if (handle) {
            handle.cleared = true;
        }
    }

    setInterval(handler, delay) {
        const handle = { cleared: false, delay, handler, type: 'interval' };
        this.intervals.push(handle);
        return handle;
    }

    clearInterval(handle) {
        if (handle) {
            handle.cleared = true;
        }
    }
}

const originalLoad = Module._load;
let createAdapter;
try {
    Module._load = function loadWithHttpMocks(request, parent, isMain) {
        if (request === '@iobroker/adapter-core') {
            return {
                Adapter: MockAdapter,
                getAbsoluteInstanceDataDir() {
                    return '/tmp/lamarzocco-http-hardening';
                },
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    createAdapter = require('../main');
} finally {
    Module._load = originalLoad;
}

class FakeHttpServer extends EventEmitter {
    constructor(requestListener) {
        super();
        this.requestListener = requestListener;
        this.listening = false;
        this.listenCall = null;
        this.closeCalls = 0;
        this.closeAllConnectionsCalls = 0;
    }

    listen(port, bind, callback) {
        this.listenCall = { bind, port };
        this.listening = true;
        callback();
    }

    close(callback) {
        this.closeCalls += 1;
        this.listening = false;
        callback?.();
    }

    closeAllConnections() {
        this.closeAllConnectionsCalls += 1;
    }
}

async function withFakeHttpServers(run) {
    const originalCreateServer = http.createServer;
    const servers = [];
    http.createServer = (requestListener) => {
        const server = new FakeHttpServer(requestListener);
        servers.push(server);
        return server;
    };
    try {
        return await run(servers);
    } finally {
        http.createServer = originalCreateServer;
    }
}

function configuredAdapter(config = {}) {
    return createAdapter({
        config: {
            apiToken: API_TOKEN,
            httpBind: '127.0.0.1',
            httpPort: 32123,
            ...config,
        },
    });
}

function responseMock() {
    return {
        body: undefined,
        destroyCalls: 0,
        endCalls: 0,
        headers: {},
        headersSent: false,
        statusCode: 200,
        writableEnded: false,
        destroy() {
            this.destroyCalls += 1;
        },
        end(body) {
            this.body = body;
            this.endCalls += 1;
            this.headersSent = true;
            this.writableEnded = true;
        },
        setHeader(name, value) {
            this.headers[String(name).toLowerCase()] = value;
        },
    };
}

function requestMock(method, url, headers = {}) {
    return {
        headers,
        method,
        resumeCalls: 0,
        url,
        resume() {
            this.resumeCalls += 1;
        },
    };
}

function authorizedRequest(method, url, headers = {}) {
    return requestMock(method, url, {
        authorization: `Bearer ${API_TOKEN}`,
        ...headers,
    });
}

function readyHttpAdapter(config = {}) {
    const adapter = configuredAdapter(config);
    adapter.client = {};
    adapter.serialNumber = 'MR-HTTP-TEST';
    return adapter;
}

test('local HTTP API hardening contracts', async (t) => {
    await t.test('httpEnabled uses the complete fail-closed boolean matrix', async () => {
        const cases = [
            { expected: true, label: 'true', value: true },
            { expected: false, label: 'false', value: false },
            { expected: true, label: '"true"', value: 'true' },
            { expected: false, label: '"false"', value: 'false' },
            { expected: true, label: '1', value: 1 },
            { expected: false, label: '0', value: 0 },
            { expected: true, label: '"1"', value: '1' },
            { expected: false, label: '"0"', value: '0' },
            { expected: false, label: 'undefined', value: undefined },
            { expected: false, label: 'null', value: null },
            { expected: false, label: 'empty string', value: '' },
            { expected: false, label: 'invalid string', value: 'definitely-not-a-boolean' },
        ];

        await withFakeHttpServers(async (servers) => {
            for (const entry of cases) {
                const countBefore = servers.length;
                const adapter = configuredAdapter({ httpEnabled: entry.value });

                await adapter.startHttpApi();

                assert.equal(
                    servers.length - countBefore,
                    entry.expected ? 1 : 0,
                    `${entry.label} produced the wrong server state`,
                );
                if (entry.expected) {
                    assert.equal(adapter.httpServer, servers.at(-1), `${entry.label} did not retain the server`);
                } else {
                    assert.equal(adapter.httpServer, null, `${entry.label} must stay disabled`);
                    assert.equal(adapter.states.get('info.httpApiUrl').val, '');
                }
            }
        });
    });

    await t.test('published URLs are valid for IPv4, hosts, wildcards and every IPv6 spelling', async () => {
        const originalNetworkInterfaces = os.networkInterfaces;
        os.networkInterfaces = () => ({
            ethernet: [{ address: '192.168.50.20', family: 'IPv4', internal: false }],
        });
        const cases = [
            { bind: '127.0.0.1', listenBind: '127.0.0.1', url: 'http://127.0.0.1:32123/api' },
            { bind: 'localhost', listenBind: 'localhost', url: 'http://localhost:32123/api' },
            { bind: '192.168.1.10', listenBind: '192.168.1.10', url: 'http://192.168.1.10:32123/api' },
            { bind: 'iobroker.local', listenBind: 'iobroker.local', url: 'http://iobroker.local:32123/api' },
            { bind: '0.0.0.0', listenBind: '0.0.0.0', url: 'http://192.168.50.20:32123/api' },
            { bind: '::', listenBind: '::', url: 'http://192.168.50.20:32123/api' },
            { bind: '::1', listenBind: '::1', url: 'http://[::1]:32123/api' },
            {
                bind: '2001:db8:85a3::8a2e:370:7334',
                listenBind: '2001:db8:85a3::8a2e:370:7334',
                url: 'http://[2001:db8:85a3::8a2e:370:7334]:32123/api',
            },
            { bind: '[::1]', listenBind: '::1', url: 'http://[::1]:32123/api' },
            {
                bind: '::ffff:192.0.2.128',
                listenBind: '::ffff:192.0.2.128',
                url: 'http://[::ffff:192.0.2.128]:32123/api',
            },
        ];

        try {
            await withFakeHttpServers(async (servers) => {
                for (const entry of cases) {
                    const adapter = configuredAdapter({ httpBind: entry.bind, httpEnabled: true });
                    await adapter.startHttpApi();

                    const server = servers.at(-1);
                    const published = adapter.states.get('info.httpApiUrl').val;
                    assert.deepEqual(server.listenCall, { bind: entry.listenBind, port: 32123 }, entry.bind);
                    assert.equal(published, entry.url, entry.bind);
                    assert.doesNotThrow(() => new URL(published), entry.bind);
                    assert.equal(new URL(published).port, '32123', entry.bind);
                }
            });
        } finally {
            os.networkInterfaces = originalNetworkInterfaces;
        }
    });

    await t.test('HTTP ports accept only defaults or integer values in the configured range', async () => {
        const valid = [
            { expected: 1024, value: 1024 },
            { expected: 65535, value: 65535 },
            { expected: 32123, value: '32123' },
            { expected: 32123, value: undefined },
            { expected: 32123, value: null },
            { expected: 32123, value: '' },
        ];
        const invalid = [0, 1023, 65536, -1, 5000.5, '5000.5', 'not-a-port', Infinity, NaN, true, false];

        await withFakeHttpServers(async (servers) => {
            for (const entry of valid) {
                const adapter = configuredAdapter({ httpEnabled: true, httpPort: entry.value });
                await adapter.startHttpApi();
                assert.equal(servers.at(-1).listenCall.port, entry.expected, String(entry.value));
            }
            for (const value of invalid) {
                const countBefore = servers.length;
                const adapter = configuredAdapter({ httpEnabled: true, httpPort: value });
                await assert.rejects(
                    adapter.startHttpApi(),
                    /HTTP-Port muss eine ganze Zahl zwischen 1024 und 65535/,
                    String(value),
                );
                assert.equal(servers.length, countBefore, `${String(value)} must fail before creating a server`);
                assert.equal(adapter.states.get('info.httpApiUrl').val, '');
            }
        });
    });

    await t.test('authentication accepts only strict Bearer or X-API-Token and rejects URL tokens', async () => {
        const adapter = readyHttpAdapter();
        let commands = 0;
        adapter.executeControlCommand = async () => {
            commands += 1;
        };

        const accepted = [
            authorizedRequest('POST', '/api/power/on'),
            requestMock('POST', '/api/power/on', { 'x-api-token': API_TOKEN }),
        ];
        for (const request of accepted) {
            const response = responseMock();
            await adapter.handleHttpRequest(request, response);
            assert.equal(response.statusCode, 200);
        }

        const rejected = [
            requestMock('POST', '/api/power/on', { authorization: API_TOKEN }),
            requestMock('POST', '/api/power/on', { authorization: `Basic ${API_TOKEN}` }),
            requestMock('POST', '/api/power/on', { authorization: `Bearer  ${API_TOKEN}` }),
            requestMock('POST', '/api/power/on', { authorization: `Bearer ${'x'.repeat(32)}` }),
            authorizedRequest('POST', `/api/power/on?token=${API_TOKEN}`),
            requestMock('POST', `/api/power/on?token=${API_TOKEN}`, { 'x-api-token': API_TOKEN }),
        ];
        for (const request of rejected) {
            const response = responseMock();
            await adapter.handleHttpRequest(request, response);
            assert.equal(response.statusCode, 401);
            assert.deepEqual(JSON.parse(response.body), { ok: false, error: 'unauthorized' });
        }
        assert.equal(commands, 2, 'only the two header-authenticated requests may execute');

        const bodyRequest = requestMock('POST', '/api/power/on', {
            authorization: `Bearer ${'x'.repeat(32)}`,
            'content-length': '1000000',
        });
        const bodyResponse = responseMock();
        await adapter.handleHttpRequest(bodyRequest, bodyResponse);
        assert.equal(bodyResponse.statusCode, 401, 'authentication still takes precedence');
        assert.equal(bodyRequest.resumeCalls, 1);
        assert.equal(bodyResponse.headers.connection, 'close');
    });

    await t.test('request bodies and transfer encoding return 413 without executing a command', async () => {
        const adapter = readyHttpAdapter();
        let commands = 0;
        adapter.executeControlCommand = async () => {
            commands += 1;
        };
        const bodies = [
            { 'content-length': '1', 'content-type': 'application/json' },
            { 'content-length': '100000000' },
            { 'content-length': 'not-a-number' },
            { 'transfer-encoding': 'chunked' },
        ];

        for (const headers of bodies) {
            const request = authorizedRequest('POST', '/api/power/on', headers);
            const response = responseMock();
            await adapter.handleHttpRequest(request, response);

            assert.equal(response.statusCode, 413);
            assert.deepEqual(JSON.parse(response.body), { ok: false, error: 'request_body_not_allowed' });
            assert.equal(response.headers.connection, 'close');
            assert.equal(request.resumeCalls, 1);
        }
        assert.equal(commands, 0);

        const emptyRequest = authorizedRequest('POST', '/api/power/on', { 'content-length': '0' });
        const emptyResponse = responseMock();
        await adapter.handleHttpRequest(emptyRequest, emptyResponse);
        assert.equal(emptyResponse.statusCode, 200);
        assert.equal(commands, 1);
    });

    await t.test('the Host header does not influence routing or create an internal error', async () => {
        const adapter = readyHttpAdapter();
        adapter.states.set('control.power', { ack: true, val: false });
        adapter.states.set('control.steam', { ack: true, val: true });
        adapter.states.set('status.ready', { ack: true, val: true });
        adapter.states.set('status.heating', { ack: true, val: false });
        const response = responseMock();

        await adapter.handleHttpRequest(
            authorizedRequest('GET', '/api/status', { host: 'bad:host:123' }),
            response,
        );

        assert.equal(response.statusCode, 200);
        assert.equal(JSON.parse(response.body).ok, true);
        assert.deepEqual(adapter.logMessages.error, []);
    });

    await t.test('the ninth concurrent control request is rejected with 429', async () => {
        const adapter = readyHttpAdapter();
        let releaseCommands;
        const commandGate = new Promise((resolve) => {
            releaseCommands = resolve;
        });
        let commands = 0;
        adapter.executeControlCommand = async () => {
            commands += 1;
            await commandGate;
        };

        const activeResponses = Array.from({ length: 8 }, () => responseMock());
        const activeRequests = activeResponses.map((response) => adapter.handleHttpRequest(
            authorizedRequest('POST', '/api/power/on'),
            response,
        ));
        assert.equal(adapter.httpPendingCommands, 8);
        assert.equal(commands, 8);

        const overflow = responseMock();
        await adapter.handleHttpRequest(authorizedRequest('POST', '/api/power/on'), overflow);
        assert.equal(overflow.statusCode, 429);
        assert.deepEqual(JSON.parse(overflow.body), { ok: false, error: 'too_many_requests' });
        assert.equal(commands, 8);

        releaseCommands();
        await Promise.all(activeRequests);
        assert.equal(adapter.httpPendingCommands, 0);
        assert.ok(activeResponses.every((response) => response.statusCode === 200));
    });

    await t.test('a failed URL state publication closes and forgets the listening server', async () => {
        await withFakeHttpServers(async (servers) => {
            const adapter = configuredAdapter({ httpEnabled: true });
            let urlWrites = 0;
            adapter.setStateHook = async (id) => {
                if (id === 'info.httpApiUrl') {
                    urlWrites += 1;
                    if (urlWrites === 2) {
                        throw new Error('objects database unavailable');
                    }
                }
            };

            await assert.rejects(adapter.startHttpApi(), /objects database unavailable/);

            const server = servers[0];
            assert.equal(server.closeCalls, 1);
            assert.equal(server.closeAllConnectionsCalls, 1);
            assert.equal(server.listening, false);
            assert.equal(adapter.httpServer, null);
            assert.equal(adapter.states.get('info.httpApiUrl').val, '');
        });
    });

    await t.test('a transient HTTP startup failure schedules one dedicated retry and recovers', async () => {
        await withFakeHttpServers(async (servers) => {
            const adapter = configuredAdapter({ httpEnabled: true });
            adapter.objectsReady = true;
            let publicationAttempts = 0;
            adapter.setStateHook = async (id, value) => {
                if (id === 'info.httpApiUrl' && value !== '') {
                    publicationAttempts += 1;
                    if (publicationAttempts === 1) {
                        throw new Error('objects database temporarily unavailable');
                    }
                }
            };

            assert.equal(await adapter.startHttpApiResilient(), false);
            assert.equal(servers.length, 1);
            assert.equal(servers[0].listening, false);
            assert.equal(adapter.httpServer, null);
            const retryTimers = adapter.timeouts.filter((handle) => handle.delay === 15_000);
            assert.equal(retryTimers.length, 1);
            assert.equal(adapter.reconnectTimer, null, 'the cloud reconnect timer stays independent');

            retryTimers[0].handler();
            for (let attempt = 0; attempt < 10 && !adapter.httpServer?.listening; attempt += 1) {
                await new Promise((resolve) => setImmediate(resolve));
            }

            assert.equal(servers.length, 2);
            assert.equal(servers[1].listening, true);
            assert.equal(adapter.httpServer, servers[1]);
            assert.equal(adapter.httpRetryTimer, null);
            assert.equal(publicationAttempts, 2);
            assert.equal(adapter.states.get('info.httpApiUrl').val, 'http://127.0.0.1:32123/api');
        });
    });

    await t.test('unload racing with URL publication cannot leave a stale endpoint', async () => {
        await withFakeHttpServers(async (servers) => {
            const adapter = configuredAdapter({ httpEnabled: true });
            adapter.objectsReady = true;
            let releasePublication;
            const publicationGate = new Promise((resolve) => {
                releasePublication = resolve;
            });
            let publicationStarted = false;
            adapter.setStateHook = async (id, value) => {
                if (id === 'info.httpApiUrl' && value !== '') {
                    publicationStarted = true;
                    await publicationGate;
                }
            };

            const startup = adapter.startHttpApi();
            for (let attempt = 0; attempt < 10 && !publicationStarted; attempt += 1) {
                await new Promise((resolve) => setImmediate(resolve));
            }
            assert.equal(publicationStarted, true);

            await new Promise((resolve) => adapter.onUnload(resolve));
            releasePublication();
            await assert.rejects(startup, /Adapter wird beendet/);

            assert.equal(adapter.httpServer, null);
            assert.equal(servers[0].listening, false);
            assert.equal(adapter.states.get('info.httpApiUrl').val, '');
        });
    });

    await t.test('an HTTP command error still returns a terminated 500 when error persistence fails', async () => {
        const adapter = readyHttpAdapter();
        adapter.objectsReady = true;
        adapter.client = {
            async setPower() {
                throw new Error('cloud command failed');
            },
        };
        adapter.setStateHook = async (id) => {
            if (id === 'info.lastError') {
                throw new Error('objects database unavailable');
            }
        };
        const response = responseMock();

        await assert.doesNotReject(() => adapter.handleHttpRequest(
            authorizedRequest('POST', '/api/power/on'),
            response,
        ));

        assert.equal(response.statusCode, 500);
        assert.equal(response.endCalls, 1);
        assert.equal(response.writableEnded, true);
        assert.deepEqual(JSON.parse(response.body), { ok: false, error: 'internal_error' });
        assert.ok(adapter.logMessages.warn.some((message) => /info\.lastError/.test(message)));
    });

    await t.test('disabled and invalid HTTP configurations clear a stale published URL', async () => {
        await withFakeHttpServers(async (servers) => {
            const disabled = configuredAdapter({ httpEnabled: false });
            disabled.states.set('info.httpApiUrl', { ack: true, val: 'http://192.168.1.2:32123/api' });
            await disabled.startHttpApi();
            assert.equal(disabled.states.get('info.httpApiUrl').val, '');

            const invalidToken = configuredAdapter({ apiToken: 'too-short', httpEnabled: true });
            invalidToken.states.set('info.httpApiUrl', { ack: true, val: 'http://192.168.1.2:32123/api' });
            await assert.rejects(invalidToken.startHttpApi(), /API-Token ist kürzer als 24 Zeichen/);
            assert.equal(invalidToken.states.get('info.httpApiUrl').val, '');
            assert.equal(servers.length, 0);
        });
    });

    await t.test('shutdown closes HTTP before a hanging state write and uses a native deadline', async () => {
        const adapter = configuredAdapter({ httpEnabled: true });
        adapter.objectsReady = true;
        adapter.setStateHook = async (id) => {
            if (id === 'info.connection') {
                await new Promise(() => {});
            }
        };
        const server = new FakeHttpServer(() => {});
        server.listening = true;
        adapter.httpServer = server;
        adapter.states.set('info.httpApiUrl', { ack: true, val: 'http://127.0.0.1:32123/api' });
        adapter.scheduleHttpRetry();
        const httpRetry = adapter.httpRetryTimer;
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
        globalThis.clearTimeout = (handle) => {
            handle.cleared = true;
        };

        try {
            adapter.onUnload(() => {
                callbacks += 1;
            });

            assert.equal(server.closeCalls, 1, 'server close must not wait for the state database');
            assert.equal(server.closeAllConnectionsCalls, 1);
            assert.equal(adapter.httpServer, null);
            assert.equal(httpRetry.cleared, true);
            assert.equal(adapter.httpRetryTimer, null);
            assert.equal(callbacks, 0, 'the bounded fallback has not fired yet');

            await new Promise((resolve) => setImmediate(resolve));
            assert.equal(adapter.states.get('info.httpApiUrl').val, '');
            assert.equal(deadline.delay, 2_000);
            assert.equal(adapter.timeouts.some((handle) => handle.delay === 2_000), false);
            deadline.callback();
            deadline.callback();

            assert.equal(callbacks, 1);
            assert.equal(deadline.cleared, true);
        } finally {
            globalThis.setTimeout = originalSetTimeout;
            globalThis.clearTimeout = originalClearTimeout;
        }
    });
});
