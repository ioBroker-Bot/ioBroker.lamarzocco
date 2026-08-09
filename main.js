'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const net = require('node:net');
const os = require('node:os');
const { format: formatUrl } = require('node:url');
const utils = require('@iobroker/adapter-core');
const { LaMarzoccoClient } = require('./lib/lamarzocco-client');
const { parseCoffeeAndFlushCounter, parseLastCoffees } = require('./lib/statistics');
const { buildMessage, buildNotification, messageGapMs } = require('./lib/notifications');

const RECONNECT_BASE_DELAY_MS = 15_000;
const RECONNECT_MAX_DELAY_MS = 5 * 60_000;
const DISCLAIMER_NOT_ACCEPTED_MESSAGE =
    'Der Haftungsausschluss wurde in der Adapterkonfiguration nicht bestätigt. ' +
    'Der Adapter verbindet sich nicht mit der La-Marzocco-Cloud und führt keine Befehle aus.';
const POLL_FAILURES_BEFORE_REDISCOVERY = 5;
// The cloud counters are updated a moment after the machine leaves Brewing.
const POST_BREW_STATISTICS_DELAY_MS = 12_000;
const BREWING_MACHINE_STATUS = 'Brewing';
const STATISTICS_MAX_SLOTS = 20;
// Dropped with the daily trend in 0.5.0; removed from existing installations.
const OBSOLETE_OBJECT_IDS = [
    // Removed in 0.6.0: it stored the whole cloud answer, filtered only by a
    // negative list, so any future secret field would have been persisted.
    'status.rawDashboard',
    'statistics.trend.days',
    'statistics.trend.timezone',
    'statistics.trend.json',
    'statistics.trend',
    'statistics.trendAvailable',
];
const ERROR_TEXT_LIMIT = 200;
// A cloud timestamp beyond this margin is not a shot that happened; it is a
// clock or format problem. Announcing it would be wrong, and letting it move
// the cursor would silence every genuine extraction after it.
const EXTRACTION_FUTURE_TOLERANCE_MS = 60 * 60 * 1000;
// The cloud confirms that it accepted a command, never that the machine ran it.
// A dashboard within this window has to show the requested value, otherwise the
// command counts as unconfirmed.
const COMMAND_CONFIRMATION_TIMEOUT_MS = 90 * 1000;
const HTTP_MAX_PENDING_COMMANDS = 8;
const HTTP_REQUEST_TIMEOUT_MS = 15_000;
const HTTP_RETRY_DELAY_MS = 15_000;
const SHUTDOWN_TIMEOUT_MS = 2_000;
// Only these keys of a cloud error body may be quoted in diagnostics.
const SAFE_ERROR_BODY_KEYS = new Set(['error', 'message', 'code', 'statuscode', 'title', 'detail', 'reason']);
const EMPTY_ESPRESSO_FIELDS = {
    valid: false,
    time: 0,
    timeIso: '',
    extractionSeconds: 0,
    doseMode: '',
    doseIndex: '',
    doseValueNumerator: '',
};

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveApiHost(bind) {
    // A wildcard bind is not a usable address, so publish the LAN address that
    // a macOS shortcut can actually call.
    if (bind && bind !== '0.0.0.0' && bind !== '::') {
        return bind;
    }
    for (const addresses of Object.values(os.networkInterfaces())) {
        for (const address of addresses || []) {
            if (address.family === 'IPv4' && !address.internal) {
                return address.address;
            }
        }
    }
    return os.hostname();
}

class HttpConfigurationError extends Error {}

function normalizeHttpBind(value) {
    const configured = String(value ?? '').trim() || '0.0.0.0';
    const unwrapped = configured.startsWith('[') && configured.endsWith(']') ? configured.slice(1, -1) : configured;
    if (
        !unwrapped ||
        unwrapped.includes('[') ||
        unwrapped.includes(']') ||
        /[\s/?#@]/.test(unwrapped) ||
        (net.isIP(unwrapped) === 0 && unwrapped.includes(':'))
    ) {
        throw new HttpConfigurationError(`Ungültige HTTP-Bind-Adresse: ${configured}`);
    }
    return unwrapped;
}

function buildHttpApiUrl(host, port) {
    return formatUrl({
        protocol: 'http:',
        hostname: host,
        port,
        pathname: '/api',
    });
}

function safeErrorBodyDetails(responseBody) {
    if (!isRecord(responseBody)) {
        return '';
    }
    const parts = [];
    for (const [key, value] of Object.entries(responseBody)) {
        if (!SAFE_ERROR_BODY_KEYS.has(key.toLowerCase())) {
            continue;
        }
        if (typeof value === 'string' || typeof value === 'number') {
            parts.push(`${key}=${String(value).slice(0, 60)}`);
        }
    }
    return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

// Deliberately tolerant: only an unambiguous "not connected" takes the calm
// path. Anything else - the field missing, an unknown value - keeps the strict
// reading, so a changed cloud format still surfaces as an error.
function isMachineReportedOffline(dashboard) {
    if (!Object.hasOwn(dashboard, 'connected')) {
        return false;
    }
    const value = dashboard.connected;
    return (
        value === false ||
        value === 0 ||
        (typeof value === 'string' && ['false', '0'].includes(value.trim().toLowerCase()))
    );
}

function normalizeBoolean(value, label) {
    if (typeof value === 'boolean') {
        return value;
    }
    if (value === 1 || value === '1') {
        return true;
    }
    if (value === 0 || value === '0') {
        return false;
    }
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') {
            return true;
        }
        if (normalized === 'false') {
            return false;
        }
    }
    throw new TypeError(`${label} erwartet einen booleschen Wert (true/false).`);
}

class LaMarzoccoAdapter extends utils.Adapter {
    constructor(options = {}) {
        super({ ...options, name: 'lamarzocco' });

        this.client = null;
        this.serialNumber = null;
        this.pollTimer = null;
        this.commandRefreshTimer = null;
        this.reconnectTimer = null;
        this.httpServer = null;
        this.httpRetryTimer = null;
        this.notificationGapTimer = null;
        this.httpStartPromise = null;
        this.pollInProgress = false;
        this.pollQueued = false;
        this.consecutivePollFailures = 0;
        this.queuedPollClearError = true;
        this.initializationInProgress = false;
        this.initializationPromise = null;
        this.statesSubscribed = false;
        this.reconnectAttempts = 0;
        this.errorGeneration = 0;
        this.stopping = false;
        this.objectsReady = false;
        this.commandQueue = Promise.resolve();
        this.modeTransactionsPending = 0;

        this.statisticsTimer = null;
        this.postBrewTimer = null;
        this.statisticsInProgress = false;
        this.statisticsQueued = false;
        this.statisticsScheduleGeneration = 0;
        this.statisticsSlotCount = 0;
        this.lastStatisticsErrorText = null;
        this.persistedFlagsRestored = false;
        // Reported once per episode, not on every poll: a machine that is
        // switched off overnight would otherwise fill the log.
        this.machineOfflineReported = false;
        this.partialDashboardReported = false;
        // Set once the cloud accepted a restore command; cleared by the next
        // dashboard, which either confirms the steam state or triggers a retry.
        this.steamRestoreAwaitingConfirmation = false;
        this.lastSteamRestoreAttempt = 0;
        // { control, desired, sentAt } while a switching command waits for a
        // dashboard that shows the requested value.
        this.pendingCommand = null;
        this.lastErrorSource = null;
        this.lastMachineStatus = null;
        this.steamRestorePending = false;
        this.steamRestoreWaitsForPowerOn = false;
        this.lastPowerState = null;
        this.steamRestorePromise = null;
        this.steamRestoreMarkerQueue = Promise.resolve();
        this.steamRestoreGeneration = 0;
        this.lastNotifiedExtraction = null;
        this.httpPendingCommands = 0;

        this.on('ready', this.onReady.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    async onReady() {
        this.stopping = false;
        await this.initializeConnection();
    }

    async restorePersistedFlags() {
        if (this.persistedFlagsRestored) {
            return true;
        }
        // Both survive a restart, so a pending steam restore is not lost and a
        // known extraction is not announced a second time.
        const [pending, notified] = await Promise.all([
            this.getStateAsync('control.steamRestorePending'),
            this.getStateAsync('notifications.lastNotified'),
        ]);
        if (this.stopping) {
            return false;
        }

        this.steamRestorePending = pending?.val === true;
        // A marker loaded after a restart is already armed. In particular, the
        // first valid observation may be StandBy because the session ended
        // while this adapter was offline.
        this.steamRestoreWaitsForPowerOn = false;

        const storedCursor = typeof notified?.val === 'number' && notified.val > 0 ? notified.val : null;
        // A cursor in the future would block every later extraction for good,
        // so it is dropped and re-anchored on the next statistics run.
        const cursorIsPlausible = storedCursor !== null && storedCursor <= Date.now() + EXTRACTION_FUTURE_TOLERANCE_MS;
        this.lastNotifiedExtraction = cursorIsPlausible ? storedCursor : null;
        if (storedCursor !== null && !cursorIsPlausible) {
            this.log.warn('Der gespeicherte Benachrichtigungsstand lag in der Zukunft und wurde zurückgesetzt.');
            await this.setStateAsync('notifications.lastNotified', 0, true);
        }
        this.persistedFlagsRestored = true;

        // The option can have been switched off while this adapter was down.
        // The marker is then discarded rather than ignored: an ignored one
        // would fire the moment the option is switched back on, long after the
        // espresso session that armed it ended.
        if (this.steamRestorePending && !this.readBooleanConfig('espressoRestoreSteam')) {
            this.log.info('Die Dampf-Rückstellung ist deaktiviert; der gespeicherte Merker wurde verworfen.');
            await this.setSteamRestorePending(false);
        }
        return true;
    }

    readBooleanConfig(key) {
        try {
            return normalizeBoolean(this.config[key], key);
        } catch {
            return false;
        }
    }

    readNumberConfig(key, { minimum, maximum, fallback }) {
        const raw = Number(this.config[key]);
        if (!Number.isFinite(raw)) {
            return fallback;
        }
        return Math.min(maximum, Math.max(minimum, Math.trunc(raw)));
    }

    isStatisticsEnabled() {
        return this.readBooleanConfig('statisticsEnabled');
    }

    statisticsIntervalSeconds() {
        return this.readNumberConfig('statisticsInterval', { minimum: 60, maximum: 3600, fallback: 300 });
    }

    statisticsDays() {
        return this.readNumberConfig('statisticsDays', { minimum: 1, maximum: 30, fallback: 7 });
    }

    statisticsMaxEntries() {
        return this.readNumberConfig('statisticsMaxEntries', {
            minimum: 1,
            maximum: STATISTICS_MAX_SLOTS,
            fallback: 10,
        });
    }

    isDisclaimerAccepted() {
        try {
            return normalizeBoolean(this.config.disclaimerAccepted, 'disclaimerAccepted');
        } catch {
            return false;
        }
    }

    async ensureDisclaimerAccepted() {
        if (this.isDisclaimerAccepted()) {
            return true;
        }
        this.log.error(
            'The liability disclaimer has not been accepted in the adapter configuration; the adapter stays idle.',
        );
        await this.setError(DISCLAIMER_NOT_ACCEPTED_MESSAGE);
        await this.setConnectionState(false);
        return false;
    }

    initializeConnection() {
        if (this.stopping) {
            return Promise.resolve(false);
        }
        if (this.initializationPromise) {
            return this.initializationPromise;
        }
        this.initializationInProgress = true;
        const attempt = Promise.resolve().then(() => this.runInitializationAttempt());
        const tracked = attempt.finally(() => {
            if (this.initializationPromise === tracked) {
                this.initializationPromise = null;
                this.initializationInProgress = false;
            }
        });
        this.initializationPromise = tracked;
        return tracked;
    }

    async runInitializationAttempt() {
        try {
            // Retrying object creation is part of initialization. Cloud access
            // must never start while only a prefix of the object tree exists.
            if (!this.objectsReady) {
                await this.ensureObjects();
            }
            if (this.stopping || !this.objectsReady) {
                return false;
            }

            await this.setConnectionState(false);
            await this.setStateAsync('statistics.recent.slotCount', this.statisticsSlotCount, true);
            await this.blankObsoleteEspressoSlots();
            await this.removeObsoleteObjects();
            await this.restorePersistedFlags();
            if (this.stopping) {
                return false;
            }

            // Every path into the cloud goes through here, so this is the
            // choke point that keeps an unconfirmed disclaimer idle.
            if (!(await this.ensureDisclaimerAccepted())) {
                return false;
            }
            if (!this.config.username || !this.config.password) {
                await this.setError('Bitte Benutzername und Passwort in der Adapterkonfiguration eintragen.');
                this.log.warn('La Marzocco credentials are missing.');
                return false;
            }

            if (!this.statesSubscribed) {
                await this.subscribeStatesAsync('control.*');
                await this.subscribeStatesAsync('commands.*');
                this.statesSubscribed = true;
            }

            // subscribeStatesAsync above yields to the event loop, so an unload
            // can have started meanwhile. Creating a cloud client after that
            // would build something onUnload has already stopped cleaning up.
            if (this.stopping) {
                return false;
            }

            if (!this.client) {
                const dataDir = utils.getAbsoluteInstanceDataDir(this);
                this.client = new LaMarzoccoClient({
                    username: this.config.username,
                    password: this.config.password,
                    dataDir,
                    logger: this.log,
                    timers: {
                        setTimeout: (handler, ms) => this.setTimeout(handler, ms),
                        clearTimeout: handle => this.clearTimeout(handle),
                    },
                });
            }

            await this.client.registerClientIfNeeded();
            await this.client.ensureAccessToken();
            await this.discoverMachine();
            if (this.stopping) {
                return false;
            }
            this.reconnectAttempts = 0;
            this.clearReconnectTimer();
            this.schedulePolling();
            await this.pollDashboard();
            if (this.stopping) {
                return false;
            }

            if (!this.httpServer?.listening) {
                await this.startHttpApiResilient();
            }
            if (this.stopping) {
                return false;
            }

            // Statistics run last and swallow their own errors, so neither the
            // HTTP API nor machine control can be blocked by them.
            if (this.isStatisticsEnabled()) {
                await this.refreshStatistics({ reason: 'initial' });
            }
            this.scheduleStatisticsPolling();
            return true;
        } catch (error) {
            await this.handleError(error, 'Initialisierung fehlgeschlagen');
            if (!this.stopping) {
                this.scheduleReconnect();
            }
            return false;
        }
    }

    scheduleReconnect() {
        if (this.stopping || this.reconnectTimer) {
            return;
        }
        const exponent = Math.min(this.reconnectAttempts, 5);
        const delay = Math.min(RECONNECT_MAX_DELAY_MS, RECONNECT_BASE_DELAY_MS * 2 ** exponent);
        this.reconnectAttempts += 1;
        this.log.warn(`Retrying La Marzocco initialization in ${Math.round(delay / 1000)} seconds.`);
        this.reconnectTimer = this.setTimeout(() => {
            this.reconnectTimer = null;
            void this.initializeConnection();
        }, delay);
    }

    clearReconnectTimer() {
        if (this.reconnectTimer) {
            this.clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }

    async ensureObjects() {
        this.objectsReady = false;
        const definitions = [
            ['info', 'channel', { name: { de: 'Information', en: 'Information' } }],
            [
                'info.connection',
                'state',
                {
                    name: { de: 'Cloud-Verbindung', en: 'Cloud connection' },
                    type: 'boolean',
                    role: 'indicator.connected',
                    read: true,
                    write: false,
                    def: false,
                },
            ],

            ['device', 'channel', { name: { de: 'Maschine', en: 'Machine' } }],
            [
                'device.serialNumber',
                'state',
                {
                    name: { de: 'Seriennummer', en: 'Serial number' },
                    type: 'string',
                    role: 'info.serial',
                    read: true,
                    write: false,
                },
            ],
            [
                'device.name',
                'state',
                { name: { de: 'Name', en: 'Name' }, type: 'string', role: 'info.name', read: true, write: false },
            ],
            [
                'device.model',
                'state',
                { name: { de: 'Modell', en: 'Model' }, type: 'string', role: 'info.model', read: true, write: false },
            ],
            [
                'device.cloudConnected',
                'state',
                {
                    name: { de: 'Über Cloud erreichbar', en: 'Reachable via cloud' },
                    type: 'boolean',
                    role: 'indicator.reachable',
                    read: true,
                    write: false,
                },
            ],

            ['control', 'channel', { name: { de: 'Steuerung', en: 'Control' } }],
            [
                'control.power',
                'state',
                {
                    name: { de: 'Maschine ein/Standby', en: 'Machine on/standby' },
                    type: 'boolean',
                    role: 'switch.power',
                    read: true,
                    write: true,
                    def: false,
                },
            ],
            [
                'control.steam',
                'state',
                {
                    name: { de: 'Dampfboiler', en: 'Steam boiler' },
                    type: 'boolean',
                    role: 'switch',
                    read: true,
                    write: true,
                    def: false,
                },
            ],
            [
                'control.steamRestorePending',
                'state',
                {
                    name: { de: 'Dampf wird beim Standby reaktiviert', en: 'Steam will be restored on standby' },
                    type: 'boolean',
                    role: 'indicator',
                    read: true,
                    write: false,
                    def: false,
                },
            ],

            ['status', 'channel', { name: { de: 'Status', en: 'Status' } }],
            [
                'status.machineMode',
                'state',
                {
                    name: { de: 'Betriebsmodus', en: 'Machine mode' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.machineStatus',
                'state',
                {
                    name: { de: 'Maschinenstatus', en: 'Machine status' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.coffeeBoilerStatus',
                'state',
                {
                    name: { de: 'Kaffeeboiler-Status', en: 'Coffee boiler status' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.coffeeTargetTemperature',
                'state',
                {
                    name: { de: 'Kaffeeboiler-Solltemperatur', en: 'Coffee boiler target temperature' },
                    type: 'number',
                    role: 'value.temperature',
                    unit: '°C',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.steamBoilerStatus',
                'state',
                {
                    name: { de: 'Dampfboiler-Status', en: 'Steam boiler status' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.steamLevel',
                'state',
                {
                    name: { de: 'Dampfstufe', en: 'Steam level' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.waterEmpty',
                'state',
                {
                    name: { de: 'Wassertank leer', en: 'Water tank empty' },
                    type: 'boolean',
                    role: 'indicator.maintenance',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.heating',
                'state',
                {
                    name: { de: 'Heizt auf', en: 'Heating' },
                    type: 'boolean',
                    role: 'indicator.working',
                    read: true,
                    write: false,
                },
            ],
            [
                'status.ready',
                'state',
                { name: { de: 'Bereit', en: 'Ready' }, type: 'boolean', role: 'indicator', read: true, write: false },
            ],
            [
                'status.lastUpdate',
                'state',
                {
                    name: { de: 'Letzte Aktualisierung', en: 'Last update' },
                    type: 'number',
                    role: 'value.time',
                    read: true,
                    write: false,
                },
            ],

            ['commands', 'channel', { name: { de: 'Befehle', en: 'Commands' } }],
            [
                'commands.refresh',
                'state',
                {
                    name: { de: 'Status jetzt aktualisieren', en: 'Refresh now' },
                    type: 'boolean',
                    role: 'button',
                    read: false,
                    write: true,
                    def: false,
                },
            ],
            [
                'commands.refreshStatistics',
                'state',
                {
                    name: { de: 'Statistiken jetzt aktualisieren', en: 'Refresh statistics now' },
                    type: 'boolean',
                    role: 'button',
                    read: false,
                    write: true,
                    def: false,
                },
            ],
            [
                'commands.modeEspresso',
                'state',
                {
                    name: { de: 'Modus Espresso (ohne Dampf)', en: 'Espresso mode (no steam)' },
                    type: 'boolean',
                    role: 'button',
                    read: false,
                    write: true,
                    def: false,
                },
            ],
            [
                'commands.modeCappuccino',
                'state',
                {
                    name: { de: 'Modus Cappuccino (mit Dampf)', en: 'Cappuccino mode (with steam)' },
                    type: 'boolean',
                    role: 'button',
                    read: false,
                    write: true,
                    def: false,
                },
            ],
            [
                'commands.lastResult',
                'state',
                {
                    name: { de: 'Ergebnis des letzten Schaltbefehls', en: 'Result of the last switching command' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                    def: '',
                },
            ],
            [
                'commands.testNotification',
                'state',
                {
                    name: { de: 'Testnachricht senden', en: 'Send test notification' },
                    type: 'boolean',
                    role: 'button',
                    read: false,
                    write: true,
                    def: false,
                },
            ],

            [
                'info.lastError',
                'state',
                {
                    name: { de: 'Letzter Fehler', en: 'Last error' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'info.httpApiUrl',
                'state',
                {
                    name: { de: 'Lokale HTTP-API-Basis-URL', en: 'Local HTTP API base URL' },
                    type: 'string',
                    role: 'text.url',
                    read: true,
                    write: false,
                },
            ],

            ['notifications', 'channel', { name: { de: 'Benachrichtigungen', en: 'Notifications' } }],
            [
                'notifications.lastNotified',
                'state',
                {
                    name: { de: 'Zuletzt gemeldeter Bezug', en: 'Last announced extraction' },
                    type: 'number',
                    role: 'value.time',
                    read: true,
                    write: false,
                },
            ],
            [
                'notifications.lastMessage',
                'state',
                {
                    name: { de: 'Zuletzt gesendete Nachricht', en: 'Last message sent' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'notifications.lastError',
                'state',
                {
                    name: { de: 'Letzter Benachrichtigungsfehler', en: 'Last notification error' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],

            ['statistics', 'channel', { name: { de: 'Statistiken', en: 'Statistics' } }],
            [
                'statistics.available',
                'state',
                {
                    name: { de: 'Statistiken verfügbar', en: 'Statistics available' },
                    type: 'boolean',
                    role: 'indicator',
                    read: true,
                    write: false,
                    def: false,
                },
            ],
            [
                'statistics.counterAvailable',
                'state',
                {
                    name: { de: 'Zähler verfügbar', en: 'Counters available' },
                    type: 'boolean',
                    role: 'indicator',
                    read: true,
                    write: false,
                    def: false,
                },
            ],
            [
                'statistics.recentAvailable',
                'state',
                {
                    name: { de: 'Letzte Bezüge verfügbar', en: 'Recent extractions available' },
                    type: 'boolean',
                    role: 'indicator',
                    read: true,
                    write: false,
                    def: false,
                },
            ],
            [
                'statistics.lastAttempt',
                'state',
                {
                    name: { de: 'Letzter Abrufversuch', en: 'Last attempt' },
                    type: 'number',
                    role: 'value.time',
                    read: true,
                    write: false,
                },
            ],
            [
                'statistics.lastUpdate',
                'state',
                {
                    name: { de: 'Letzte erfolgreiche Aktualisierung', en: 'Last successful update' },
                    type: 'number',
                    role: 'value.time',
                    read: true,
                    write: false,
                },
            ],
            [
                'statistics.lastError',
                'state',
                {
                    name: { de: 'Letzter Statistikfehler', en: 'Last statistics error' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                'statistics.totalCoffee',
                'state',
                {
                    name: { de: 'Kaffeebezüge gesamt', en: 'Total coffees' },
                    type: 'number',
                    role: 'value',
                    read: true,
                    write: false,
                },
            ],
            [
                'statistics.totalFlush',
                'state',
                {
                    name: { de: 'Spülvorgänge gesamt', en: 'Total flushes' },
                    type: 'number',
                    role: 'value',
                    read: true,
                    write: false,
                },
            ],

            ['statistics.lastEspresso', 'channel', { name: { de: 'Letzter Espresso', en: 'Last espresso' } }],
            ...LaMarzoccoAdapter.espressoStateDefinitions('statistics.lastEspresso'),

            ['statistics.recent', 'channel', { name: { de: 'Letzte Bezüge', en: 'Recent extractions' } }],
            [
                'statistics.recent.count',
                'state',
                {
                    name: { de: 'Anzahl gelieferter Bezüge', en: 'Number of returned extractions' },
                    type: 'number',
                    role: 'value',
                    read: true,
                    write: false,
                },
            ],
            [
                'statistics.recent.slotCount',
                'state',
                {
                    name: { de: 'Konfigurierte Anzahl Slots', en: 'Configured slot count' },
                    type: 'number',
                    role: 'value',
                    read: true,
                    write: false,
                },
            ],
            [
                'statistics.recent.json',
                'state',
                {
                    name: { de: 'Letzte Bezüge (JSON)', en: 'Recent extractions (JSON)' },
                    type: 'string',
                    role: 'json',
                    read: true,
                    write: false,
                },
            ],
        ];

        // The indexed slots depend on the configured maximum, so they are only
        // materialised when statistics are actually switched on.
        this.statisticsSlotCount = this.isStatisticsEnabled() ? this.statisticsMaxEntries() : 0;
        for (let slot = 1; slot <= this.statisticsSlotCount; slot += 1) {
            const id = `statistics.recent.${LaMarzoccoAdapter.espressoSlotId(slot)}`;
            definitions.push([
                id,
                'channel',
                {
                    name: { de: `Bezug ${slot}`, en: `Extraction ${slot}` },
                },
            ]);
            definitions.push(...LaMarzoccoAdapter.espressoStateDefinitions(id));
        }

        for (const [id, type, common] of definitions) {
            if (this.stopping) {
                return false;
            }
            await this.extendObjectAsync(id, { type, common, native: {} });
        }
        if (this.stopping) {
            return false;
        }
        // From here on every state has its object, which is what the connection
        // writes are guarded on.
        this.objectsReady = true;
        if (!this.isStatisticsEnabled()) {
            // Flags left over from an earlier run would keep claiming that
            // statistics are available. The values themselves stay - they are
            // history, not a promise of freshness.
            await Promise.all([
                this.setStateAsync('statistics.available', false, true),
                this.setStateAsync('statistics.counterAvailable', false, true),
                this.setStateAsync('statistics.recentAvailable', false, true),
            ]);
        }
        return true;
    }

    static espressoSlotId(slot) {
        return `espresso${String(slot).padStart(2, '0')}`;
    }

    static espressoStateDefinitions(prefix) {
        return [
            [
                `${prefix}.valid`,
                'state',
                {
                    name: { de: 'Gültig', en: 'Valid' },
                    type: 'boolean',
                    role: 'indicator',
                    read: true,
                    write: false,
                    def: false,
                },
            ],
            [
                `${prefix}.time`,
                'state',
                { name: { de: 'Zeitpunkt', en: 'Time' }, type: 'number', role: 'value.time', read: true, write: false },
            ],
            [
                `${prefix}.timeIso`,
                'state',
                {
                    name: { de: 'Zeitpunkt (ISO 8601)', en: 'Time (ISO 8601)' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                `${prefix}.extractionSeconds`,
                'state',
                {
                    name: { de: 'Extraktionsdauer', en: 'Extraction time' },
                    type: 'number',
                    role: 'value',
                    unit: 's',
                    read: true,
                    write: false,
                },
            ],
            [
                `${prefix}.doseMode`,
                'state',
                {
                    name: { de: 'Dosiermodus', en: 'Dose mode' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                `${prefix}.doseIndex`,
                'state',
                {
                    name: { de: 'Dosierindex', en: 'Dose index' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
            [
                `${prefix}.doseValueNumerator`,
                'state',
                {
                    name: { de: 'Dosierwert', en: 'Dose value' },
                    type: 'string',
                    role: 'text',
                    read: true,
                    write: false,
                },
            ],
        ];
    }

    async discoverMachine() {
        const things = await this.client.listThings();
        if (!Array.isArray(things) || things.length === 0) {
            throw new Error('Im La-Marzocco-Konto wurde keine Maschine gefunden.');
        }

        const configured = String(this.config.serialNumber || '').trim();
        const coffeeMachines = things.filter(
            thing =>
                isRecord(thing) &&
                (!thing.type || thing.type === 'CoffeeMachine') &&
                String(thing.serialNumber ?? '').trim(),
        );
        if (!configured && coffeeMachines.length > 1) {
            // Picking the first entry would be arbitrary: the cloud does not
            // promise an order, so the choice has to be the user's.
            const overview = coffeeMachines
                .map(
                    thing =>
                        `${String(thing.name || thing.modelCode || 'Maschine')} (…${String(thing.serialNumber).slice(-4)})`,
                )
                .join(', ');
            this.log.warn(
                `The account holds ${coffeeMachines.length} coffee machines: ${overview}. Configure the desired serial number.`,
            );
            throw new Error(
                `Im Konto sind ${coffeeMachines.length} Kaffeemaschinen vorhanden: ${overview}. ` +
                    'Bitte die gewünschte Seriennummer in der Adapterkonfiguration eintragen.',
            );
        }

        const selected = configured
            ? coffeeMachines.find(thing => String(thing.serialNumber).toLowerCase() === configured.toLowerCase())
            : coffeeMachines[0];

        if (!selected) {
            if (configured) {
                throw new Error(`Die konfigurierte Seriennummer ${configured} wurde im Konto nicht gefunden.`);
            }
            throw new Error('Im La-Marzocco-Konto wurde keine Maschine mit gültiger Seriennummer gefunden.');
        }

        const serialNumber = String(selected.serialNumber).trim();
        const updates = [this.setStateAsync('device.serialNumber', serialNumber, true)];
        const name = String(selected.name || '').trim();
        const model = String(selected.modelName || selected.modelCode || '').trim();
        if (name) {
            updates.push(this.setStateAsync('device.name', name, true));
        }
        if (model) {
            updates.push(this.setStateAsync('device.model', model, true));
        }
        if (Object.hasOwn(selected, 'connected')) {
            updates.push(
                this.setStateAsync(
                    'device.cloudConnected',
                    normalizeBoolean(selected.connected, 'device.connected'),
                    true,
                ),
            );
        }

        this.serialNumber = serialNumber;
        await Promise.all(updates);
        this.log.info(`Using ${model || 'La Marzocco'} (${serialNumber}).`);
    }

    pollIntervalSeconds() {
        return Math.max(15, Math.min(600, Number(this.config.pollInterval) || 30));
    }

    schedulePolling() {
        if (this.stopping) {
            return;
        }
        const intervalSeconds = this.pollIntervalSeconds();
        if (this.pollTimer) {
            this.clearInterval(this.pollTimer);
        }
        this.pollTimer = this.setInterval(() => {
            void this.pollDashboard();
        }, intervalSeconds * 1000);
    }

    async pollDashboard({ clearError = true, queueIfBusy = true } = {}) {
        if (this.stopping || !this.client || !this.serialNumber) {
            return false;
        }
        if (this.pollInProgress) {
            if (queueIfBusy) {
                this.queuedPollClearError = this.pollQueued ? this.queuedPollClearError && clearError : clearError;
                this.pollQueued = true;
            }
            return false;
        }

        this.pollInProgress = true;
        const errorGeneration = this.errorGeneration;
        try {
            const dashboard = await this.client.getDashboard(this.serialNumber);
            if (this.stopping) {
                return false;
            }
            await this.applyDashboard(dashboard);
            if (this.stopping) {
                return false;
            }
            await this.setConnectionState(true);
            this.consecutivePollFailures = 0;
            this.clearReconnectTimer();
            if (clearError && this.errorGeneration === errorGeneration && this.lastErrorSource !== 'http') {
                this.lastErrorSource = null;
                await this.setStateAsync('info.lastError', '', true);
            }
            return true;
        } catch (error) {
            if (this.stopping) {
                return false;
            }
            this.consecutivePollFailures += 1;
            await this.handleError(error, 'Statusabfrage fehlgeschlagen');
            // Polling alone never recovers from a stale machine selection or an
            // expired registration, so fall back to a full re-initialization.
            if (this.consecutivePollFailures >= POLL_FAILURES_BEFORE_REDISCOVERY && !this.stopping) {
                this.consecutivePollFailures = 0;
                this.log.warn(
                    `Status polling failed ${POLL_FAILURES_BEFORE_REDISCOVERY} times in a row; running discovery again.`,
                );
                this.scheduleReconnect();
            }
            return false;
        } finally {
            this.pollInProgress = false;
            if (this.pollQueued && !this.stopping) {
                const queuedClearError = this.queuedPollClearError;
                this.pollQueued = false;
                this.queuedPollClearError = true;
                queueMicrotask(() => {
                    void this.pollDashboard({ clearError: queuedClearError });
                });
            }
        }
    }

    async applyDashboard(dashboard) {
        if (!isRecord(dashboard) || !Array.isArray(dashboard.widgets)) {
            throw new Error('Dashboard-Antwort enthält keine Widget-Liste.');
        }

        const widgets = new Map();
        const dashboardWidgets = [
            ...(Array.isArray(dashboard.invalidWidgets) ? dashboard.invalidWidgets : []),
            ...dashboard.widgets,
        ];
        for (const widget of dashboardWidgets) {
            if (isRecord(widget) && typeof widget.code === 'string' && isRecord(widget.output)) {
                widgets.set(widget.code, widget.output);
            }
        }

        const machine = widgets.get('CMMachineStatus');
        const coffee = widgets.get('CMCoffeeBoiler');
        const steamLevel = widgets.get('CMSteamBoilerLevel');
        const steamTemperature = widgets.get('CMSteamBoilerTemperature');
        const noWater = widgets.get('CMNoWater');
        // Only the machine status is indispensable: without it the answer says
        // nothing at all. The boilers are a different matter - they report no
        // telemetry while the machine rests in standby, and an unreachable
        // machine drops them into invalidWidgets without an output. Neither is
        // a broken answer, so a missing boiler widget must not cost the whole
        // poll.
        if (!machine || typeof machine.mode !== 'string') {
            if (isMachineReportedOffline(dashboard)) {
                await this.reportMachineOffline(['CMMachineStatus']);
                return;
            }
            throw new Error('Dashboard-Antwort enthält kein auswertbares CMMachineStatus-Widget.');
        }

        const absentWidgets = [];
        if (!coffee) {
            absentWidgets.push('CMCoffeeBoiler');
        }
        if (!steamLevel && !steamTemperature) {
            absentWidgets.push('CMSteamBoilerLevel/CMSteamBoilerTemperature');
        }
        if (absentWidgets.length > 0) {
            this.reportPartialDashboard(absentWidgets, widgets, dashboard);
        } else {
            this.machineOfflineReported = false;
            this.partialDashboardReported = false;
        }

        // A widget that is present but unusable is a different case: that is a
        // changed format, and it has to surface rather than be papered over.
        if (coffee && typeof coffee.status !== 'string') {
            throw new Error('Dashboard-Antwort enthält ungültige Kaffeeboiler-Daten.');
        }

        const steam = steamLevel || steamTemperature ? { ...(steamTemperature || {}), ...(steamLevel || {}) } : null;
        const power = machine.mode === 'BrewingMode';
        // null means "not reported in this answer" and leaves the state alone.
        const steamEnabled =
            steam && Object.hasOwn(steam, 'enabled') ? normalizeBoolean(steam.enabled, 'steam.enabled') : null;
        const waterEmpty =
            noWater && Object.hasOwn(noWater, 'allarm') ? normalizeBoolean(noWater.allarm, 'noWater.allarm') : false;
        // Standby settles both questions on its own: a machine that is off is
        // neither heating nor ready, whatever the boilers would have reported.
        const heating = !power
            ? false
            : coffee
              ? coffee.status === 'HeatingUp' || (steamEnabled === true && steam.status === 'HeatingUp')
              : null;
        const ready = !power
            ? false
            : coffee && steamEnabled !== null
              ? coffee.status === 'Ready' && (!steamEnabled || steam.status === 'Ready') && !waterEmpty
              : null;

        // The upstream MachineState enum still reports "Brewing", so a finished
        // extraction is detectable without adding a websocket.
        const machineStatus = String(machine.status || '');
        if (this.lastMachineStatus === BREWING_MACHINE_STATUS && machineStatus !== BREWING_MACHINE_STATUS) {
            this.schedulePostBrewStatisticsRefresh();
        }
        this.lastMachineStatus = machineStatus;

        // A newly selected espresso mode must first be observed as powered on:
        // the cloud can briefly return the old StandBy status after accepting
        // the power command. A marker loaded after a restart is already armed,
        // so an initial StandBy observation still restores it.
        this.lastPowerState = power;
        await this.evaluatePendingCommand({ power, steam: steamEnabled });
        if (power && this.steamRestorePending) {
            this.steamRestoreWaitsForPowerOn = false;
        }
        // The cloud only ever confirms that it accepted a command, never that
        // the machine carried it out. The marker is therefore cleared by
        // evidence: a later dashboard that actually reports steam as enabled.
        if (this.steamRestorePending && this.steamRestoreAwaitingConfirmation && steamEnabled === true) {
            this.steamRestoreAwaitingConfirmation = false;
            if (await this.setSteamRestorePending(false)) {
                this.log.info('Machine reached standby; the steam boiler is back on.');
            }
        } else if (!power && this.steamRestorePending && !this.steamRestoreWaitsForPowerOn) {
            // A sent command schedules a verification poll a few seconds later.
            // That poll can still see the old state because the machine has not
            // caught up yet, and retrying on it would fire a burst of commands
            // at an interface that may enforce a request limit. A retry
            // therefore waits one poll interval; the confirmation above stays
            // free to arrive at any time.
            const sinceLastAttempt = Date.now() - this.lastSteamRestoreAttempt;
            if (sinceLastAttempt >= this.pollIntervalSeconds() * 1000) {
                this.steamRestoreAwaitingConfirmation = false;
            }
            await this.restoreSteamAfterStandby();
        }

        const updates = [
            this.setStateAsync('control.power', power, true),
            this.setStateAsync('status.machineMode', String(machine.mode || ''), true),
            this.setStateAsync('status.machineStatus', String(machine.status || ''), true),
            this.setStateAsync('status.waterEmpty', waterEmpty, true),
            this.setStateAsync('status.lastUpdate', Date.now(), true),
        ];
        // Values the cloud did not report keep whatever they had. Overwriting
        // them with a zero or an empty string would look like real telemetry.
        if (steamEnabled !== null) {
            updates.push(this.setStateAsync('control.steam', steamEnabled, true));
        }
        if (coffee) {
            updates.push(this.setStateAsync('status.coffeeBoilerStatus', String(coffee.status || ''), true));
            // Absent means "not reported in this answer" and keeps the last
            // reading; present but unusable is a changed format and has to
            // surface rather than be written as a zero.
            if (Object.hasOwn(coffee, 'targetTemperature')) {
                const target = Number(coffee.targetTemperature);
                if (!Number.isFinite(target)) {
                    throw new Error('Dashboard-Antwort enthält eine ungültige Kaffeeboiler-Zieltemperatur.');
                }
                updates.push(this.setStateAsync('status.coffeeTargetTemperature', target, true));
            }
        }
        if (steam) {
            updates.push(this.setStateAsync('status.steamBoilerStatus', String(steam.status || ''), true));
            const steamTarget = steam.targetLevel ?? steam.targetTemperature;
            if (steamTarget !== undefined && steamTarget !== null && String(steamTarget) !== '') {
                updates.push(this.setStateAsync('status.steamLevel', String(steamTarget), true));
            }
        }
        if (heating !== null) {
            updates.push(this.setStateAsync('status.heating', heating, true));
        }
        if (ready !== null) {
            updates.push(this.setStateAsync('status.ready', ready, true));
        }

        const name = String(dashboard.name || '').trim();
        const model = String(dashboard.modelName || dashboard.modelCode || '').trim();
        if (name) {
            updates.push(this.setStateAsync('device.name', name, true));
        }
        if (model) {
            updates.push(this.setStateAsync('device.model', model, true));
        }
        if (Object.hasOwn(dashboard, 'connected')) {
            updates.push(
                this.setStateAsync(
                    'device.cloudConnected',
                    normalizeBoolean(dashboard.connected, 'dashboard.connected'),
                    true,
                ),
            );
        }

        await Promise.all(updates);
    }

    reportPartialDashboard(absentWidgets, widgets, dashboard) {
        if (isMachineReportedOffline(dashboard)) {
            // An unreachable machine gets its own wording; the state it was in
            // is still whatever CMMachineStatus last reported.
            if (!this.machineOfflineReported) {
                this.machineOfflineReported = true;
                this.log.info(
                    'Die Maschine ist derzeit nicht über die Cloud erreichbar; ' +
                        'die betroffenen Datenpunkte behalten ihre letzten Werte.',
                );
            }
            return;
        }
        if (this.partialDashboardReported) {
            return;
        }
        this.partialDashboardReported = true;
        // The widget codes are structure, not content: no measured value, no
        // serial number, nothing from the account. They are what tells us next
        // time whether the cloud changed its answer or the machine simply rests.
        this.log.info(
            `Die Cloud liefert derzeit keine Boiler-Daten (${absentWidgets.join(', ')}); ` +
                'die betroffenen Datenpunkte behalten ihre letzten Werte. ' +
                `Gelieferte Widgets: ${[...widgets.keys()].sort().join(', ') || 'keine'}.`,
        );
    }

    async reportMachineOffline(missingWidgets) {
        if (!this.machineOfflineReported) {
            this.machineOfflineReported = true;
            this.log.info(
                'Die Maschine ist derzeit nicht über die Cloud erreichbar; die zuletzt bekannten Werte bleiben stehen. ' +
                    `Fehlende Daten: ${missingWidgets.join(', ')}.`,
            );
        }
        await Promise.all([
            this.setStateAsync('device.cloudConnected', false, true),
            this.setStateAsync('status.lastUpdate', Date.now(), true),
        ]);
    }

    activateMode(mode) {
        this.modeTransactionsPending += 1;
        const operation = async () => {
            // Cappuccino is the normal state, espresso is a one-off: the steam
            // boiler comes back on by itself once the machine reaches standby.
            const withSteam = mode === 'cappuccino';
            await this.runControlCommand('power', true);
            const restore = !withSteam && this.readBooleanConfig('espressoRestoreSteam');
            if (restore) {
                // Arm and persist the safety net before switching steam off. If the
                // state database rejects this write, steam remains untouched.
                await this.setSteamRestorePending(true, {
                    waitForPowerOn: this.lastPowerState !== true,
                });
            }
            await this.runControlCommand('steam', withSteam);
            if (!restore) {
                await this.setSteamRestorePending(false);
            }
            this.log.info(`Mode ${mode} activated${restore ? '; steam will be restored on standby' : ''}.`);
        };

        // A mode spans power, marker persistence and steam. It shares the queue
        // with single commands, so a direct steam request issued while this
        // transaction waits for its power step runs after it and keeps the last
        // word - the steps inside call runControlCommand and therefore do not
        // wait for the queue this transaction already holds.
        const result = this.commandQueue.then(operation, operation);
        const tracked = result.finally(() => {
            this.modeTransactionsPending = Math.max(0, this.modeTransactionsPending - 1);
        });
        this.commandQueue = tracked.catch(() => {});
        return tracked;
    }

    setSteamRestorePending(pending, { waitForPowerOn = false, expectedGeneration = null } = {}) {
        const desired = pending === true;
        const operation = async () => {
            if (expectedGeneration !== null && this.steamRestoreGeneration !== expectedGeneration) {
                return false;
            }
            // Persist first: an espresso mode does not switch steam off until
            // its safety net is durable, and a restore marker stays armed when
            // clearing it fails.
            await this.setStateAsync('control.steamRestorePending', desired, true);
            this.steamRestorePending = desired;
            this.steamRestoreWaitsForPowerOn = desired && waitForPowerOn === true;
            this.steamRestoreGeneration += 1;
            return true;
        };

        // Marker writes are a transaction of their own. Without this queue, an
        // old standby restore could persist false after a concurrent espresso
        // mode had already persisted its new true marker.
        const result = this.steamRestoreMarkerQueue.then(operation, operation);
        this.steamRestoreMarkerQueue = result.catch(() => {});
        return result;
    }

    restoreSteamAfterStandby() {
        if (
            this.stopping ||
            !this.steamRestorePending ||
            this.modeTransactionsPending > 0 ||
            this.steamRestoreAwaitingConfirmation
        ) {
            return Promise.resolve(false);
        }
        if (this.steamRestorePromise) {
            return this.steamRestorePromise;
        }

        const restoreGeneration = this.steamRestoreGeneration;
        const operation = Promise.resolve().then(async () => {
            try {
                // The decision belongs into the queue slot, not in front of it:
                // between this call and its turn a mode transaction can take
                // over the steam state, and switching steam on now would undo
                // it. A changed generation means exactly that.
                const sent = await this.enqueueCommand(async () => {
                    if (
                        this.stopping ||
                        !this.steamRestorePending ||
                        this.modeTransactionsPending > 0 ||
                        this.steamRestoreGeneration !== restoreGeneration
                    ) {
                        return false;
                    }
                    this.lastSteamRestoreAttempt = Date.now();
                    await this.runControlCommand('steam', true);
                    return true;
                });
                if (!sent) {
                    this.log.debug('A newer mode transaction superseded the pending standby steam restore.');
                    return false;
                }
                // Accepted is not executed. The marker stays armed until a
                // dashboard reports steam as enabled; until then this flag only
                // keeps the same poll from sending the command twice.
                this.steamRestoreAwaitingConfirmation = true;
                this.log.debug('The standby steam restore was accepted by the cloud and awaits confirmation.');
                return true;
            } catch (error) {
                // The flag deliberately survives a failure: clearing it first
                // would silently drop the restore.
                await this.handleError(error, 'Dampfboiler konnte nach dem Standby nicht wieder aktiviert werden', {
                    setDisconnected: false,
                });
                this.log.warn('The steam restore stays pending and is retried at the next standby.');
                return false;
            }
        });
        const tracked = operation.finally(() => {
            if (this.steamRestorePromise === tracked) {
                this.steamRestorePromise = null;
            }
        });
        this.steamRestorePromise = tracked;
        return tracked;
    }

    scheduleStatisticsPolling() {
        this.clearStatisticsTimer();
        if (this.stopping || !this.isStatisticsEnabled()) {
            return;
        }
        const generation = this.statisticsScheduleGeneration;
        const intervalMs = this.statisticsIntervalSeconds() * 1000;
        // Recursive timeout instead of an interval: a slow cloud answer must
        // never cause two overlapping statistics runs.
        const run = async () => {
            this.statisticsTimer = null;
            await this.refreshStatistics({ reason: 'schedule' });
            if (!this.stopping && generation === this.statisticsScheduleGeneration && this.isStatisticsEnabled()) {
                this.statisticsTimer = this.setTimeout(() => {
                    void run();
                }, intervalMs);
            }
        };
        this.statisticsTimer = this.setTimeout(() => {
            void run();
        }, intervalMs);
    }

    clearStatisticsTimer() {
        this.statisticsScheduleGeneration += 1;
        if (this.statisticsTimer) {
            this.clearTimeout(this.statisticsTimer);
            this.statisticsTimer = null;
        }
    }

    clearPostBrewTimer() {
        if (this.postBrewTimer) {
            this.clearTimeout(this.postBrewTimer);
            this.postBrewTimer = null;
        }
    }

    clearStatisticsTimers() {
        this.clearStatisticsTimer();
        this.clearPostBrewTimer();
        this.statisticsQueued = false;
    }

    schedulePostBrewStatisticsRefresh() {
        if (this.stopping || !this.isStatisticsEnabled()) {
            return;
        }
        // Debounces several quick transitions into a single refresh.
        this.clearPostBrewTimer();
        this.postBrewTimer = this.setTimeout(() => {
            this.postBrewTimer = null;
            void this.refreshStatistics({ reason: 'post-brew' });
        }, POST_BREW_STATISTICS_DELAY_MS);
    }

    sanitizeErrorText(error) {
        // A cloud response body may carry credentials, so only an explicit
        // allow list of diagnostic fields is ever quoted, never the whole body.
        const base = error?.message ? String(error.message) : String(error);
        const details = safeErrorBodyDetails(error?.responseBody);
        const combined = `${base}${details}`;
        const withoutSerial = this.serialNumber ? combined.split(this.serialNumber).join('<serial>') : combined;
        return withoutSerial.length > ERROR_TEXT_LIMIT ? `${withoutSerial.slice(0, ERROR_TEXT_LIMIT)}…` : withoutSerial;
    }

    statisticsErrorText(error) {
        return this.sanitizeErrorText(error);
    }

    async refreshStatistics({ reason = 'schedule' } = {}) {
        if (this.stopping || !this.isStatisticsEnabled() || !this.client || !this.serialNumber) {
            return false;
        }
        if (this.statisticsInProgress) {
            // At most one follow-up run is remembered, never a growing queue.
            this.statisticsQueued = true;
            return false;
        }

        this.statisticsInProgress = true;
        try {
            return await this.runStatisticsRefresh(reason);
        } catch (error) {
            if (this.stopping) {
                return false;
            }
            // A statistics failure must never escape into the caller and must
            // never touch info.connection.
            this.log.error(`Statistikabruf fehlgeschlagen: ${this.statisticsErrorText(error)}`);
            return false;
        } finally {
            this.statisticsInProgress = false;
            if (this.statisticsQueued && !this.stopping) {
                this.statisticsQueued = false;
                queueMicrotask(() => {
                    void this.refreshStatistics({ reason: 'queued' });
                });
            }
        }
    }

    async runStatisticsRefresh(reason) {
        if (this.stopping) {
            return false;
        }
        const days = this.statisticsDays();
        await this.setStateAsync('statistics.lastAttempt', Date.now(), true);
        if (this.stopping) {
            return false;
        }

        const settled = await Promise.allSettled([
            this.client.getCoffeeAndFlushCounter(this.serialNumber),
            this.client.getLastCoffee(this.serialNumber, days),
        ]);
        if (this.stopping) {
            return false;
        }

        const failures = [];
        const readResult = (index, label, parse) => {
            const entry = settled[index];
            if (!entry) {
                return null;
            }
            if (entry.status === 'rejected') {
                failures.push(`${label}: ${this.statisticsErrorText(entry.reason)}`);
                return null;
            }
            try {
                return parse(entry.value);
            } catch (error) {
                failures.push(`${label}: ${this.statisticsErrorText(error)}`);
                return null;
            }
        };

        const counter = readResult(0, 'Zähler', output => parseCoffeeAndFlushCounter(output));
        const recent = readResult(1, 'Letzte Bezüge', output => parseLastCoffees(output, null));

        await this.applyStatistics({ counter, recent });
        if (this.stopping) {
            return false;
        }

        const complete = counter !== null && recent !== null;
        if (failures.length === 0) {
            this.lastStatisticsErrorText = null;
            await this.setStateAsync('statistics.lastError', '', true);
            if (this.stopping) {
                return false;
            }
        } else {
            const summary = failures.join(' | ');
            await this.setStateAsync('statistics.lastError', summary, true);
            if (this.stopping) {
                return false;
            }
            // Identical repeating failures must not flood the log each interval.
            if (summary !== this.lastStatisticsErrorText) {
                this.lastStatisticsErrorText = summary;
                this.log.warn(`Statistikabruf (${reason}) unvollständig: ${summary}`);
            }
        }

        if (counter !== null && recent !== null) {
            await this.setStateAsync('statistics.lastUpdate', Date.now(), true);
        }
        return complete;
    }

    async applyStatistics({ counter, recent }) {
        if (this.stopping) {
            return false;
        }
        const updates = [
            this.setStateAsync('statistics.counterAvailable', counter !== null, true),
            this.setStateAsync('statistics.recentAvailable', recent !== null, true),
            this.setStateAsync('statistics.available', counter !== null && recent !== null, true),
        ];

        // Only successful parts are written; a failure keeps the previous values
        // instead of overwriting them with zeroes.
        if (counter !== null) {
            updates.push(this.setStateAsync('statistics.totalCoffee', counter.totalCoffee, true));
            updates.push(this.setStateAsync('statistics.totalFlush', counter.totalFlush, true));
        }
        await Promise.all(updates);
        if (this.stopping) {
            return false;
        }

        if (recent !== null) {
            // The slots show the configured number; the notifications get the
            // complete list so a burst of extractions is not truncated away.
            await this.applyRecentEspressos(recent.slice(0, this.statisticsMaxEntries()));
            if (this.stopping) {
                return false;
            }
            await this.notifyAboutNewExtractions(recent, counter);
        }
        return true;
    }

    // Resolves false when the adapter is unloading. The timer belongs to the
    // adapter, so js-controller clears it instead of finding a stray one.
    waitBeforeNotification(delayMs) {
        if (this.stopping) {
            return Promise.resolve(false);
        }
        if (!Number.isFinite(delayMs) || delayMs <= 0) {
            return Promise.resolve(true);
        }
        return new Promise(resolve => {
            this.notificationGapTimer = this.setTimeout(() => {
                this.notificationGapTimer = null;
                resolve(!this.stopping);
            }, delayMs);
            if (!this.notificationGapTimer) {
                resolve(false);
            }
        });
    }

    async notifyAboutNewExtractions(entries, counter) {
        if (this.stopping || !this.readBooleanConfig('notificationsEnabled')) {
            return false;
        }
        const horizon = Date.now() + EXTRACTION_FUTURE_TOLERANCE_MS;
        const plausible = entries.filter(entry => entry.time <= horizon);
        if (plausible.length < entries.length) {
            this.log.warn(
                `${entries.length - plausible.length} Bezug/Bezüge mit einem Zeitstempel weit in der Zukunft ` +
                    'wurden für Benachrichtigungen ignoriert.',
            );
        }
        const newest = plausible[0] || null;
        if (!newest) {
            return false;
        }

        // The first run after a restart only remembers where we are, so old
        // extractions are never announced again.
        if (this.lastNotifiedExtraction === null) {
            this.lastNotifiedExtraction = newest.time;
            await this.setStateAsync('notifications.lastNotified', newest.time, true);
            return false;
        }

        // Oldest first: progress is persisted after every single message, so a
        // failure in the middle cannot skip the extractions behind it.
        const pending = plausible
            .filter(entry => entry.time > this.lastNotifiedExtraction)
            .sort((left, right) => left.time - right.time);
        if (pending.length === 0) {
            return false;
        }

        const machineState = await this.getStateAsync('device.name');
        if (this.stopping) {
            return false;
        }
        const machine = typeof machineState?.val === 'string' ? machineState.val : '';
        const service = String(this.config.notificationService || '');
        for (const [index, entry] of pending.entries()) {
            if (this.stopping) {
                return false;
            }
            // Only services that need it are slowed down, and only between
            // messages - a single extraction never waits.
            if (!(await this.waitBeforeNotification(messageGapMs(service, index)))) {
                return false;
            }
            const text = buildMessage(this.config.notificationTemplate, {
                extractionSeconds: entry.extractionSeconds,
                time: entry.time,
                timeIso: entry.timeIso,
                doseMode: entry.doseMode,
                doseIndex: entry.doseIndex,
                totalCoffee: counter?.totalCoffee,
                totalFlush: counter?.totalFlush,
                machine,
            });
            if (!(await this.sendNotification(text))) {
                // Stop here; the remaining entries stay unannounced and are
                // retried on the next statistics run.
                return false;
            }
            if (this.stopping) {
                return false;
            }
            this.lastNotifiedExtraction = entry.time;
            await this.setStateAsync('notifications.lastNotified', entry.time, true);
        }
        return true;
    }

    async sendNotification(text) {
        if (this.stopping) {
            return false;
        }
        try {
            const { instance, command, message } = buildNotification({
                service: String(this.config.notificationService || 'telegram'),
                instance: this.config.notificationInstance,
                recipient: this.config.notificationRecipient,
                title: this.config.notificationTitle,
                text,
            });
            if (command) {
                await this.sendToAsync(instance, command, message);
            } else {
                await this.sendToAsync(instance, message);
            }
            if (this.stopping) {
                return false;
            }
            await Promise.all([
                this.setStateAsync('notifications.lastMessage', text, true),
                this.setStateAsync('notifications.lastError', '', true),
            ]);
            if (this.stopping) {
                return false;
            }
            return true;
        } catch (error) {
            if (this.stopping) {
                return false;
            }
            // A messenger problem must not affect the machine or the statistics.
            const reason = this.statisticsErrorText(error);
            this.log.warn(`Benachrichtigung konnte nicht gesendet werden: ${reason}`);
            await this.setStateAsync('notifications.lastError', reason, true);
            return false;
        }
    }

    async onMessage(obj) {
        // Serves the "send test message" button of the Admin configuration.
        if (!isRecord(obj) || obj.command !== 'testNotification') {
            return;
        }

        let response;
        if (!this.readBooleanConfig('notificationsEnabled')) {
            response = { error: 'Benachrichtigungen sind nicht aktiviert. Bitte den Haken setzen und speichern.' };
        } else if (!String(this.config.notificationInstance || '').trim()) {
            response = { error: 'Es ist keine Ziel-Instanz eingetragen, zum Beispiel telegram.0.' };
        } else if (await this.sendTestNotification()) {
            response = { result: 'Testnachricht wurde gesendet.' };
        } else {
            const lastError = await this.getStateAsync('notifications.lastError');
            const reason = typeof lastError?.val === 'string' && lastError.val ? lastError.val : 'unbekannter Fehler';
            response = { error: `Senden fehlgeschlagen: ${reason}` };
        }

        if (obj.callback) {
            this.sendTo(obj.from, obj.command, response, obj.callback);
        }
    }

    async sendTestNotification() {
        // Uses the newest real extraction when there is one; otherwise sample
        // values, so delivery can be verified before the first espresso.
        const [valid, seconds, time, timeIso, doseMode, doseIndex, totalCoffee, totalFlush, name] = await Promise.all([
            this.getStateAsync('statistics.lastEspresso.valid'),
            this.getStateAsync('statistics.lastEspresso.extractionSeconds'),
            this.getStateAsync('statistics.lastEspresso.time'),
            this.getStateAsync('statistics.lastEspresso.timeIso'),
            this.getStateAsync('statistics.lastEspresso.doseMode'),
            this.getStateAsync('statistics.lastEspresso.doseIndex'),
            this.getStateAsync('statistics.totalCoffee'),
            this.getStateAsync('statistics.totalFlush'),
            this.getStateAsync('device.name'),
        ]);

        const hasRealShot = valid?.val === true && typeof seconds?.val === 'number';
        const now = Date.now();
        const values = hasRealShot
            ? {
                  extractionSeconds: seconds.val,
                  time: typeof time?.val === 'number' ? time.val : now,
                  timeIso: typeof timeIso?.val === 'string' ? timeIso.val : new Date(now).toISOString(),
                  doseMode: typeof doseMode?.val === 'string' ? doseMode.val : '',
                  doseIndex: typeof doseIndex?.val === 'string' ? doseIndex.val : '',
              }
            : {
                  extractionSeconds: 25.4,
                  time: now,
                  timeIso: new Date(now).toISOString(),
                  doseMode: 'Continuous',
                  doseIndex: 'Continuous',
              };

        const text = buildMessage(this.config.notificationTemplate, {
            ...values,
            totalCoffee: typeof totalCoffee?.val === 'number' ? totalCoffee.val : undefined,
            totalFlush: typeof totalFlush?.val === 'number' ? totalFlush.val : undefined,
            machine: typeof name?.val === 'string' ? name.val : '',
        });

        const prefix = hasRealShot ? '[Test] ' : '[Test, Beispielwerte] ';
        const sent = await this.sendNotification(`${prefix}${text}`);
        if (sent) {
            this.log.info('Test notification sent.');
        }
        return sent;
    }

    async applyRecentEspressos(entries) {
        const updates = [
            this.setStateAsync('statistics.recent.count', entries.length, true),
            this.setStateAsync('statistics.recent.slotCount', this.statisticsSlotCount, true),
            this.setStateAsync('statistics.recent.json', JSON.stringify(entries), true),
        ];

        const newest = entries[0] || null;
        updates.push(...this.espressoStateUpdates('statistics.lastEspresso', newest));

        for (let slot = 1; slot <= this.statisticsSlotCount; slot += 1) {
            const id = `statistics.recent.${LaMarzoccoAdapter.espressoSlotId(slot)}`;
            // Unused slots are emptied so no stale extraction survives.
            updates.push(...this.espressoStateUpdates(id, entries[slot - 1] || null));
        }

        await Promise.all(updates);
    }

    espressoStateUpdates(prefix, entry) {
        const values = entry
            ? {
                  valid: true,
                  time: entry.time,
                  timeIso: entry.timeIso,
                  extractionSeconds: entry.extractionSeconds,
                  doseMode: entry.doseMode,
                  doseIndex: entry.doseIndex,
                  doseValueNumerator: entry.doseValueNumerator === null ? '' : entry.doseValueNumerator,
              }
            : EMPTY_ESPRESSO_FIELDS;
        return Object.entries(values).map(([key, value]) => this.setStateAsync(`${prefix}.${key}`, value, true));
    }

    async removeObsoleteObjects() {
        // The daily trend was dropped in 0.5.0. Leaving its states behind would
        // keep showing values that are never updated again.
        for (const id of OBSOLETE_OBJECT_IDS) {
            try {
                if (await this.getObjectAsync(id)) {
                    await this.delObjectAsync(id);
                    this.log.info(`Removed obsolete object ${id}.`);
                }
            } catch {
                // A leftover object is cosmetic; never let it block the start.
            }
        }
    }

    async blankObsoleteEspressoSlots() {
        // A reduced slot count must not leave stale values behind, but foreign
        // objects are never deleted here.
        for (let slot = this.statisticsSlotCount + 1; slot <= STATISTICS_MAX_SLOTS; slot += 1) {
            const id = `statistics.recent.${LaMarzoccoAdapter.espressoSlotId(slot)}`;
            let existing;
            try {
                existing = await this.getObjectAsync(`${id}.valid`);
            } catch {
                existing = null;
            }
            if (existing) {
                await Promise.all(this.espressoStateUpdates(id, null));
            }
        }
    }

    async onStateChange(id, state) {
        if (!state || state.ack || this.stopping) {
            return;
        }

        const localId = id.startsWith(`${this.namespace}.`) ? id.slice(this.namespace.length + 1) : id;
        try {
            if (localId === 'commands.refresh') {
                const requested = normalizeBoolean(state.val, localId);
                await this.setStateAsync('commands.refresh', false, true);
                if (!requested) {
                    return;
                }
                if (!this.client || !this.serialNumber) {
                    await this.initializeConnection();
                    return;
                }
                await this.pollDashboard();
                return;
            }

            if (localId === 'commands.refreshStatistics') {
                const requested = normalizeBoolean(state.val, localId);
                await this.setStateAsync('commands.refreshStatistics', false, true);
                if (!requested) {
                    return;
                }
                if (!this.isStatisticsEnabled()) {
                    this.log.warn(
                        'Ignoring commands.refreshStatistics: statistics are disabled in the adapter configuration.',
                    );
                    return;
                }
                if (!this.client || !this.serialNumber) {
                    await this.initializeConnection();
                    return;
                }
                await this.refreshStatistics({ reason: 'manual' });
                return;
            }

            if (localId === 'commands.testNotification') {
                const requested = normalizeBoolean(state.val, localId);
                await this.setStateAsync('commands.testNotification', false, true);
                if (!requested) {
                    return;
                }
                if (!this.readBooleanConfig('notificationsEnabled')) {
                    this.log.warn(
                        'Ignoring commands.testNotification: notifications are disabled in the adapter configuration.',
                    );
                    await this.setStateAsync(
                        'notifications.lastError',
                        'Benachrichtigungen sind in der Adapterkonfiguration nicht aktiviert.',
                        true,
                    );
                    return;
                }
                await this.sendTestNotification();
                return;
            }

            if (localId === 'commands.modeEspresso' || localId === 'commands.modeCappuccino') {
                const requested = normalizeBoolean(state.val, localId);
                await this.setStateAsync(localId, false, true);
                if (!requested) {
                    return;
                }
                if (!this.client || !this.serialNumber) {
                    this.log.warn(`Ignoring ${localId}: there is no cloud connection yet.`);
                    await this.setError(
                        `Befehl ${localId} verworfen: Es besteht noch keine Verbindung zur La-Marzocco-Cloud.`,
                    );
                    return;
                }
                await this.activateMode(localId === 'commands.modeEspresso' ? 'espresso' : 'cappuccino');
                return;
            }

            if (!this.client || !this.serialNumber) {
                this.log.warn(`Ignoring ${localId}: there is no cloud connection yet.`);
                await this.setError(
                    `Befehl ${localId} verworfen: Es besteht noch keine Verbindung zur La-Marzocco-Cloud.`,
                );
                return;
            }
            if (localId === 'control.power') {
                const desired = normalizeBoolean(state.val, localId);
                await this.executeControlCommand('power', desired);
                return;
            }
            if (localId === 'control.steam') {
                const desired = normalizeBoolean(state.val, localId);
                await this.executeControlCommand('steam', desired);
                return;
            }
        } catch (error) {
            await this.handleError(error, `Befehl ${localId} fehlgeschlagen`, {
                setDisconnected: !(error instanceof TypeError),
            });
            await this.pollDashboard({ clearError: false });
        }
    }

    // The cloud call itself, without queueing. Only a caller that already holds
    // the command queue may use it directly - that is how a mode transaction
    // runs its power and steam steps without waiting for the queue it occupies.
    async runControlCommand(control, desired) {
        {
            if (this.stopping || !this.client || !this.serialNumber) {
                throw new Error('Adapter ist noch nicht bereit.');
            }
            if (control === 'power') {
                await this.client.setPower(this.serialNumber, desired);
            } else if (control === 'steam') {
                await this.client.setSteam(this.serialNumber, desired);
            } else {
                throw new Error(`Unbekannte Steuerung: ${control}`);
            }
            if (this.stopping) {
                throw new Error('Der Adapter wird beendet.');
            }
            // Accepted, not executed. The control state keeps reporting what the
            // machine last said; the verification poll below writes the truth.
            // Without this a command sent to a machine that is off at its main
            // switch would read as success until the next interval.
            this.pendingCommand = { control, desired, sentAt: Date.now() };
            await this.setStateAsync(
                'commands.lastResult',
                `${control}=${desired}: angenommen, Bestätigung steht aus`,
                true,
            );
            if (!this.stopping) {
                this.scheduleCommandRefresh();
            }
        }
    }

    executeControlCommand(control, desired) {
        return this.enqueueCommand(() => this.runControlCommand(control, desired));
    }

    // Every user-visible action - a single command as much as a whole mode -
    // goes through this one queue, so a later request can never overtake an
    // earlier one and decide the final state before it.
    enqueueCommand(operation) {
        const result = this.commandQueue.then(operation, operation);
        this.commandQueue = result.catch(() => {});
        return result;
    }

    // Called with every fresh observation. A command counts as executed only
    // when the machine reports the requested value; until the window expires it
    // may still be on its way, and after that it has demonstrably not happened.
    async evaluatePendingCommand(observed) {
        const pending = this.pendingCommand;
        if (!pending) {
            return;
        }
        const value = observed[pending.control];
        if (value === pending.desired) {
            this.pendingCommand = null;
            await this.setStateAsync('commands.lastResult', `${pending.control}=${pending.desired}: bestätigt`, true);
            return;
        }
        if (value === null || value === undefined) {
            // Not reported in this answer - that is no evidence either way.
            return;
        }
        if (Date.now() - pending.sentAt < COMMAND_CONFIRMATION_TIMEOUT_MS) {
            return;
        }
        this.pendingCommand = null;
        const message =
            `Befehl ${pending.control}=${pending.desired} wurde von der Cloud angenommen, ` +
            'aber von der Maschine nicht ausgeführt. Ist sie am Hauptschalter eingeschaltet und im Netz?';
        this.log.warn(message);
        await Promise.all([
            this.setStateAsync('commands.lastResult', `${pending.control}=${pending.desired}: nicht ausgeführt`, true),
            this.setError(message),
        ]);
    }

    scheduleCommandRefresh() {
        if (this.stopping) {
            return;
        }
        if (this.commandRefreshTimer) {
            this.clearTimeout(this.commandRefreshTimer);
        }
        this.commandRefreshTimer = this.setTimeout(() => {
            this.commandRefreshTimer = null;
            if (!this.stopping) {
                void this.pollDashboard();
            }
        }, 2500);
    }

    async startHttpApi() {
        if (this.stopping) {
            return false;
        }
        await this.setStateAsync('info.httpApiUrl', '', true);
        if (this.stopping) {
            return false;
        }
        if (!this.readBooleanConfig('httpEnabled')) {
            return true;
        }
        const token = String(this.config.apiToken || '');
        if (token.length < 24) {
            throw new HttpConfigurationError(
                'HTTP-Steuerung ist aktiviert, aber das API-Token ist kürzer als 24 Zeichen.',
            );
        }

        const bind = normalizeHttpBind(this.config.httpBind);
        const configuredPort = this.config.httpPort;
        const port =
            configuredPort === undefined || configuredPort === null || configuredPort === ''
                ? 32123
                : Number(configuredPort);
        if (!Number.isInteger(port) || port < 1024 || port > 65535) {
            throw new HttpConfigurationError('Der HTTP-Port muss eine ganze Zahl zwischen 1024 und 65535 sein.');
        }

        const server = http.createServer((request, response) => {
            void this.handleHttpRequest(request, response).catch(error => {
                this.log.error(`Unhandled HTTP API request error: ${this.sanitizeErrorText(error)}`);
                if (!response.headersSent && !response.writableEnded) {
                    response.statusCode = 500;
                    response.setHeader('Content-Type', 'application/json; charset=utf-8');
                    response.end(JSON.stringify({ ok: false, error: 'internal_error' }));
                } else {
                    response.destroy?.();
                }
            });
        });
        server.requestTimeout = HTTP_REQUEST_TIMEOUT_MS;
        server.headersTimeout = Math.min(10_000, HTTP_REQUEST_TIMEOUT_MS);
        server.keepAliveTimeout = 5_000;
        this.httpServer = server;
        server.on('error', error => {
            this.log.error(`HTTP API error: ${error.message}`);
        });

        try {
            await new Promise((resolve, reject) => {
                server.once('error', reject);
                server.listen(port, bind, () => {
                    server.off('error', reject);
                    resolve();
                });
            });
            if (this.stopping) {
                throw new Error('Der Adapter wird beendet.');
            }
            await this.setStateAsync('info.httpApiUrl', buildHttpApiUrl(resolveApiHost(bind), port), true);
            if (this.stopping || this.httpServer !== server || !server.listening) {
                throw new Error('Der Adapter wird beendet.');
            }
            this.log.info(`Local HTTP API listening on ${bind}:${port}.`);
            return true;
        } catch (error) {
            await this.closeHttpServerInstance(server);
            try {
                await this.setStateAsync('info.httpApiUrl', '', true);
            } catch (stateError) {
                this.log.warn(
                    `Could not clear info.httpApiUrl after HTTP startup failed: ${this.sanitizeErrorText(stateError)}`,
                );
            }
            throw error;
        }
    }

    startHttpApiResilient() {
        if (this.stopping) {
            return Promise.resolve(false);
        }
        if (this.httpServer?.listening) {
            this.clearHttpRetryTimer();
            return Promise.resolve(true);
        }
        if (this.httpStartPromise) {
            return this.httpStartPromise;
        }

        const operation = Promise.resolve()
            .then(() => this.startHttpApi())
            .then(started => {
                if (started) {
                    this.clearHttpRetryTimer();
                }
                return started;
            })
            .catch(async error => {
                await this.handleError(error, 'HTTP-API konnte nicht gestartet werden', {
                    setDisconnected: false,
                    source: 'http',
                });
                if (!this.stopping && !(error instanceof HttpConfigurationError)) {
                    this.scheduleHttpRetry();
                }
                return false;
            });
        const tracked = operation.finally(() => {
            if (this.httpStartPromise === tracked) {
                this.httpStartPromise = null;
            }
        });
        this.httpStartPromise = tracked;
        return tracked;
    }

    scheduleHttpRetry() {
        if (this.stopping || this.httpRetryTimer || !this.readBooleanConfig('httpEnabled')) {
            return;
        }
        this.log.warn(`Retrying the local HTTP API in ${Math.round(HTTP_RETRY_DELAY_MS / 1000)} seconds.`);
        this.httpRetryTimer = this.setTimeout(() => {
            this.httpRetryTimer = null;
            void this.startHttpApiResilient();
        }, HTTP_RETRY_DELAY_MS);
    }

    clearHttpRetryTimer() {
        if (this.httpRetryTimer) {
            this.clearTimeout(this.httpRetryTimer);
            this.httpRetryTimer = null;
        }
    }

    httpRoutes() {
        // One route table: the method is part of the contract, so a switching
        // endpoint can never be triggered by a GET or a prefetching HEAD.
        return {
            '/api/power/on': {
                method: 'POST',
                control: true,
                run: () => this.executeControlCommand('power', true),
                body: { power: true },
            },
            '/api/power/off': {
                method: 'POST',
                control: true,
                run: () => this.executeControlCommand('power', false),
                body: { power: false },
            },
            '/api/steam/on': {
                method: 'POST',
                control: true,
                run: () => this.executeControlCommand('steam', true),
                body: { steam: true },
            },
            '/api/steam/off': {
                method: 'POST',
                control: true,
                run: () => this.executeControlCommand('steam', false),
                body: { steam: false },
            },
            '/api/mode/espresso': {
                method: 'POST',
                control: true,
                run: () => this.activateMode('espresso'),
                body: { mode: 'espresso', power: true, steam: false },
            },
            '/api/mode/cappuccino': {
                method: 'POST',
                control: true,
                run: () => this.activateMode('cappuccino'),
                body: { mode: 'cappuccino', power: true, steam: true },
            },
            '/api/status': { method: 'GET', run: () => this.readStatusPayload() },
        };
    }

    async readStatusPayload() {
        const [power, steam, ready, heating] = await Promise.all([
            this.getStateAsync('control.power'),
            this.getStateAsync('control.steam'),
            this.getStateAsync('status.ready'),
            this.getStateAsync('status.heating'),
        ]);
        return {
            serialNumber: this.serialNumber,
            power: power?.val === true,
            steam: steam?.val === true,
            ready: ready?.val === true,
            heating: heating?.val === true,
            steamRestorePending: this.steamRestorePending,
        };
    }

    isAuthorizedRequest(request) {
        // Header only: a token in the query string would end up in browser
        // history, proxy logs and referrer headers.
        const authorization = String(request.headers?.authorization || '');
        const bearer = /^Bearer ([^\s]+)$/i.exec(authorization)?.[1] || '';
        const supplied = bearer || String(request.headers?.['x-api-token'] || '');
        const expected = String(this.config.apiToken || '');
        const suppliedHash = crypto.createHash('sha256').update(supplied).digest();
        const expectedHash = crypto.createHash('sha256').update(expected).digest();
        return supplied.length > 0 && expected.length > 0 && crypto.timingSafeEqual(suppliedHash, expectedHash);
    }

    async handleHttpRequest(request, response) {
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Content-Type-Options', 'nosniff');

        const send = (statusCode, payload) => {
            response.statusCode = statusCode;
            response.end(JSON.stringify(payload));
        };

        try {
            let parsedUrl;
            try {
                parsedUrl = new URL(request.url || '/', 'http://localhost');
            } catch {
                send(400, { ok: false, error: 'bad_request' });
                return;
            }
            const contentLength = request.headers?.['content-length'];
            const hasTransferEncoding = request.headers?.['transfer-encoding'] !== undefined;
            const hasRequestBody =
                hasTransferEncoding ||
                (contentLength !== undefined && (!/^\d+$/.test(String(contentLength)) || Number(contentLength) > 0));
            if (hasRequestBody) {
                // Start draining immediately even when authentication or route
                // validation rejects the request first. Closing the connection
                // prevents a slow unauthenticated body from occupying it.
                response.setHeader('Connection', 'close');
                request.resume?.();
            }
            if (parsedUrl.searchParams.has('token')) {
                send(401, { ok: false, error: 'unauthorized' });
                return;
            }
            if (!this.isAuthorizedRequest(request)) {
                send(401, { ok: false, error: 'unauthorized' });
                return;
            }

            const route = this.httpRoutes()[parsedUrl.pathname];
            if (!route) {
                send(404, { ok: false, error: 'not_found' });
                return;
            }
            if (request.method !== route.method) {
                response.setHeader('Allow', route.method);
                send(405, { ok: false, error: 'method_not_allowed' });
                return;
            }
            if (hasRequestBody) {
                send(413, { ok: false, error: 'request_body_not_allowed' });
                return;
            }
            if (!this.client || !this.serialNumber) {
                send(503, { ok: false, error: 'adapter_not_ready' });
                return;
            }

            if (route.control && this.httpPendingCommands >= HTTP_MAX_PENDING_COMMANDS) {
                send(429, { ok: false, error: 'too_many_requests' });
                return;
            }
            if (route.control) {
                this.httpPendingCommands += 1;
            }
            try {
                const result = await route.run();
                send(200, { ok: true, ...(route.body || {}), ...(result || {}) });
            } finally {
                if (route.control) {
                    this.httpPendingCommands -= 1;
                }
            }
        } catch (error) {
            // The client gets a code only. The sanitised detail stays in the log
            // and in info.lastError, where it cannot leak to the network.
            await this.handleError(error, 'HTTP-Befehl fehlgeschlagen', { setDisconnected: false });
            send(500, { ok: false, error: 'internal_error' });
        }
    }

    async setConnectionState(connected) {
        // Writing a state whose object does not exist makes js-controller warn.
        // That happens while the instance is being deleted, and when object
        // creation itself failed - in both cases the write is pointless anyway.
        if (!this.objectsReady) {
            return;
        }
        await this.setStateAsync('info.connection', connected, true);
    }

    async setError(message, source = 'cloud') {
        if (!this.objectsReady) {
            return;
        }
        // A successful poll may only clear what the poll itself caused. An HTTP
        // configuration error survives it, because nothing about it was fixed.
        this.lastErrorSource = source;
        await this.setStateAsync('info.lastError', String(message), true);
    }

    async handleError(error, prefix, { setDisconnected = true, source = 'cloud' } = {}) {
        const message = `${prefix}: ${this.sanitizeErrorText(error)}`;
        if (this.stopping) {
            this.log.debug(`${message} (ignored during shutdown)`);
            return;
        }
        this.errorGeneration += 1;
        this.log.error(message);
        if (setDisconnected) {
            try {
                await this.setConnectionState(false);
            } catch (stateError) {
                this.log.warn(
                    `Could not update info.connection while handling an error: ${this.sanitizeErrorText(stateError)}`,
                );
            }
        }
        try {
            await this.setError(message, source);
        } catch (stateError) {
            this.log.warn(
                `Could not update info.lastError while handling an error: ${this.sanitizeErrorText(stateError)}`,
            );
        }
    }

    closeHttpServerInstance(server) {
        if (!server) {
            return Promise.resolve();
        }
        if (this.httpServer === server) {
            this.httpServer = null;
        }
        return new Promise(resolve => {
            let settled = false;
            const finish = () => {
                if (!settled) {
                    settled = true;
                    resolve();
                }
            };
            try {
                server.close(finish);
                server.closeAllConnections?.();
                if (!server.listening) {
                    finish();
                }
            } catch {
                finish();
            }
        });
    }

    onUnload(callback) {
        let callbackCalled = false;
        let shutdownTimer;
        const done = () => {
            if (!callbackCalled) {
                callbackCalled = true;
                if (shutdownTimer) {
                    clearTimeout(shutdownTimer);
                    shutdownTimer = null;
                }
                callback();
            }
        };

        try {
            this.stopping = true;
            this.pollQueued = false;
            this.queuedPollClearError = true;
            if (this.pollTimer) {
                this.clearInterval(this.pollTimer);
                this.pollTimer = null;
            }
            if (this.commandRefreshTimer) {
                this.clearTimeout(this.commandRefreshTimer);
                this.commandRefreshTimer = null;
            }
            this.clearStatisticsTimers();
            if (this.notificationGapTimer) {
                this.clearTimeout(this.notificationGapTimer);
                this.notificationGapTimer = null;
            }
            // A pending cloud request would otherwise keep the process alive
            // for up to its full timeout, past the window js-controller grants
            // before it resorts to SIGKILL.
            this.client?.abortPendingRequests?.();
            if (this.reconnectTimer) {
                this.clearTimeout(this.reconnectTimer);
                this.reconnectTimer = null;
            }
            this.clearHttpRetryTimer();

            const server = this.httpServer;
            const closeServer = this.closeHttpServerInstance(server);
            const closeState = Promise.resolve(this.setConnectionState(false)).catch(error => {
                this.log.warn(`Could not mark the connection closed during shutdown: ${this.sanitizeErrorText(error)}`);
            });
            const clearHttpUrl = this.objectsReady
                ? Promise.resolve(this.setStateAsync('info.httpApiUrl', '', true)).catch(error => {
                      this.log.warn(
                          `Could not clear info.httpApiUrl during shutdown: ${this.sanitizeErrorText(error)}`,
                      );
                  })
                : Promise.resolve();
            // Adapter#setTimeout deliberately refuses new timers once ioBroker
            // begins shutdown. The deadline itself therefore uses Node's timer,
            // spelled out on globalThis so it reads as the deliberate exception
            // it is - and so the adapter checker does not mistake it for a
            // forgotten adapter timer.
            shutdownTimer = globalThis.setTimeout(done, SHUTDOWN_TIMEOUT_MS);
            shutdownTimer?.unref?.();
            void Promise.allSettled([closeServer, closeState, clearHttpUrl]).then(done);
        } catch {
            done();
        }
    }
}

if (require.main !== module) {
    module.exports = options => new LaMarzoccoAdapter(options);
} else {
    new LaMarzoccoAdapter();
}
