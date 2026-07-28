'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { LaMarzoccoClient, LaMarzoccoError } = require('../lib/lamarzocco-client');

// Every cloud call is mocked; no network access and no real credentials.
function jsonResponse(value, status = 200) {
    return new Response(value === null ? '' : JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

function createClient(handler) {
    const calls = [];
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-stats-'));
    const client = new LaMarzoccoClient({
        username: 'user@example.com',
        password: 'secret',
        dataDir,
        logger: { debug() {}, warn() {} },
        fetchImpl: async (url, options) => {
            calls.push({ url: String(url), options });
            if (String(url).endsWith('/auth/signin')) {
                return jsonResponse({ accessToken: 'access', refreshToken: 'refresh' });
            }
            return handler(String(url), options, calls);
        },
    });
    client.installationKey = { ...client.installationKey, registered: true };
    return { calls, client };
}

test('the counter endpoint is called exactly as upstream defines it', async () => {
    const { calls, client } = createClient(() => jsonResponse({ output: { totalCoffee: 440, totalFlush: 437 } }));

    const output = await client.getCoffeeAndFlushCounter('MR123456');

    assert.deepEqual(output, { totalCoffee: 440, totalFlush: 437 });
    const statsCall = calls.find((call) => call.url.includes('/stats/'));
    assert.equal(
        statsCall.url,
        'https://lion.lamarzocco.io/api/customer-app/things/MR123456/stats/COFFEE_AND_FLUSH_COUNTER/1',
    );
    assert.equal(statsCall.options.method, 'GET');
    assert.match(statsCall.options.headers.Authorization, /^Bearer /);
});

test('the last coffee endpoint carries the days parameter', async () => {
    const { calls, client } = createClient(() => jsonResponse({ output: { lastCoffees: [] } }));

    await client.getLastCoffee('MR123456', 7);

    const statsCall = calls.find((call) => call.url.includes('/stats/'));
    assert.equal(
        statsCall.url,
        'https://lion.lamarzocco.io/api/customer-app/things/MR123456/stats/LAST_COFFEE/1?days=7',
    );
});

test('the trend endpoint URL-encodes the time zone', async () => {
    const { calls, client } = createClient(() => jsonResponse({
        output: { days: 30, timezone: 'Europe/Berlin', coffees: [] },
    }));

    await client.getCoffeeAndFlushTrend('MR123456', 30, 'Europe/Berlin');

    const statsCall = calls.find((call) => call.url.includes('/stats/'));
    assert.equal(
        statsCall.url,
        'https://lion.lamarzocco.io/api/customer-app/things/MR123456/stats/COFFEE_AND_FLUSH_TREND/1'
        + '?days=30&timezone=Europe%2FBerlin',
    );
    assert.doesNotMatch(statsCall.url, /timezone=Europe\/Berlin/, 'the slash must not stay raw');
});

test('the serial number is URL-encoded', async () => {
    const { calls, client } = createClient(() => jsonResponse({ output: { totalCoffee: 1, totalFlush: 1 } }));

    await client.getCoffeeAndFlushCounter('MR 12/34');

    const statsCall = calls.find((call) => call.url.includes('/stats/'));
    assert.ok(statsCall.url.includes('/things/MR%2012%2F34/stats/'), statsCall.url);
});

test('a missing output object produces a comprehensible error', async () => {
    const { client } = createClient(() => jsonResponse({ somethingElse: true }));
    await assert.rejects(
        client.getCoffeeAndFlushCounter('MR123456'),
        (error) => error instanceof LaMarzoccoError && /output/.test(error.message),
    );

    const nonObject = createClient(() => jsonResponse([1, 2, 3]));
    await assert.rejects(
        nonObject.client.getCoffeeAndFlushCounter('MR123456'),
        (error) => error instanceof LaMarzoccoError && /was not an object/.test(error.message),
    );
});

test('invalid arguments are rejected before any request is sent', async () => {
    const { calls, client } = createClient(() => jsonResponse({ output: {} }));

    await assert.rejects(client.getCoffeeAndFlushCounter('   '), /serial number/);
    await assert.rejects(client.getExtendedStatistics('MR123456', 'SOMETHING_ELSE'), /Unsupported statistics widget/);
    assert.equal(calls.filter((call) => call.url.includes('/stats/')).length, 0);
});

test('statistics reuse the existing single 401 retry instead of a second auth path', async () => {
    let statsAttempts = 0;
    const { calls, client } = createClient((url) => {
        if (url.includes('/stats/')) {
            statsAttempts += 1;
            if (statsAttempts === 1) {
                return jsonResponse({ error: 'unauthorized' }, 401);
            }
            return jsonResponse({ output: { totalCoffee: 440, totalFlush: 437 } });
        }
        throw new Error(`Unexpected URL ${url}`);
    });

    const output = await client.getCoffeeAndFlushCounter('MR123456');

    const signIns = calls.filter((call) => call.url.endsWith('/auth/signin')).length;
    assert.deepEqual(output, { totalCoffee: 440, totalFlush: 437 });
    assert.equal(statsAttempts, 2, 'exactly one retry');
    assert.equal(signIns, 2, 'the retry re-uses the normal sign-in path');
    // No separate token endpoint was introduced for statistics.
    assert.equal(calls.filter((call) => call.url.includes('/auth/')).length, signIns);
});

test('a persistent 401 does not retry more than once', async () => {
    let statsAttempts = 0;
    const { client } = createClient((url) => {
        if (url.includes('/stats/')) {
            statsAttempts += 1;
            return jsonResponse({ error: 'unauthorized' }, 401);
        }
        throw new Error(`Unexpected URL ${url}`);
    });

    await assert.rejects(client.getCoffeeAndFlushCounter('MR123456'), (error) => error.status === 401);
    assert.equal(statsAttempts, 2);
});
