# La Marzocco für ioBroker

Inoffizielle Cloud-Integration zur Steuerung und Überwachung von La Marzocco Espressomaschinen, insbesondere der **Linea Micra**.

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

## Entwicklungsstand

Version 0.1.2 wurde erfolgreich mit einer Linea Micra, Node.js 22 und js-controller 7 getestet. Version 0.1.3 ändert ausschließlich Icon, Metadaten und Dokumentation, die Laufzeitlogik ist unverändert.

Die vollständige Änderungshistorie steht in [CHANGELOG.md](CHANGELOG.md).

## Veröffentlichungshinweis

Die Paketmetadaten verweisen auf `https://github.com/mrandreschmitz/ioBroker.lamarzocco`. Damit der Readme-Link im Admin und die in `extIcon` hinterlegte Symboladresse auflösen, muss der Quellcode unter dieser Adresse im Branch `main` tatsächlich veröffentlicht sein. Bis dahin bleibt die Installation aus der mitgelieferten `.tgz`-Datei der vorgesehene Weg.

Als Adapter-Symbol dient eine eigens für dieses Projekt erstellte Espressotasse in einer neutralen Schwarz-Weiß-Palette; das Erzeugungsskript liegt unter `tools/make-icon.py`. Es wird kein Bildmaterial von La Marzocco verwendet. La Marzocco und das Marzocco-Löwenzeichen sind Marken von La Marzocco S.r.l. Dieses inoffizielle Projekt ist weder mit La Marzocco S.r.l. verbunden noch von ihr unterstützt.
