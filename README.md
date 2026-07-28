# La Marzocco für ioBroker

Inoffizielle Cloud-Integration zur Steuerung und Überwachung von La Marzocco Espressomaschinen, insbesondere der **Linea Micra**.

## Haftungsausschluss

**Die Nutzung erfolgt auf eigene Gefahr.** Dieser Adapter ist ein unabhängiges, inoffizielles Projekt ohne Verbindung zu La Marzocco S.r.l. und nutzt eine nicht öffentlich dokumentierte Cloud-Schnittstelle.

Der Adapter schaltet eine netzbetriebene Espressomaschine mit beheiztem Boiler ein und aus. Das kann zu Fehlfunktionen, unbeabsichtigtem Aufheizen, Sach- oder Personenschäden, zum Verlust von Gewährleistungs- und Garantieansprüchen gegenüber dem Hersteller sowie zur Sperrung des La-Marzocco-Kontos führen. Betreibe die Maschine niemals unbeaufsichtigt.

Die Software wird kostenlos und ohne jede Gewährleistung bereitgestellt („as is"). Der Autor übernimmt im gesetzlich zulässigen Rahmen keine Haftung für Schäden, die aus der Nutzung entstehen; der Betrieb der Maschine liegt allein in deiner Verantwortung. Einzelheiten stehen in [LICENSE](LICENSE).

Der Haftungsausschluss muss im Reiter **Haftungsausschluss** der Adapterkonfiguration bestätigt werden. Ohne Bestätigung bleibt die Instanz untätig: keine Anmeldung, keine Statusabfrage, keine Befehle.

## Funktionsumfang

- Anmeldung an der aktuellen La-Marzocco-Cloud-API
- Automatische Erkennung der Maschine
- Ein-/Standby-Schalter
- Dampfboiler ein/aus
- Status für Maschine, Kaffee- und Dampfboiler, Wasserwarnung, Aufheizen und Bereit
- Modi Espresso und Cappuccino, mit automatischer Dampf-Rückstellung beim Standby
- Optionale Push-Nachricht nach jedem Bezug mit der Extraktionsdauer
- Optionale Statistiken: Gesamtzähler für Kaffee und Spülungen, letzte Espressobezüge mit Extraktionsdauer, optionaler Verlauf
- Optionaler lokaler HTTP-Endpunkt für einen macOS-Kurzbefehl
- Anleitungs-Reiter in der Adapterkonfiguration in fünf Sprachen, umschaltbar per Auswahlfeld

## Wichtige Hinweise

- Die Maschine muss am mechanischen Hauptschalter eingeschaltet bleiben.
- Dies ist eine **inoffizielle** Integration. Änderungen an der nicht öffentlich dokumentierten Cloud-API können den Adapter jederzeit beeinträchtigen.
- Für die lokale HTTP-Steuerung wird bewusst kein TLS bereitgestellt. Sie darf nur in einem vertrauenswürdigen Heimnetz und mit einem langen zufälligen Token genutzt werden.
- Benutzername, Passwort und API-Token werden durch ioBroker als `encryptedNative` und `protectedNative` behandelt.
- Neue Instanzen sind standardmäßig deaktiviert. Zuerst konfigurieren, anschließend bewusst aktivieren.

## Datenpunkte

- `lamarzocco.0.control.power`
- `lamarzocco.0.control.steam`
- `lamarzocco.0.status.ready`
- `lamarzocco.0.status.heating`
- `lamarzocco.0.status.waterEmpty`
- `lamarzocco.0.commands.refresh`

Weitere Datenpunkte werden nach dem Start automatisch angelegt.

**Wichtig beim manuellen Schalten unter „Objekte":** Auf den Wert in der Spalte *Wert* klicken (nicht auf das Stift-Symbol) und im Fenster „Wert schreiben" den Haken bei **„Bestätigt" entfernen**. Ohne Haken ist der Wert ein Befehl an den Adapter, mit Haken nur eine Rückmeldung — mit gesetztem Haken passiert schlicht nichts. Das gilt für alle Schalter und Taster dieses Adapters.

## Statistiken

Der Adapter kann die Statistikwerte der offiziellen App auslesen. Die Funktion ist **standardmäßig deaktiviert**, damit ein Update keine zusätzlichen Cloud-Anfragen erzeugt. Sie wird im Reiter **Statistiken** der Adapterkonfiguration eingeschaltet.

### Konfiguration

| Feld | Standard | Bedeutung |
|---|---|---|
| Statistiken aktivieren | aus | Schaltet die gesamte Funktion ein |
| Statistikintervall | 300 s | Abstand der Abfragen, 60 bis 3600 Sekunden |
| Zeitraum in Tagen | 7 | Zeitfenster für die letzten Bezüge, 1 bis 30 |
| Maximale Anzahl letzter Bezüge | 10 | Anzahl der Einzel-Datenpunkte, 1 bis 20 |
| Statistikverlauf abrufen | aus | Zusätzlicher Verlauf pro Tag |
| Zeitzone | leer | Optionale IANA-Zeitzone, nur für den Verlauf |

Das Intervall sollte nicht ohne Not verkürzt werden. Es handelt sich um eine nicht öffentlich dokumentierte Cloud-Schnittstelle, die jederzeit ein Anfragelimit durchsetzen oder sich ändern kann.

### Wichtigste Datenpunkte

- `statistics.totalCoffee` und `statistics.totalFlush` — Gesamtzähler
- `statistics.lastEspresso.*` — neuester Bezug mit `extractionSeconds`, `time`, `timeIso`, `doseMode`, `doseIndex`
- `statistics.recent.espresso01` bis `espressoNN` — die letzten Bezüge einzeln, `espresso01` ist immer der neueste
- `statistics.recent.json` — dieselbe Liste als JSON-Array
- `statistics.trend.json` — optionaler Verlauf
- `statistics.available`, `statistics.counterAvailable`, `statistics.recentAvailable`, `statistics.trendAvailable` — Teilstatus
- `statistics.lastAttempt`, `statistics.lastUpdate`, `statistics.lastError` — Diagnose
- `commands.refreshStatistics` — manuelle Aktualisierung

Zeitpunkte werden doppelt bereitgestellt: `time` als Unix-Zeitstempel in Millisekunden für Berechnungen und `timeIso` als lesbare ISO-8601-Zeichenkette.

`doseMode` und `doseIndex` werden unverändert aus der Cloud übernommen. **Continuous** bedeutet, dass der Bezug manuell per Taste gestartet und gestoppt wurde, statt eine programmierte Dosis abzurufen.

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

### Beispiel `statistics.trend.json`

```json
[
  {
    "timestamp": 1785000000000,
    "timeIso": "2026-07-26T04:00:00.000Z",
    "value": 4
  }
]
```

### Manuelle Aktualisierung

`lamarzocco.0.commands.refreshStatistics` auf `true` setzen. Der Datenpunkt springt sofort quittiert auf `false` zurück und der Abruf startet. Nach einem Espressobezug lädt der Adapter zusätzlich etwa zwölf Sekunden nach Ende des Bezugs automatisch nach.

### Datenschutz und Fehlerverhalten

Es wird **keine Cloud-Rohantwort** gespeichert. In die Datenpunkte gelangen ausschließlich die oben aufgeführten, ausdrücklich freigegebenen Felder; unbekannte Felder der Cloud-Antwort werden verworfen.

Ein Statistikfehler beeinträchtigt weder die Maschinensteuerung noch `info.connection`. Schlägt nur ein Teil fehl, bleiben die zuletzt erfolgreichen Werte erhalten, statt mit Nullen überschrieben zu werden.

## Modi Espresso und Cappuccino

Cappuccino ist der Normalzustand: Maschine an, Dampfboiler an. Der Espresso-Modus schaltet ein, lässt den Dampfboiler aber aus — und gilt bewusst nur für diese eine Sitzung.

| Datenpunkt | HTTP-Adresse | Wirkung |
|---|---|---|
| `commands.modeCappuccino` | `/api/mode/cappuccino` | an, mit Dampf |
| `commands.modeEspresso` | `/api/mode/espresso` | an, ohne Dampf |

Sobald die Maschine anschließend in den Standby geht — von Hand, über die App oder automatisch — schaltet der Adapter den Dampfboiler von selbst wieder ein. Beim nächsten Start ist also alles wie gewohnt. Ob eine solche Rückstellung aussteht, zeigt `control.steamRestorePending`; der Merker überlebt auch einen Neustart des Adapters.

Abschalten lässt sich das im Reiter **La Marzocco Cloud** über die Option „Dampf nach Espresso-Modus beim Standby wieder einschalten".

## Push-Benachrichtigungen

Nach jedem Bezug kann der Adapter eine Nachricht mit der Extraktionsdauer verschicken. Einstellbar im Reiter **Benachrichtigungen**, standardmäßig deaktiviert.

Unterstützt werden **Telegram, WhatsApp, Signal, Pushover, E-Mail und Discord**. Der Adapter verschickt nicht selbst, sondern übergibt die Nachricht per `sendTo` an den jeweiligen ioBroker-Adapter — dieser muss also installiert und eingerichtet sein.

| Dienst | Benötigter Adapter | Vorbelegte Instanz | Empfänger |
|---|---|---|---|
| Telegram | `telegram` | `telegram.0` | leer lassen oder Benutzername |
| WhatsApp | `whatsapp-cmb` | `whatsapp-cmb.0` | Telefonnummer, z. B. `+49…` |
| Signal | `signal-cmb` | `signal-cmb.0` | Telefonnummer, z. B. `+49…` |
| Pushover | `pushover` | `pushover.0` | leer lassen |
| E-Mail | `email` | `email.0` | E-Mail-Adresse |
| Discord | `discord` | `discord.0` | Kanal- oder Benutzer-ID |

Bei der Auswahl des Dienstes wird die **Ziel-Instanz automatisch passend vorbelegt**. Darunter erscheint ein Knopf mit dem Namen des benötigten Adapters, der zur Adapterliste führt — nur nötig, wenn dieser noch nicht installiert ist.

WhatsApp und Signal laufen über den Dienst **CallMeBot**, weil eine direkte Anbindung nicht möglich ist. Dort ist eine einmalige Freischaltung nötig, deren Schlüssel im jeweiligen Adapter hinterlegt wird.

Zwei Voraussetzungen: Die **Statistiken müssen aktiviert** sein, denn von dort stammt die Extraktionsdauer. Und der Nachrichten-Adapter muss laufen.

Der Text ist frei wählbar. Voreingestellt ist `Espresso fertig: {seconds} s um {time} Uhr`. Verfügbare Platzhalter:

| Platzhalter | Inhalt |
|---|---|
| `{seconds}` | Extraktionsdauer in Sekunden |
| `{time}` | Uhrzeit des Bezugs |
| `{timeIso}` | vollständiges Datum nach ISO 8601 |
| `{totalCoffee}`, `{totalFlush}` | Gesamtzähler |
| `{doseMode}`, `{doseIndex}` | Dosiermodus |
| `{machine}` | Name der Maschine |

Zum Prüfen der Einrichtung gibt es im Reiter **Benachrichtigungen** den Knopf **Testnachricht senden**; er nutzt die gespeicherten Einstellungen und meldet Erfolg oder Fehlergrund direkt im Dialog. Alternativ `commands.testNotification`: auf `true` setzen, und der Adapter schickt sofort eine Testnachricht — mit dem letzten echten Bezug oder mit Beispielwerten. Sie trägt den Vorsatz `[Test]` und verschiebt den zuletzt gemeldeten Bezug nicht, der nächste echte Espresso wird also trotzdem gemeldet.

Die reguläre Nachricht kommt etwa zwölf Sekunden nach Ende des Bezugs, weil der Adapter dann die Statistik nachlädt. Nach einem Neustart wird ein bereits bekannter Bezug nicht erneut gemeldet. Fehler des Nachrichten-Adapters landen in `notifications.lastError` und beeinträchtigen weder die Maschine noch die Statistik.

## Sprachen

Sämtliche Beschriftungen, Hilfetexte und Erklärungen liegen auf **Deutsch, Englisch, Italienisch, Spanisch und Französisch** vor. Welche Sprache die Konfigurationsoberfläche verwendet, bestimmt die Spracheinstellung der ioBroker-Admin-Oberfläche — die Beschriftungen der Eingabefelder folgen ihr automatisch.

Der Reiter **Anleitung** hat zusätzlich ein eigenes Auswahlfeld. Damit lässt sich der Anleitungstext unabhängig von der Admin-Sprache umschalten, etwa um jemandem eine Erklärung in seiner Sprache zu zeigen. Die Feldbeschriftungen selbst kann dieses Auswahlfeld nicht ändern; dafür ist die Admin-Spracheinstellung zuständig.

## Name in ioBroker

Der sichtbare Produktname lautet **La Marzocco**. Die technische Adapter-ID `lamarzocco` und der Namespace `lamarzocco.0` müssen entsprechend den ioBroker- und npm-Namensregeln kleingeschrieben bleiben.

## Lokale HTTP-API

Nach Aktivierung in der Adapterkonfiguration:

```text
GET http://IOBROKER-IP:32123/api/power/on?token=DEIN_TOKEN
GET http://IOBROKER-IP:32123/api/power/off?token=DEIN_TOKEN
GET http://IOBROKER-IP:32123/api/steam/on?token=DEIN_TOKEN
GET http://IOBROKER-IP:32123/api/steam/off?token=DEIN_TOKEN
GET http://IOBROKER-IP:32123/api/status?token=DEIN_TOKEN
```

Alternativ kann das Token als Header gesendet werden:

```text
Authorization: Bearer DEIN_TOKEN
```

## Entwicklung

```bash
npm install        # Entwicklungsabhängigkeiten
npm run lint       # ESLint
npm test           # Unit-Tests (node --test) und ioBroker-Paketprüfung (mocha)
```

Beide Testläufe und der Lint laufen bei jedem Push über GitHub Actions gegen Node.js 20, 22 und 24. Das Adapter-Symbol wird von `tools/make-icon.py` erzeugt (benötigt Pillow); das Ergebnis liegt versioniert unter `admin/lamarzocco.png`.

Nach jeder Versionsänderung in der `io-package.json` muss der Repository-Katalog neu erzeugt werden, sonst schlägt der Abgleichtest fehl:

```bash
node tools/make-repo-json.js
```

## Entwicklungsstand

Version 0.1.2 wurde erfolgreich mit einer Linea Micra, Node.js 22 und js-controller 7 getestet. Version 0.1.3 änderte ausschließlich Icon, Metadaten und Dokumentation, Version 0.1.4 ergänzte die Bestätigungspflicht für den Haftungsausschluss.

Version 0.4.1 bricht laufende Cloud-Anfragen beim Beenden ab und schreibt den Verbindungsstatus erst, wenn dessen Objekt existiert. Version 0.4.0 fokussierte die Benachrichtigungsdienste und belegt die Ziel-Instanz automatisch vor. Version 0.3.2 korrigierte zwei Stellen der Anleitung zum manuellen Schalten. Version 0.3.1 ergänzte einen Testknopf für Benachrichtigungen. Version 0.3.0 ergänzte die beiden Modi sowie die Push-Benachrichtigung. Version 0.2.2 schrieb die Anleitung für Einsteiger neu: kurze nummerierte Schritte, ein komplett durchgerechnetes Beispiel für den Mac-Kurzbefehl und ein Abschnitt zur Fehlersuche. Version 0.2.1 stellte die gesamte Konfigurationsoberfläche auf Deutsch, Englisch, Italienisch, Spanisch und Französisch bereit und erweitert den Anleitungs-Reiter deutlich. Version 0.2.0 ergänzte die Statistikfunktion sowie den Anleitungs-Reiter. Die Cloud- und Steuerungslogik für Power, Standby und Dampfboiler ist dabei unverändert geblieben; die Statistik läuft in eigenen Timern und kann die Maschinensteuerung nicht blockieren.

Version 0.1.8 behebt eine js-controller-Warnung beim Start: Objekte werden jetzt vor dem ersten State-Schreiben angelegt. Version 0.1.7 ergänzte eine von Admin verlangte Pflichtangabe in der Konfigurationsbeschreibung. Version 0.1.6 behob einen Absturz der Konfigurationsoberfläche beim Öffnen des Haftungsausschluss-Reiters.

Version 0.1.5 überarbeitet die Fehlerbehandlung: Der Adapter wiederholt nach fünf aufeinanderfolgenden fehlgeschlagenen Abfragen die Maschinenerkennung, übernimmt die Token-Laufzeit aus der Cloud-Antwort, veröffentlicht unter `info.httpApiUrl` eine tatsächlich erreichbare Adresse und meldet verworfene Schaltbefehle, statt sie stillschweigend zu ignorieren. Die gesendeten Cloud-Befehle selbst sind seit 0.1.2 unverändert.

Die vollständige Änderungshistorie steht in [CHANGELOG.md](CHANGELOG.md).

## Veröffentlichungshinweis

Die Paketmetadaten verweisen auf `https://github.com/mrandreschmitz/ioBroker.lamarzocco`. Damit der Readme-Link im Admin und die in `extIcon` hinterlegte Symboladresse auflösen, muss der Quellcode unter dieser Adresse im Branch `main` tatsächlich veröffentlicht sein. Bis dahin bleibt die Installation aus der mitgelieferten `.tgz`-Datei der vorgesehene Weg.

Als Adapter-Symbol dient eine eigens für dieses Projekt erstellte Espressotasse in einer neutralen Schwarz-Weiß-Palette; das Erzeugungsskript liegt unter `tools/make-icon.py`. Es wird kein Bildmaterial von La Marzocco verwendet. La Marzocco und das Marzocco-Löwenzeichen sind Marken von La Marzocco S.r.l. Dieses inoffizielle Projekt ist weder mit La Marzocco S.r.l. verbunden noch von ihr unterstützt.
