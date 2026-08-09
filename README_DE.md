# La Marzocco für ioBroker

**Deutsch** · [English](README.md)

Inoffizielle Cloud-Integration zur Steuerung und Überwachung von La Marzocco Espressomaschinen, insbesondere der **Linea Micra**.

Der Adapter nutzt dieselbe Cloud-Verbindung wie die offizielle La-Marzocco-App. Er schaltet die Maschine, liest ihren Zustand, wertet die Bezugsstatistik aus und kann nach jedem Espresso eine Push-Nachricht verschicken.

## Haftungsausschluss

**Die Nutzung erfolgt auf eigene Gefahr.** Dieser Adapter ist ein unabhängiges, inoffizielles Projekt ohne Verbindung zu La Marzocco S.r.l. und nutzt eine nicht öffentlich dokumentierte Cloud-Schnittstelle.

Der Adapter schaltet eine netzbetriebene Espressomaschine mit beheiztem Boiler ein und aus. Das kann zu Fehlfunktionen, unbeabsichtigtem Aufheizen, Sach- oder Personenschäden, zum Verlust von Gewährleistungs- und Garantieansprüchen gegenüber dem Hersteller sowie zur Sperrung des La-Marzocco-Kontos führen. Betreibe die Maschine niemals unbeaufsichtigt.

Die Software wird kostenlos und ohne jede Gewährleistung bereitgestellt („as is"). Der Autor übernimmt im gesetzlich zulässigen Rahmen keine Haftung für Schäden, die aus der Nutzung entstehen; der Betrieb der Maschine liegt allein in deiner Verantwortung. Einzelheiten stehen in [LICENSE](LICENSE).

Der Haftungsausschluss muss im Reiter **Haftungsausschluss** der Adapterkonfiguration bestätigt werden. Ohne Bestätigung bleibt die Instanz untätig: keine Anmeldung, keine Statusabfrage, keine Befehle.

## Funktionsumfang

- Anmeldung an der aktuellen La-Marzocco-Cloud-API mit signierten Anfragen und automatischer Token-Erneuerung
- Automatische Erkennung der Maschine im Konto
- Ein- und Ausschalten sowie Dampfboiler steuern
- Modi **Espresso** und **Cappuccino** mit automatischer Dampf-Rückstellung beim Standby
- Status für Maschine, Kaffee- und Dampfboiler, Wasserwarnung, Aufheizen und Bereitschaft
- Optionale Statistiken: Gesamtzähler sowie die letzten Bezüge mit Extraktionsdauer
- Optionale Push-Nachricht nach jedem Bezug über Telegram, WhatsApp, Signal, Pushover, E-Mail oder Discord
- Optionaler lokaler HTTP-Endpunkt für macOS-Kurzbefehle
- Anleitungs-Reiter in der Adapterkonfiguration, umschaltbar zwischen fünf Sprachen

## Voraussetzungen

- Node.js 22 oder neuer
- js-controller 6.0.11 oder neuer
- Admin-Adapter 7.6.20 oder neuer
- Ein Konto der offiziellen La-Marzocco-App
- Die Maschine muss am mechanischen Hauptschalter eingeschaltet bleiben

## Installation

Wähle die Installationsquelle, die aktuell verfügbar ist. Beim Release-Audit am **29.07.2026** lieferte die öffentliche npm-Registry für `iobroker.lamarzocco` noch `E404`. Das ist ein datierter Status und keine dauerhafte Installationsvorgabe; mit `npm view iobroker.lamarzocco version` lässt sich die aktuelle Verfügbarkeit prüfen.

### Nach der Veröffentlichung über npm

```bash
cd /opt/iobroker
sudo -u iobroker npm install iobroker.lamarzocco@latest
sudo -u iobroker iobroker upload lamarzocco
```

### Alternativ über GitHub

```bash
cd /opt/iobroker
sudo -u iobroker npm install 'github:mrandreschmitz/ioBroker.lamarzocco#main'
sudo -u iobroker iobroker upload lamarzocco
```

### Aus einem lokalen Archiv

Kopiere das ausgewählte Release-Archiv unter dem eindeutigen Namen `/tmp/iobroker.lamarzocco-current.tgz` auf den ioBroker-Rechner. Dieser unversionierte Zielname vermeidet einen mehrdeutigen Shell-Platzhalter.

```bash
cd /opt/iobroker
sudo -u iobroker npm install /tmp/iobroker.lamarzocco-current.tgz
sudo -u iobroker iobroker upload lamarzocco
```

Bei einer Erstinstallation anschließend mit `sudo -u iobroker iobroker add lamarzocco` die Instanz anlegen. Bei einem Upgrade **keine** weitere Instanz hinzufügen: den Installationsbefehl der gewählten Quelle und den Upload ausführen, die vorhandene Instanz neu starten und die Admin-Oberfläche neu laden. Die ausführliche Anleitung steht in [INSTALL_DE.md](INSTALL_DE.md).

## Konfiguration

Die Adapterkonfiguration hat sechs Reiter:

| Reiter | Inhalt |
|---|---|
| Haftungsausschluss | Pflichtbestätigung, ohne die nichts läuft |
| La Marzocco Cloud | Zugangsdaten, Seriennummer, Abfrageintervall, Dampf-Rückstellung |
| Anleitung | Schritt-für-Schritt-Erklärung in fünf Sprachen |
| Statistiken | Standardmäßig aus; Intervall, Zeitraum, Anzahl der Bezüge |
| Benachrichtigungen | Standardmäßig aus; Dienst, Ziel-Instanz, Nachrichtentext, Testknopf |
| Mac-Kurzbefehl | Standardmäßig aus; lokaler HTTP-Endpunkt mit Token |

Statistiken und Benachrichtigungen sind bewusst abgeschaltet, damit ein Update keine zusätzlichen Cloud-Anfragen erzeugt.

## Datenpunkte

### Steuerung

| Datenpunkt | Typ | Bedeutung |
|---|---|---|
| `control.power` | boolean, schreibbar | `true` = Betrieb, `false` = Standby. Zeigt, was die Maschine zuletzt gemeldet hat, nicht was angefordert wurde |
| `control.steam` | boolean, schreibbar | Dampfboiler ein oder aus |
| `control.steamRestorePending` | boolean | Dampf wird beim nächsten Standby reaktiviert |

### Status

| Datenpunkt | Bedeutung |
|---|---|
| `status.ready` | Maschine ist aufgeheizt und bereit |
| `status.heating` | Maschine heizt gerade auf |
| `status.waterEmpty` | Wassertank ist leer |
| `status.machineMode` | `BrewingMode` oder `StandBy` |
| `status.machineStatus` | Rohwert der Maschine, etwa `PoweredOn` oder `Brewing` |
| `status.coffeeTargetTemperature` | Solltemperatur des Kaffeeboilers in °C |
| `status.steamBoilerStatus`, `status.steamLevel` | Zustand und Stufe des Dampfboilers |
| `status.lastUpdate` | Zeitpunkt der letzten Abfrage |

Der frühere Datenpunkt `status.rawDashboard` wurde in 0.6.0 entfernt: Er speicherte die vollständige Cloud-Antwort, gefiltert nur über eine Liste bekannter Geheimnis-Feldnamen. Ein künftiges neues Feld wäre dadurch ungefiltert gespeichert worden. Bestehende Installationen räumen das Objekt beim Start selbst weg.

**Eine Maschine im Standby, ausgeschaltet oder nicht erreichbar** ist kein Fehler. Solange die Boiler aus sind, liefert die Cloud keine Boiler-Daten; eine nicht erreichbare Maschine meldet sich zusätzlich als nicht verbunden. In beiden Fällen übernimmt der Adapter alles Gemeldete und lässt den Rest auf dem zuletzt bekannten Wert stehen, statt ihn mit einer Null zu überschreiben, die wie eine echte Messung aussähe. `info.connection` bleibt `true` — die Cloud ist ja erreichbar —, und der Vorgang wird einmal im Protokoll vermerkt, nicht bei jeder Abfrage. Nur ein fehlendes oder unbrauchbares `CMMachineStatus`-Widget lässt eine Abfrage scheitern.

**Ein Befehl wird angenommen, bevor er ausgeführt ist.** Die Cloud bestätigt nur die Annahme; ob die Maschine ihn ausgeführt hat, zeigt erst das nächste Dashboard. `control.power` und `control.steam` behalten deshalb solange den von der Maschine gemeldeten Wert, und `commands.lastResult` sagt, ob der letzte Schaltbefehl `angenommen`, `bestätigt` oder `nicht ausgeführt` wurde. Ein Befehl, der binnen 90 Sekunden nachweislich ohne Wirkung blieb, landet zusätzlich in `info.lastError` — das siehst du, wenn die Maschine am Hauptschalter aus ist.

### Befehle

Alle Befehle sind Taster: Nach dem Auslösen springen sie von selbst auf `false` zurück.

| Datenpunkt | Wirkung |
|---|---|
| `commands.refresh` | Status sofort abrufen |
| `commands.refreshStatistics` | Statistiken sofort abrufen |
| `commands.modeEspresso` | Einschalten ohne Dampf |
| `commands.modeCappuccino` | Einschalten mit Dampf |
| `commands.testNotification` | Testnachricht verschicken |

### Information

`info.connection`, `info.lastError`, `info.httpApiUrl` sowie `device.serialNumber`, `device.name`, `device.model` und `device.cloudConnected`.

**Beim manuellen Schalten unter „Objekte"** auf den Wert in der Spalte *Wert* klicken — nicht auf das Stift-Symbol — und im Fenster „Wert schreiben" den Haken bei **„Bestätigt" entfernen**. Ohne Haken ist der Wert ein Befehl an den Adapter, mit Haken nur eine Rückmeldung; mit gesetztem Haken passiert nichts.

## Modi Espresso und Cappuccino

Cappuccino ist der Normalzustand: Maschine an, Dampfboiler an. Der Espresso-Modus schaltet ein, lässt den Dampfboiler aber aus — und gilt bewusst nur für diese eine Sitzung.

| Datenpunkt | HTTP-Adresse | Wirkung |
|---|---|---|
| `commands.modeCappuccino` | `/api/mode/cappuccino` | an, mit Dampf |
| `commands.modeEspresso` | `/api/mode/espresso` | an, ohne Dampf |

Sobald die Maschine anschließend in den Standby geht — von Hand, über die App oder automatisch — schaltet der Adapter den Dampfboiler von selbst wieder ein. Beim nächsten Start ist damit alles wie gewohnt, ohne dass du daran denken musst.

`control.steamRestorePending` zeigt, ob eine solche Rückstellung aussteht; der Merker überlebt auch einen Neustart des Adapters.
Der Merker bleibt gesetzt, bis ein Dashboard den Dampfboiler wieder als eingeschaltet meldet. Die Cloud bestätigt immer nur, dass sie einen Befehl angenommen hat, nie dass die Maschine ihn ausgeführt hat — eine unbestätigte Rückstellung wird beim nächsten Standby erneut versucht statt stillschweigend verworfen. Abschalten lässt sich das Verhalten im Reiter **La Marzocco Cloud**.

## Statistiken

Standardmäßig deaktiviert. Nach dem Einschalten im Reiter **Statistiken** liest der Adapter die Werte, die auch die offizielle App anzeigt.

| Feld | Standard | Grenzen |
|---|---|---|
| Statistikintervall | 300 s | 60 bis 3600 |
| Zeitraum in Tagen | 7 | 1 bis 30 |
| Maximale Anzahl letzter Bezüge | 10 | 1 bis 20 |

Das Intervall sollte nicht ohne Not verkürzt werden: Es handelt sich um eine nicht dokumentierte Schnittstelle, die jederzeit ein Anfragelimit durchsetzen kann.

### Wichtigste Datenpunkte

- `statistics.totalCoffee` und `statistics.totalFlush` — Gesamtzähler über die Lebensdauer der Maschine
- `statistics.lastEspresso.*` — neuester Bezug mit `extractionSeconds`, `time`, `timeIso`, `doseMode`, `doseIndex`
- `statistics.recent.espresso01` bis `espressoNN` — die letzten Bezüge einzeln, `espresso01` ist immer der neueste
- `statistics.recent.json` — dieselbe Liste als JSON-Array
- `statistics.available`, `statistics.counterAvailable`, `statistics.recentAvailable` — Teilstatus
- `statistics.lastAttempt`, `statistics.lastUpdate`, `statistics.lastError` — Diagnose

Zeitpunkte gibt es doppelt: `time` als Unix-Zeitstempel in Millisekunden für Berechnungen und `timeIso` als lesbare ISO-8601-Zeichenkette. `doseMode` und `doseIndex` stammen unverändert aus der Cloud; **Continuous** bedeutet, dass der Bezug manuell per Taste gestartet und gestoppt wurde.

### Beispiel `statistics.recent.json`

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

Nach jedem Bezug lädt der Adapter etwa zwölf Sekunden später automatisch nach, erkannt am Maschinenstatus `Brewing`. Es wird **keine Cloud-Rohantwort** gespeichert; in die Datenpunkte gelangen ausschließlich die hier aufgeführten Felder.

Ein Statistikfehler beeinträchtigt weder die Maschinensteuerung noch `info.connection`. Schlägt nur ein Teil fehl, bleiben die zuletzt erfolgreichen Werte erhalten, statt mit Nullen überschrieben zu werden.

## Push-Benachrichtigungen

Standardmäßig deaktiviert. Nach jedem Bezug verschickt der Adapter eine Nachricht mit der Extraktionsdauer.

| Dienst | Benötigter Adapter | Empfänger |
|---|---|---|
| Telegram | `telegram` | leer lassen oder Benutzername |
| WhatsApp | `whatsapp-cmb` | Telefonnummer, z. B. `+49…` |
| Signal | `signal-cmb` | Telefonnummer, z. B. `+49…` |
| Pushover | `pushover` | leer lassen |
| E-Mail | `email` | E-Mail-Adresse |
| Discord | `discord` | Benutzer-ID oder `serverId/channelId` |

Der Adapter verschickt nicht selbst, sondern übergibt die Nachricht per `sendTo` an den jeweiligen ioBroker-Adapter — dieser muss installiert und eingerichtet sein. Die **Ziel-Instanz wird automatisch vorbelegt**, und ein Knopf mit dem Namen des benötigten Adapters führt zur Adapterliste.

Zwei Voraussetzungen: Die **Statistiken müssen aktiviert** sein, denn von dort stammt die Extraktionsdauer, und der Nachrichten-Adapter muss laufen. WhatsApp und Signal setzen zusätzlich eine einmalige Freischaltung beim Dienst CallMeBot voraus.

Der Text ist frei wählbar, voreingestellt ist `ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge`:

| Platzhalter | Inhalt |
|---|---|
| `{seconds}` | Extraktionsdauer in Sekunden |
| `{time}` | Uhrzeit des Bezugs |
| `{timeIso}` | vollständiges Datum nach ISO 8601 |
| `{totalCoffee}`, `{totalFlush}` | Gesamtzähler |
| `{doseMode}`, `{doseIndex}` | Dosiermodus |
| `{machine}` | Name der Maschine |

Unbekannte Platzhalter bleiben sichtbar stehen, damit ein Tippfehler auffällt.

Zum Prüfen der Einrichtung gibt es im Reiter **Benachrichtigungen** den Knopf **Testnachricht senden**; er meldet Erfolg oder Fehlergrund direkt im Dialog. Die Testnachricht trägt den Vorsatz `[Test]` und verschiebt den zuletzt gemeldeten Bezug nicht. Nach einem Neustart wird ein bereits bekannter Bezug nicht erneut gemeldet, und ein Ausfall des Messengers landet nur in `notifications.lastError`.

## Lokale HTTP-API

Optional, für macOS-Kurzbefehle. Nach der Aktivierung im Reiter **Mac-Kurzbefehl** steht die fertige Basisadresse im Datenpunkt `info.httpApiUrl`.

| Adresse | Wirkung |
|---|---|
| `/api/power/on` | Maschine einschalten |
| `/api/power/off` | Maschine in Standby |
| `/api/steam/on`, `/api/steam/off` | Dampfboiler ein oder aus |
| `/api/mode/cappuccino` | einschalten mit Dampf |
| `/api/mode/espresso` | einschalten ohne Dampf, Dampf-Rückstellung vormerken |
| `/api/status` | Zustand als JSON, schaltet nichts |

**Schaltende Adressen erfordern `POST`**, `/api/status` erfordert `GET`. Eine falsche Methode ergibt `405` mit passendem `Allow`-Header — damit kann weder ein versehentlicher Browseraufruf noch ein vorausladendes `HEAD` die Maschine schalten.

Die API akzeptiert keinen Anfragekörper: Jede Aktion ist vollständig durch ihren Pfad festgelegt. Ein Anfragekörper oder `Transfer-Encoding` ergibt deshalb `413`. Gleichzeitig dürfen höchstens acht Schaltanfragen ausstehen; solange alle acht Plätze belegt sind, ergibt eine weitere Schaltanfrage `429` und kann später erneut versucht werden.

Das Token gehört ausschließlich in die Kopfzeile. **Ein Token in der URL wird nicht mehr akzeptiert**, weil URLs in Verläufen, Proxy-Protokollen und Referrer-Kopfzeilen landen:

```text
Authorization: Bearer DEIN_TOKEN
```

Ohne gültiges Token antwortet der Endpunkt mit `401`, bei unbekanntem Pfad mit `404`, bei falscher Methode mit `405`, bei einem Anfragekörper mit `413`, bei voller Schaltwarteschlange mit `429` und bei fehlender Cloud-Verbindung mit `503`. Interne Fehler liefern ausschließlich `{"ok":false,"error":"internal_error"}` — Einzelheiten stehen nur im Protokoll.

Als Bind-Adresse sind ein Hostname, eine IPv4-Adresse oder ein IPv6-Literal zulässig. IPv6-Literale wie `2001:db8::10` können mit oder ohne eckige Klammern eingegeben werden; `info.httpApiUrl` ergänzt die für eine URL nötigen Klammern. Der Port muss eine ganze Zahl von `1024` bis `65535` sein und ist mit `32123` vorbelegt. Bei einer ungültigen Bind-Adresse oder einem ungültigen Port startet die HTTP-API nicht und `info.httpApiUrl` bleibt leer.

Beispiel für einen macOS-Kurzbefehl:

```text
URL:     http://IP-DES-IOBROKERS:32123/api/power/on
Methode: POST
Header:  Authorization
Wert:    Bearer DEIN_LANGES_TOKEN
```

**Sicherheit:** Die Verbindung läuft bewusst ohne TLS und gehört ausschließlich ins vertrauenswürdige Heimnetz. Gib den Port niemals im Router nach außen frei. Wer das Token kennt, kann die Maschine schalten. Passwort und API-Token werden von ioBroker als `encryptedNative` und `protectedNative` behandelt; der Benutzername wird normal gespeichert.

## Sprachen

Sämtliche Beschriftungen, Hilfetexte und Erklärungen liegen auf **Deutsch, Englisch, Italienisch, Spanisch und Französisch** vor. Welche Sprache die Konfigurationsoberfläche verwendet, bestimmt die Spracheinstellung der ioBroker-Admin-Oberfläche.

Der Reiter **Anleitung** hat zusätzlich ein eigenes Auswahlfeld, mit dem sich der Anleitungstext unabhängig davon umschalten lässt.

## Entwicklung

```bash
npm install        # Entwicklungsabhängigkeiten
npm run lint       # ESLint
npm test           # Unit-Tests (node --test) und ioBroker-Paketprüfung (mocha)
npm run test:integration  # Adapter mit aktuellem ioBroker-Controller starten
```

GitHub Actions führt Lint und Paketprüfung unter Ubuntu mit Node.js 22 aus. Unit- und Integrationstests laufen unter Ubuntu mit Node.js 22 und 24 sowie unter Windows und macOS mit Node.js 24.

Erzeugte Artefakte sind durch Abgleichtests abgesichert. Nach Änderungen an ihren Quellen sind diese Befehle auszuführen:

```bash
node tools/make-repo-json.js
node tools/make-help-panel.js
node tools/normalize-json-config.js
python3 tools/make-icon.py admin/lamarzocco.png
```

## Entwicklungsstand

An einer echten Linea Micra mit Node.js 22 und js-controller 7 überprüft:

- Anmeldung, Maschinenerkennung, Ein- und Ausschalten, Dampfboiler
- Espresso- und Cappuccino-Modus
- Statistiken: Gesamtzähler und letzte Bezüge stimmen mit der offiziellen App überein
- Push-Benachrichtigung über Telegram, einschließlich Testknopf

Nicht unter realen Bedingungen erprobt sind die Zustellwege für WhatsApp, Signal, Pushover, E-Mail und Discord. Deren Nachrichtenformate sind durch Tests abgedeckt, aber nicht an einem laufenden Dienst überprüft.

Der aktuelle Stand stammt aus einem unabhängigen Audit und ändert das Verhalten der lokalen HTTP-API: Schaltbefehle verlangen jetzt `POST`, und das Token wird ausschließlich aus der Kopfzeile gelesen. Anfragekörper werden mit `413` und eine neunte gleichzeitig anstehende Schaltanfrage mit `429` abgewiesen; Bind-Adresse, Port und IPv6-URLs werden streng geprüft beziehungsweise korrekt formatiert. Bestehende Kurzbefehle mit `GET` oder `?token=` müssen angepasst werden.

Die Änderungshistorie steht im Changelog-Abschnitt der [englischen README](README.md#changelog); ältere Einträge im [Archiv](CHANGELOG_OLD.md).

## Namensnennung und Marken

Als Adapter-Symbol dient eine eigens für dieses Projekt erstellte Espressotasse in einer neutralen Schwarz-Weiß-Palette; das Erzeugungsskript liegt unter `tools/make-icon.py`. Es wird kein Bildmaterial von La Marzocco verwendet. La Marzocco und das Marzocco-Löwenzeichen sind Marken von La Marzocco S.r.l. Dieses inoffizielle Projekt ist weder mit La Marzocco S.r.l. verbunden noch von ihr unterstützt.

Die technische Umsetzung des Cloud-Protokolls wurde vom MIT-lizenzierten Projekt `zweckj/pylamarzocco` informiert; Einzelheiten stehen in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Lizenz

MIT-Lizenz, Copyright (c) 2026 André Schmitz. Der vollständige Text steht in [LICENSE](LICENSE); die englische Fassung dieser Seite gibt ihn zusätzlich im Abschnitt *License* wieder.
