'use strict';

// Keeps inline Admin translations and responsive layout attributes compatible
// with the ioBroker repository checker. The five explicitly maintained UI
// languages stay authoritative; unsupported languages fall back to English.

const fs = require('node:fs');
const path = require('node:path');

const REPOSITORY_LANGUAGES = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
const RESPONSIVE_ATTRIBUTES = ['xs', 'sm', 'md', 'lg', 'xl'];
const RESPONSIVE_TYPES = new Set([
    'checkbox',
    'divider',
    'header',
    'number',
    'password',
    'select',
    'sendTo',
    'staticLink',
    'staticText',
    'text',
]);

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {object} config The parsed jsonConfig.
 * @returns {object} The same config with the responsive width attributes the checker expects on every item.
 */
function normalizeJsonConfig(config) {
    const walk = node => {
        if (!isRecord(node)) {
            return;
        }

        for (const key of ['label', 'text', 'help']) {
            const translations = node[key];
            if (!isRecord(translations) || translations.type) {
                continue;
            }
            const fallback = translations.en || translations.de || Object.values(translations)[0];
            for (const language of REPOSITORY_LANGUAGES) {
                if (!translations[language] && fallback) {
                    translations[language] = fallback;
                }
            }
        }

        if (RESPONSIVE_TYPES.has(node.type)) {
            for (const attribute of RESPONSIVE_ATTRIBUTES) {
                node[attribute] ??= 12;
            }
        }

        for (const value of Object.values(node)) {
            if (Array.isArray(value)) {
                value.forEach(walk);
            } else {
                walk(value);
            }
        }
    };

    walk(config.items);
    return config;
}

module.exports = {
    REPOSITORY_LANGUAGES,
    RESPONSIVE_ATTRIBUTES,
    RESPONSIVE_TYPES,
    normalizeJsonConfig,
};

if (require.main === module) {
    const target = path.join(__dirname, '..', 'admin', 'jsonConfig.json');
    const config = JSON.parse(fs.readFileSync(target, 'utf8'));
    normalizeJsonConfig(config);
    fs.writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    console.log(`normalized ${target}`);
}
