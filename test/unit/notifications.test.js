'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    DEFAULT_TEMPLATE,
    buildMessage,
    buildNotification,
    formatSeconds,
    messageGapMs,
    supportedServices,
} = require('../../lib/notifications');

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
    assert.equal(text, 'Kitchen Micra: 38 s, Continuous, gesamt 440/437, 2026-07-27T08:07:00.000Z');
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

    assert.deepEqual(buildNotification({ ...base, service: 'telegram', instance: 'telegram.0', recipient: 'andre' }), {
        instance: 'telegram.0',
        command: null,
        message: { text: 'fertig', user: 'andre' },
    });
    assert.deepEqual(buildNotification({ ...base, service: 'pushover', instance: 'pushover.0' }), {
        instance: 'pushover.0',
        command: null,
        message: { message: 'fertig', title: 'La Marzocco' },
    });
    assert.deepEqual(
        buildNotification({ ...base, service: 'signal-cmb', instance: 'signal-cmb.0', recipient: '+49123' }),
        { instance: 'signal-cmb.0', command: 'send', message: { text: 'fertig', phone: '+49123' } },
    );
    assert.deepEqual(
        buildNotification({ ...base, service: 'email', instance: 'email.0', recipient: 'a@example.com' }),
        {
            instance: 'email.0',
            command: 'send',
            message: { text: 'fertig', subject: 'La Marzocco', to: 'a@example.com' },
        },
    );
    // Corrected in 0.6.0: the discord adapter has no generic target field.
    assert.deepEqual(buildNotification({ ...base, service: 'discord', instance: 'discord.0', recipient: '12345' }), {
        instance: 'discord.0',
        command: 'sendMessage',
        message: { content: 'fertig', userId: '12345' },
    });
});

test('an empty recipient is dropped instead of sent as an empty field', () => {
    const { message } = buildNotification({
        service: 'telegram',
        instance: 'telegram.0',
        recipient: '   ',
        text: 'fertig',
    });
    assert.deepEqual(message, { text: 'fertig' });
    assert.equal(Object.hasOwn(message, 'user'), false);
});

test('a configuration naming a removed service still sends plain text', () => {
    // Older configurations may still carry gotify or matrix.
    for (const service of ['gotify', 'matrix', 'custom', 'gibtsNicht']) {
        assert.deepEqual(buildNotification({ service, instance: 'foo.0', text: 'fertig' }), {
            instance: 'foo.0',
            command: 'send',
            message: { text: 'fertig' },
        });
    }
});

test('a missing target instance is rejected with a clear error', () => {
    assert.throws(() => buildNotification({ service: 'telegram', instance: '  ', text: 'x' }), /Ziel-Instanz/);
});

test('the documented service list stays complete', () => {
    assert.deepEqual(supportedServices().sort(), [
        'discord',
        'email',
        'pushover',
        'signal-cmb',
        'telegram',
        'whatsapp-cmb',
    ]);
});

test('every service names its adapter and its first instance', () => {
    const { adapterFor, defaultInstanceFor } = require('../../lib/notifications');
    for (const service of supportedServices()) {
        assert.ok(adapterFor(service), `${service} needs an adapter name`);
        assert.equal(defaultInstanceFor(service), `${adapterFor(service)}.0`);
    }
    // Unknown services must not invent an instance.
    assert.equal(defaultInstanceFor('gibtsNicht'), '');
    assert.equal(adapterFor('gibtsNicht'), '');
});

test('discord uses the fields its adapter documents, never a generic target', () => {
    // Primary source: crycode-de/ioBroker.discord, docs/en/README.md.
    // A direct message addresses userId/userName/userTag, a channel needs
    // serverId plus channelId. There is no generic "target" property.
    const direct = buildNotification({
        service: 'discord',
        instance: 'discord.0',
        recipient: '813364154118963251',
        text: 'fertig',
    });
    assert.equal(direct.command, 'sendMessage');
    assert.equal(direct.message.content, 'fertig');
    assert.equal(direct.message.userId, '813364154118963251');
    assert.equal(Object.hasOwn(direct.message, 'target'), false, 'target is not part of the adapter API');

    // "serverId/channelId" addresses a server channel.
    const channel = buildNotification({
        service: 'discord',
        instance: 'discord.0',
        recipient: '813364154118963251/813364154559102998',
        text: 'fertig',
    });
    assert.deepEqual(channel.message, {
        content: 'fertig',
        serverId: '813364154118963251',
        channelId: '813364154559102998',
    });
    assert.equal(Object.hasOwn(channel.message, 'userId'), false);
});

test('discord without a recipient explains what is missing', () => {
    assert.throws(() => buildNotification({ service: 'discord', instance: 'discord.0', text: 'fertig' }), /Discord/);
});

test('only signal-cmb is spaced out, and never before the first message', () => {
    // CallMeBot blocks a sender for 15 minutes when several messages arrive
    // within one second, so a batch has to be paced - but a single extraction
    // must not be delayed, and no other messenger is slowed down.
    assert.equal(messageGapMs('signal-cmb', 0), 0);
    assert.ok(messageGapMs('signal-cmb', 1) >= 1000);
    assert.ok(messageGapMs('signal-cmb', 5) >= 1000);
    assert.equal(messageGapMs('telegram', 1), 0);
    assert.equal(messageGapMs('pushover', 3), 0);
    assert.equal(messageGapMs('whatsapp-cmb', 1), 0);
    // Robust against odd input rather than throwing inside the send loop.
    assert.equal(messageGapMs('signal-cmb', -1), 0);
    assert.equal(messageGapMs('signal-cmb', 1.5), 0);
    assert.equal(messageGapMs(undefined, 1), 0);
});
