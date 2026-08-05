# Changelog

All notable changes to this project are documented in this file.

## Unveröffentlicht

- CI only: a guarded `deploy` job publishes a version tag from GitHub Actions. It waits for the checks and the adapter matrix, runs only for `refs/tags/v*`, and its write permissions are scoped to that one job. Publishing from CI is also what produces npm provenance, which a publish from a laptop cannot provide. Requires an npm automation token stored as the repository secret `NPM_TOKEN`.

## 0.7.1 (2026-08-05)

- The token refresh margin is derived from a single clock reading. `setTokens` read the clock twice — once for the expiry and once for the margin — so the milliseconds in between shrank the value. A two minute token yielded 30000 on a fast machine and 29999 on a slow one. Nothing depended on the difference in practice, but it made the margin depend on how busy the machine happened to be, and it turned the Windows CI run red.

## 0.7.0 (2026-08-05)

The remaining items from the external review. One of them changes what a control state means.

- **A switching command is no longer reported as success on acceptance alone.** The cloud confirms that it took a command, never that the machine ran it, so `control.power` and `control.steam` now keep the value the machine itself last reported until a dashboard shows the requested one. Switching a machine that is off at its main switch used to read as success until the next poll corrected it silently. The new state `commands.lastResult` carries `angenommen`, `bestätigt` or `nicht ausgeführt`, and a command that has demonstrably not taken effect within 90 seconds is logged as a warning and written to `info.lastError`. An answer that does not report the value at all is treated as no evidence either way and waits.
- Notifications are no longer limited by the display slots. The recent-extraction list is parsed in full for notifications and only sliced for the `statistics.recent.*` states, so more new extractions than slots no longer silences the older ones.
- Statistics availability flags left over from an earlier run are corrected when the adapter starts with statistics switched off. The counters and extraction history stay untouched; they are history, not a promise of freshness.
- `info.lastError` distinguishes where an error came from. A successful status poll no longer clears an HTTP configuration error, because the poll fixed nothing about the HTTP endpoint.
- A second integration test runs against js-controller 6.0.11, the version the adapter declares as its minimum, next to the existing one against `latest`. Its CI job is separate and non-blocking.

## 0.6.7 (2026-08-05)

Documentation only; no code changed.

- Reworded a historical changelog entry about the copyright metadata. The correction it describes is unchanged, the wording is simply neutral now.

## 0.6.6 (2026-08-05)

Observed on a real machine right after 0.6.5 went out.

- A steam restore that the cloud accepted but has not confirmed yet is retried at most once per poll interval. Every command schedules a quick verification poll a few seconds later; that poll could still see the machine in its old state, which triggered the next attempt immediately — two commands within three seconds in the observed run, and potentially more if the machine takes longer. The confirmation itself is unaffected and still ends the restore as soon as a dashboard reports the steam boiler as on.

## 0.6.5 (2026-08-05)

Result of an external review. Concurrency and persistence hardening; no configuration or state was removed.

- **Modes and single commands now share one queue.** A mode is a transaction over power, marker and steam, but its steps used to run on a separate queue from single commands. A steam command issued while a mode waited for its power step slipped between the transaction's steps and was then overwritten by it — the newer user intent lost. Both now run on one queue, and the transaction's internal steps bypass it, so a later command runs after the mode and decides the final state.
- A stale standby steam restore can no longer overtake a newer mode: it decides inside its own queue slot and stands down when a transaction has taken over the steam state in the meantime.
- **A pending steam restore is only cleared by evidence.** The cloud confirms that it accepted a command, never that the machine carried it out. The marker now stays armed until a later dashboard actually reports the steam boiler as on; an unconfirmed restore is retried at the next standby observation.
- A persisted restore marker is discarded on start when `espressoRestoreSteam` is switched off. It is discarded rather than ignored, because an ignored marker would fire the moment the option is switched back on, long after that espresso session ended.
- Boiler target values that the cloud does not report keep their last reading instead of being written as `0` or an empty string, which would look like a real measurement. A field that is present but unusable raises a clear error.
- A non-empty list of recent extractions in which no entry can be read is treated as an incompatible answer instead of a successful empty fetch, which used to wipe the last espresso and every slot. A genuinely empty list stays valid, and single malformed entries are still skipped.
- Extraction timestamps more than an hour in the future are ignored for notifications, and a stored notification cursor that lies in the future is reset on start. One such entry used to park the cursor ahead and silence every later extraction.
- Signal-CMB messages in a batch are spaced by more than a second, because CallMeBot blocks a sender for 15 minutes otherwise. Other messengers are not slowed down, and the timer belongs to the adapter, so a shutdown clears it.
- An unload during state subscription can no longer be followed by a new cloud client.
- New default notification text for a fresh instance: "ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge". The title stays "La Marzocco". Existing instances keep whatever they have; defaults only apply to an instance that is created anew.

## 0.6.4 (2026-08-02)

0.6.3 fixed the wrong half of the problem. It only calmed the case where the cloud reports `connected: false`, but the machine that produced the report was **in standby and perfectly reachable** — the cloud simply delivers no boiler telemetry while the boilers are off. The strict widget requirement was the actual defect.

- Only `CMMachineStatus` is required now. It is the one widget without which the answer says nothing at all; a missing or unusable one still fails the poll.
- A missing boiler widget no longer costs the poll. Everything the cloud does report is applied — power, machine mode, machine status, water alarm — and the states that were not reported keep their last reading instead of being overwritten with a zero or an empty string, which would look like real telemetry.
- Standby settles two values on its own: a machine that is off is neither heating nor ready, whatever the boilers would have said. Those two are therefore written, not skipped.
- A widget that is present but malformed still throws. That is a changed cloud format, not an absent reading, and it has to surface.
- The log names the widget codes that did arrive, once per episode. Codes are structure, not content: no measured value, no serial number, nothing from the account.

## 0.6.3 (2026-08-02)

- A machine that is switched off at its main switch or off the network is no longer treated as a failed status poll. The cloud answers such a request with `connected: false` and moves the boiler telemetry into `invalidWidgets` without an output, which the adapter read as an incomplete answer and reported as `Statusabfrage fehlgeschlagen: Dashboard-Antwort enthält nicht alle Pflicht-Widgets`. Now `device.cloudConnected` goes to `false`, the last known values stay instead of being discarded, `info.connection` remains `true` — the cloud is reachable, the machine is not — and the outage is logged once per outage instead of once per interval.
- Missing widgets still fail loudly when the cloud claims the machine is connected, when the field is absent, or when it carries a value that is neither true nor false. A changed cloud format has to keep surfacing as an error rather than hiding behind the new path.

## 0.6.2 (2026-07-29)

The two findings the official adapter checker still reported for 0.6.1. No behaviour changed.

- The shutdown deadline is now spelled out as `globalThis.setTimeout`. It has to stay Node's own timer, because `Adapter#setTimeout` refuses new timers once ioBroker begins shutdown and the two-second safety net would silently disappear; the explicit spelling documents the exception and stops the checker from reading it as a forgotten adapter timer (E5005).
- `mocha` is out of the devDependencies again. It arrives with `@iobroker/testing`, and two copies can disagree (E0063).
- `common.news` carries only 0.6.2, because no earlier version was ever published. The full history stays in this file.

Still open on purpose: the workflow has no `deploy` job (E3012). Adding it would publish every tag automatically and requires an npm token stored as a repository secret — that is a decision, not a defect.

## 0.6.1 (2026-07-29)

Follow-up hardening after the tagged 0.6.0 development snapshot. This is the intended first public npm release.

- A pending steam restore now also runs when the first valid observation after an adapter restart is already standby. A fresh espresso mode first waits for a real power-on observation, the restore marker is persisted before steam is switched off, concurrent observations share one command, failures preserve the marker for retry, and older restores or mode transactions cannot clear a newer espresso session.
- A failed object creation now retries the complete initialization before any cloud request. A single in-flight promise prevents parallel starts, early error states are not written before their objects exist, and secondary database failures no longer escape timer callbacks as unhandled rejections.
- HTTP enablement uses fail-closed Boolean normalization. Bind addresses and ports are validated, bracketed and unbracketed IPv6 literals work, request bodies and excess pending commands are rejected, and transient startup failures retry independently of cloud reconnects.
- Shutdown closes the HTTP server independently of ioBroker state writes and has a two-second callback deadline. In-flight cloud, command, statistics and notification work cannot publish states or arm timers after unload.
- The workflow now uses the official ioBroker checks and real js-controller startup tests on Node.js 22 and 24 across Linux, Windows and macOS. Admin controls have responsive sizes and all repository languages.
- `@iobroker/adapter-core`, the testing tools and Admin requirement were updated. Generated metadata, documentation and package contents are guarded by regression tests.
- `common.news` contains only 0.6.1 because npm confirms that neither 0.6.0 nor the older tagged development snapshots were publicly released. The complete internal history stays in this file.

## 0.6.0 (2026-07-29)

Result of an independent audit. Behaviour of the local HTTP API changed.

- **Breaking:** switching endpoints now require `POST`, `/api/status` requires `GET`. A wrong method returns `405` with an `Allow` header, so neither a browser visit nor a prefetching `HEAD` can switch the machine any more.
- **Breaking:** the API token is only read from `Authorization: Bearer …` or `X-API-Token`. A token in the query string is rejected with `401`, because URLs end up in histories, proxy logs and referrer headers.
- Internal failures return `{"ok":false,"error":"internal_error"}` instead of the raw exception message, which previously could contain paths and the serial number.
- Cloud error bodies are no longer stringified into the log and `info.lastError`. Only an allow list of diagnostic fields is quoted, the serial number is masked and the text is bounded.
- Removed `status.rawDashboard`. It stored the entire cloud answer filtered by a negative list, so any future secret field would have been persisted. Existing installations delete the object on start.
- Fixed the shutdown abort controller being replaced on every token renewal: requests started earlier listened on a controller `abortPendingRequests()` never touched, so they ran into the full 15 second timeout. A regression test proves the difference (15 s before, 17 ms after).
- A failed steam restore no longer loses `control.steamRestorePending`; the flag is cleared only after the command succeeded and is retried at the next standby.
- All extractions newer than `notifications.lastNotified` are announced, oldest first, with progress persisted after each message. Previously only the newest one was sent, so a second shot between two statistics runs was silently dropped.
- Discord now uses the fields its adapter documents (`userId`, or `serverId` plus `channelId`) instead of a generic `target`, which that adapter does not know.
- Two coffee machines in one account no longer resolve to an arbitrary first entry; the adapter stops with a clear message and logs only masked serial numbers.

Findings of the official ioBroker adapter checker, as far as they could be settled without a decision of yours:

- The request timeout in the client uses the adapter's own timer functions, so js-controller can clear it on unload instead of finding a stray global timer.
- `common.news` is limited to the seven newest releases, because the repository builder truncates the rest anyway. The complete history stays here in this file.
- Minimum Node.js version raised to 22; version 20 has been out of support since April 2026. The CI matrix now runs 22 and 24.
- `mocha` removed from the devDependencies: it already arrives with `@iobroker/testing`, and two copies can disagree.
- The workflow is called `test-and-release.yml`, the name the checker expects, with read-only permissions. It still does not publish anything.
- `.commitinfo` added to `.gitignore`.
- `README.md` is now the English documentation, as the repository requires, with a `## Changelog` and a `## License` section. The complete German version moved unchanged to `README_DE.md`; both link to each other.
- Adapter title, description and all release notes are now also available in Russian, Portuguese, Dutch, French, Italian, Spanish, Polish, Ukrainian and Chinese.
- Minimum Admin version raised to 7.6.17. Should your Admin be older, ioBroker refuses the update with a message naming the version — the running instance keeps working until you update Admin.

## 0.5.0 (2026-07-28)

- Removed the daily trend. It fetched an additional cloud endpoint every interval to deliver per-day totals, which turned out not to be needed, and its label was easily mistaken for the list of recent extractions.
- Gone with it: the `statisticsTrendEnabled` and `statisticsTimezone` settings, the `statistics.trend.*` states, `statistics.trendAvailable`, the trend endpoint in the client and the trend parser including the time zone resolution.
- Existing installations are cleaned up on start: the now unused trend objects are deleted instead of being left behind showing values that never update again.
- The statistics description no longer promises a trend.
- Untouched: the total counters, the recent extractions, `commands.refreshStatistics` and the post-brew refresh.

## 0.4.1 (2026-07-28)

Two defensive fixes for shutdown, no new features.

- A pending cloud request could keep the process alive for up to its full 15 second timeout, past the window js-controller grants before it resorts to SIGKILL. Requests now carry a shutdown signal that `onUnload` triggers, and each request releases its listener again so a long running adapter does not accumulate them.
- `info.connection` is only written once `ensureObjects()` has completed. js-controller warned about a state without an object; that happens while an instance is being deleted, and when object creation itself failed and the error handler wrote the state anyway.
- The request timeout moved into a named constant instead of being repeated inline.

## 0.4.0 (2026-07-28)

- Reduced the notification services to the six that are practical to support: Telegram, WhatsApp, Signal, Pushover, e-mail and Discord. Gotify, Matrix and the generic entry were removed from the selection; a configuration still naming one of them keeps working and sends plain text.
- Selecting a service now fills the target instance automatically, so Telegram yields `telegram.0`. It only needs changing for a different instance number.
- Each service shows a button naming the ioBroker adapter it requires, leading to the adapter list. It is only needed when that adapter is missing, and the note next to it says to save first.
- The guide explains the pre-fill, the adapter button, and that WhatsApp and Signal run through CallMeBot and need a one-time authorisation there.

## 0.3.2 (2026-07-28)

- Corrected two demonstrably wrong instructions in the guide. It told readers to reach a value through the pencil icon, which opens the object description instead, and it never mentioned the acknowledged flag.
- The guide now explains that a manually written value must have the "acknowledged" tick removed, and why: an acknowledged value is a confirmation rather than a command, so the adapter ignores it silently and nothing happens at all.
- Both points are documented in the README as well.
- Added a "Send test message" button directly to the notifications tab, so the setup can be verified without leaving the configuration dialog. It reports success or the concrete failure reason inline.
- The adapter now answers `testNotification` messages, and `common.messagebox` was enabled so the instance may receive them.

## 0.3.1 (2026-07-28)

- Added `commands.testNotification`. Verifying the messenger setup previously required editing `notifications.lastNotified` by hand, which Admin refuses because the state is read-only — so there was no supported way to test delivery short of pulling a shot.
- The test message uses the last real extraction, or sample values when none exists yet, carries a `[Test]` prefix and deliberately does not move the last announced extraction, so the next genuine espresso is still announced.
- Both the test button and the automatic notification now share one send path, so a fix applies to both.

## 0.3.0 (2026-07-28)

- Added an espresso and a cappuccino mode, available both as data points (`commands.modeEspresso`, `commands.modeCappuccino`) and as HTTP endpoints (`/api/mode/espresso`, `/api/mode/cappuccino`). Each switches power and steam in one call.
- Espresso mode is a single session: as soon as the machine reaches standby, the adapter switches the steam boiler back on, so the next start is the usual cappuccino setup. The pending restore is visible in `control.steamRestorePending` and survives an adapter restart.
- The restore can be switched off with the new `espressoRestoreSteam` option.
- Added push notifications carrying the extraction time after every shot, with a dedicated configuration tab. Supported are Telegram, Pushover, Gotify, Signal, WhatsApp, e-mail, Discord and Matrix, plus a generic mode; the payload shape per service lives in the new `lib/notifications.js` and is covered by tests.
- The message text is a template with placeholders for the extraction time, clock time, full date, counters, dose mode and machine name. Unknown placeholders stay visible instead of vanishing silently.
- Notifications are off by default, require statistics to be enabled, never announce an extraction twice, and a messenger failure affects neither the machine nor the statistics.
- `/api/status` additionally reports `steamRestorePending`.

## 0.2.2 (2026-07-28)

- Rewrote the guide for readers who have never opened the Shortcuts app. It now has eleven short sections instead of dense paragraphs, with one numbered step per block.
- Added a fully worked example that walks through building the "Micra on" shortcut in twelve steps, using concrete placeholder values for the address and the token, and naming the two mistakes that actually break it: a missing space after `Bearer` and a misspelled `Authorization`.
- Added a section explaining where to find the base address in ioBroker, and that the API token cannot be read back because it is stored encrypted.
- Added a troubleshooting section that maps each error response to its cause, including the case of a changed IP address.
- Corrected Spanish special characters that had been typed with the wrong diacritics.

## 0.2.1 (2026-07-28)

- Every label, help text and explanation in the configuration is now available in German, English, Italian, Spanish and French. Admin renders whichever language its own interface is set to.
- The guide tab was expanded considerably: it now explains each writable data point and the exact effect of its values, the read-only status values, the statistics fields including the meaning of `Continuous`, and every HTTP endpoint with its response.
- The guide is generated from a single content table by `tools/make-help-panel.js`, so the five languages cannot drift apart; a test fails when the committed panel and the generated one differ.
- Structure instead of plain text: the guide uses headers and dividers per section and one block per paragraph, because jsonConfig renders no line breaks inside a text.
- Added a test that fails when any Admin text lacks one of the five languages.

## 0.2.0 (2026-07-27)

Added statistics support. The feature reads an **undocumented** cloud endpoint and is therefore unofficial and can break at any time.

- Added `lib/statistics.js` with pure, separately tested parsers for the counter, recent extraction and trend widgets.
- Extended the cloud client with `getExtendedStatistics()`, `getCoffeeAndFlushCounter()`, `getLastCoffee()` and `getCoffeeAndFlushTrend()`. They reuse the existing signing, sign-in and single 401 retry; no second authentication path was introduced.
- New statistics data points: total coffee and flush counters, the newest extraction, the recent extractions both as indexed slots and as JSON, an optional trend, plus availability and diagnostic states.
- New `commands.refreshStatistics` button for a manual update.
- Statistics are **disabled by default** so an update does not create additional cloud requests unasked.
- Statistics run on their own recursive timer, never overlap, and are limited to at most one queued follow-up run.
- Partial failures are handled individually: a trend failure keeps counters and extractions, and a failing part keeps its last successful values instead of being overwritten with zeroes.
- A statistics failure never changes `info.connection` and never blocks power, steam or the local HTTP API.
- After an extraction ends, the adapter reloads the statistics once about twelve seconds later, detected from the `Brewing` machine status without adding a websocket.
- Only whitelisted fields reach the states; no raw cloud response is stored and error texts carry neither response bodies nor the serial number.
- New guide tab in the Admin configuration explaining setup, data points, statistics and the macOS shortcut, switchable between German and English.
- Timestamps are published both as Unix milliseconds and as ISO 8601 strings.

## 0.1.8 (2026-07-26)

- `onReady` creates all objects before the first state write. js-controller warned that `lamarzocco.0.info.connection` had no existing object and announced this as an error in future versions; `info` and `info.connection` are now part of `ensureObjects()` instead of relying on the io-package instanceObjects having been applied first.
- A test now replays the full startup and fails if any state is written before its object exists.

## 0.1.7 (2026-07-26)

- Added the `i18n` declaration that Admin requires at the root of `jsonConfig`. Without it Admin rejected the whole configuration schema; the error had been hidden behind the `validatorErrorText` cascade in 0.1.6.
- The test suite now also checks this declaration.

## 0.1.6 (2026-07-26)

- Fixed the Admin configuration dialog crashing with React error #31 as soon as the disclaimer tab was opened. `validatorErrorText` has to be a plain string; a `{de, en}` object made Admin reject the whole jsonConfig and then rendered the raw object.
- Added a test that rejects translation objects in jsonConfig attributes which Admin requires to be strings.
- Moved the explanation of the confirmation into the checkbox help text, where translations are supported.

## 0.1.5 (2026-07-26)

- Recategorised the adapter from `hardware` to `household` and moved it from tier 3 to tier 2, which is where a cloud data source belongs.
- Lowered the Admin requirement from 7.6.17 to 7.0.0; the previous floor locked out capable installations for no reason.
- `info.httpApiUrl` now publishes the reachable LAN address instead of the wildcard bind `0.0.0.0`, so the macOS shortcut can use it directly.
- A failing local HTTP request no longer marks the cloud connection as broken.
- The access token lifetime is taken from `expiresIn` or the JWT expiry instead of a hardcoded hour, with the refresh margin scaled down for short-lived tokens.
- A control write that arrives before the cloud connection is up is now logged and reported in `info.lastError` instead of being dropped silently.
- Five consecutive polling failures now trigger a full re-initialization including machine discovery, so a stale machine selection recovers on its own.
- Removed the unused `getSettings()` client method.
- Pinned patched versions of transitive development dependencies; `npm audit` reports no vulnerabilities.

## 0.1.4 (2026-07-26)

- Added a liability disclaimer that has to be accepted in the adapter configuration. Until it is accepted the instance stays idle: no sign-in, no polling, no commands, no local HTTP API. This also applies to existing instances after an update.
- The Admin configuration cannot be saved while the confirmation is missing.
- Corrected the copyright and author metadata to name a single party that can license the code.
- Added the pylamarzocco attribution to the header of `lib/lamarzocco-client.js` so it travels with the file.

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

- Completed the initial testable MVP for La Marzocco Home espresso machines.
