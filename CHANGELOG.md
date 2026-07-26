# Changelog

All notable changes to this project are documented in this file.

## 0.1.3 (2026-07-26)

- Replaced the official La Marzocco app icon with an original espresso cup design that carries no third-party artwork, and added its generator script under `tools/`.
- Pointed `repository.url` at the project repository instead of the `example.invalid` placeholder.
- Added the required `common.readme` link to the ioBroker metadata.
- Changed `common.extIcon` from the Google Play CDN to the icon hosted in the project repository.
- Added the author contact, homepage, and issue tracker to the npm metadata.
- Added ESLint, the official ioBroker package validation suite, and a GitHub Actions workflow that lints and tests on Node.js 20, 22, and 24.
- No runtime behaviour changed.

## 0.1.2 (2026-07-26)

- Replaced the generic coffee cup with the current official La Marzocco app icon.
- Refined the adapter title and description while retaining the required lowercase technical ID.
- Added complete German and English names for all adapter objects.
- Improved state roles for device reachability, temperature, maintenance, activity, and URL values.
- Recorded the successful Linea Micra live test.

## 0.1.1 (2026-07-26)

- Aligned the npm and ioBroker package metadata with version 0.1.1.
- Added ioBroker release news and disabled new instances until they are configured.
- Added an original generic coffee icon without third-party branding.
- Localized the Admin configuration interface in English and German.
- Improved automatic reconnection and made dashboard and state handling more robust.
- Hardened token refresh, HTTP 401 recovery, and installation-key persistence.
- Embedded the external icon as a self-contained data URI and documented the remaining repository URL publication blocker.

## 0.1.0 (2026-07-26)

- Published the initial testable MVP for La Marzocco Home espresso machines.
