'use strict';

// Pure helpers for the push notification feature.
//
// Every messenger adapter in ioBroker expects a slightly different sendTo
// payload, so the shape is built here in one place and covered by tests. The
// module holds no adapter state, which keeps it directly testable.

// command === null means "call sendTo without a command argument".
// `adapter` is the ioBroker adapter that has to be installed for the service;
// the default instance is always its first one.
const SERVICES = {
    telegram: {
        adapter: 'telegram',
        command: null,
        build: ({ text, recipient }) => (recipient ? { text, user: recipient } : { text }),
    },
    'whatsapp-cmb': {
        adapter: 'whatsapp-cmb',
        command: 'send',
        build: ({ text, recipient }) => (recipient ? { text, phone: recipient } : { text }),
    },
    'signal-cmb': {
        adapter: 'signal-cmb',
        command: 'send',
        build: ({ text, recipient }) => (recipient ? { text, phone: recipient } : { text }),
    },
    pushover: {
        adapter: 'pushover',
        command: null,
        build: ({ text, title }) => ({ message: text, title }),
    },
    email: {
        adapter: 'email',
        command: 'send',
        build: ({ text, title, recipient }) => ({ text, subject: title, to: recipient }),
    },
    discord: {
        adapter: 'discord',
        command: 'sendMessage',
        // The ioBroker discord adapter addresses either a user or a server
        // channel; it has no generic target property. "serverId/channelId"
        // selects a channel, a single id is treated as a user id.
        build: ({ text, recipient }) => {
            if (!recipient) {
                throw new Error(
                    'Discord benötigt einen Empfänger: entweder eine Benutzer-ID ' + 'oder "Server-ID/Kanal-ID".',
                );
            }
            const [serverId, channelId] = recipient.split('/').map(part => part.trim());
            if (channelId) {
                return { content: text, serverId, channelId };
            }
            return { content: text, userId: serverId };
        },
    },
};

// Used when a stored configuration names a service that is no longer offered.
const GENERIC_SERVICE = { command: 'send', build: ({ text }) => ({ text }) };

const DEFAULT_TEMPLATE = 'Espresso fertig: {seconds} s';

// CallMeBot, the service behind signal-cmb, blocks a sender for 15 minutes when
// several messages arrive within one second. Its adapter documents this, so two
// consecutive extractions have to be spaced out. Everything else sends at once.
// https://github.com/derAlff/ioBroker.signal-cmb#usage
const MINIMUM_MESSAGE_GAP_MS = { 'signal-cmb': 1100 };

// Pure planning: how long to wait before the message at `index` of a batch.
/**
 * @param {string} service Notification service id.
 * @param {number} index Position in the batch; the first message never waits.
 * @returns {number} Milliseconds to wait before sending this message.
 */
function messageGapMs(service, index) {
    if (!Number.isInteger(index) || index <= 0) {
        return 0;
    }
    return MINIMUM_MESSAGE_GAP_MS[service] || 0;
}

/**
 * @returns {string[]} The service ids the adapter can send through.
 */
function supportedServices() {
    return Object.keys(SERVICES);
}

/**
 * @param {string} service Notification service id.
 * @returns {string} The adapter instance suggested in the configuration, empty for an unknown service.
 */
function defaultInstanceFor(service) {
    // Every supported adapter uses <name>.0 as its first instance.
    return SERVICES[service] ? `${SERVICES[service].adapter}.0` : '';
}

/**
 * @param {string} service Notification service id.
 * @returns {string} The ioBroker adapter behind the service, empty for an unknown service.
 */
function adapterFor(service) {
    return SERVICES[service] ? SERVICES[service].adapter : '';
}

/**
 * @param {unknown} value A duration in seconds.
 * @returns {string} The duration with one decimal, empty if it is not a finite number.
 */
function formatSeconds(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return '';
    }
    // Whole seconds stay short; fractions keep one decimal.
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * @param {unknown} timestamp Epoch milliseconds.
 * @returns {string} Local time as HH:MM, empty if the value is not a usable timestamp.
 */
function formatLocalTime(timestamp) {
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
        return '';
    }
    const date = new Date(timestamp);
    const pad = part => String(part).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Fills the placeholders of a message template. Unknown placeholders are
 * left standing rather than silently removed, so a typo is visible in the
 * message instead of vanishing.
 *
 * @param {string} template Template with {name} placeholders.
 * @param {Record<string, unknown>} values Values to insert.
 * @returns {string} The finished message.
 */
function buildMessage(template, values) {
    const text = typeof template === 'string' && template.trim() !== '' ? template : DEFAULT_TEMPLATE;
    const replacements = {
        seconds: formatSeconds(values?.extractionSeconds),
        time: formatLocalTime(values?.time),
        timeIso: typeof values?.timeIso === 'string' ? values.timeIso : '',
        doseMode: typeof values?.doseMode === 'string' ? values.doseMode : '',
        doseIndex: typeof values?.doseIndex === 'string' ? values.doseIndex : '',
        totalCoffee: Number.isFinite(values?.totalCoffee) ? String(values.totalCoffee) : '',
        totalFlush: Number.isFinite(values?.totalFlush) ? String(values.totalFlush) : '',
        machine: typeof values?.machine === 'string' ? values.machine : '',
    };
    // Unknown placeholders stay untouched so a typo is visible instead of silently vanishing.
    return text.replace(/\{(\w+)\}/g, (match, key) => (Object.hasOwn(replacements, key) ? replacements[key] : match));
}

/**
 * Builds the sendTo payload for one service. Each service takes its own
 * shape, which is why this is a lookup and not a common object.
 *
 * @param {object} options Notification options.
 * @param {string} options.service Notification service id.
 * @param {string} options.instance Target adapter instance.
 * @param {string} [options.recipient] Chat, address or number, where the service needs one.
 * @param {string} [options.title] Message title, where the service supports one.
 * @param {string} options.text Message body.
 * @returns {{instance: string, command: string, message: object}|null} The sendTo call, or null for an unknown service.
 */
function buildNotification({ service, instance, recipient, title, text }) {
    const target = String(instance ?? '').trim();
    if (!target) {
        throw new Error('Für Benachrichtigungen fehlt die Ziel-Instanz, zum Beispiel telegram.0.');
    }
    const definition = SERVICES[service] || GENERIC_SERVICE;
    const message = definition.build({
        text: String(text ?? ''),
        title: String(title ?? '').trim() || 'La Marzocco',
        recipient: String(recipient ?? '').trim(),
    });

    // Drop empty optional fields so an adapter does not receive "to": "".
    for (const [key, value] of Object.entries(message)) {
        if (value === undefined || value === '') {
            delete message[key];
        }
    }
    return { instance: target, command: definition.command, message };
}

module.exports = {
    DEFAULT_TEMPLATE,
    messageGapMs,
    adapterFor,
    defaultInstanceFor,
    buildMessage,
    buildNotification,
    formatLocalTime,
    formatSeconds,
    supportedServices,
};
