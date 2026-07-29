'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const os = require('node:os');
const utils = require('@iobroker/adapter-core');
const { LaMarzoccoClient } = require('./lib/lamarzocco-client');
const { parseCoffeeAndFlushCounter, parseLastCoffees } = require('./lib/statistics');
const { buildMessage, buildNotification } = require('./lib/notifications');

const RECONNECT_BASE_DELAY_MS = 15_000;
const RECONNECT_MAX_DELAY_MS = 5 * 60_000;
const DISCLAIMER_NOT_ACCEPTED_MESSAGE = 'Der Haftungsausschluss wurde in der Adapterkonfiguration nicht bestätigt. '
    + 'Der Adapter verbindet sich nicht mit der La-Marzocco-Cloud und führt keine Befehle aus.';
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
        this.pollInProgress = false;
        this.pollQueued = false;
        this.consecutivePollFailures = 0;
        this.queuedPollClearError = true;
        this.initializationInProgress = false;
        this.statesSubscribed = false;
        this.reconnectAttempts = 0;
        this.errorGeneration = 0;
        this.stopping = false;
        this.objectsReady = false;
        this.commandQueue = Promise.resolve();

        this.statisticsTimer = null;
        this.postBrewTimer = null;
        this.statisticsInProgress = false;
        this.statisticsQueued = false;
        this.statisticsSlotCount = 0;
        this.lastStatisticsErrorText = null;
        this.lastMachineStatus = null;
        this.steamRestorePending = false;
        this.lastPowerState = null;
        this.lastNotifiedExtraction = null;

        this.on('ready', this.onReady.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    async onReady() {
        try {
            this.stopping = false;
            // Objects first: every state write below needs its object to exist,
            // and relying on io-package instanceObjects alone is not enough.
            await this.ensureObjects();
            await this.setConnectionState(false);
            await this.setStateAsync('statistics.recent.slotCount', this.statisticsSlotCount, true);
            await this.blankObsoleteEspressoSlots();
            await this.removeObsoleteObjects();
            await this.restorePersistedFlags();

            if (!await this.ensureDisclaimerAccepted()) {
                return;
            }

            if (!this.config.username || !this.config.password) {
                await this.setError('Bitte Benutzername und Passwort in der Adapterkonfiguration eintragen.');
                this.log.warn('La Marzocco credentials are missing.');
                return;
            }

            await this.initializeConnection();
        } catch (error) {
            await this.handleError(error, 'Initialisierung fehlgeschlagen');
            if (this.config.username && this.config.password) {
                this.scheduleReconnect();
            }
        }
    }

    async restorePersistedFlags() {
        // Both survive a restart, so a pending steam restore is not lost and a
        // known extraction is not announced a second time.
        const pending = await this.getStateAsync('control.steamRestorePending');
        this.steamRestorePending = pending?.val === true;

        const notified = await this.getStateAsync('notifications.lastNotified');
        this.lastNotifiedExtraction = typeof notified?.val === 'number' && notified.val > 0
            ? notified.val
            : null;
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
        this.log.error('The liability disclaimer has not been accepted in the adapter configuration; the adapter stays idle.');
        await this.setError(DISCLAIMER_NOT_ACCEPTED_MESSAGE);
        await this.setConnectionState(false);
        return false;
    }

    async initializeConnection() {
        if (this.stopping || this.initializationInProgress) {
            return false;
        }

        // Every path into the cloud goes through here, so this is the single
        // choke point that keeps an unconfirmed disclaimer from doing anything.
        if (!await this.ensureDisclaimerAccepted()) {
            return false;
        }

        this.initializationInProgress = true;
        try {
            if (!this.statesSubscribed) {
                await this.subscribeStatesAsync('control.*');
                await this.subscribeStatesAsync('commands.*');
                this.statesSubscribed = true;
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
                        clearTimeout: (handle) => this.clearTimeout(handle),
                    },
                });
            }

            await this.client.registerClientIfNeeded();
            await this.client.ensureAccessToken();
            await this.discoverMachine();
            this.reconnectAttempts = 0;
            this.clearReconnectTimer();
            this.schedulePolling();
            await this.pollDashboard();

            if (!this.httpServer?.listening) {
                try {
                    await this.startHttpApi();
                } catch (error) {
                    await this.handleError(error, 'HTTP-API konnte nicht gestartet werden', { setDisconnected: false });
                }
            }

            // Statistics run last and swallow their own errors, so neither the
            // HTTP API nor machine control can be blocked by them.
            if (this.isStatisticsEnabled()) {
                await this.refreshStatistics({ reason: 'initial' });
            }
            this.scheduleStatisticsPolling();
            return true;
        } catch (error) {
            try {
                await this.handleError(error, 'Initialisierung fehlgeschlagen');
            } finally {
                this.scheduleReconnect();
            }
            return false;
        } finally {
            this.initializationInProgress = false;
        }
    }

    scheduleReconnect() {
        if (this.stopping || this.reconnectTimer) {
            return;
        }
        const exponent = Math.min(this.reconnectAttempts, 5);
        const delay = Math.min(RECONNECT_MAX_DELAY_MS, RECONNECT_BASE_DELAY_MS * (2 ** exponent));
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
        const definitions = [
            ['info', 'channel', { name: { de: 'Information', en: 'Information' } }],
            ['info.connection', 'state', { name: { de: 'Cloud-Verbindung', en: 'Cloud connection' }, type: 'boolean', role: 'indicator.connected', read: true, write: false, def: false }],

            ['device', 'channel', { name: { de: 'Maschine', en: 'Machine' } }],
            ['device.serialNumber', 'state', { name: { de: 'Seriennummer', en: 'Serial number' }, type: 'string', role: 'info.serial', read: true, write: false }],
            ['device.name', 'state', { name: { de: 'Name', en: 'Name' }, type: 'string', role: 'info.name', read: true, write: false }],
            ['device.model', 'state', { name: { de: 'Modell', en: 'Model' }, type: 'string', role: 'info.model', read: true, write: false }],
            ['device.cloudConnected', 'state', { name: { de: 'Über Cloud erreichbar', en: 'Reachable via cloud' }, type: 'boolean', role: 'indicator.reachable', read: true, write: false }],

            ['control', 'channel', { name: { de: 'Steuerung', en: 'Control' } }],
            ['control.power', 'state', { name: { de: 'Maschine ein/Standby', en: 'Machine on/standby' }, type: 'boolean', role: 'switch.power', read: true, write: true, def: false }],
            ['control.steam', 'state', { name: { de: 'Dampfboiler', en: 'Steam boiler' }, type: 'boolean', role: 'switch', read: true, write: true, def: false }],
            ['control.steamRestorePending', 'state', { name: { de: 'Dampf wird beim Standby reaktiviert', en: 'Steam will be restored on standby' }, type: 'boolean', role: 'indicator', read: true, write: false, def: false }],

            ['status', 'channel', { name: { de: 'Status', en: 'Status' } }],
            ['status.machineMode', 'state', { name: { de: 'Betriebsmodus', en: 'Machine mode' }, type: 'string', role: 'text', read: true, write: false }],
            ['status.machineStatus', 'state', { name: { de: 'Maschinenstatus', en: 'Machine status' }, type: 'string', role: 'text', read: true, write: false }],
            ['status.coffeeBoilerStatus', 'state', { name: { de: 'Kaffeeboiler-Status', en: 'Coffee boiler status' }, type: 'string', role: 'text', read: true, write: false }],
            ['status.coffeeTargetTemperature', 'state', { name: { de: 'Kaffeeboiler-Solltemperatur', en: 'Coffee boiler target temperature' }, type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false }],
            ['status.steamBoilerStatus', 'state', { name: { de: 'Dampfboiler-Status', en: 'Steam boiler status' }, type: 'string', role: 'text', read: true, write: false }],
            ['status.steamLevel', 'state', { name: { de: 'Dampfstufe', en: 'Steam level' }, type: 'string', role: 'text', read: true, write: false }],
            ['status.waterEmpty', 'state', { name: { de: 'Wassertank leer', en: 'Water tank empty' }, type: 'boolean', role: 'indicator.maintenance', read: true, write: false }],
            ['status.heating', 'state', { name: { de: 'Heizt auf', en: 'Heating' }, type: 'boolean', role: 'indicator.working', read: true, write: false }],
            ['status.ready', 'state', { name: { de: 'Bereit', en: 'Ready' }, type: 'boolean', role: 'indicator', read: true, write: false }],
            ['status.lastUpdate', 'state', { name: { de: 'Letzte Aktualisierung', en: 'Last update' }, type: 'number', role: 'value.time', read: true, write: false }],

            ['commands', 'channel', { name: { de: 'Befehle', en: 'Commands' } }],
            ['commands.refresh', 'state', { name: { de: 'Status jetzt aktualisieren', en: 'Refresh now' }, type: 'boolean', role: 'button', read: false, write: true, def: false }],
            ['commands.refreshStatistics', 'state', { name: { de: 'Statistiken jetzt aktualisieren', en: 'Refresh statistics now' }, type: 'boolean', role: 'button', read: false, write: true, def: false }],
            ['commands.modeEspresso', 'state', { name: { de: 'Modus Espresso (ohne Dampf)', en: 'Espresso mode (no steam)' }, type: 'boolean', role: 'button', read: false, write: true, def: false }],
            ['commands.modeCappuccino', 'state', { name: { de: 'Modus Cappuccino (mit Dampf)', en: 'Cappuccino mode (with steam)' }, type: 'boolean', role: 'button', read: false, write: true, def: false }],
            ['commands.testNotification', 'state', { name: { de: 'Testnachricht senden', en: 'Send test notification' }, type: 'boolean', role: 'button', read: false, write: true, def: false }],

            ['info.lastError', 'state', { name: { de: 'Letzter Fehler', en: 'Last error' }, type: 'string', role: 'text', read: true, write: false }],
            ['info.httpApiUrl', 'state', { name: { de: 'Lokale HTTP-API-Basis-URL', en: 'Local HTTP API base URL' }, type: 'string', role: 'text.url', read: true, write: false }],

            ['notifications', 'channel', { name: { de: 'Benachrichtigungen', en: 'Notifications' } }],
            ['notifications.lastNotified', 'state', { name: { de: 'Zuletzt gemeldeter Bezug', en: 'Last announced extraction' }, type: 'number', role: 'value.time', read: true, write: false }],
            ['notifications.lastMessage', 'state', { name: { de: 'Zuletzt gesendete Nachricht', en: 'Last message sent' }, type: 'string', role: 'text', read: true, write: false }],
            ['notifications.lastError', 'state', { name: { de: 'Letzter Benachrichtigungsfehler', en: 'Last notification error' }, type: 'string', role: 'text', read: true, write: false }],

            ['statistics', 'channel', { name: { de: 'Statistiken', en: 'Statistics' } }],
            ['statistics.available', 'state', { name: { de: 'Statistiken verfügbar', en: 'Statistics available' }, type: 'boolean', role: 'indicator', read: true, write: false, def: false }],
            ['statistics.counterAvailable', 'state', { name: { de: 'Zähler verfügbar', en: 'Counters available' }, type: 'boolean', role: 'indicator', read: true, write: false, def: false }],
            ['statistics.recentAvailable', 'state', { name: { de: 'Letzte Bezüge verfügbar', en: 'Recent extractions available' }, type: 'boolean', role: 'indicator', read: true, write: false, def: false }],
            ['statistics.lastAttempt', 'state', { name: { de: 'Letzter Abrufversuch', en: 'Last attempt' }, type: 'number', role: 'value.time', read: true, write: false }],
            ['statistics.lastUpdate', 'state', { name: { de: 'Letzte erfolgreiche Aktualisierung', en: 'Last successful update' }, type: 'number', role: 'value.time', read: true, write: false }],
            ['statistics.lastError', 'state', { name: { de: 'Letzter Statistikfehler', en: 'Last statistics error' }, type: 'string', role: 'text', read: true, write: false }],
            ['statistics.totalCoffee', 'state', { name: { de: 'Kaffeebezüge gesamt', en: 'Total coffees' }, type: 'number', role: 'value', read: true, write: false }],
            ['statistics.totalFlush', 'state', { name: { de: 'Spülvorgänge gesamt', en: 'Total flushes' }, type: 'number', role: 'value', read: true, write: false }],

            ['statistics.lastEspresso', 'channel', { name: { de: 'Letzter Espresso', en: 'Last espresso' } }],
            ...LaMarzoccoAdapter.espressoStateDefinitions('statistics.lastEspresso'),

            ['statistics.recent', 'channel', { name: { de: 'Letzte Bezüge', en: 'Recent extractions' } }],
            ['statistics.recent.count', 'state', { name: { de: 'Anzahl gelieferter Bezüge', en: 'Number of returned extractions' }, type: 'number', role: 'value', read: true, write: false }],
            ['statistics.recent.slotCount', 'state', { name: { de: 'Konfigurierte Anzahl Slots', en: 'Configured slot count' }, type: 'number', role: 'value', read: true, write: false }],
            ['statistics.recent.json', 'state', { name: { de: 'Letzte Bezüge (JSON)', en: 'Recent extractions (JSON)' }, type: 'string', role: 'json', read: true, write: false }],

        ];

        // The indexed slots depend on the configured maximum, so they are only
        // materialised when statistics are actually switched on.
        this.statisticsSlotCount = this.isStatisticsEnabled() ? this.statisticsMaxEntries() : 0;
        for (let slot = 1; slot <= this.statisticsSlotCount; slot += 1) {
            const id = `statistics.recent.${LaMarzoccoAdapter.espressoSlotId(slot)}`;
            definitions.push([id, 'channel', {
                name: { de: `Bezug ${slot}`, en: `Extraction ${slot}` },
            }]);
            definitions.push(...LaMarzoccoAdapter.espressoStateDefinitions(id));
        }

        for (const [id, type, common] of definitions) {
            await this.extendObjectAsync(id, { type, common, native: {} });
        }
        // From here on every state has its object, which is what the connection
        // writes are guarded on.
        this.objectsReady = true;
    }

    static espressoSlotId(slot) {
        return `espresso${String(slot).padStart(2, '0')}`;
    }

    static espressoStateDefinitions(prefix) {
        return [
            [`${prefix}.valid`, 'state', { name: { de: 'Gültig', en: 'Valid' }, type: 'boolean', role: 'indicator', read: true, write: false, def: false }],
            [`${prefix}.time`, 'state', { name: { de: 'Zeitpunkt', en: 'Time' }, type: 'number', role: 'value.time', read: true, write: false }],
            [`${prefix}.timeIso`, 'state', { name: { de: 'Zeitpunkt (ISO 8601)', en: 'Time (ISO 8601)' }, type: 'string', role: 'text', read: true, write: false }],
            [`${prefix}.extractionSeconds`, 'state', { name: { de: 'Extraktionsdauer', en: 'Extraction time' }, type: 'number', role: 'value', unit: 's', read: true, write: false }],
            [`${prefix}.doseMode`, 'state', { name: { de: 'Dosiermodus', en: 'Dose mode' }, type: 'string', role: 'text', read: true, write: false }],
            [`${prefix}.doseIndex`, 'state', { name: { de: 'Dosierindex', en: 'Dose index' }, type: 'string', role: 'text', read: true, write: false }],
            [`${prefix}.doseValueNumerator`, 'state', { name: { de: 'Dosierwert', en: 'Dose value' }, type: 'string', role: 'text', read: true, write: false }],
        ];
    }

    async discoverMachine() {
        const things = await this.client.listThings();
        if (!Array.isArray(things) || things.length === 0) {
            throw new Error('Im La-Marzocco-Konto wurde keine Maschine gefunden.');
        }

        const configured = String(this.config.serialNumber || '').trim();
        const coffeeMachines = things.filter((thing) => (
            isRecord(thing)
            && (!thing.type || thing.type === 'CoffeeMachine')
            && String(thing.serialNumber ?? '').trim()
        ));
        if (!configured && coffeeMachines.length > 1) {
            // Picking the first entry would be arbitrary: the cloud does not
            // promise an order, so the choice has to be the user's.
            const overview = coffeeMachines
                .map((thing) => `${String(thing.name || thing.modelCode || 'Maschine')} (…${String(thing.serialNumber).slice(-4)})`)
                .join(', ');
            this.log.warn(`The account holds ${coffeeMachines.length} coffee machines: ${overview}. Configure the desired serial number.`);
            throw new Error(
                `Im Konto sind ${coffeeMachines.length} Kaffeemaschinen vorhanden: ${overview}. `
                + 'Bitte die gewünschte Seriennummer in der Adapterkonfiguration eintragen.',
            );
        }

        const selected = configured
            ? coffeeMachines.find((thing) => String(thing.serialNumber).toLowerCase() === configured.toLowerCase())
            : coffeeMachines[0];

        if (!selected) {
            if (configured) {
                throw new Error(`Die konfigurierte Seriennummer ${configured} wurde im Konto nicht gefunden.`);
            }
            throw new Error('Im La-Marzocco-Konto wurde keine Maschine mit gültiger Seriennummer gefunden.');
        }

        const serialNumber = String(selected.serialNumber).trim();
        const updates = [
            this.setStateAsync('device.serialNumber', serialNumber, true),
        ];
        const name = String(selected.name || '').trim();
        const model = String(selected.modelName || selected.modelCode || '').trim();
        if (name) {
            updates.push(this.setStateAsync('device.name', name, true));
        }
        if (model) {
            updates.push(this.setStateAsync('device.model', model, true));
        }
        if (Object.hasOwn(selected, 'connected')) {
            updates.push(this.setStateAsync(
                'device.cloudConnected',
                normalizeBoolean(selected.connected, 'device.connected'),
                true,
            ));
        }

        this.serialNumber = serialNumber;
        await Promise.all(updates);
        this.log.info(`Using ${model || 'La Marzocco'} (${serialNumber}).`);
    }

    schedulePolling() {
        const intervalSeconds = Math.max(15, Math.min(600, Number(this.config.pollInterval) || 30));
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
                this.queuedPollClearError = this.pollQueued
                    ? this.queuedPollClearError && clearError
                    : clearError;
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
            if (clearError && this.errorGeneration === errorGeneration) {
                await this.setStateAsync('info.lastError', '', true);
            }
            return true;
        } catch (error) {
            this.consecutivePollFailures += 1;
            await this.handleError(error, 'Statusabfrage fehlgeschlagen');
            // Polling alone never recovers from a stale machine selection or an
            // expired registration, so fall back to a full re-initialization.
            if (this.consecutivePollFailures >= POLL_FAILURES_BEFORE_REDISCOVERY && !this.stopping) {
                this.consecutivePollFailures = 0;
                this.log.warn(`Status polling failed ${POLL_FAILURES_BEFORE_REDISCOVERY} times in a row; running discovery again.`);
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
        const missingWidgets = [];
        if (!machine) missingWidgets.push('CMMachineStatus');
        if (!coffee) missingWidgets.push('CMCoffeeBoiler');
        if (!steamLevel && !steamTemperature) missingWidgets.push('CMSteamBoilerLevel/CMSteamBoilerTemperature');
        if (missingWidgets.length > 0) {
            throw new Error(`Dashboard-Antwort enthält nicht alle Pflicht-Widgets: ${missingWidgets.join(', ')}.`);
        }

        const steam = { ...(steamTemperature || {}), ...(steamLevel || {}) };
        if (typeof machine.mode !== 'string' || typeof coffee.status !== 'string') {
            throw new Error('Dashboard-Antwort enthält ungültige Maschinen- oder Kaffeeboiler-Daten.');
        }

        const power = machine.mode === 'BrewingMode';
        const steamEnabled = normalizeBoolean(steam.enabled, 'steam.enabled');
        const waterEmpty = noWater && Object.hasOwn(noWater, 'allarm')
            ? normalizeBoolean(noWater.allarm, 'noWater.allarm')
            : false;
        const heating = coffee.status === 'HeatingUp' || (steamEnabled && steam.status === 'HeatingUp');
        const coffeeReady = coffee.status === 'Ready';
        const steamReady = !steamEnabled || steam.status === 'Ready';
        const ready = power && coffeeReady && steamReady && !waterEmpty;

        // The upstream MachineState enum still reports "Brewing", so a finished
        // extraction is detectable without adding a websocket.
        const machineStatus = String(machine.status || '');
        if (this.lastMachineStatus === BREWING_MACHINE_STATUS && machineStatus !== BREWING_MACHINE_STATUS) {
            this.schedulePostBrewStatisticsRefresh();
        }
        this.lastMachineStatus = machineStatus;

        // Leaving operation for standby is what ends a one-off espresso session.
        const wentToStandby = this.lastPowerState === true && power === false;
        this.lastPowerState = power;
        if (wentToStandby) {
            await this.restoreSteamAfterStandby();
        }

        const updates = [
            this.setStateAsync('control.power', power, true),
            this.setStateAsync('control.steam', steamEnabled, true),
            this.setStateAsync('status.machineMode', String(machine.mode || ''), true),
            this.setStateAsync('status.machineStatus', String(machine.status || ''), true),
            this.setStateAsync('status.coffeeBoilerStatus', String(coffee.status || ''), true),
            this.setStateAsync('status.coffeeTargetTemperature', Number(coffee.targetTemperature) || 0, true),
            this.setStateAsync('status.steamBoilerStatus', String(steam.status || ''), true),
            this.setStateAsync('status.steamLevel', String(steam.targetLevel || steam.targetTemperature || ''), true),
            this.setStateAsync('status.waterEmpty', waterEmpty, true),
            this.setStateAsync('status.heating', heating, true),
            this.setStateAsync('status.ready', ready, true),
            this.setStateAsync('status.lastUpdate', Date.now(), true),
        ];

        const name = String(dashboard.name || '').trim();
        const model = String(dashboard.modelName || dashboard.modelCode || '').trim();
        if (name) {
            updates.push(this.setStateAsync('device.name', name, true));
        }
        if (model) {
            updates.push(this.setStateAsync('device.model', model, true));
        }
        if (Object.hasOwn(dashboard, 'connected')) {
            updates.push(this.setStateAsync(
                'device.cloudConnected',
                normalizeBoolean(dashboard.connected, 'dashboard.connected'),
                true,
            ));
        }

        await Promise.all(updates);
    }

    async activateMode(mode) {
        // Cappuccino is the normal state, espresso is a one-off: the steam
        // boiler comes back on by itself once the machine reaches standby.
        const withSteam = mode === 'cappuccino';
        await this.executeControlCommand('power', true);
        await this.executeControlCommand('steam', withSteam);

        const restore = !withSteam && this.readBooleanConfig('espressoRestoreSteam');
        await this.setSteamRestorePending(restore);
        this.log.info(`Mode ${mode} activated${restore ? '; steam will be restored on standby' : ''}.`);
    }

    async setSteamRestorePending(pending) {
        this.steamRestorePending = pending === true;
        // Persisted as a state so the pending restore survives an adapter restart.
        await this.setStateAsync('control.steamRestorePending', this.steamRestorePending, true);
    }

    async restoreSteamAfterStandby() {
        if (!this.steamRestorePending) {
            return false;
        }
        try {
            await this.executeControlCommand('steam', true);
        } catch (error) {
            // The flag deliberately survives a failure: clearing it first would
            // silently drop the restore, and the espresso session would keep
            // the steam boiler off for good.
            await this.handleError(error, 'Dampfboiler konnte nach dem Standby nicht wieder aktiviert werden', {
                setDisconnected: false,
            });
            this.log.warn('The steam restore stays pending and is retried at the next standby.');
            return false;
        }
        await this.setSteamRestorePending(false);
        this.log.info('Machine reached standby; the steam boiler was switched back on.');
        return true;
    }

    scheduleStatisticsPolling() {
        this.clearStatisticsTimer();
        if (this.stopping || !this.isStatisticsEnabled()) {
            return;
        }
        const intervalMs = this.statisticsIntervalSeconds() * 1000;
        // Recursive timeout instead of an interval: a slow cloud answer must
        // never cause two overlapping statistics runs.
        const run = async () => {
            this.statisticsTimer = null;
            await this.refreshStatistics({ reason: 'schedule' });
            if (!this.stopping && this.isStatisticsEnabled()) {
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
        const withoutSerial = this.serialNumber
            ? combined.split(this.serialNumber).join('<serial>')
            : combined;
        return withoutSerial.length > ERROR_TEXT_LIMIT
            ? `${withoutSerial.slice(0, ERROR_TEXT_LIMIT)}…`
            : withoutSerial;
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
        const days = this.statisticsDays();
        const maximumEntries = this.statisticsMaxEntries();
        await this.setStateAsync('statistics.lastAttempt', Date.now(), true);

        const settled = await Promise.allSettled([
            this.client.getCoffeeAndFlushCounter(this.serialNumber),
            this.client.getLastCoffee(this.serialNumber, days),
        ]);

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

        const counter = readResult(0, 'Zähler', (output) => parseCoffeeAndFlushCounter(output));
        const recent = readResult(1, 'Letzte Bezüge', (output) => parseLastCoffees(output, maximumEntries));

        await this.applyStatistics({ counter, recent });

        const complete = counter !== null && recent !== null;
        if (failures.length === 0) {
            this.lastStatisticsErrorText = null;
            await this.setStateAsync('statistics.lastError', '', true);
        } else {
            const summary = failures.join(' | ');
            await this.setStateAsync('statistics.lastError', summary, true);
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

        if (recent !== null) {
            await this.applyRecentEspressos(recent);
            await this.notifyAboutNewExtractions(recent, counter);
        }
    }

    async notifyAboutNewExtractions(entries, counter) {
        if (!this.readBooleanConfig('notificationsEnabled')) {
            return false;
        }
        const newest = entries[0] || null;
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
        const pending = entries
            .filter((entry) => entry.time > this.lastNotifiedExtraction)
            .sort((left, right) => left.time - right.time);
        if (pending.length === 0) {
            return false;
        }

        const machineState = await this.getStateAsync('device.name');
        const machine = typeof machineState?.val === 'string' ? machineState.val : '';
        for (const entry of pending) {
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
            if (!await this.sendNotification(text)) {
                // Stop here; the remaining entries stay unannounced and are
                // retried on the next statistics run.
                return false;
            }
            this.lastNotifiedExtraction = entry.time;
            await this.setStateAsync('notifications.lastNotified', entry.time, true);
        }
        return true;
    }

    async sendNotification(text) {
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
            await Promise.all([
                this.setStateAsync('notifications.lastMessage', text, true),
                this.setStateAsync('notifications.lastError', '', true),
            ]);
            return true;
        } catch (error) {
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
                    this.log.warn('Ignoring commands.refreshStatistics: statistics are disabled in the adapter configuration.');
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
                    this.log.warn('Ignoring commands.testNotification: notifications are disabled in the adapter configuration.');
                    await this.setStateAsync('notifications.lastError', 'Benachrichtigungen sind in der Adapterkonfiguration nicht aktiviert.', true);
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
                    await this.setError(`Befehl ${localId} verworfen: Es besteht noch keine Verbindung zur La-Marzocco-Cloud.`);
                    return;
                }
                await this.activateMode(localId === 'commands.modeEspresso' ? 'espresso' : 'cappuccino');
                return;
            }

            if (!this.client || !this.serialNumber) {
                this.log.warn(`Ignoring ${localId}: there is no cloud connection yet.`);
                await this.setError(`Befehl ${localId} verworfen: Es besteht noch keine Verbindung zur La-Marzocco-Cloud.`);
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

    executeControlCommand(control, desired) {
        const operation = async () => {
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
            await this.setStateAsync(`control.${control}`, desired, true);
            this.scheduleCommandRefresh();
        };

        const result = this.commandQueue.then(operation, operation);
        this.commandQueue = result.catch(() => {});
        return result;
    }

    scheduleCommandRefresh() {
        if (this.commandRefreshTimer) {
            this.clearTimeout(this.commandRefreshTimer);
        }
        this.commandRefreshTimer = this.setTimeout(() => {
            this.commandRefreshTimer = null;
            void this.pollDashboard();
        }, 2500);
    }

    async startHttpApi() {
        if (!this.config.httpEnabled) {
            await this.setStateAsync('info.httpApiUrl', '', true);
            return;
        }
        const token = String(this.config.apiToken || '');
        if (token.length < 24) {
            throw new Error('HTTP-Steuerung ist aktiviert, aber das API-Token ist kürzer als 24 Zeichen.');
        }

        const bind = String(this.config.httpBind || '0.0.0.0');
        const port = Math.max(1024, Math.min(65535, Number(this.config.httpPort) || 32123));

        const server = http.createServer((request, response) => {
            void this.handleHttpRequest(request, response);
        });
        this.httpServer = server;
        server.on('error', (error) => {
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
        } catch (error) {
            try {
                server.close();
            } catch {
                // The server may not have reached the listening state.
            }
            if (this.httpServer === server) {
                this.httpServer = null;
            }
            throw error;
        }

        await this.setStateAsync('info.httpApiUrl', `http://${resolveApiHost(bind)}:${port}/api`, true);
        this.log.info(`Local HTTP API listening on ${bind}:${port}.`);
    }

    httpRoutes() {
        // One route table: the method is part of the contract, so a switching
        // endpoint can never be triggered by a GET or a prefetching HEAD.
        return {
            '/api/power/on': { method: 'POST', run: () => this.executeControlCommand('power', true), body: { power: true } },
            '/api/power/off': { method: 'POST', run: () => this.executeControlCommand('power', false), body: { power: false } },
            '/api/steam/on': { method: 'POST', run: () => this.executeControlCommand('steam', true), body: { steam: true } },
            '/api/steam/off': { method: 'POST', run: () => this.executeControlCommand('steam', false), body: { steam: false } },
            '/api/mode/espresso': { method: 'POST', run: () => this.activateMode('espresso'), body: { mode: 'espresso', power: true, steam: false } },
            '/api/mode/cappuccino': { method: 'POST', run: () => this.activateMode('cappuccino'), body: { mode: 'cappuccino', power: true, steam: true } },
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
        const bearer = String(request.headers?.authorization || '').replace(/^Bearer\s+/i, '');
        const supplied = bearer || String(request.headers?.['x-api-token'] || '');
        const expected = String(this.config.apiToken || '');
        const suppliedBuffer = Buffer.from(supplied);
        const expectedBuffer = Buffer.from(expected);
        return suppliedBuffer.length === expectedBuffer.length
            && expectedBuffer.length > 0
            && crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);
    }

    async handleHttpRequest(request, response) {
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.setHeader('Cache-Control', 'no-store');

        const send = (statusCode, payload) => {
            response.statusCode = statusCode;
            response.end(JSON.stringify(payload));
        };

        try {
            if (!this.isAuthorizedRequest(request)) {
                send(401, { ok: false, error: 'unauthorized' });
                return;
            }

            const base = `http://${request.headers?.host || 'localhost'}`;
            const { pathname } = new URL(request.url || '/', base);
            const route = this.httpRoutes()[pathname];
            if (!route) {
                send(404, { ok: false, error: 'not_found' });
                return;
            }
            if (request.method !== route.method) {
                response.setHeader('Allow', route.method);
                send(405, { ok: false, error: 'method_not_allowed' });
                return;
            }
            if (!this.client || !this.serialNumber) {
                send(503, { ok: false, error: 'adapter_not_ready' });
                return;
            }

            const result = await route.run();
            send(200, { ok: true, ...(route.body || {}), ...(result || {}) });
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

    async setError(message) {
        await this.setStateAsync('info.lastError', String(message), true);
    }

    async handleError(error, prefix, { setDisconnected = true } = {}) {
        const message = `${prefix}: ${this.sanitizeErrorText(error)}`;
        this.errorGeneration += 1;
        this.log.error(message);
        if (setDisconnected) {
            await this.setConnectionState(false);
        }
        await this.setError(message);
    }

    onUnload(callback) {
        let callbackCalled = false;
        const done = () => {
            if (!callbackCalled) {
                callbackCalled = true;
                callback();
            }
        };
        const closeHttpServer = () => {
            const server = this.httpServer;
            this.httpServer = null;
            if (!server) {
                done();
                return;
            }
            try {
                server.close(done);
                server.closeAllConnections?.();
            } catch {
                done();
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
            // A pending cloud request would otherwise keep the process alive
            // for up to its full timeout, past the window js-controller grants
            // before it resorts to SIGKILL.
            this.client?.abortPendingRequests?.();
            if (this.reconnectTimer) {
                this.clearTimeout(this.reconnectTimer);
                this.reconnectTimer = null;
            }

            Promise.resolve(this.setConnectionState(false))
                .catch(() => {})
                .finally(closeHttpServer);
        } catch {
            closeHttpServer();
        }
    }
}

if (require.main !== module) {
    module.exports = (options) => new LaMarzoccoAdapter(options);
} else {
    new LaMarzoccoAdapter();
}
