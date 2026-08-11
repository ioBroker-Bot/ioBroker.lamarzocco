'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { formatIsoTimestamp, parseCoffeeAndFlushCounter, parseLastCoffees } = require('../../lib/statistics');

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
    assert.deepEqual(parseCoffeeAndFlushCounter({ totalCoffee: 440, totalFlush: 437 }), {
        totalCoffee: 440,
        totalFlush: 437,
    });
});

test('the counter parser accepts numeric strings but rejects junk', () => {
    assert.deepEqual(parseCoffeeAndFlushCounter({ totalCoffee: '440', totalFlush: '437' }), {
        totalCoffee: 440,
        totalFlush: 437,
    });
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
    assert.throws(
        () => parseCoffeeAndFlushCounter({ totalCoffee: Number.POSITIVE_INFINITY, totalFlush: 1 }),
        /totalCoffee/,
    );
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
    const parsed = parseLastCoffees(
        {
            lastCoffees: [
                coffee({ time: COFFEE_TIME - 60_000, extractionSeconds: 31 }),
                coffee({ time: COFFEE_TIME, extractionSeconds: 38 }),
                coffee({ time: COFFEE_TIME - 120_000, extractionSeconds: 27 }),
            ],
        },
        2,
    );
    assert.deepEqual(
        parsed.map(entry => entry.time),
        [COFFEE_TIME, COFFEE_TIME - 60_000],
    );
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

    const parsed = parseLastCoffees(
        {
            lastCoffees: [
                coffee(),
                coffee({ time: 0 }),
                coffee({ extractionSeconds: -3 }),
                coffee({ doseMode: '' }),
                coffee({ doseIndex: null }),
                'not-an-object',
            ],
        },
        10,
    );
    assert.equal(parsed.length, 1, 'only the sound entry survives');
});

test('the recent parser rejects a structurally invalid response', () => {
    assert.throws(() => parseLastCoffees({}, 10), /lastCoffees/);
    assert.throws(() => parseLastCoffees({ lastCoffees: 'nope' }, 10), /lastCoffees/);
    assert.throws(() => parseLastCoffees(null, 10), /lastCoffees/);
});

test('the recent parser never leaks unknown fields', () => {
    const [entry] = parseLastCoffees(
        {
            lastCoffees: [coffee({ accessToken: 'secret', refreshToken: 'secret', extra: 1 })],
        },
        10,
    );
    assert.deepEqual(Object.keys(entry).sort(), [
        'doseIndex',
        'doseMode',
        'doseValueNumerator',
        'extractionSeconds',
        'time',
        'timeIso',
    ]);
});

test('formatIsoTimestamp returns an empty string for unusable input', () => {
    assert.equal(formatIsoTimestamp(COFFEE_TIME), new Date(COFFEE_TIME).toISOString());
    for (const value of [0, -1, Number.NaN, 'x', null, undefined, 1e18]) {
        assert.equal(formatIsoTimestamp(value), '');
    }
});

test('a non-empty list without a single usable entry is an incompatible answer', () => {
    // An empty cloud list is a legitimate result - a machine that has not
    // brewed yet. A list that carries entries none of which can be read is a
    // changed format, and silently returning [] would wipe the last espresso
    // and every slot as if the machine had never brewed.
    assert.throws(() => parseLastCoffees({ lastCoffees: [{ nope: 1 }, { time: 'not a date' }] }, 10), /lastCoffees/);

    // A genuinely empty list stays valid.
    assert.deepEqual(parseLastCoffees({ lastCoffees: [] }, 10), []);

    // Individual invalid entries are still skipped.
    const mixed = parseLastCoffees(
        {
            lastCoffees: [{ nope: 1 }, coffee()],
        },
        10,
    );
    assert.equal(mixed.length, 1);
    assert.equal(mixed[0].extractionSeconds, 38);
});

test('the display limit does not truncate the list used for notifications', () => {
    // More new extractions than display slots must not silence the older ones.
    const list = { lastCoffees: [0, 1, 2, 3, 4].map(offset => coffee({ time: COFFEE_TIME - offset * 60_000 })) };

    assert.equal(parseLastCoffees(list, 2).length, 2, 'the display keeps its limit');
    assert.equal(parseLastCoffees(list, null).length, 5, 'null keeps every readable entry');
});
