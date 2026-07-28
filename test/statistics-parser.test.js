'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    formatIsoTimestamp,
    parseCoffeeAndFlushCounter,
    parseCoffeeAndFlushTrend,
    parseLastCoffees,
    resolveStatisticsTimezone,
} = require('../lib/statistics');

// All fixtures are synthetic: no real serial numbers or account data.
const COFFEE_TIME = 1785143220000;

function coffee(overrides = {}) {
    return {
        time: COFFEE_TIME,
        extractionSeconds: 38,
        doseMode: 'Continuous',
        doseIndex: 'Continuous',
        doseValueNumerator: null,
        ...overrides,
    };
}

test('the counter parser accepts a valid response', () => {
    assert.deepEqual(
        parseCoffeeAndFlushCounter({ totalCoffee: 440, totalFlush: 437 }),
        { totalCoffee: 440, totalFlush: 437 },
    );
});

test('the counter parser accepts numeric strings but rejects junk', () => {
    assert.deepEqual(
        parseCoffeeAndFlushCounter({ totalCoffee: '440', totalFlush: '437' }),
        { totalCoffee: 440, totalFlush: 437 },
    );
    // A non-numeric string must not silently collapse into 0.
    assert.throws(() => parseCoffeeAndFlushCounter({ totalCoffee: 'viele', totalFlush: 1 }), /totalCoffee/);
    assert.throws(() => parseCoffeeAndFlushCounter({ totalCoffee: '', totalFlush: 1 }), /totalCoffee/);
});

test('the counter parser rejects negative, missing and non-finite values', () => {
    assert.throws(() => parseCoffeeAndFlushCounter({ totalCoffee: -1, totalFlush: 437 }), /totalCoffee/);
    assert.throws(() => parseCoffeeAndFlushCounter({ totalCoffee: 440, totalFlush: -5 }), /totalFlush/);
    assert.throws(() => parseCoffeeAndFlushCounter({ totalFlush: 437 }), /totalCoffee/);
    assert.throws(() => parseCoffeeAndFlushCounter({ totalCoffee: 440 }), /totalFlush/);
    assert.throws(() => parseCoffeeAndFlushCounter({ totalCoffee: Number.NaN, totalFlush: 1 }), /totalCoffee/);
    assert.throws(() => parseCoffeeAndFlushCounter({ totalCoffee: Number.POSITIVE_INFINITY, totalFlush: 1 }), /totalCoffee/);
    assert.throws(() => parseCoffeeAndFlushCounter(null), /Objekt/);
    assert.throws(() => parseCoffeeAndFlushCounter([]), /Objekt/);
});

test('the counter parser ignores unknown extra fields', () => {
    const parsed = parseCoffeeAndFlushCounter({
        totalCoffee: 440,
        totalFlush: 437,
        accessToken: 'must-not-survive',
        somethingNew: { nested: true },
    });
    assert.deepEqual(Object.keys(parsed).sort(), ['totalCoffee', 'totalFlush']);
});

test('the recent parser normalises a valid list', () => {
    const parsed = parseLastCoffees({ lastCoffees: [coffee()] }, 10);
    assert.equal(parsed.length, 1);
    assert.deepEqual(parsed[0], {
        time: COFFEE_TIME,
        timeIso: new Date(COFFEE_TIME).toISOString(),
        extractionSeconds: 38,
        doseMode: 'Continuous',
        doseIndex: 'Continuous',
        doseValueNumerator: null,
    });
});

test('the recent parser sorts newest first and applies the limit', () => {
    const parsed = parseLastCoffees({
        lastCoffees: [
            coffee({ time: COFFEE_TIME - 60_000, extractionSeconds: 31 }),
            coffee({ time: COFFEE_TIME, extractionSeconds: 38 }),
            coffee({ time: COFFEE_TIME - 120_000, extractionSeconds: 27 }),
        ],
    }, 2);
    assert.deepEqual(parsed.map((entry) => entry.time), [COFFEE_TIME, COFFEE_TIME - 60_000]);
});

test('the recent parser keeps fractional extraction times', () => {
    const parsed = parseLastCoffees({ lastCoffees: [coffee({ extractionSeconds: 31.4 })] }, 10);
    assert.equal(parsed[0].extractionSeconds, 31.4);
});

test('the recent parser treats doseValueNumerator as optional', () => {
    const [missing] = parseLastCoffees({ lastCoffees: [coffee({ doseValueNumerator: undefined })] }, 10);
    assert.equal(missing.doseValueNumerator, null);
    const [text] = parseLastCoffees({ lastCoffees: [coffee({ doseValueNumerator: '2' })] }, 10);
    assert.equal(text.doseValueNumerator, '2');
});

test('the recent parser accepts an empty list and drops single invalid entries', () => {
    assert.deepEqual(parseLastCoffees({ lastCoffees: [] }, 10), []);

    const parsed = parseLastCoffees({
        lastCoffees: [
            coffee(),
            coffee({ time: 0 }),
            coffee({ extractionSeconds: -3 }),
            coffee({ doseMode: '' }),
            coffee({ doseIndex: null }),
            'not-an-object',
        ],
    }, 10);
    assert.equal(parsed.length, 1, 'only the sound entry survives');
});

test('the recent parser rejects a structurally invalid response', () => {
    assert.throws(() => parseLastCoffees({}, 10), /lastCoffees/);
    assert.throws(() => parseLastCoffees({ lastCoffees: 'nope' }, 10), /lastCoffees/);
    assert.throws(() => parseLastCoffees(null, 10), /lastCoffees/);
});

test('the recent parser never leaks unknown fields', () => {
    const [entry] = parseLastCoffees({
        lastCoffees: [coffee({ accessToken: 'secret', refreshToken: 'secret', extra: 1 })],
    }, 10);
    assert.deepEqual(Object.keys(entry).sort(), [
        'doseIndex', 'doseMode', 'doseValueNumerator', 'extractionSeconds', 'time', 'timeIso',
    ]);
});

test('the trend parser normalises and sorts ascending', () => {
    const parsed = parseCoffeeAndFlushTrend({
        days: 30,
        timezone: 'Europe/Berlin',
        coffees: [
            { timestamp: 1785000000000 + 86_400_000, value: 2 },
            { timestamp: 1785000000000, value: 4 },
        ],
    });
    assert.equal(parsed.days, 30);
    assert.equal(parsed.timezone, 'Europe/Berlin');
    assert.deepEqual(parsed.coffees.map((entry) => entry.value), [4, 2]);
    assert.equal(parsed.coffees[0].timeIso, new Date(1785000000000).toISOString());
});

test('the trend parser drops invalid entries and allows an empty trend', () => {
    const parsed = parseCoffeeAndFlushTrend({
        days: 7,
        timezone: 'UTC',
        coffees: [
            { timestamp: 1785000000000, value: 4 },
            { timestamp: 0, value: 4 },
            { timestamp: 1785000000000, value: -1 },
            { value: 3 },
            null,
        ],
    });
    assert.equal(parsed.coffees.length, 1);
    assert.deepEqual(parseCoffeeAndFlushTrend({ days: 7, timezone: 'UTC', coffees: [] }).coffees, []);
    assert.throws(() => parseCoffeeAndFlushTrend({ days: 7 }), /coffees/);
});

test('the trend parser handles missing days and timezone defensively', () => {
    const parsed = parseCoffeeAndFlushTrend({ coffees: [] });
    assert.equal(parsed.days, 0);
    assert.equal(parsed.timezone, '');
});

test('an invalid time zone falls back to UTC with a warning', () => {
    const warnings = [];
    const logger = { warn: (message) => warnings.push(message) };
    assert.equal(resolveStatisticsTimezone('Nicht/Existent', logger), 'UTC');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /UTC/);
});

test('a configured valid time zone is kept and an empty one resolves automatically', () => {
    assert.equal(resolveStatisticsTimezone('Europe/Berlin'), 'Europe/Berlin');
    assert.equal(resolveStatisticsTimezone('  Europe/Berlin  '), 'Europe/Berlin');

    const systemTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    assert.equal(resolveStatisticsTimezone(''), systemTimezone);
    assert.equal(resolveStatisticsTimezone(undefined), systemTimezone);
});

test('formatIsoTimestamp returns an empty string for unusable input', () => {
    assert.equal(formatIsoTimestamp(COFFEE_TIME), new Date(COFFEE_TIME).toISOString());
    for (const value of [0, -1, Number.NaN, 'x', null, undefined, 1e18]) {
        assert.equal(formatIsoTimestamp(value), '');
    }
});
