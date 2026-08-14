'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const adapterDir = path.join(__dirname, '..', '..');

// Git for Windows checks out CRLF unless told otherwise. Assertions anchored on
// line starts would then fail on one platform only, which is a miserable way to
// find out. .gitattributes pins LF; reading through here makes the tests hold
// even in a checkout that ignores it.
function readText(...segments) {
    return fs.readFileSync(path.join(adapterDir, ...segments), 'utf8').replace(/\r\n/g, '\n');
}
const packageJson = require('../../package.json');
const ioPackage = require('../../io-package.json');

// The languages the ioBroker repository expects in translated metadata.
const REPOSITORY_LANGUAGES = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

test('release metadata consistently describes version 0.8.1', () => {
    assert.equal(packageJson.name, 'iobroker.lamarzocco');
    assert.equal(ioPackage.common.name, 'lamarzocco');
    assert.equal(packageJson.version, '0.8.1');
    assert.equal(ioPackage.common.version, '0.8.1');
    // The brand name is not translated, but the checker wants every language
    // the repository knows to be present.
    for (const language of REPOSITORY_LANGUAGES) {
        assert.equal(ioPackage.common.titleLang[language], 'La Marzocco', `titleLang.${language}`);
        assert.ok(ioPackage.common.desc[language], `desc.${language} is missing`);
    }
    assert.deepEqual(Object.keys(ioPackage.common.titleLang).sort(), [...REPOSITORY_LANGUAGES].sort());
    assert.ok(ioPackage.common.news['0.8.1']);
    assert.equal(
        ioPackage.common.desc.de,
        'Inoffizielle Cloud-Integration zur Steuerung und Überwachung von La Marzocco Espressomaschinen.',
    );
    assert.match(packageJson.description, /La Marzocco espresso machines/);
});

test('the release metadata stays within what the ioBroker repository accepts', () => {
    // This is the first public npm release. Older tagged development snapshots
    // stay in CHANGELOG.md instead of being presented as published releases.
    const releases = Object.keys(ioPackage.common.news);
    assert.deepEqual(releases, [ioPackage.common.version]);
    // Every entry has to carry every language, otherwise the repository shows
    // an empty release note to part of its users.
    for (const release of releases) {
        for (const language of REPOSITORY_LANGUAGES) {
            assert.ok(ioPackage.common.news[release][language], `news.${release}.${language} is missing`);
        }
    }
    // Node.js 20 is out of support; the adapter checker requires 22 as the
    // lowest version an installation may run.
    assert.equal(packageJson.engines.node, '>=22');
});

const REPOSITORY_URL = 'https://github.com/mrandreschmitz/ioBroker.lamarzocco';
const REPOSITORY_GIT_URL = 'git+https://github.com/mrandreschmitz/ioBroker.lamarzocco.git';

test('publication metadata points at the project repository', () => {
    assert.equal(packageJson.repository.url, REPOSITORY_GIT_URL);
    assert.equal(packageJson.homepage, REPOSITORY_URL);
    assert.equal(packageJson.bugs.url, `${REPOSITORY_URL}/issues`);
    assert.ok(packageJson.author.email, 'the npm author needs a contact address');
    assert.equal(ioPackage.common.readme, `${REPOSITORY_URL}/blob/main/README.md`);
    assert.doesNotMatch(packageJson.repository.url, /example\.invalid/);

    // The copyright holder has to stay a party that can actually license the code.
    const license = readText('LICENSE');
    for (const value of [packageJson.author.name, ioPackage.common.authors.join(' '), license]) {
        assert.doesNotMatch(value, /OpenAI/);
    }
    assert.match(license, /Copyright \(c\) \d{4} André Schmitz/);
});

test('the adapter is categorised as the household device it drives', () => {
    assert.equal(ioPackage.common.type, 'household');
    assert.equal(ioPackage.common.tier, 2, 'a cloud data source belongs in tier 2');
    assert.equal(ioPackage.common.connectionType, 'cloud');
    assert.equal(ioPackage.common.dataSource, 'poll');

    // The floor the repository bot asks for. Going lower would let
    // installations in whose Admin cannot render the jsonConfig.
    const admin = ioPackage.common.globalDependencies.map(dependency => dependency.admin).find(Boolean);
    assert.equal(admin, '>=7.8.23');
});

test('Admin config attributes that must be plain strings are not translation objects', () => {
    // Admin validates jsonConfig against its own schema and rejects the whole
    // file when one of these carries a {de, en} object. The value is then also
    // passed to I18n.t(), which cannot resolve an object, and React refuses to
    // render the result — the configuration dialog crashes on open.
    const stringOnlyAttributes = ['validatorErrorText', 'validator', 'hidden', 'disabled', 'confirm'];
    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));

    // Admin requires the root to declare where translations come from. All
    // texts here are inline {de, en} objects, so there are no i18n files.
    assert.equal(jsonConfig.i18n, false);

    const offenders = [];
    const walk = (node, trail) => {
        if (!node || typeof node !== 'object') {
            return;
        }
        if (Array.isArray(node)) {
            node.forEach((entry, index) => walk(entry, `${trail}[${index}]`));
            return;
        }
        for (const [key, value] of Object.entries(node)) {
            if (stringOnlyAttributes.includes(key) && value !== null && typeof value === 'object') {
                offenders.push(`${trail}/${key}`);
            }
            walk(value, `${trail}/${key}`);
        }
    };
    walk(jsonConfig, '');

    assert.deepEqual(offenders, []);
});

test('dependabot pull requests are merged automatically only below a major bump', () => {
    // A major update is the one that changes behaviour, and this adapter
    // switches a machine - it stays a manual decision (S8913).
    const workflow = readText('.github', 'workflows', 'automerge-dependabot.yml');
    assert.match(workflow, /if: github\.actor == 'dependabot\[bot\]'/);
    assert.match(workflow, /update-type != 'version-update:semver-major'/);
    // pull_request_target hands out a token with write access, so the checkout
    // must stay on the base branch and nothing from the pull request may run.
    assert.doesNotMatch(workflow, /ref:\s*\$\{\{\s*github\.event\.pull_request\.head/);
    assert.doesNotMatch(workflow, /npm (ci|install|run)/);

    // The policy file has to be read, not merely present: a configuration
    // nothing consults would be decoration (S8914).
    assert.match(workflow, /auto-merge\.yml/);
    assert.match(workflow, /steps\.policy\.outputs\.merge == 'true'/);

    const policy = readText('.github', 'auto-merge.yml');
    assert.match(policy, /dependency_type: development/);
    assert.match(policy, /dependency_type: production/);
    // Production dependencies ship to every installation, so they may only
    // move by a patch on their own.
    assert.match(policy, /dependency_type: production\n {4}update_type: 'semver:patch'/);
    assert.doesNotMatch(policy, /semver:major/);
});

test('linting uses the shared ioBroker configuration', () => {
    // S0071/S0073: the rules every adapter in the repository is reviewed
    // against. eslint stays on 9 because eslint-plugin-import, one of its
    // peers, has no build for 10 yet.
    assert.ok(packageJson.devDependencies['@iobroker/eslint-config']);
    // eslint itself is not pinned here: it arrives as a peer of the shared
    // configuration, and a second pin is what E0078 objects to.
    assert.equal(packageJson.devDependencies.eslint, undefined);
    assert.equal(packageJson.devDependencies['@eslint/js'], undefined);
    assert.match(readText('eslint.config.mjs'), /@iobroker\/eslint-config/);
    assert.match(readText('prettier.config.mjs'), /@iobroker\/eslint-config\/prettier\.config\.mjs/);
});

test('the documents state the requirements the adapter actually declares', () => {
    // These drifted apart once already: the admin floor moved in 0.7.9 while
    // three documents kept naming the old one.
    const admin = ioPackage.common.globalDependencies.map(dependency => dependency.admin).find(Boolean);
    const version = admin.replace('>=', '');
    for (const document of ['README.md', 'README_DE.md', 'INSTALL_DE.md']) {
        const text = readText(document);
        assert.match(text, new RegExp(`Admin[ -][Aa]dapter ${version.replace(/\./g, '\\.')}`), document);
        // A stale floor is only visible when nothing else claims another one.
        const claims = [...text.matchAll(/Admin[ -][Aa]dapter (\d+\.\d+\.\d+)/g)].map(m => m[1]);
        assert.deepEqual([...new Set(claims)], [version], `${document} names more than one admin version`);
    }

    const nodeFloor = packageJson.engines.node.replace('>=', '');
    assert.match(readText('README.md'), new RegExp(`Node\\.js ${nodeFloor} or newer`));
    assert.match(readText('README_DE.md'), new RegExp(`Node\\.js ${nodeFloor} oder neuer`));
});

test('every object name is translated into all repository languages', () => {
    // An i18n object covering only some languages is worse than a plain
    // English string: Admin shows a language nobody asked for, and the
    // repository's object check rejects it (W1001).
    const { OBJECT_NAMES, EXTRACTION_NAME, objectName, extractionName } = require('../../lib/object-names');
    for (const [english, translations] of Object.entries(OBJECT_NAMES)) {
        assert.deepEqual(Object.keys(translations).sort(), [...REPOSITORY_LANGUAGES].sort(), english);
        assert.equal(translations.en, english, `${english} must be its own English name`);
        for (const language of REPOSITORY_LANGUAGES) {
            assert.ok(translations[language]?.trim(), `${english} is missing ${language}`);
        }
    }
    assert.deepEqual(Object.keys(EXTRACTION_NAME).sort(), [...REPOSITORY_LANGUAGES].sort());
    assert.equal(extractionName(2).de, 'Bezug 2');

    // A name that is not in the table has to fail loudly rather than reach
    // the object tree untranslated.
    assert.throws(() => objectName('Not a name'), /No translated object name/);

    // And no object may go back to carrying its own two-language literal.
    const main = readText('main.js');
    assert.doesNotMatch(main, /name: \{ de:/);
});

test('the editor settings point at the schemas the checker expects', () => {
    // The checker pins both URLs (E4041). schemastore's copy of the
    // io-package schema lags behind the one js-controller ships.
    const settings = JSON.parse(readText('.vscode', 'settings.json'));
    const schemaFor = file => settings['json.schemas'].find(entry => entry.fileMatch.includes(file)).url;
    assert.equal(
        schemaFor('io-package.json'),
        'https://raw.githubusercontent.com/ioBroker/ioBroker.js-controller/master/schemas/io-package.json',
    );
    const jsonConfigSchema = settings['json.schemas'].find(entry => entry.fileMatch.includes('admin/jsonConfig.json'));
    assert.equal(
        jsonConfigSchema.url,
        'https://raw.githubusercontent.com/ioBroker/ioBroker.admin/master/packages/jsonConfig/schemas/jsonConfig.json',
    );
    // The checker expects all three config files behind the one schema (W4042).
    assert.deepEqual(jsonConfigSchema.fileMatch, [
        'admin/jsonConfig.json',
        'admin/jsonCustom.json',
        'admin/jsonTab.json',
    ]);
});

test('every label in the Admin config is an inline translation object', () => {
    // With i18n=false there are no translation files, so Admin renders labels
    // verbatim. A plain string then shows the same text to every user, which
    // the checker flags (W5617). Product names and the endonyms in the help
    // language picker are deliberately identical across all languages - they
    // still have to be objects.
    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));
    const plain = [];
    const walk = (node, trail) => {
        if (Array.isArray(node)) {
            node.forEach((entry, index) => walk(entry, `${trail}[${index}]`));
            return;
        }
        if (!node || typeof node !== 'object') {
            return;
        }
        for (const [key, value] of Object.entries(node)) {
            if (key === 'label') {
                if (typeof value === 'string') {
                    plain.push(`${trail}/label`);
                    continue;
                }
                for (const language of REPOSITORY_LANGUAGES) {
                    assert.ok(value[language], `${trail}/label is missing ${language}`);
                }
                continue;
            }
            walk(value, `${trail}/${key}`);
        }
    };
    walk(jsonConfig, '');
    assert.deepEqual(plain, []);
});

test('the disclaimer is opt-in and blocks the adapter until it is accepted', () => {
    // Shipping "false" as the default means an update also stops an existing
    // instance until its owner has accepted the disclaimer.
    assert.equal(ioPackage.native.disclaimerAccepted, false);

    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));
    const checkbox = jsonConfig.items.disclaimer.items.disclaimerAccepted;
    assert.equal(checkbox.type, 'checkbox');
    assert.equal(checkbox.validator, 'data.disclaimerAccepted === true');
    assert.equal(checkbox.validatorNoSaveOnError, true);
    for (const language of ['de', 'en']) {
        assert.ok(checkbox.label[language], `the confirmation needs a ${language} label`);
    }

    const main = readText('main.js');
    assert.match(main, /ensureDisclaimerAccepted/);
});

test('the icon is a self-hosted, self-made 512 px PNG', () => {
    assert.equal(ioPackage.common.icon, 'lamarzocco.png');
    assert.equal(
        ioPackage.common.extIcon,
        'https://raw.githubusercontent.com/mrandreschmitz/ioBroker.lamarzocco/main/admin/lamarzocco.png',
    );
    assert.ok(ioPackage.common.extIcon.endsWith(`/admin/${ioPackage.common.icon}`));
    assert.ok(fs.existsSync(path.join(adapterDir, 'tools', 'make-icon.py')));

    const iconPath = path.join(adapterDir, 'admin', ioPackage.common.icon);
    const icon = fs.readFileSync(iconPath);
    assert.deepEqual(icon.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    assert.equal(icon.readUInt32BE(16), 512);
    assert.equal(icon.readUInt32BE(20), 512);
    assert.equal(fs.existsSync(path.join(adapterDir, 'admin', 'lamarzocco.svg')), false);
});

test('static instance objects have German and English names', () => {
    for (const object of ioPackage.instanceObjects) {
        assert.equal(typeof object.common.name, 'object');
        assert.ok(object.common.name.de, `${object._id} must have a German name`);
        assert.ok(object.common.name.en, `${object._id} must have an English name`);
    }
});

test('release documentation references the current package and branding', () => {
    const readme = readText('README.md');
    const readmeDe = readText('README_DE.md');
    const installation = readText('INSTALL_DE.md');
    const notices = readText('THIRD_PARTY_NOTICES.md');

    for (const document of [readme, readmeDe, installation]) {
        // Installation goes through the ioBroker tooling. A direct package
        // manager call bypasses the instance management, and the repository
        // checker rejects documentation that suggests it (E6012).
        // Installation goes through the ioBroker repository. Neither GitHub nor
        // the package manager may be suggested - the checker rejects both
        // (E6012, E6013), and both leave the instance management uninformed.
        assert.match(document, /iobroker add lamarzocco|Plus/);
        assert.doesNotMatch(document, /npm i(nstall)? +(-g +)?iobroker\./);
        assert.doesNotMatch(document, /github\.com\/mrandreschmitz\/ioBroker\.lamarzocco[^)\s]*\n?```/);
        assert.doesNotMatch(document, /iobroker\.lamarzocco-\d+\.\d+\.\d+\.tgz/);
        // No sudo in a command a reader is told to run: running an iobroker
        // command as another user through sudo can break a whole installation,
        // and the reviewer asked for the provided iobroker commands only. Only
        // fenced code blocks count - prose (a changelog entry) may name it.
        const codeBlocks = document.match(/```[\s\S]*?```/g) || [];
        for (const block of codeBlocks) {
            assert.doesNotMatch(block, /sudo/, 'a code block tells the reader to run sudo');
        }
    }
    assert.match(readmeDe, /Haftungsausschluss/);
    assert.match(installation, /Haftungsausschluss/);

    // The icon must stay free of third-party artwork and the trademark
    // disclaimer must survive future documentation edits.
    assert.match(notices, /original espresso cup design/);
    assert.doesNotMatch(notices, /official La Marzocco app icon/);
    assert.match(notices, /trademarks of La Marzocco S\.r\.l\./);
    assert.match(readmeDe, /eigens für dieses Projekt erstellte Espressotasse/);
    assert.match(readme, /created specifically for this project/);

    for (const document of [readme, readmeDe, installation, notices]) {
        assert.doesNotMatch(document, /example\.invalid/);
    }
});

test('README.md meets what the ioBroker adapter checker requires of it', () => {
    const readme = readText('README.md');
    const readmeDe = readText('README_DE.md');

    // The checker rejects a README that is not English and one without these
    // two headings (E6003, E6004, E6015).
    assert.match(readme, /^## Changelog$/m);
    assert.match(readme, /^## License$/m);
    assert.match(readme, new RegExp(`^### ${ioPackage.common.version.replace(/\./g, '\\.')} `, 'm'));
    assert.match(readme, /^# La Marzocco for ioBroker$/m);

    // A handful of words that only occur in German prose. They would show up
    // immediately if a German paragraph were pasted back into the English file.
    // Inline code is exempt: state values like `nicht ausgeführt` are literals
    // the adapter really writes, and quoting them is the point.
    const prose = readme.replace(/`[^`]*`/g, '');
    for (const german of [/\bnicht\b/, /\bwerden\b/, /\bDatenpunkt\b/, /Haftungsausschluss/]) {
        assert.doesNotMatch(prose, german, `README.md must stay English, found ${german}`);
    }

    // Both directions of the language switch have to keep working.
    assert.match(readme, /\[Deutsch\]\(README_DE\.md\)/);
    assert.match(readmeDe, /\[English\]\(README\.md\)/);
});

test('the CI workflow uses ioBroker checks and a guarded release job', () => {
    const workflow = readText('.github', 'workflows', 'test-and-release.yml');

    assert.match(workflow, /ioBroker\/testing-action-check@v1/);
    assert.match(workflow, /ioBroker\/testing-action-adapter@v1/);
    // Both lines the adapter supports have to be in the matrix: the declared
    // floor and the newest. The checks themselves run on the newest.
    assert.match(workflow, /node-version:\n {10}- '22\.x'\n {10}- '24\.x'/);
    assert.match(workflow, /testing-action-check@v1\n[\s\S]*?node-version: '24\.x'/);
    for (const os of ['ubuntu-latest', 'windows-latest', 'macos-latest']) {
        assert.match(workflow, new RegExp(os));
    }
    assert.match(workflow, /npm pack --dry-run/);
    // The repository asks for the standard matrix, without exclusions: a
    // combination left out is a platform nobody proves the adapter runs on.
    assert.doesNotMatch(workflow, /^\s*exclude:/m);
    // The ioBroker actions run the tests. A job that checks out and installs
    // by hand is a local copy of that environment, which the repository asks
    // adapters not to keep.
    assert.doesNotMatch(workflow, /^ {2}minimum-controller:/m);

    // Publishing from CI is what produces npm provenance, but it has to stay
    // fenced in: a tag, green checks before it, scoped permissions, and no
    // secret beyond the two the release needs.
    assert.match(workflow, /^ {2}deploy:$/m);
    assert.match(workflow, /if: startsWith\(github\.ref, 'refs\/tags\/v'\)/);
    assert.match(workflow, /ioBroker\/testing-action-deploy@v1/);
    assert.match(workflow, /id-token: write/, 'provenance needs the OIDC token');
    assert.match(workflow, /^permissions:\n {2}contents: read$/m, 'the workflow default stays read-only');

    const secretsUsed = [...workflow.matchAll(/secrets\.([A-Z_]+)/g)].map(match => match[1]);
    // No npm token: publishing authenticates through OIDC trusted publishing,
    // and a token would suppress the provenance signature.
    assert.deepEqual([...new Set(secretsUsed)].sort(), ['GITHUB_TOKEN']);
    assert.doesNotMatch(workflow, /^\s*npm-token:/m, 'a token parameter would suppress provenance');

    // The deploy action names the release after the tag and attaches nothing.
    // The headline is taken from the tag annotation and the published tarball
    // is uploaded, so a release never has to be edited by hand.
    assert.match(workflow, /gh release edit "\$TAG" --title/);
    assert.match(workflow, /gh release upload "\$TAG"/);
    // A bracket expression would split the em dash byte by byte and leave the
    // title mangled; the separators have to stay an alternation.
    assert.doesNotMatch(workflow, /\[—–-\]/);

    // The deploy job may not run before the tests it depends on.
    const deploySection = workflow.slice(workflow.indexOf('  deploy:'));
    for (const dependency of ['check-and-lint', 'adapter-tests']) {
        assert.match(deploySection, new RegExp(`- ${dependency}`), `deploy must wait for ${dependency}`);
    }
});

test('the package lock is in sync with the package version', () => {
    const lock = JSON.parse(readText('package-lock.json'));
    assert.equal(lock.version, packageJson.version);
    assert.equal(lock.packages[''].version, packageJson.version);
});

test('the statistics configuration ships with safe defaults', () => {
    // Statistics stay off after an update so no installation starts making
    // extra cloud requests unasked.
    assert.equal(ioPackage.native.statisticsEnabled, false);
    assert.equal(ioPackage.native.statisticsInterval, 300);
    assert.equal(ioPackage.native.statisticsDays, 7);
    assert.equal(ioPackage.native.statisticsMaxEntries, 10);

    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));
    const panel = jsonConfig.items.statistics;
    assert.equal(panel.type, 'panel');
    for (const language of ['de', 'en']) {
        assert.ok(panel.label[language], `the statistics panel needs a ${language} label`);
    }

    // Every configurable statistics field exists, is bilingual and stays hidden
    // until statistics are switched on.
    for (const key of ['statisticsInterval', 'statisticsDays', 'statisticsMaxEntries']) {
        const item = panel.items[key];
        assert.ok(item, `${key} is missing from the statistics panel`);
        assert.match(item.hidden, /!data\.statisticsEnabled/);
        for (const language of ['de', 'en']) {
            assert.ok(item.label[language], `${key} needs a ${language} label`);
        }
    }
    // The daily trend and its time zone were removed in 0.5.0.
    assert.equal(panel.items.statisticsTrendEnabled, undefined);
    assert.equal(panel.items.statisticsTimezone, undefined);
    assert.equal(Object.hasOwn(ioPackage.native, 'statisticsTrendEnabled'), false);
    assert.equal(Object.hasOwn(ioPackage.native, 'statisticsTimezone'), false);
    for (const key of Object.keys(panel.items)) {
        if (!key.startsWith('_')) {
            assert.ok(Object.hasOwn(ioPackage.native, key), `${key} needs a default in io-package native`);
        }
    }
});

test('the statistics parser module is part of the published package', () => {
    assert.ok(packageJson.files.includes('lib/'), 'lib/ must be packaged');
    assert.ok(fs.existsSync(path.join(adapterDir, 'lib', 'statistics.js')));
});

test('no test fixture carries credentials or secrets', () => {
    const suspicious =
        /(github_pat_|ghp_|-----BEGIN [A-Z ]*PRIVATE KEY|accessToken"\s*:\s*"(?!must-not|access|new-access))/;
    const roots = ['test', 'lib', 'tools'];
    const offenders = [];

    const walk = directory => {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
            const full = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                walk(full);
            } else if (/\.(js|json|mjs)$/.test(entry.name) && full !== __filename) {
                // This file is skipped: it carries the search patterns itself.
                const content = fs.readFileSync(full, 'utf8');
                if (suspicious.test(content)) {
                    offenders.push(full);
                }
                // The synthetic fixtures must not contain a real account.
                if (/@(gmail|gmx|web)\.(com|de)/.test(content)) {
                    offenders.push(`${full} (real looking mail address)`);
                }
            }
        }
    };
    for (const root of roots) {
        walk(path.join(adapterDir, root));
    }

    assert.deepEqual(offenders, []);
});

const GUIDE_LANGUAGES = ['de', 'en', 'it', 'es', 'fr'];

test('every inline Admin translation covers all repository languages', () => {
    // Admin renders each label in the language of its own interface, so a
    // missing translation silently falls back to English for that user.
    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));

    const gaps = [];
    const walk = (node, trail) => {
        if (!node || typeof node !== 'object' || Array.isArray(node)) {
            return;
        }
        for (const [key, value] of Object.entries(node)) {
            const isTranslatable =
                ['label', 'text', 'help'].includes(key) &&
                value !== null &&
                typeof value === 'object' &&
                !Array.isArray(value) &&
                !value.type;
            if (isTranslatable) {
                for (const language of REPOSITORY_LANGUAGES) {
                    if (!value[language] || String(value[language]).trim() === '') {
                        gaps.push(`${trail}/${key}: ${language}`);
                    }
                }
            }
            walk(value, `${trail}/${key}`);
        }
    };
    walk(jsonConfig.items, '');

    assert.deepEqual(gaps, []);
});

test('the guide panel is in sync with its generator', () => {
    // Regenerate with tools/make-help-panel.js after editing the guide text.
    const { buildHelpPanel, LANGUAGES } = require('../../tools/make-help-panel');
    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));

    assert.deepEqual(jsonConfig.items.guide, buildHelpPanel());
    assert.deepEqual(
        LANGUAGES.map(entry => entry.code),
        GUIDE_LANGUAGES,
    );

    // The switch must offer exactly the supported languages and every language
    // must carry the same number of guide blocks.
    const options = jsonConfig.items.guide.items.helpLanguage.options.map(option => option.value);
    assert.deepEqual(options, GUIDE_LANGUAGES);

    const counts = GUIDE_LANGUAGES.map(
        language => Object.keys(jsonConfig.items.guide.items).filter(key => key.startsWith(`_${language}_`)).length,
    );
    assert.equal(new Set(counts).size, 1, `guide blocks differ per language: ${counts.join(', ')}`);
    assert.ok(counts[0] > 20, 'the guide should be reasonably detailed');

    // Exactly one language block is visible at a time. Deriving the section id
    // keeps this working when sections are renamed.
    const { SECTIONS } = require('../../tools/make-help-panel');
    const firstSection = SECTIONS[0].id;
    for (const language of GUIDE_LANGUAGES) {
        const item = jsonConfig.items.guide.items[`_${language}_${firstSection}_heading`];
        assert.ok(item, `the guide is missing the opening section for ${language}`);
        assert.equal(item.hidden, `data.helpLanguage !== '${language}'`);
    }

    const pushSection = SECTIONS.find(section => section.id === 'push');
    const recipientHelp = pushSection.paragraphs.find(paragraph => paragraph.en.includes('"Recipient"'));
    for (const language of GUIDE_LANGUAGES) {
        assert.match(recipientHelp[language], /\//, `Discord channel notation is incomplete in ${language}`);
    }
    assert.match(recipientHelp.en, /user ID/);
    assert.match(recipientHelp.en, /serverId\/channelId/);

    const macPrepSection = SECTIONS.find(section => section.id === 'macprep');
    const bindHelp = macPrepSection.paragraphs.find(paragraph => paragraph.en.includes('"Bind address"'));
    assert.match(bindHelp.en, /LAN IP/);
    assert.match(bindHelp.en, /IPv6/);
    assert.doesNotMatch(bindHelp.en, /Only then/);
});

test('the Admin config is normalized for responsive repository checks', () => {
    const {
        normalizeJsonConfig,
        RESPONSIVE_ATTRIBUTES,
        RESPONSIVE_TYPES,
    } = require('../../tools/normalize-json-config');
    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));
    const normalized = normalizeJsonConfig(JSON.parse(JSON.stringify(jsonConfig)));
    assert.deepEqual(normalized, jsonConfig, 'run tools/normalize-json-config.js after editing Admin config');

    const gaps = [];
    const walk = (node, trail) => {
        if (!node || typeof node !== 'object') {
            return;
        }
        if (!Array.isArray(node) && RESPONSIVE_TYPES.has(node.type)) {
            for (const attribute of RESPONSIVE_ATTRIBUTES) {
                if (node[attribute] === undefined) {
                    gaps.push(`${trail}/${attribute}`);
                }
            }
        }
        for (const [key, value] of Object.entries(node)) {
            if (value && typeof value === 'object') {
                walk(value, `${trail}/${key}`);
            }
        }
    };
    walk(jsonConfig.items, '');
    assert.deepEqual(gaps, []);
});

test('the mode and notification defaults are safe out of the box', () => {
    // Notifications stay off after an update; the steam restore is the helpful
    // default because cappuccino is the normal state.
    assert.equal(ioPackage.native.notificationsEnabled, false);
    assert.equal(ioPackage.native.espressoRestoreSteam, true);
    assert.equal(ioPackage.native.notificationService, 'telegram');
    assert.equal(ioPackage.native.notificationInstance, 'telegram.0');
    assert.equal(ioPackage.native.notificationRecipient, '');
    assert.match(ioPackage.native.notificationTemplate, /\{seconds\}/);

    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));
    const panel = jsonConfig.items.notifications;
    assert.equal(panel.type, 'panel');
    for (const key of [
        'notificationService',
        'notificationInstance',
        'notificationRecipient',
        'notificationTemplate',
    ]) {
        assert.match(panel.items[key].hidden, /!data\.notificationsEnabled/, `${key} must stay hidden while disabled`);
    }

    // Every service the parser knows has to be selectable in Admin.
    const { supportedServices } = require('../../lib/notifications');
    const offered = panel.items.notificationService.options.map(option => option.value);
    assert.deepEqual(offered.sort(), supportedServices().sort());
});

test('the notification tab pre-fills the instance and offers the matching adapter link', () => {
    const { supportedServices, adapterFor, defaultInstanceFor } = require('../../lib/notifications');
    const jsonConfig = JSON.parse(readText('admin', 'jsonConfig.json'));
    const items = jsonConfig.items.notifications.items;

    // Changing the service recalculates the target instance.
    assert.deepEqual(items.notificationInstance.onChange.alsoDependsOn, ['notificationService']);
    const calculate = new Function('data', `return ${items.notificationInstance.onChange.calculateFunc};`);
    for (const service of supportedServices()) {
        assert.equal(calculate({ notificationService: service }), defaultInstanceFor(service));
    }
    assert.equal(calculate({ notificationService: '' }), '');

    // Exactly one install link per service, each visible only for its service.
    for (const service of supportedServices()) {
        const link = items[`_install_${service.replace(/-/g, '_')}`];
        assert.ok(link, `${service} needs an install link`);
        assert.equal(link.type, 'staticLink');
        assert.equal(link.button, true);
        assert.match(link.hidden, new RegExp(`data\\.notificationService !== '${service}'`));
        for (const language of ['de', 'en', 'it', 'es', 'fr']) {
            assert.match(link.text[language], new RegExp(adapterFor(service)), `${service}/${language}`);
        }
    }
    const links = Object.keys(items).filter(key => key.startsWith('_install_'));
    assert.equal(links.length, supportedServices().length, 'no link for a service that no longer exists');
});
