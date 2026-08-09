'use strict';

// Generates iobroker-repo.json, the single-adapter repository catalog.
//
// ioBroker does not reliably resolve the linked io-package.json for a custom
// repository, so the catalog entry has to carry the metadata itself. Deriving
// it from io-package.json keeps both in sync; test/repo-catalog.test.js fails
// when the generated result and the committed file drift apart.

const fs = require('node:fs');
const path = require('node:path');

const RAW_BASE = 'https://raw.githubusercontent.com/mrandreschmitz/ioBroker.lamarzocco/main';
const PUBLISHED = '2026-07-29T00:00:00.000Z';

/**
 * Builds the single-adapter catalogue Admin reads when the adapter is
 * installed from a custom source, mirroring what the ioBroker repository
 * would serve.
 *
 * @param {object} ioPackage The parsed io-package.json.
 * @returns {Record<string, object>} The catalogue entry, keyed by adapter name.
 */
function buildCatalog(ioPackage) {
    const common = ioPackage.common;
    const iconUrl = `${RAW_BASE}/admin/${common.icon}`;

    return {
        [common.name]: {
            ...common,
            meta: `${RAW_BASE}/io-package.json`,
            // The catalog needs absolute URLs; common.icon is a bare filename.
            icon: iconUrl,
            extIcon: iconUrl,
            published: PUBLISHED,
            versionDate: PUBLISHED,
        },
    };
}

module.exports = { buildCatalog };

if (require.main === module) {
    const root = path.join(__dirname, '..');
    const ioPackage = JSON.parse(fs.readFileSync(path.join(root, 'io-package.json'), 'utf8'));
    const target = path.join(root, 'iobroker-repo.json');
    fs.writeFileSync(target, `${JSON.stringify(buildCatalog(ioPackage), null, 2)}\n`, 'utf8');
    console.log(`written ${target} for version ${ioPackage.common.version}`);
}
