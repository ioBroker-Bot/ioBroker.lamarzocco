'use strict';

// The La Marzocco cloud authentication and command protocol implemented here was
// informed by the MIT-licensed pylamarzocco project (zweckj/pylamarzocco,
// Copyright (c) 2026 Josef Zweck). See THIRD_PARTY_NOTICES.md for the full
// license text, which must travel with this file.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const BASE_URL = 'lion.lamarzocco.io';
const CUSTOMER_APP_URL = `https://${BASE_URL}/api/customer-app`;
const TOKEN_REFRESH_MARGIN_MS = 10 * 60 * 1000;
const DEFAULT_TOKEN_LIFETIME_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const INSTALLATION_KEY_MODE = 0o600;
const ACCEPTED_COMMAND_STATUSES = new Set(['Pending', 'InProgress', 'Success']);
const STATISTICS_WIDGET_TYPES = new Set(['COFFEE_AND_FLUSH_COUNTER', 'LAST_COFFEE']);

/**
 * An error carrying what the cloud answered, so callers can react to the
 * status instead of matching on message text.
 */
class LaMarzoccoError extends Error {
    /**
     * @param {string} message What went wrong.
     * @param {number} [status] HTTP status, absent for network and protocol failures.
     * @param {unknown} [responseBody] Parsed body, kept for diagnosis.
     * @param {object} [options] Passed to Error, notably `cause`.
     */
    constructor(message, status, responseBody, options) {
        super(message, options);
        this.name = 'LaMarzoccoError';
        this.status = status;
        this.responseBody = responseBody;
    }
}

function b64(buffer) {
    return Buffer.from(buffer).toString('base64');
}

function sha256(data) {
    return crypto.createHash('sha256').update(data).digest();
}

function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readTokenExpiry(result) {
    if (typeof result.expiresIn === 'number' && result.expiresIn > 0) {
        return Date.now() + result.expiresIn * 1000;
    }
    // The cloud does not report a lifetime, so use the JWT expiry when the
    // access token carries one instead of assuming a fixed hour.
    const payload = String(result.accessToken).split('.')[1];
    if (!payload) {
        return null;
    }
    try {
        const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (typeof claims.exp === 'number' && Number.isFinite(claims.exp)) {
            return claims.exp * 1000;
        }
    } catch {
        // Not a JWT: fall back to the default lifetime.
    }
    return null;
}

/**
 * Derives the proof the cloud expects alongside a signed request. The byte
 * mixing is dictated by the protocol; it is not a security primitive of our
 * choosing.
 *
 * @param {string} baseString Input the proof is computed over.
 * @param {Buffer} secret The 32-byte installation secret.
 * @returns {string} Base64 proof.
 * @throws {TypeError} If the secret is not a 32-byte Buffer.
 */
function generateRequestProof(baseString, secret) {
    if (!Buffer.isBuffer(secret) || secret.length !== 32) {
        throw new TypeError('secret must be a 32-byte Buffer');
    }

    const work = Buffer.from(secret);
    for (const byteValue of Buffer.from(baseString, 'utf8')) {
        const index = byteValue % 32;
        const shiftIndex = (index + 1) % 32;
        const shiftAmount = work[shiftIndex] & 7;
        const xorResult = byteValue ^ work[index];
        const rotated = ((xorResult << shiftAmount) | (xorResult >>> (8 - shiftAmount))) & 0xff;
        work[index] = rotated;
    }
    return b64(sha256(work));
}

/**
 * Creates a fresh installation identity: an ECDSA P-256 key pair plus the
 * derived secret. Called once per data directory; the result is what
 * identifies this adapter instance to the cloud.
 *
 * @returns {{installationId: string, privateKeyB64: string, publicKeyB64: string, secretB64: string, registered: boolean}} The new identity, not yet registered.
 */
function generateInstallationKey() {
    const installationId = crypto.randomUUID().toLowerCase();
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
        privateKeyEncoding: { type: 'pkcs8', format: 'der' },
        publicKeyEncoding: { type: 'spki', format: 'der' },
    });

    const publicKeyB64 = b64(publicKey);
    const installationHashB64 = b64(sha256(Buffer.from(installationId, 'utf8')));
    const secret = sha256(Buffer.from(`${installationId}.${publicKeyB64}.${installationHashB64}`, 'utf8'));

    return {
        installationId,
        privateKeyB64: b64(privateKey),
        publicKeyB64,
        secretB64: b64(secret),
        registered: false,
    };
}

function setPrivateFileMode(fileOrDescriptor) {
    try {
        if (typeof fileOrDescriptor === 'number') {
            fs.fchmodSync(fileOrDescriptor, INSTALLATION_KEY_MODE);
        } else {
            fs.chmodSync(fileOrDescriptor, INSTALLATION_KEY_MODE);
        }
    } catch (error) {
        // POSIX systems must not continue with a readable private key. Windows
        // does not implement POSIX modes and relies on the data directory ACL.
        if (process.platform !== 'win32') {
            throw error;
        }
    }
}

function readInstallationKey(filePath) {
    const fileStats = fs.lstatSync(filePath);
    if (!fileStats.isFile()) {
        throw new Error('Installation key path must be a regular file.');
    }

    const noFollowFlag = fs.constants.O_NOFOLLOW || 0;
    let descriptor;
    try {
        descriptor = fs.openSync(filePath, fs.constants.O_RDONLY | noFollowFlag);
        if (!fs.fstatSync(descriptor).isFile()) {
            throw new Error('Installation key path must be a regular file.');
        }
        setPrivateFileMode(descriptor);
        return fs.readFileSync(descriptor, 'utf8');
    } finally {
        if (descriptor !== undefined) {
            fs.closeSync(descriptor);
        }
    }
}

function syncDirectory(directoryPath) {
    let descriptor;
    try {
        descriptor = fs.openSync(directoryPath, 'r');
        fs.fsyncSync(descriptor);
    } catch {
        // Best effort: directory fsync is not available on every platform.
    } finally {
        if (descriptor !== undefined) {
            try {
                fs.closeSync(descriptor);
            } catch {
                // Best effort after a durability operation.
            }
        }
    }
}

function saveInstallationKey(filePath, installationKey) {
    const directoryPath = path.dirname(filePath);
    fs.mkdirSync(directoryPath, { recursive: true });

    const temporaryPath = path.join(
        directoryPath,
        `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`,
    );
    const contents = JSON.stringify(installationKey, null, 2);
    let descriptor;
    let renamed = false;

    try {
        descriptor = fs.openSync(temporaryPath, 'wx', INSTALLATION_KEY_MODE);
        fs.writeFileSync(descriptor, contents, { encoding: 'utf8' });
        setPrivateFileMode(descriptor);
        fs.fsyncSync(descriptor);
        fs.closeSync(descriptor);
        descriptor = undefined;

        fs.renameSync(temporaryPath, filePath);
        renamed = true;
        setPrivateFileMode(filePath);
        syncDirectory(directoryPath);
    } catch (error) {
        if (descriptor !== undefined) {
            try {
                fs.closeSync(descriptor);
            } catch {
                // Preserve the original persistence error.
            }
        }
        if (!renamed) {
            try {
                fs.unlinkSync(temporaryPath);
            } catch {
                // The temporary file may not have been created yet.
            }
        }
        throw error;
    }
}

function loadOrCreateInstallationKey(filePath) {
    if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(readInstallationKey(filePath));
        for (const key of ['installationId', 'privateKeyB64', 'publicKeyB64', 'secretB64']) {
            if (!parsed[key]) {
                throw new Error(`Installation key file is invalid: missing ${key}`);
            }
        }
        return parsed;
    }

    const generated = generateInstallationKey();
    saveInstallationKey(filePath, generated);
    return generated;
}

/**
 * The cloud API of La Marzocco: signing, sign-in, token renewal and the
 * endpoints the adapter uses. Holds no ioBroker state - it takes credentials
 * and a data directory and returns parsed responses.
 */
class LaMarzoccoClient {
    /**
     * @param {object} options Client options.
     * @param {string} options.username Cloud account.
     * @param {string} options.password Cloud password.
     * @param {string} options.dataDir Directory the installation key lives in.
     * @param {object} [options.logger] ioBroker logger, optional.
     * @param {(url: string, init: object) => Promise<Response>} [options.fetchImpl] Injected for tests.
     * @param {{setTimeout: (handler: () => void, ms: number) => object, clearTimeout: (handle: object) => void}} [options.timers] The adapter's timers, so js-controller can clear them on unload.
     * @throws {Error} If no fetch implementation is available.
     */
    constructor({ username, password, dataDir, logger, fetchImpl = globalThis.fetch, timers }) {
        if (typeof fetchImpl !== 'function') {
            throw new Error('Node.js fetch API is not available. Node.js 22 or newer is required.');
        }
        this.username = username;
        this.password = password;
        this.logger = logger;
        this.fetchImpl = fetchImpl;
        // The adapter hands in its own timer functions so js-controller can
        // account for and clear every pending timer on unload. Outside an
        // adapter (tests, scripts) the global ones stand in.
        this.setTimeout = timers?.setTimeout ?? ((handler, ms) => globalThis.setTimeout(handler, ms));
        this.clearTimeout = timers?.clearTimeout ?? (handle => globalThis.clearTimeout(handle));
        this.keyFile = path.join(dataDir, 'installation-key.json');
        this.installationKey = loadOrCreateInstallationKey(this.keyFile);
        this.accessToken = null;
        this.refreshToken = null;
        this.expiresAt = 0;
        this.refreshMargin = TOKEN_REFRESH_MARGIN_MS;
        this.tokenRenewalPromise = null;
        // Aborted on unload so a pending cloud request cannot keep the process
        // alive past the shutdown window js-controller grants.
        this.shutdownController = new AbortController();
    }

    /**
     * Aborts every request still in flight. Called on unload so nothing keeps
     * the process alive past the shutdown window.
     *
     * @param {string} [reason] Message the abort carries.
     */
    abortPendingRequests(reason = 'Der Adapter wird beendet.') {
        if (!this.shutdownController.signal.aborted) {
            this.shutdownController.abort(new Error(reason));
        }
    }

    /**
     * @returns {crypto.KeyObject} The installation private key, rebuilt from its stored DER form.
     */
    get privateKey() {
        return crypto.createPrivateKey({
            key: Buffer.from(this.installationKey.privateKeyB64, 'base64'),
            format: 'der',
            type: 'pkcs8',
        });
    }

    /**
     * @returns {Buffer} The 32-byte installation secret.
     */
    get secret() {
        return Buffer.from(this.installationKey.secretB64, 'base64');
    }

    /**
     * @returns {string} Installation id and public key hash, the input the registration proof is computed over.
     */
    get baseString() {
        const publicKeyDer = Buffer.from(this.installationKey.publicKeyB64, 'base64');
        return `${this.installationKey.installationId}.${b64(sha256(publicKeyDer))}`;
    }

    /**
     * Builds the signature headers for one request. Nonce and timestamp are
     * fresh each time; the cloud rejects a replay.
     *
     * @returns {Record<string, string>} Headers to merge into the request.
     */
    createSignedHeaders() {
        const nonce = crypto.randomUUID().toLowerCase();
        const timestamp = String(Date.now());
        const proofInput = `${this.installationKey.installationId}.${nonce}.${timestamp}`;
        const proof = generateRequestProof(proofInput, this.secret);
        const signatureData = `${proofInput}.${proof}`;
        const signature = crypto.sign('sha256', Buffer.from(signatureData, 'utf8'), {
            key: this.privateKey,
            dsaEncoding: 'der',
        });

        return {
            'X-App-Installation-Id': this.installationKey.installationId,
            'X-Timestamp': timestamp,
            'X-Nonce': nonce,
            'X-Request-Signature': b64(signature),
        };
    }

    /**
     * Registers this installation with the cloud unless that already happened.
     * A duplicate registration is tolerated - the sign-in that follows is the
     * authoritative test of whether the stored key still works.
     *
     * @returns {Promise<void>} Resolves once registration is settled.
     */
    async registerClientIfNeeded() {
        if (this.installationKey.registered) {
            return;
        }

        const headers = {
            'Content-Type': 'application/json',
            'X-App-Installation-Id': this.installationKey.installationId,
            'X-Request-Proof': generateRequestProof(this.baseString, this.secret),
        };

        try {
            await this.requestJson(`${CUSTOMER_APP_URL}/auth/init`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ pk: this.installationKey.publicKeyB64 }),
            });
            this.markInstallationRegistered();
        } catch (error) {
            // A duplicate registration may return a conflict/client error. In that case the
            // following sign-in is the authoritative test whether the existing key is valid.
            if (!(error instanceof LaMarzoccoError) || ![400, 409, 412].includes(error.status)) {
                throw error;
            }
            this.logger?.debug?.(
                `Client registration returned HTTP ${error.status}; trying sign-in with the existing key.`,
            );
        }
    }

    /**
     * Returns a token that is valid for at least the refresh margin, renewing
     * it if needed. Concurrent callers share one renewal instead of racing into
     * several sign-ins.
     *
     * @returns {Promise<string>} A usable access token.
     */
    async ensureAccessToken() {
        if (this.accessToken && Date.now() < this.expiresAt - this.refreshMargin) {
            return this.accessToken;
        }

        if (!this.tokenRenewalPromise) {
            this.tokenRenewalPromise = this.renewAccessToken();
        }
        const renewalPromise = this.tokenRenewalPromise;
        try {
            await renewalPromise;
        } finally {
            if (this.tokenRenewalPromise === renewalPromise) {
                this.tokenRenewalPromise = null;
            }
        }
        return this.accessToken;
    }

    /**
     * Renews by refresh token where possible and falls back to a full sign-in,
     * both when the token is already expired and when the refresh is rejected.
     *
     * @returns {Promise<void>} Resolves once a token is in place.
     */
    async renewAccessToken() {
        if (!this.accessToken || Date.now() >= this.expiresAt) {
            await this.signIn();
            return;
        }
        if (Date.now() >= this.expiresAt - this.refreshMargin) {
            try {
                await this.refreshAccessToken();
            } catch (error) {
                this.logger?.debug?.(`Token refresh failed; signing in again: ${errorMessage(error)}`);
                await this.signIn();
            }
        }
    }

    /**
     * Signs in with username and password and stores the resulting tokens.
     *
     * @returns {Promise<void>} Resolves once the tokens are stored.
     */
    async signIn() {
        const result = await this.requestJson(`${CUSTOMER_APP_URL}/auth/signin`, {
            method: 'POST',
            headers: {
                ...this.createSignedHeaders(),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ username: this.username, password: this.password }),
        });

        this.setTokens(result);
        if (!this.installationKey.registered) {
            this.markInstallationRegistered();
        }
    }

    /**
     * Exchanges the refresh token for a new pair, or signs in if none is held.
     *
     * @returns {Promise<void>} Resolves once the tokens are stored.
     */
    async refreshAccessToken() {
        if (!this.refreshToken) {
            return this.signIn();
        }
        const result = await this.requestJson(`${CUSTOMER_APP_URL}/auth/refreshtoken`, {
            method: 'POST',
            headers: {
                ...this.createSignedHeaders(),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ username: this.username, refreshToken: this.refreshToken }),
        });
        this.setTokens(result);
    }

    /**
     * Persists the registration flag, so a restart does not register again.
     */
    markInstallationRegistered() {
        const registeredInstallationKey = {
            ...this.installationKey,
            registered: true,
        };
        saveInstallationKey(this.keyFile, registeredInstallationKey);
        this.installationKey = registeredInstallationKey;
    }

    /**
     * Stores an authentication response and derives when to renew.
     *
     * @param {{accessToken: string, refreshToken: string, expiresIn?: number}} result The cloud response.
     * @throws {LaMarzoccoError} If the response carries no token pair.
     */
    setTokens(result) {
        if (!result?.accessToken || !result?.refreshToken) {
            throw new LaMarzoccoError('Authentication response did not contain accessToken and refreshToken.');
        }
        this.accessToken = result.accessToken;
        this.refreshToken = result.refreshToken;

        // One timestamp for both derivations. Reading the clock twice let the
        // milliseconds in between shrink the margin, which made the value drift
        // with how busy the machine happened to be.
        const now = Date.now();
        const expiry = readTokenExpiry(result);
        this.expiresAt = expiry && expiry > now ? expiry : now + DEFAULT_TOKEN_LIFETIME_MS;
        // A token shorter than the fixed margin would otherwise count as expired
        // on arrival and force a sign-in for every single request.
        this.refreshMargin = Math.min(TOKEN_REFRESH_MARGIN_MS, Math.floor((this.expiresAt - now) / 4));
    }

    /**
     * Drops the stored tokens, but only if they are still the ones the caller
     * saw - otherwise a late 401 would discard a token someone else just
     * obtained.
     *
     * @param {string} [token] The token the caller used; omit to drop unconditionally.
     */
    invalidateAccessToken(token) {
        if (token !== undefined && this.accessToken !== token) {
            return;
        }
        this.accessToken = null;
        this.refreshToken = null;
        this.expiresAt = 0;
    }

    /**
     * Performs a signed, authenticated request against the customer app API and
     * retries exactly once after a 401, which is what an expired token looks
     * like from here.
     *
     * @param {string} pathname Path below the API root.
     * @param {object} [options] Request options.
     * @param {string} [options.method] HTTP method.
     * @param {unknown} [options.body] Body, serialised as JSON.
     * @returns {Promise<unknown>} The parsed response.
     */
    async apiRequest(pathname, { method = 'GET', body } = {}) {
        const serializedBody = body === undefined ? undefined : JSON.stringify(body);
        const sendRequest = token =>
            this.requestJson(`${CUSTOMER_APP_URL}${pathname}`, {
                method,
                headers: {
                    ...this.createSignedHeaders(),
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: serializedBody,
            });

        const token = await this.ensureAccessToken();
        try {
            return await sendRequest(token);
        } catch (error) {
            if (!(error instanceof LaMarzoccoError) || error.status !== 401) {
                throw error;
            }
        }

        this.invalidateAccessToken(token);
        const retryToken = await this.ensureAccessToken();
        try {
            return await sendRequest(retryToken);
        } catch (error) {
            if (error instanceof LaMarzoccoError && error.status === 401) {
                this.invalidateAccessToken(retryToken);
            }
            throw error;
        }
    }

    /**
     * @returns {Promise<unknown>} Every machine the account can see.
     */
    async listThings() {
        return this.apiRequest('/things');
    }

    /**
     * @param {string} serialNumber Machine serial.
     * @returns {Promise<unknown>} The dashboard document with the machine's widgets.
     */
    async getDashboard(serialNumber) {
        return this.apiRequest(`/things/${encodeURIComponent(serialNumber)}/dashboard`);
    }

    /**
     * Reads one statistics widget and returns its `output` section.
     *
     * @param {string} serialNumber Machine serial.
     * @param {string} widgetType One of the supported widget types.
     * @param {Record<string, string|number>} [params] Query parameters; empty values are dropped.
     * @returns {Promise<object>} The widget output.
     * @throws {LaMarzoccoError} On a missing serial, an unsupported widget or a response without an output object.
     */
    async getExtendedStatistics(serialNumber, widgetType, params = {}) {
        const serial = String(serialNumber ?? '').trim();
        if (!serial) {
            throw new LaMarzoccoError('A serial number is required to read statistics.');
        }
        const widget = String(widgetType ?? '').trim();
        if (!STATISTICS_WIDGET_TYPES.has(widget)) {
            throw new LaMarzoccoError(`Unsupported statistics widget type: ${widget || '(empty)'}`);
        }

        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(params)) {
            if (value === undefined || value === null || value === '') {
                continue;
            }
            query.set(key, String(value));
        }
        const search = query.toString();
        const path = `/things/${encodeURIComponent(serial)}/stats/${encodeURIComponent(widget)}/1${
            search ? `?${search}` : ''
        }`;

        // Reuses apiRequest, so signing, sign-in and the single 401 retry stay
        // in exactly one place.
        const result = await this.apiRequest(path);
        if (!isRecord(result)) {
            throw new LaMarzoccoError(`Statistics response for ${widget} was not an object.`);
        }
        if (!isRecord(result.output)) {
            throw new LaMarzoccoError(`Statistics response for ${widget} did not contain an output object.`);
        }
        return result.output;
    }

    /**
     * @param {string} serialNumber Machine serial.
     * @returns {Promise<object>} Total coffee and flush counters.
     */
    async getCoffeeAndFlushCounter(serialNumber) {
        return this.getExtendedStatistics(serialNumber, 'COFFEE_AND_FLUSH_COUNTER');
    }

    /**
     * @param {string} serialNumber Machine serial.
     * @param {number} days How many days back to read.
     * @returns {Promise<object>} The recent extractions.
     */
    async getLastCoffee(serialNumber, days) {
        return this.getExtendedStatistics(serialNumber, 'LAST_COFFEE', { days });
    }

    /**
     * Switches the machine between brewing mode and standby.
     *
     * @param {string} serialNumber Machine serial.
     * @param {boolean} enabled True for brewing mode.
     * @returns {Promise<Array<object>>} The accepted commands - acceptance, not execution.
     */
    async setPower(serialNumber, enabled) {
        return this.executeCommand(serialNumber, 'CoffeeMachineChangeMode', {
            mode: enabled ? 'BrewingMode' : 'StandBy',
        });
    }

    /**
     * Switches the steam boiler.
     *
     * @param {string} serialNumber Machine serial.
     * @param {boolean} enabled True to heat the boiler.
     * @returns {Promise<Array<object>>} The accepted commands - acceptance, not execution.
     */
    async setSteam(serialNumber, enabled) {
        return this.executeCommand(serialNumber, 'CoffeeMachineSettingSteamBoilerEnabled', {
            boilerIndex: 1,
            enabled: Boolean(enabled),
        });
    }

    /**
     * Sends a command and verifies the cloud accepted it. Acceptance is all the
     * cloud reports; whether the machine carried the command out has to be read
     * back from the dashboard.
     *
     * @param {string} serialNumber Machine serial.
     * @param {string} command Command name.
     * @param {unknown} body Command payload.
     * @returns {Promise<Array<object>>} The accepted command list.
     * @throws {LaMarzoccoError} If the response is not a non-empty list of accepted commands.
     */
    async executeCommand(serialNumber, command, body) {
        const result = await this.apiRequest(
            `/things/${encodeURIComponent(serialNumber)}/command/${encodeURIComponent(command)}`,
            {
                method: 'POST',
                body,
            },
        );
        const isAcceptedCommandList =
            Array.isArray(result) &&
            result.length > 0 &&
            result.every(
                item =>
                    item &&
                    typeof item === 'object' &&
                    !Array.isArray(item) &&
                    typeof item.id === 'string' &&
                    item.id.length > 0 &&
                    typeof item.status === 'string' &&
                    ACCEPTED_COMMAND_STATUSES.has(item.status),
            );
        if (!isAcceptedCommandList) {
            throw new LaMarzoccoError(
                'Command response was not a non-empty list of accepted commands.',
                undefined,
                result,
            );
        }
        return result;
    }

    /**
     * Wraps a request in a timeout and ties it to the shutdown signal, removing
     * both listeners afterwards so a long running adapter does not accumulate
     * them.
     *
     * @param {string} url Absolute URL.
     * @param {object} options Fetch options.
     * @returns {Promise<unknown>} The parsed response.
     */
    async requestJson(url, options) {
        // One controller per request, fed by both the timeout and the shutdown
        // signal. Both listeners are released in the finally block, so a long
        // running adapter does not accumulate them.
        const controller = new AbortController();
        // Captured once: the listener has to be removed from exactly the signal
        // it was added to, even if anything replaces the controller meanwhile.
        const shutdownSignal = this.shutdownController.signal;
        const onTimeout = () => controller.abort(new Error('The operation was aborted due to timeout'));
        const onShutdown = () => controller.abort(shutdownSignal.reason);
        const timeoutHandle = this.setTimeout(onTimeout, REQUEST_TIMEOUT_MS);
        timeoutHandle?.unref?.();
        if (shutdownSignal.aborted) {
            onShutdown();
        } else {
            shutdownSignal.addEventListener('abort', onShutdown, { once: true });
        }

        try {
            return await this.performRequest(url, options, controller.signal);
        } finally {
            this.clearTimeout(timeoutHandle);
            shutdownSignal.removeEventListener('abort', onShutdown);
        }
    }

    /**
     * Executes one request and turns every failure - network, body, status,
     * unparsable payload - into a LaMarzoccoError.
     *
     * @param {string} url Absolute URL.
     * @param {object} options Fetch options.
     * @param {AbortSignal} signal Aborts the request.
     * @returns {Promise<unknown>} The parsed response.
     * @throws {LaMarzoccoError} On any failure.
     */
    async performRequest(url, options, signal) {
        let response;
        try {
            response = await this.fetchImpl(url, { ...options, signal });
        } catch (error) {
            throw new LaMarzoccoError(`Network request failed: ${errorMessage(error)}`, undefined, undefined, {
                cause: error,
            });
        }

        let responseText;
        try {
            responseText = await response.text();
        } catch (error) {
            throw new LaMarzoccoError(
                `Network request failed while reading response body: ${errorMessage(error)}`,
                response?.status,
                undefined,
                { cause: error },
            );
        }
        let parsed = null;
        if (responseText) {
            try {
                parsed = JSON.parse(responseText);
            } catch {
                parsed = responseText;
            }
        }

        if (!response.ok) {
            throw new LaMarzoccoError(`La Marzocco API returned HTTP ${response.status}`, response.status, parsed);
        }
        return parsed;
    }
}

module.exports = {
    BASE_URL,
    CUSTOMER_APP_URL,
    LaMarzoccoClient,
    LaMarzoccoError,
    generateInstallationKey,
    generateRequestProof,
};
