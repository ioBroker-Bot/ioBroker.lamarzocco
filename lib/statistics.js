'use strict';

// Pure parsers for the La Marzocco statistics widgets. They deliberately hold
// no adapter or network state so they can be tested directly, and they only
// ever emit whitelisted fields: a cloud response must never reach a state.
//
// The field names follow the MIT-licensed pylamarzocco project
// (zweckj/pylamarzocco); see THIRD_PARTY_NOTICES.md.

const DEFAULT_MAXIMUM_ENTRIES = 10;
const MAXIMUM_ENTRIES_LIMIT = 100;
// Date.prototype.toISOString() throws beyond this range.
const MAX_TIMESTAMP_MS = 8.64e15;

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toFiniteNumber(value) {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }
    // Numeric strings are accepted, but anything that is not fully numeric must
    // not silently collapse into 0.
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function toCount(value, label) {
    const numeric = toFiniteNumber(value);
    if (numeric === null || numeric < 0) {
        throw new Error(`${label} ist kein gültiger nichtnegativer Zahlenwert.`);
    }
    return Math.trunc(numeric);
}

function toTimestamp(value) {
    const numeric = toFiniteNumber(value);
    if (numeric === null || numeric <= 0 || numeric > MAX_TIMESTAMP_MS) {
        return null;
    }
    return Math.trunc(numeric);
}

function toNonNegativeSeconds(value) {
    // Extraction times are fractional upstream, so they must not be truncated.
    const numeric = toFiniteNumber(value);
    if (numeric === null || numeric < 0) {
        return null;
    }
    return numeric;
}

function toRequiredText(value) {
    return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function toOptionalText(value) {
    if (typeof value === 'string') {
        return value;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        return String(value);
    }
    return null;
}

function normalizeMaximumEntries(value) {
    const numeric = toFiniteNumber(value);
    if (numeric === null || numeric < 1) {
        return DEFAULT_MAXIMUM_ENTRIES;
    }
    return Math.min(Math.trunc(numeric), MAXIMUM_ENTRIES_LIMIT);
}

/**
 * @param {unknown} timestamp Epoch milliseconds or an ISO string.
 * @returns {string} ISO 8601 timestamp, empty if the value cannot be read as a date.
 */
function formatIsoTimestamp(timestamp) {
    const numeric = toTimestamp(timestamp);
    if (numeric === null) {
        return '';
    }
    try {
        return new Date(numeric).toISOString();
    } catch {
        return '';
    }
}

/**
 * @param {unknown} output The widget output from the cloud.
 * @returns {{totalCoffee: number, totalFlush: number}} The two counters.
 * @throws {Error} If the output is not an object or a counter is unreadable.
 */
function parseCoffeeAndFlushCounter(output) {
    if (!isRecord(output)) {
        throw new Error('Die Zähler-Antwort enthält kein Objekt.');
    }
    return {
        totalCoffee: toCount(output.totalCoffee, 'totalCoffee'),
        totalFlush: toCount(output.totalFlush, 'totalFlush'),
    };
}

/**
 * Reads the recent extractions, newest first.
 *
 * @param {unknown} output The widget output from the cloud.
 * @param {number|null} maximumEntries How many to keep; null keeps every readable entry, which is what the notification path needs.
 * @returns {Array<{timestamp: number, iso: string, seconds: number}>} The extractions.
 * @throws {Error} If the output carries no lastCoffees list, or a non-empty list yields no readable entry.
 */
function parseLastCoffees(output, maximumEntries) {
    if (!isRecord(output) || !Array.isArray(output.lastCoffees)) {
        throw new Error('Die Antwort zu den letzten Bezügen enthält keine Liste lastCoffees.');
    }

    // maximumEntries limits the display slots only. Passing null keeps every
    // readable entry, which is what the notification path needs: more new
    // extractions than slots would otherwise never be announced.
    const limit = maximumEntries === null ? null : normalizeMaximumEntries(maximumEntries);
    const entries = [];
    for (const candidate of output.lastCoffees) {
        if (!isRecord(candidate)) {
            continue;
        }
        const time = toTimestamp(candidate.time);
        const extractionSeconds = toNonNegativeSeconds(candidate.extractionSeconds);
        const doseMode = toRequiredText(candidate.doseMode);
        const doseIndex = toRequiredText(candidate.doseIndex);
        if (time === null || extractionSeconds === null || doseMode === null || doseIndex === null) {
            // A single malformed entry must not discard the whole list.
            continue;
        }
        entries.push({
            time,
            timeIso: formatIsoTimestamp(time),
            extractionSeconds,
            doseMode,
            doseIndex,
            doseValueNumerator: toOptionalText(candidate.doseValueNumerator),
        });
    }

    // An empty cloud list is a legitimate answer - a machine that has not
    // brewed yet. A non-empty list that yields nothing readable is a changed
    // format: returning [] would look like a successful fetch and wipe the last
    // espresso together with every slot.
    if (entries.length === 0 && output.lastCoffees.length > 0) {
        throw new Error(`Keiner der ${output.lastCoffees.length} Einträge in lastCoffees war lesbar.`);
    }

    entries.sort((left, right) => right.time - left.time);
    return limit === null ? entries : entries.slice(0, limit);
}

module.exports = {
    DEFAULT_MAXIMUM_ENTRIES,
    formatIsoTimestamp,
    parseCoffeeAndFlushCounter,
    parseLastCoffees,
};
