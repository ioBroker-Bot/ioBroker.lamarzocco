'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    DEFAULT_TEMPLATE,
    buildMessage,
    buildNotification,
    formatSeconds,
    supportedServices,
} = require('../lib/notifications');

const EXTRACTION = {
    extractionSeconds: 38,
    time: new Date('2026-07-27T08:07:00.000Z').getTime(),
    timeIso: '2026-07-27T08:07:00.000Z',
    doseMode: 'Continuous',
    doseIndex: 'Continuous',
    totalCoffee: 440,
    totalFlush: 437,
    machine: 'Kitchen Micra',
};

test('the message template fills every documented placeholder', () => {
    const text = buildMessage(
        '{machine}: {seconds} s, {doseMode}, gesamt {totalCoffee}/{totalFlush}, {timeIso}',
        EXTRACTION,
    );
    assert.equal(
        text,
        'Kitchen Micra: 38 s, Continuous, gesamt 440/437, 2026-07-27T08:07:00.000Z',
    );
});

test('unknown placeholders stay visible instead of vanishing', () => {
    assert.equal(buildMessage('{seconds} s / {nichtBekannt}', EXTRACTION), '38 s / {nichtBekannt}');
});

test('an empty template falls back to the default', () => {
    assert.equal(buildMessage('', EXTRACTION), DEFAULT_TEMPLATE.replace('{seconds}', '38'));
    assert.equal(buildMessage(undefined, EXTRACTION), 'Espresso fertig: 38 s');
});

test('fractional extraction times keep one decimal, whole ones stay short', () => {
    assert.equal(formatSeconds(38), '38');
    assert.equal(formatSeconds(31.44), '31.4');
    for (const invalid of [Number.NaN, -1, 'x', null, undefined]) {
        assert.equal(formatSeconds(invalid), '');
    }
});

test('missing values render as empty text rather than undefined', () => {
    const text = buildMessage('{seconds}|{time}|{totalCoffee}|{machine}', {});
    assert.equal(text, '|||');
});

test('each supported service gets the payload its adapter expects', () => {
    const base = { instance: 'x.0', title: 'La Marzocco', text: 'fertig' };

    assert.deepEqual(
        buildNotification({ ...base, service: 'telegram', instance: 'telegram.0', recipient: 'andre' }),
        { instance: 'telegram.0', command: null, message: { text: 'fertig', user: 'andre' } },
    );
    assert.deepEqual(
        buildNotification({ ...base, service: 'pushover', instance: 'pushover.0' }),
        { instance: 'pushover.0', command: null, message: { message: 'fertig', title: 'La Marzocco' } },
    );
    assert.deepEqual(
        buildNotification({ ...base, service: 'signal-cmb', instance: 'signal-cmb.0', recipient: '+49123' }),
        { instance: 'signal-cmb.0', command: 'send', message: { text: 'fertig', phone: '+49123' } },
    );
    assert.deepEqual(
        buildNotification({ ...base, service: 'email', instance: 'email.0', recipient: 'a@example.com' }),
        { instance: 'email.0', command: 'send', message: { text: 'fertig', subject: 'La Marzocco', to: 'a@example.com' } },
    );
    assert.deepEqual(
        buildNotification({ ...base, service: 'discord', instance: 'discord.0', recipient: '12345' }),
        { instance: 'discord.0', command: 'sendMessage', message: { content: 'fertig', target: '12345' } },
    );
});

test('an empty recipient is dropped instead of sent as an empty field', () => {
    const { message } = buildNotification({
        service: 'telegram', instance: 'telegram.0', recipient: '   ', text: 'fertig',
    });
    assert.deepEqual(message, { text: 'fertig' });
    assert.equal(Object.hasOwn(message, 'user'), false);
});

test('an unknown service falls back to the generic payload', () => {
    assert.deepEqual(
        buildNotification({ service: 'gibtsNicht', instance: 'foo.0', text: 'fertig' }),
        { instance: 'foo.0', command: 'send', message: { text: 'fertig' } },
    );
});

test('a missing target instance is rejected with a clear error', () => {
    assert.throws(() => buildNotification({ service: 'telegram', instance: '  ', text: 'x' }), /Ziel-Instanz/);
});

test('the documented service list stays complete', () => {
    assert.deepEqual(supportedServices().sort(), [
        'custom', 'discord', 'email', 'gotify', 'matrix', 'pushover', 'signal-cmb', 'telegram', 'whatsapp-cmb',
    ]);
});
