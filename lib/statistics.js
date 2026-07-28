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

function parseCoffeeAndFlushCounter(output) {
    if (!isRecord(output)) {
        throw new Error('Die Zähler-Antwort enthält kein Objekt.');
    }
    return {
        totalCoffee: toCount(output.totalCoffee, 'totalCoffee'),
        totalFlush: toCount(output.totalFlush, 'totalFlush'),
    };
}

function parseLastCoffees(output, maximumEntries) {
    if (!isRecord(output) || !Array.isArray(output.lastCoffees)) {
        throw new Error('Die Antwort zu den letzten Bezügen enthält keine Liste lastCoffees.');
    }

    const limit = normalizeMaximumEntries(maximumEntries);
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

    entries.sort((left, right) => right.time - left.time);
    return entries.slice(0, limit);
}

function parseCoffeeAndFlushTrend(output) {
    if (!isRecord(output) || !Array.isArray(output.coffees)) {
        throw new Error('Die Trend-Antwort enthält keine Liste coffees.');
    }

    const coffees = [];
    for (const candidate of output.coffees) {
        if (!isRecord(candidate)) {
            continue;
        }
        const timestamp = toTimestamp(candidate.timestamp);
        const value = toFiniteNumber(candidate.value);
        if (timestamp === null || value === null || value < 0) {
            continue;
        }
        coffees.push({
            timestamp,
            timeIso: formatIsoTimestamp(timestamp),
            value: Math.trunc(value),
        });
    }

    coffees.sort((left, right) => left.timestamp - right.timestamp);

    const days = toFiniteNumber(output.days);
    return {
        days: days === null || days < 0 ? 0 : Math.trunc(days),
        timezone: typeof output.timezone === 'string' ? output.timezone : '',
        coffees,
    };
}

function isSupportedTimezone(timezone) {
    try {
        // Throws a RangeError for anything the runtime does not know.
        Intl.DateTimeFormat(undefined, { timeZone: timezone });
        return true;
    } catch {
        return false;
    }
}

function resolveStatisticsTimezone(configuredTimezone, logger) {
    const configured = typeof configuredTimezone === 'string' ? configuredTimezone.trim() : '';
    if (configured) {
        if (isSupportedTimezone(configured)) {
            return configured;
        }
        logger?.warn?.(`Unknown statistics time zone "${configured}"; falling back to UTC.`);
        return 'UTC';
    }

    try {
        const systemTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (typeof systemTimezone === 'string' && systemTimezone.trim() !== '') {
            return systemTimezone;
        }
    } catch {
        // Fall through to UTC below.
    }
    return 'UTC';
}

module.exports = {
    DEFAULT_MAXIMUM_ENTRIES,
    formatIsoTimestamp,
    parseCoffeeAndFlushCounter,
    parseCoffeeAndFlushTrend,
    parseLastCoffees,
    resolveStatisticsTimezone,
};
