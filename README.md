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
- Admin adapter 7.6.20 or newer
- An account of the official La Marzocco app
- The machine has to stay switched on at its mechanical main switch

## Installation

Choose the installation source that is currently available. As of **2026-08-05**, the public npm registry still returns `E404` for `iobroker.lamarzocco`. This is a dated status, not a permanent installation requirement; you can check the current availability with `npm view iobroker.lamarzocco version`.

### From npm after publication

```bash
cd /opt/iobroker
sudo -u iobroker npm install iobroker.lamarzocco@latest
sudo -u iobroker iobroker upload lamarzocco
```

### Alternatively from GitHub

```bash
cd /opt/iobroker
sudo -u iobroker npm install 'github:mrandreschmitz/ioBroker.lamarzocco#main'
sudo -u iobroker iobroker upload lamarzocco
```

### From a local archive

Copy the selected release archive to the ioBroker host as `/tmp/iobroker.lamarzocco-current.tgz`. Giving the selected file this unversioned, exact destination name avoids an ambiguous shell wildcard.

```bash
cd /opt/iobroker
sudo -u iobroker npm install /tmp/iobroker.lamarzocco-current.tgz
sudo -u iobroker iobroker upload lamarzocco
```

For a first installation, create the instance afterwards with `sudo -u iobroker iobroker add lamarzocco`. For an upgrade, do **not** add another instance: run the installation command for the chosen source, upload the adapter, restart the existing instance and reload the Admin interface. A detailed walkthrough in German is in [INSTALL_DE.md](INSTALL_DE.md).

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
npm install        # development dependencies
npm run lint       # ESLint
npm test           # unit tests (node --test) and the ioBroker package check (mocha)
npm run test:integration  # start the adapter with the latest ioBroker controller
```

GitHub Actions runs lint and the package check on Ubuntu with Node.js 22. Unit and integration tests run on Ubuntu with Node.js 22 and 24, and on Windows and macOS with Node.js 24.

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

The complete history is in [CHANGELOG.md](CHANGELOG.md).


### **WORK IN PROGRESS**
- (ioBroker-Bot) Adapter requires admin >= 7.8.23 now.

### 0.7.1 (2026-08-05)

- The token refresh margin is derived from a single clock reading, so it no longer varies with how busy the machine is.

### 0.7.0 (2026-08-05)

- A switching command is no longer reported as success on acceptance alone: `control.power` and `control.steam` keep the machine's own reading until a dashboard confirms the requested value, and `commands.lastResult` says whether a command was accepted, confirmed or never carried out.
- Notifications are no longer limited by the number of display slots.
- Stale statistics availability flags are corrected when the adapter starts with statistics switched off.
- An HTTP configuration error survives a successful status poll.
- A second integration test covers the declared minimum js-controller version.

### 0.6.7 (2026-08-05)

- Documentation only: a historical changelog entry about the copyright metadata was reworded. No code changed.

### 0.6.6 (2026-08-05)

- A steam restore that was accepted but not yet confirmed is retried at most once per poll interval. The quick verification poll after a command could still see the old machine state and triggered a burst of commands within seconds. The confirmation is never delayed by this.

### 0.6.5 (2026-08-05)

Result of an external review. Concurrency and persistence hardening.

- Modes and single commands share one queue, so a command issued while a mode is running decides the final state instead of being overwritten by it.
- A pending steam restore is cleared only once a dashboard actually reports the steam boiler as on; acceptance by the cloud is not proof of execution.
- A stored restore marker is discarded when the option is switched off.
- Boiler target values the cloud does not report keep their last reading; a present but unusable field raises a clear error.
- A list of recent extractions in which nothing can be read counts as an incompatible answer instead of an empty result.
- Extraction timestamps far in the future no longer freeze the notification cursor, and Signal-CMB batches are paced.

### 0.6.4 (2026-08-02)

0.6.3 fixed the wrong half: it only calmed an unreachable machine, while the report came from a machine in standby, which is reachable and simply has its boilers off.

- Only `CMMachineStatus` is required. A missing boiler widget no longer costs the poll; the affected states keep their last reading and everything the cloud does report is applied.
- Standby settles heating and readiness on its own, so those two are written rather than skipped.
- A present but malformed widget still throws, so a changed cloud format keeps surfacing.

### 0.6.3 (2026-08-02)

- A machine that is switched off at its main switch or off the network is no longer treated as a failed status poll. `device.cloudConnected` goes to `false`, the last known values stay, `info.connection` remains `true`, and the outage is logged once instead of once per interval.
- Missing widgets still fail loudly when the cloud claims the machine is connected, so a changed cloud format cannot hide behind the new path.

### 0.6.2 (2026-07-29)

The two findings the official adapter checker still reported for 0.6.1. No behaviour changed.

- The shutdown deadline is spelled out as `globalThis.setTimeout`. It has to stay Node's own timer, because `Adapter#setTimeout` refuses new timers once ioBroker begins shutdown, which would remove the two-second safety net; the explicit spelling documents the exception (E5005).
- `mocha` is out of the devDependencies again, because it arrives with `@iobroker/testing` (E0063).

### 0.6.1 (2026-07-29)

Follow-up hardening after the tagged 0.6.0 development snapshot. This is the intended first public npm release.

- Steam restoration is restart-safe, single-flight and transactional; failed restores retain their marker, while concurrent mode changes and older in-flight restores cannot clear a newer espresso session.
- Failed object creation retries the complete startup before cloud access, without parallel initialization or duplicate retry timers.
- Boolean configuration is fail-closed; HTTP bind addresses, ports and IPv6 URLs are validated, and transient server failures retry independently.
- Request bodies and excess pending controls are rejected, and shutdown fences all in-flight cloud, command, statistics and notification work.
- CI uses official ioBroker checks and real cross-platform js-controller startup tests on Node.js 22 and 24.
- Admin metadata, dependencies, documentation and package validation were brought in line with the current release checks.

### 0.6.0 (2026-07-29)

Result of an independent audit. The behaviour of the local HTTP API changed.

- **Breaking:** switching endpoints now require `POST`, `/api/status` requires `GET`. A wrong method returns `405` with an `Allow` header.
- **Breaking:** the API token is only read from `Authorization: Bearer …` or `X-API-Token`. A token in the query string is rejected with `401`.
- Internal failures return `{"ok":false,"error":"internal_error"}` instead of the raw exception message, which could contain paths and the serial number.
- Cloud error bodies are no longer stringified into the log and `info.lastError`; only an allow list of diagnostic fields is quoted, the serial number is masked and the text is bounded.
- Removed `status.rawDashboard`, which stored the entire cloud answer behind a negative list. Existing installations delete it on start.
- Fixed the shutdown abort controller being replaced on every token renewal, which made earlier requests run into the full 15 second timeout.
- A failed steam restore no longer loses `control.steamRestorePending`.
- All extractions newer than `notifications.lastNotified` are announced, oldest first, with progress persisted after each message.
- Discord now uses `userId`, or `serverId` plus `channelId`, instead of a generic `target` its adapter does not know.
- Two coffee machines in one account no longer resolve to an arbitrary first entry.
- Adapter checker findings: adapter-managed timers in the client, `common.news` limited to seven entries, minimum Node.js 22, `mocha` dropped from the devDependencies, workflow renamed to `test-and-release.yml` with read-only permissions, English README with a German [README_DE.md](README_DE.md).

### 0.5.0 (2026-07-28)

- Removed the daily trend including its settings, its states, the trend endpoint and the trend parser. Existing installations are cleaned up on start.
- Untouched: the lifetime counters, the recent extractions, `commands.refreshStatistics` and the post-brew refresh.

### 0.4.1 (2026-07-28)

- Pending cloud requests are aborted on shutdown, and the connection state is no longer written before its object exists.

### 0.4.0 (2026-07-28)

- Focused the notification services on Telegram, WhatsApp, Signal, Pushover, e-mail and Discord, pre-filled the target instance per service, and added a button leading to the required adapter.

### 0.3.2 (2026-07-28)

- Corrected the guide on writing values manually: use the value column, and remove the acknowledged tick, otherwise the adapter ignores the write.

### 0.3.1 (2026-07-28)

- Added a test notification button, because the read-only state that had to be edited for testing cannot be changed in Admin.

### 0.3.0 (2026-07-28)

- Added espresso and cappuccino modes with an automatic steam restore on standby, plus push notifications with the extraction time.

## Attribution and trademarks

The adapter icon is an espresso cup created specifically for this project in a neutral black and white palette; the generating script is in `tools/make-icon.py`. No artwork of La Marzocco is used. La Marzocco and the Marzocco lion are trademarks of La Marzocco S.r.l. This unofficial project is neither affiliated with nor endorsed by La Marzocco S.r.l.

The technical implementation of the cloud protocol was informed by the MIT-licensed project `zweckj/pylamarzocco`; details are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

MIT License

Copyright (c) 2026 André Schmitz

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
