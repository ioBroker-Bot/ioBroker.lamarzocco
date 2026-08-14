# La Marzocco for ioBroker

[Deutsch](README_DE.md) · **English**

Unofficial cloud integration for monitoring and controlling La Marzocco espresso machines, in particular the **Linea Micra**.

The adapter uses the same cloud connection as the official La Marzocco app. It switches the machine, reads its state, evaluates the brewing statistics and can send a push message after every espresso.

## Disclaimer

**Use at your own risk.** This adapter is an independent, unofficial project with no connection to La Marzocco S.r.l., and it uses a cloud interface that is not publicly documented.

The adapter switches a mains-powered espresso machine with a heated boiler on and off. That can lead to malfunctions, unintended heating, damage to property or persons, loss of warranty and guarantee claims against the manufacturer, and to your La Marzocco account being blocked. Never operate the machine unattended.

The software is provided free of charge and without any warranty ("as is"). To the extent permitted by law the author accepts no liability for damage arising from its use; operating the machine is your responsibility alone. Details are in [LICENSE](LICENSE).

The disclaimer has to be accepted in the **Disclaimer** tab of the adapter configuration. Without that confirmation the instance stays idle: no login, no status request, no commands.

## Features

- Login to the current La Marzocco cloud API with signed requests and automatic token renewal
- Automatic discovery of the machine in the account
- Switching the machine on and off, and controlling the steam boiler
- **Espresso** and **cappuccino** modes with an automatic steam restore on standby
- States for the machine, coffee and steam boiler, water warning, heating and readiness
- Optional statistics: lifetime counters and the most recent extractions with their extraction time
- Optional push message after every extraction via Telegram, WhatsApp, Signal, Pushover, e-mail or Discord
- Optional local HTTP endpoint for macOS shortcuts
- A guide tab in the adapter configuration, switchable between five languages

## Requirements

- Node.js 22 or newer
- js-controller 6.0.11 or newer
- Admin adapter 7.8.23 or newer
- An account of the official La Marzocco app
- The machine has to stay switched on at its mechanical main switch

## Installation

Install the adapter from the ioBroker repository: open **Adapters** in the Admin interface, search for `lamarzocco` and click the plus. That is the only supported way — installing past the instance management leaves ioBroker without a record of the adapter.

Create the instance afterwards with the plus next to the adapter, or on the command line with `iobroker add lamarzocco`. For an upgrade, do **not** add another instance: install the new version, then restart the existing instance and reload the Admin interface.

A detailed walkthrough in German, including what to do while the adapter is not listed yet, is in [INSTALL_DE.md](INSTALL_DE.md).

## Configuration

The adapter configuration has six tabs:

| Tab | Content |
|---|---|
| Disclaimer | Mandatory confirmation, without which nothing runs |
| La Marzocco cloud | Credentials, serial number, poll interval, steam restore |
| Guide | Step-by-step explanation in five languages |
| Statistics | Off by default; interval, period, number of extractions |
| Notifications | Off by default; service, target instance, message text, test button |
| Mac shortcut | Off by default; local HTTP endpoint with a token |

Statistics and notifications are deliberately switched off, so that an update does not start producing additional cloud requests on its own.

## States

### Control

| State | Type | Meaning |
|---|---|---|
| `control.power` | boolean, writable | `true` = brewing mode, `false` = standby. Reports what the machine last said, not what was requested |
| `control.steam` | boolean, writable | Steam boiler on or off |
| `control.steamRestorePending` | boolean | Steam will be re-enabled at the next standby |

### Status

| State | Meaning |
|---|---|
| `status.ready` | Machine is up to temperature and ready |
| `status.heating` | Machine is currently heating |
| `status.waterEmpty` | Water tank is empty |
| `status.machineMode` | `BrewingMode` or `StandBy` |
| `status.machineStatus` | Raw machine value, such as `PoweredOn` or `Brewing` |
| `status.coffeeTargetTemperature` | Target temperature of the coffee boiler in °C |
| `status.steamBoilerStatus`, `status.steamLevel` | State and level of the steam boiler |
| `status.lastUpdate` | Time of the last poll |

The former state `status.rawDashboard` was removed in 0.6.0. It stored the complete cloud answer, filtered only through a list of known secret field names, so any new field the cloud might add would have been stored unfiltered. Existing installations delete the object themselves on start.

**A machine in standby, switched off or off the network** is not an error. While the boilers are off the cloud delivers no boiler telemetry, and an unreachable machine additionally reports itself as not connected. In both cases the adapter applies everything that was reported and leaves the rest at its last reading, rather than overwriting it with a zero that would look like a real measurement. `info.connection` stays `true` — the cloud is reachable — and the episode is noted once in the log, not on every poll. Only a missing or unusable `CMMachineStatus` widget fails a poll.

**A command is accepted before it is executed.** The cloud only ever confirms that it took a command; whether the machine carried it out shows in the next dashboard. `control.power` and `control.steam` therefore keep the machine's own reading until then, and `commands.lastResult` states whether the last switching command was `angenommen`, `bestätigt` or `nicht ausgeführt`. A command that has demonstrably not taken effect within 90 seconds is also written to `info.lastError` — that is what you see when the machine is off at its main switch.

### Commands

All commands are buttons: after being triggered they fall back to `false` on their own.

| State | Effect |
|---|---|
| `commands.refresh` | Fetch the status immediately |
| `commands.refreshStatistics` | Fetch the statistics immediately |
| `commands.modeEspresso` | Switch on without steam |
| `commands.modeCappuccino` | Switch on with steam |
| `commands.testNotification` | Send a test message |

### Information

`info.connection`, `info.lastError`, `info.httpApiUrl` as well as `device.serialNumber`, `device.name`, `device.model` and `device.cloudConnected`.

**When switching by hand under "Objects"**, click the value in the *Value* column — not the pencil icon — and in the "Write value" dialog **clear the "Acknowledged" tick**. Without the tick the value is a command to the adapter, with the tick it is only a status report; with the tick set nothing happens.

## Espresso and cappuccino modes

Cappuccino is the normal state: machine on, steam boiler on. Espresso mode switches the machine on but leaves the steam boiler off — and deliberately applies to that one session only.

| State | HTTP path | Effect |
|---|---|---|
| `commands.modeCappuccino` | `/api/mode/cappuccino` | on, with steam |
| `commands.modeEspresso` | `/api/mode/espresso` | on, without steam |

As soon as the machine goes into standby afterwards — by hand, through the app or automatically — the adapter switches the steam boiler back on by itself. The next start is then as usual, without you having to remember anything.

`control.steamRestorePending` shows whether such a restore is outstanding; the flag survives a restart of the adapter.
`control.steamRestorePending` stays armed until a dashboard reports the steam boiler as on again. The cloud only ever confirms that it accepted a command, never that the machine carried it out, so an unconfirmed restore is retried at the next standby rather than being silently dropped. The behaviour can be switched off in the **La Marzocco cloud** tab.

## Statistics

Disabled by default. Once enabled in the **Statistics** tab, the adapter reads the values the official app shows as well.

| Field | Default | Limits |
|---|---|---|
| Statistics interval | 300 s | 60 to 3600 |
| Period in days | 7 | 1 to 30 |
| Maximum number of recent extractions | 10 | 1 to 20 |

The interval should not be shortened without a reason: this is an undocumented interface that can start enforcing a request limit at any time.

### Most important states

- `statistics.totalCoffee` and `statistics.totalFlush` — lifetime counters of the machine
- `statistics.lastEspresso.*` — the newest extraction with `extractionSeconds`, `time`, `timeIso`, `doseMode`, `doseIndex`
- `statistics.recent.espresso01` to `espressoNN` — the recent extractions individually, `espresso01` is always the newest
- `statistics.recent.json` — the same list as a JSON array
- `statistics.available`, `statistics.counterAvailable`, `statistics.recentAvailable` — partial status
- `statistics.lastAttempt`, `statistics.lastUpdate`, `statistics.lastError` — diagnostics

Timestamps exist twice: `time` as a Unix timestamp in milliseconds for calculations, and `timeIso` as a readable ISO 8601 string. `doseMode` and `doseIndex` come from the cloud unchanged; **Continuous** means the extraction was started and stopped manually with the button.

### Example `statistics.recent.json`

```json
[
  {
    "time": 1785143220000,
    "timeIso": "2026-07-27T08:07:00.000Z",
    "extractionSeconds": 38,
    "doseMode": "Continuous",
    "doseIndex": "Continuous",
    "doseValueNumerator": null
  }
]
```

After every extraction the adapter reloads about twelve seconds later on its own, recognised by the machine status `Brewing`. **No raw cloud answer is stored**; only the fields listed here ever reach the states.

A statistics failure affects neither the machine control nor `info.connection`. If only part of it fails, the last successful values are kept instead of being overwritten with zeros.

## Push notifications

Disabled by default. After every extraction the adapter sends a message containing the extraction time.

| Service | Required adapter | Recipient |
|---|---|---|
| Telegram | `telegram` | leave empty or a user name |
| WhatsApp | `whatsapp-cmb` | phone number, e.g. `+49…` |
| Signal | `signal-cmb` | phone number, e.g. `+49…` |
| Pushover | `pushover` | leave empty |
| E-mail | `email` | e-mail address |
| Discord | `discord` | user ID, or `serverId/channelId` |

The adapter does not send anything itself; it hands the message to the respective ioBroker adapter via `sendTo` — that adapter has to be installed and configured. The **target instance is pre-filled automatically**, and a button carrying the name of the required adapter leads to the adapter list.

Two prerequisites: **statistics have to be enabled**, because that is where the extraction time comes from, and the messaging adapter has to be running. WhatsApp and Signal additionally require a one-time activation with the CallMeBot service.

The text is freely configurable, the default being `ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge`:

| Placeholder | Content |
|---|---|
| `{seconds}` | Extraction time in seconds |
| `{time}` | Time of the extraction |
| `{timeIso}` | Full date according to ISO 8601 |
| `{totalCoffee}`, `{totalFlush}` | Lifetime counters |
| `{doseMode}`, `{doseIndex}` | Dose mode |
| `{machine}` | Name of the machine |

Unknown placeholders are left visible, so that a typo stands out.

To check the setup there is a **Send test message** button in the **Notifications** tab; it reports success or the reason for failure directly in the dialog. The test message carries the prefix `[Test]` and does not move the last reported extraction. After a restart an extraction that was already reported is not reported again, and an outage of the messenger only ends up in `notifications.lastError`.

## Local HTTP API

Optional, for macOS shortcuts. After enabling it in the **Mac shortcut** tab, the finished base address is in the state `info.httpApiUrl`.

| Path | Effect |
|---|---|
| `/api/power/on` | Switch the machine on |
| `/api/power/off` | Put the machine into standby |
| `/api/steam/on`, `/api/steam/off` | Steam boiler on or off |
| `/api/mode/cappuccino` | Switch on with steam |
| `/api/mode/espresso` | Switch on without steam, schedule the steam restore |
| `/api/status` | State as JSON, switches nothing |

**Switching paths require `POST`**, `/api/status` requires `GET`. A wrong method returns `405` with a matching `Allow` header — so neither an accidental visit from a browser nor a prefetching `HEAD` can switch the machine.

The API does not accept a request body: every action is completely defined by its path. A body or `Transfer-Encoding` therefore returns `413`. At most eight switching requests may be pending; while all eight slots are occupied, another switching request returns `429` and can be retried later.

The token belongs in the header and nowhere else. **A token in the URL is no longer accepted**, because URLs end up in histories, proxy logs and referrer headers:

```text
Authorization: Bearer YOUR_TOKEN
```

Without a valid token the endpoint answers `401`, for an unknown path `404`, for a wrong method `405`, for a request body `413`, when the switching queue is full `429`, and without a cloud connection `503`. Internal failures return nothing but `{"ok":false,"error":"internal_error"}` — the details stay in the log.

The bind setting accepts a host name, an IPv4 address or an IPv6 literal. IPv6 literals such as `2001:db8::10` may be entered with or without square brackets; `info.httpApiUrl` adds the brackets required in a URL. The port has to be an integer from `1024` through `65535` and defaults to `32123`. An invalid bind address or port prevents the HTTP API from starting and leaves `info.httpApiUrl` empty.

Example for a macOS shortcut:

```text
URL:     http://IP-OF-YOUR-IOBROKER:32123/api/power/on
Method:  POST
Header:  Authorization
Value:   Bearer YOUR_LONG_TOKEN
```

**Security:** the connection deliberately runs without TLS and belongs into a trusted home network only. Never forward the port in your router. Anyone who knows the token can switch the machine. Password and API token are treated by ioBroker as `encryptedNative` and `protectedNative`; the user name is stored normally.

## Languages

All labels, help texts and explanations are available in **German, English, Italian, Spanish and French**. Which language the configuration interface uses is decided by the language setting of the ioBroker Admin interface.

The **Guide** tab additionally has its own selector that switches the guide text independently of that.

## Development

```bash
npm ci             # development dependencies
npm run lint       # ESLint
npm run lint:fix   # ESLint with prettier, applying what it can fix
npm test           # unit tests (node --test) and the ioBroker package check (mocha)
npm run test:integration  # start the adapter with the latest ioBroker controller
```

GitHub Actions runs lint and the package check on Ubuntu with Node.js 24. Unit and integration tests run on Ubuntu with Node.js 22 and 24, and on Windows and macOS with Node.js 24.

Generated artifacts are guarded by synchronisation tests. After changing their sources, run:

```bash
node tools/make-repo-json.js
node tools/make-help-panel.js
node tools/normalize-json-config.js
python3 tools/make-icon.py admin/lamarzocco.png
```

## State of development

Verified against a real Linea Micra with Node.js 22 and js-controller 7:

- Login, machine discovery, switching on and off, steam boiler
- Espresso and cappuccino mode
- Statistics: lifetime counters and recent extractions match the official app
- Push notification via Telegram, including the test button

Not tried under real conditions are the delivery paths for WhatsApp, Signal, Pushover, e-mail and Discord. Their message formats are covered by tests, but have not been verified against a running service.

## Changelog

### 0.8.1 (2026-08-14)

Documentation only.

- The German installation walkthrough no longer runs `iobroker` commands through `sudo -u iobroker`. Running them as another user can leave a whole installation broken, so it uses the plain `iobroker` commands the controller provides. A test keeps `sudo` out of the documentation. This was in the first review feedback and had been missed.

### 0.8.0 (2026-08-11)

Everything here comes out of the listing review.

- Every object name is translated into all eleven repository languages. They used to carry German and English only, which the repository's object check rejects: Admin then shows a language the user did not ask for. The names live in `lib/object-names.js`, and a name that is not in that table now throws instead of reaching the object tree untranslated.
- The tests moved below `test/`: unit tests to `test/unit/`, the package and integration tests to `test/package.js` and `test/integration.js`. The `test-package/` and `test-integration/` directories are gone.
- The CI matrix no longer excludes any combination, so all six run.
- The hand-built `minimum-controller` job is removed. It checked out and installed by hand, which is a local copy of the ioBroker testing environment. The coverage it gave up is the declared js-controller floor; the standard matrix tests against the current controller.

### 0.7.10 (2026-08-09)

Documentation only.

- All three documents name the Admin version the adapter actually declares. The floor moved to 7.8.23 in 0.7.9 while the READMEs and the German walkthrough kept naming 7.6.20.
- The German walkthrough no longer ends a sentence in a colon that leads nowhere: the note about the package not being on npm lost its command when the GitHub instructions were removed in 0.7.4, and the note itself is obsolete now that the package is published.
- The check job's Node version and the new `lint:fix` script are documented, and a test ties the stated requirements to the declared ones so they cannot drift apart again.

### 0.7.9 (2026-08-09)

- The declared Admin floor follows the repository bot to 7.8.23, and the check job runs on Node 24. The test matrix still covers 22 and 24, which is what proves the adapter runs on the version it declares.

### 0.7.8 (2026-08-09)

- Which dependabot updates may merge on their own is now written in `.github/auto-merge.yml` and actually read by the workflow (S8914): development dependencies up to a minor bump, production dependencies only by a patch. Major updates are refused by the workflow itself whatever the file says, and a file that cannot be parsed means nothing merges.

### 0.7.7 (2026-08-09)

- A release no longer has to be edited by hand. The release job takes the headline from the tag annotation — written at the same moment as the tag, so it cannot go stale — and uploads the tarball it just published. Tags annotated with nothing but the version keep the title the action gives them.

### 0.7.6 (2026-08-09)

- The editor settings carry the jsonConfig schema Admin ships, matched against all three config files (W4042), and `eslint` is no longer pinned twice - it arrives as a peer of the shared configuration (E0078).
- A leftover changelog section that never became a release is gone; it still claimed an npm token was needed, which stopped being true when publishing moved to trusted publishing (W6028).

### 0.7.5 (2026-08-09)

Tooling and documentation; no behaviour changed.

- Linting and formatting move to `@iobroker/eslint-config`, the shared configuration every adapter in the repository is reviewed against (S0071, S0073). It pins ESLint 9, because `eslint-plugin-import` — one of its peers — has no build for ESLint 10 yet. Formatting changed across the whole codebase as a consequence; the test suite ran unchanged before and after.
- Every function in `lib/` and `tools/` carries JSDoc now, which is what the shared configuration asks for.
- Dependabot pull requests below a major bump are queued for automatic merge (S8913). Major updates stay a manual decision.
- The editor settings point at the io-package schema shipped by js-controller instead of the copy on schemastore (E4041).

### 0.7.4 (2026-08-09)

Documentation and packaging; no code changed.

- The installation instructions point at the ioBroker repository and nothing else. Installing from GitHub or straight from the package manager is discouraged, and the repository checker rejects documentation that suggests it (E6013). The German walkthrough covers the local archive for the time before the listing is complete.
- `CHANGELOG_OLD.md` no longer travels inside the npm package (S9508).
- `.vscode/settings.json` was written in 0.7.2 but excluded by `.gitignore`, so it never reached the repository (S4036).

### 0.7.3 (2026-08-09)

Documentation and metadata; no code changed.

- The installation instructions use the ioBroker tooling — the Admin interface or `iobroker url` — instead of calling the package manager directly. A direct call bypasses the instance management, and the repository checker rejects it (E6012).
- `@types/node` is pinned to the 22 line so it cannot pull a major newer than the Node.js version the adapter declares (W0066).

### 0.7.2 (2026-08-09)

Housekeeping for the repository listing; no functional change.

- The changelog lives here in README.md now, with entries up to 0.6.7 moved to [CHANGELOG_OLD.md](CHANGELOG_OLD.md). CHANGELOG.md is gone, which is what the repository checker asks for.
- This version is published from the release workflow rather than from a laptop, so npm records a provenance signature for it.
- Added `@types/node`, a `tsconfig.json` and VS Code JSON schema settings. None of them affect the published package; they only give an editor something to check against.

### 0.7.1 (2026-08-05)

- The token refresh margin is derived from a single clock reading. `setTokens` read the clock twice — once for the expiry and once for the margin — so the milliseconds in between shrank the value. A two minute token yielded 30000 on a fast machine and 29999 on a slow one. Nothing depended on the difference in practice, but it made the margin depend on how busy the machine happened to be, and it turned the Windows CI run red.

### 0.7.0 (2026-08-05)

The remaining items from the external review. One of them changes what a control state means.

- **A switching command is no longer reported as success on acceptance alone.** The cloud confirms that it took a command, never that the machine ran it, so `control.power` and `control.steam` now keep the value the machine itself last reported until a dashboard shows the requested one. Switching a machine that is off at its main switch used to read as success until the next poll corrected it silently. The new state `commands.lastResult` carries `angenommen`, `bestätigt` or `nicht ausgeführt`, and a command that has demonstrably not taken effect within 90 seconds is logged as a warning and written to `info.lastError`. An answer that does not report the value at all is treated as no evidence either way and waits.
- Notifications are no longer limited by the display slots. The recent-extraction list is parsed in full for notifications and only sliced for the `statistics.recent.*` states, so more new extractions than slots no longer silences the older ones.
- Statistics availability flags left over from an earlier run are corrected when the adapter starts with statistics switched off. The counters and extraction history stay untouched; they are history, not a promise of freshness.
- `info.lastError` distinguishes where an error came from. A successful status poll no longer clears an HTTP configuration error, because the poll fixed nothing about the HTTP endpoint.
- A second integration test runs against js-controller 6.0.11, the version the adapter declares as its minimum, next to the existing one against `latest`. Its CI job is separate and non-blocking.

[Older changelogs can be found there](CHANGELOG_OLD.md)

## Attribution and trademarks

The adapter icon is an espresso cup created specifically for this project in a neutral black and white palette; the generating script is in `tools/make-icon.py`. No artwork of La Marzocco is used. La Marzocco and the Marzocco lion are trademarks of La Marzocco S.r.l. This unofficial project is neither affiliated with nor endorsed by La Marzocco S.r.l.

The technical implementation of the cloud protocol was informed by the MIT-licensed project `zweckj/pylamarzocco`; details are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

MIT License

Copyright (c) 2026 André Schmitz

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
