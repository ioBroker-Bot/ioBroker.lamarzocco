'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
    LaMarzoccoClient,
    LaMarzoccoError,
    generateInstallationKey,
    generateRequestProof,
} = require('../../lib/lamarzocco-client');

function jsonResponse(value, status = 200) {
    return new Response(value === null ? '' : JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

function signedInClient(result) {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-token-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl: async () => jsonResponse(result),
        logger: { debug() {} },
    });
    client.setTokens(result);
    return client;
}

function jwt(claims) {
    const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    return `header.${payload}.signature`;
}

test('the token lifetime comes from the response instead of a fixed hour', async () => {
    const opaque = signedInClient({ accessToken: 'access', refreshToken: 'refresh' });
    assert.ok(
        Math.abs(opaque.expiresAt - (Date.now() + 60 * 60 * 1000)) < 2_000,
        'an opaque token keeps the one hour default',
    );
    assert.equal(opaque.refreshMargin, 10 * 60 * 1000);

    const explicit = signedInClient({ accessToken: 'access', refreshToken: 'refresh', expiresIn: 7_200 });
    assert.ok(
        Math.abs(explicit.expiresAt - (Date.now() + 7_200_000)) < 2_000,
        'expiresIn wins when the cloud reports one',
    );

    const exp = Math.floor(Date.now() / 1000) + 1_800;
    const token = signedInClient({ accessToken: jwt({ exp }), refreshToken: 'refresh' });
    assert.equal(token.expiresAt, exp * 1000, 'a JWT expiry is honoured');

    // A token shorter than the fixed margin must not be treated as expired on
    // arrival, which would sign in again for every request.
    const shortLived = signedInClient({ accessToken: 'access', refreshToken: 'refresh', expiresIn: 120 });
    assert.equal(shortLived.refreshMargin, 30_000);
    assert.ok(Date.now() < shortLived.expiresAt - shortLived.refreshMargin);

    const expired = signedInClient({ accessToken: jwt({ exp: 1 }), refreshToken: 'refresh' });
    assert.ok(expired.expiresAt > Date.now(), 'an implausible expiry falls back to the default');
});

test('client performs registration, signed login, discovery and power command', async () => {
    const calls = [];
    const fetchImpl = async (url, options) => {
        calls.push({ url: String(url), options });
        if (String(url).endsWith('/auth/init')) {
            return jsonResponse({}, 200);
        }
        if (String(url).endsWith('/auth/signin')) {
            return jsonResponse({ accessToken: 'access', refreshToken: 'refresh' });
        }
        if (String(url).endsWith('/things')) {
            return jsonResponse([{ serialNumber: 'MR123456', type: 'CoffeeMachine' }]);
        }
        if (String(url).includes('/command/CoffeeMachineChangeMode')) {
            return jsonResponse([{ id: '1', status: 'Pending' }]);
        }
        throw new Error(`Unexpected URL ${url}`);
    };

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl,
        logger: { debug() {} },
    });

    await client.registerClientIfNeeded();
    await client.ensureAccessToken();
    const things = await client.listThings();
    const commandResult = await client.setPower('MR123456', true);

    assert.equal(things[0].serialNumber, 'MR123456');
    assert.deepEqual(commandResult, [{ id: '1', status: 'Pending' }]);
    const registration = calls.find(call => call.url.endsWith('/auth/init'));
    assert.equal(registration.options.headers['X-Client'], undefined);
    assert.equal(registration.options.headers['X-Client-Build'], undefined);
    const login = calls.find(call => call.url.endsWith('/auth/signin'));
    const headers = login.options.headers;
    assert.equal(headers['X-App-Installation-Id'], client.installationKey.installationId);
    assert.equal(headers.Authorization, undefined);
    assert.equal(headers['X-Client'], undefined);
    assert.equal(headers['X-Client-Build'], undefined);

    const proofInput = `${headers['X-App-Installation-Id']}.${headers['X-Nonce']}.${headers['X-Timestamp']}`;
    const proof = generateRequestProof(proofInput, Buffer.from(client.installationKey.secretB64, 'base64'));
    const signedData = `${proofInput}.${proof}`;
    const publicKey = crypto.createPublicKey({
        key: Buffer.from(client.installationKey.publicKeyB64, 'base64'),
        format: 'der',
        type: 'spki',
    });
    assert.equal(
        crypto.verify(
            'sha256',
            Buffer.from(signedData),
            publicKey,
            Buffer.from(headers['X-Request-Signature'], 'base64'),
        ),
        true,
    );

    const command = calls.find(call => call.url.includes('/command/CoffeeMachineChangeMode'));
    assert.deepEqual(JSON.parse(command.options.body), { mode: 'BrewingMode' });
    assert.equal(command.options.headers.Authorization, 'Bearer access');
    assert.equal(command.options.headers['X-Client'], undefined);
    assert.equal(command.options.headers['X-Client-Build'], undefined);
});

test('concurrent callers share a single token refresh', async () => {
    let refreshCalls = 0;
    let releaseRefresh;
    const refreshBlocked = new Promise(resolve => {
        releaseRefresh = resolve;
    });
    const fetchImpl = async url => {
        if (String(url).endsWith('/auth/refreshtoken')) {
            refreshCalls += 1;
            await refreshBlocked;
            return jsonResponse({ accessToken: 'new-access', refreshToken: 'new-refresh' });
        }
        throw new Error(`Unexpected URL ${url}`);
    };

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-refresh-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl,
        logger: { debug() {} },
    });
    client.accessToken = 'old-access';
    client.refreshToken = 'old-refresh';
    client.expiresAt = Date.now() + 1_000;

    const tokenRequests = [client.ensureAccessToken(), client.ensureAccessToken(), client.ensureAccessToken()];
    assert.equal(refreshCalls, 1);
    releaseRefresh();

    assert.deepEqual(await Promise.all(tokenRequests), ['new-access', 'new-access', 'new-access']);
    assert.equal(refreshCalls, 1);
});

test('API request signs in and retries once after HTTP 401', async () => {
    const authorizationHeaders = [];
    let signInCalls = 0;
    let thingsCalls = 0;
    const fetchImpl = async (url, options) => {
        if (String(url).endsWith('/auth/signin')) {
            signInCalls += 1;
            return jsonResponse({ accessToken: 'new-access', refreshToken: 'new-refresh' });
        }
        if (String(url).endsWith('/things')) {
            thingsCalls += 1;
            authorizationHeaders.push(options.headers.Authorization);
            if (thingsCalls === 1) {
                return jsonResponse({ error: 'expired' }, 401);
            }
            return jsonResponse([{ serialNumber: 'MR123456' }]);
        }
        throw new Error(`Unexpected URL ${url}`);
    };

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-retry-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl,
    });
    client.accessToken = 'old-access';
    client.refreshToken = 'old-refresh';
    client.expiresAt = Date.now() + 60 * 60 * 1000;

    const things = await client.listThings();

    assert.deepEqual(things, [{ serialNumber: 'MR123456' }]);
    assert.deepEqual(authorizationHeaders, ['Bearer old-access', 'Bearer new-access']);
    assert.equal(signInCalls, 1);
    assert.equal(thingsCalls, 2);
});

test('API request does not retry more than once after HTTP 401', async () => {
    let signInCalls = 0;
    let thingsCalls = 0;
    const fetchImpl = async url => {
        if (String(url).endsWith('/auth/signin')) {
            signInCalls += 1;
            return jsonResponse({ accessToken: 'new-access', refreshToken: 'new-refresh' });
        }
        if (String(url).endsWith('/things')) {
            thingsCalls += 1;
            return jsonResponse({ error: 'unauthorized' }, 401);
        }
        throw new Error(`Unexpected URL ${url}`);
    };

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-retry-limit-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl,
    });
    client.accessToken = 'old-access';
    client.refreshToken = 'old-refresh';
    client.expiresAt = Date.now() + 60 * 60 * 1000;

    await assert.rejects(client.listThings(), error => error instanceof LaMarzoccoError && error.status === 401);
    assert.equal(signInCalls, 1);
    assert.equal(thingsCalls, 2);
});

test(
    'loading an installation key hardens its file mode',
    {
        skip: process.platform === 'win32',
    },
    () => {
        const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-mode-'));
        const keyFile = path.join(dataDir, 'installation-key.json');
        const installationKey = {
            ...generateInstallationKey(),
            registered: true,
        };
        fs.writeFileSync(keyFile, JSON.stringify(installationKey), { mode: 0o644 });
        fs.chmodSync(keyFile, 0o644);

        new LaMarzoccoClient({
            username: 'user@example.com',
            password: 'secret',
            dataDir,
            fetchImpl: async () => {
                throw new Error('No request expected');
            },
        });

        assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600);
    },
);

test('failed atomic installation key replacement preserves the previous file', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-atomic-'));
    const keyFile = path.join(dataDir, 'installation-key.json');
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl: async url => {
            if (String(url).endsWith('/auth/init')) {
                return jsonResponse({}, 200);
            }
            throw new Error(`Unexpected URL ${url}`);
        },
    });
    const originalContents = fs.readFileSync(keyFile, 'utf8');
    const originalRenameSync = fs.renameSync;
    fs.renameSync = () => {
        throw new Error('simulated rename failure');
    };

    try {
        await assert.rejects(client.registerClientIfNeeded(), /simulated rename failure/);
    } finally {
        fs.renameSync = originalRenameSync;
    }

    assert.equal(fs.readFileSync(keyFile, 'utf8'), originalContents);
    assert.equal(client.installationKey.registered, false);
    assert.deepEqual(fs.readdirSync(dataDir), ['installation-key.json']);
});

test('response body read failures are reported as LaMarzoccoError', async () => {
    const bodyError = new Error('response terminated');
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-body-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl: async () => ({
            ok: true,
            status: 200,
            async text() {
                throw bodyError;
            },
        }),
    });

    await assert.rejects(client.requestJson('https://example.invalid/test', {}), error => {
        assert.ok(error instanceof LaMarzoccoError);
        assert.match(error.message, /reading response body.*response terminated/i);
        assert.equal(error.status, 200);
        assert.equal(error.cause, bodyError);
        return true;
    });
});

test('command response must be a non-empty accepted-command list', async () => {
    const invalidResponses = [
        { id: '1', status: 'Pending' },
        [],
        [{ id: '1', status: 'Error' }],
        [{ id: '1', status: 'Timeout' }],
        [{ id: '1', status: 'UnexpectedStatus' }],
    ];
    const invalidResponseCount = invalidResponses.length;
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-client-command-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        fetchImpl: async url => {
            if (String(url).includes('/command/')) {
                return jsonResponse(invalidResponses.shift());
            }
            throw new Error(`Unexpected URL ${url}`);
        },
    });
    client.accessToken = 'access';
    client.refreshToken = 'refresh';
    client.expiresAt = Date.now() + 60 * 60 * 1000;

    for (let index = 0; index < invalidResponseCount; index += 1) {
        await assert.rejects(
            client.setPower('MR123456', true),
            error => error instanceof LaMarzoccoError && /non-empty list/.test(error.message),
        );
    }
});

test('aborting on shutdown rejects a request that is still in flight', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-abort-'));
    let observedSignal = null;
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        logger: { debug() {} },
        fetchImpl: (url, options) => {
            observedSignal = options.signal;
            return new Promise((resolve, reject) => {
                options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
            });
        },
    });

    const pending = client.requestJson('https://example.invalid/slow', {});
    await new Promise(resolve => setImmediate(resolve));
    client.abortPendingRequests();

    await assert.rejects(pending, error => error instanceof LaMarzoccoError && /beendet/.test(error.message));
    assert.equal(observedSignal.aborted, true);
});

test('a completed request releases its shutdown listener', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-abort2-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        logger: { debug() {} },
        fetchImpl: async () => jsonResponse({ ok: true }),
    });

    // Many requests must not pile up listeners on the long-lived signal.
    let added = 0;
    let removed = 0;
    const signal = client.shutdownController.signal;
    const originalAdd = signal.addEventListener.bind(signal);
    const originalRemove = signal.removeEventListener.bind(signal);
    signal.addEventListener = (...args) => {
        added += 1;
        return originalAdd(...args);
    };
    signal.removeEventListener = (...args) => {
        removed += 1;
        return originalRemove(...args);
    };

    for (let attempt = 0; attempt < 5; attempt += 1) {
        await client.requestJson('https://example.invalid/fast', {});
    }

    assert.equal(added, 5);
    assert.equal(removed, 5, 'every listener is released again');
});

test('a token renewal must not orphan the shutdown signal of running requests', async () => {
    // Regression: the shutdown controller used to be replaced inside
    // ensureAccessToken, so requests started earlier listened on a controller
    // that abortPendingRequests never touched.
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-abort3-'));
    const pending = [];
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        logger: { debug() {} },
        fetchImpl: (url, options) => {
            if (String(url).endsWith('/auth/signin')) {
                return Promise.resolve(jsonResponse({ accessToken: 'access', refreshToken: 'refresh' }));
            }
            return new Promise((resolve, reject) => {
                pending.push({ resolve, reject });
                options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
            });
        },
    });

    const first = client.requestJson('https://example.invalid/one', {});
    const second = client.requestJson('https://example.invalid/two', {});
    await new Promise(resolve => setImmediate(resolve));

    // A token renewal happens while both requests are still in flight.
    client.expiresAt = 0;
    await client.ensureAccessToken();

    const controllerAfterRenewal = client.shutdownController;
    client.abortPendingRequests();

    await assert.rejects(first, /beendet/, 'the first request must abort');
    await assert.rejects(second, /beendet/, 'the second request must abort');
    assert.equal(controllerAfterRenewal, client.shutdownController, 'the controller must not be swapped');

    // Repeated calls must stay harmless.
    client.abortPendingRequests();
    client.abortPendingRequests();
});

test('the refresh margin does not drift with how busy the machine is', () => {
    // Reading the clock twice inside setTokens made the margin depend on the
    // milliseconds in between, so a slow machine got 29999 instead of 30000.
    // The value has to be a pure function of the reported lifetime.
    for (let attempt = 0; attempt < 50; attempt += 1) {
        const client = signedInClient({ accessToken: 'access', refreshToken: 'refresh', expiresIn: 120 });
        assert.equal(client.refreshMargin, 30_000, 'a two minute token always yields a quarter of it');
    }
});
