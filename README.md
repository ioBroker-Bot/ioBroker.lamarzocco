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
- Optionaler lokaler HTTP-Endpunkt für einen macOS-Kurzbefehl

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

Version 0.1.8 behebt eine js-controller-Warnung beim Start: Objekte werden jetzt vor dem ersten State-Schreiben angelegt. Version 0.1.7 ergänzte eine von Admin verlangte Pflichtangabe in der Konfigurationsbeschreibung. Version 0.1.6 behob einen Absturz der Konfigurationsoberfläche beim Öffnen des Haftungsausschluss-Reiters.

Version 0.1.5 überarbeitet die Fehlerbehandlung: Der Adapter wiederholt nach fünf aufeinanderfolgenden fehlgeschlagenen Abfragen die Maschinenerkennung, übernimmt die Token-Laufzeit aus der Cloud-Antwort, veröffentlicht unter `info.httpApiUrl` eine tatsächlich erreichbare Adresse und meldet verworfene Schaltbefehle, statt sie stillschweigend zu ignorieren. Die gesendeten Cloud-Befehle selbst sind seit 0.1.2 unverändert.

Die vollständige Änderungshistorie steht in [CHANGELOG.md](CHANGELOG.md).

## Veröffentlichungshinweis

Die Paketmetadaten verweisen auf `https://github.com/mrandreschmitz/ioBroker.lamarzocco`. Damit der Readme-Link im Admin und die in `extIcon` hinterlegte Symboladresse auflösen, muss der Quellcode unter dieser Adresse im Branch `main` tatsächlich veröffentlicht sein. Bis dahin bleibt die Installation aus der mitgelieferten `.tgz`-Datei der vorgesehene Weg.

Als Adapter-Symbol dient eine eigens für dieses Projekt erstellte Espressotasse in einer neutralen Schwarz-Weiß-Palette; das Erzeugungsskript liegt unter `tools/make-icon.py`. Es wird kein Bildmaterial von La Marzocco verwendet. La Marzocco und das Marzocco-Löwenzeichen sind Marken von La Marzocco S.r.l. Dieses inoffizielle Projekt ist weder mit La Marzocco S.r.l. verbunden noch von ihr unterstützt.
