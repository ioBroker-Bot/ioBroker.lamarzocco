# Installation auf ioBroker

## Voraussetzungen

- Node.js 22 oder neuer
- js-controller 6.0.11 oder neuer
- Admin-Adapter 7.6.20 oder neuer

Beim Release-Audit am **29.07.2026** lieferte die öffentliche npm-Registry für `iobroker.lamarzocco` noch `E404`. Dieser datierte Hinweis bleibt auch nach einer späteren Veröffentlichung sachlich korrekt. Prüfe vor der Installation die aktuelle Verfügbarkeit:

```bash
npm view iobroker.lamarzocco version
```

Gibt der Befehl eine Version aus, kann Variante A verwendet werden. Bei `E404` stehen GitHub und das lokale Archiv zur Verfügung.

## Variante A: Nach der Veröffentlichung über npm

```bash
cd /opt/iobroker
sudo -u iobroker npm install iobroker.lamarzocco@latest
sudo -u iobroker iobroker upload lamarzocco
```

## Variante B: Alternativ über GitHub

Diese Variante installiert den aktuellen Stand des Branches `main`:

```bash
cd /opt/iobroker
sudo -u iobroker npm install 'github:mrandreschmitz/ioBroker.lamarzocco#main'
sudo -u iobroker iobroker upload lamarzocco
```

## Variante C: Lokales Release-Archiv

1. Das gewünschte Release-Archiv auf den ioBroker-Rechner kopieren und dort eindeutig `/tmp/iobroker.lamarzocco-current.tgz` nennen. Der feste Zielname ist absichtlich unversioniert und vermeidet, dass ein Shell-Platzhalter versehentlich mehrere Archive auswählt.
2. Per SSH anmelden.
3. Ausführen:

```bash
cd /opt/iobroker
sudo -u iobroker npm install /tmp/iobroker.lamarzocco-current.tgz
sudo -u iobroker iobroker upload lamarzocco
```

## Erstinstallation und Upgrade

Nur bei einer Erstinstallation anschließend eine Instanz anlegen:

```bash
cd /opt/iobroker
sudo -u iobroker iobroker add lamarzocco
```

Danach ioBroker Admin öffnen, die zunächst deaktivierte Instanz `lamarzocco.0` konfigurieren, aktivieren und starten.

Bei einem Upgrade einer vorhandenen Instanz nur den Installationsbefehl der gewählten Variante und `iobroker upload lamarzocco` ausführen. `iobroker add lamarzocco` muss entfallen, damit keine zusätzliche Instanz entsteht. Anschließend die vorhandene Instanz neu starten und die Admin-Oberfläche neu laden.

## Konfiguration

- Im Reiter **Haftungsausschluss** den Hinweis lesen und bestätigen. Ohne diese Bestätigung lässt sich die Konfiguration nicht speichern und die Instanz baut keine Verbindung auf.
- E-Mail/Benutzername und Passwort aus der offiziellen La-Marzocco-App eintragen.
- Seriennummer zunächst leer lassen.
- Intervall 30 Sekunden belassen.
- Für den Mac-Kurzbefehl die lokale HTTP-Steuerung aktivieren und ein zufälliges Token mit mindestens 24 Zeichen setzen.

Für die lokale HTTP-API muss die Bind-Adresse ein Hostname, eine IPv4-Adresse oder ein IPv6-Literal sein. Ein IPv6-Literal kann mit oder ohne eckige Klammern eingegeben werden. Der Port muss ganzzahlig zwischen `1024` und `65535` liegen; voreingestellt ist `32123`. Bei ungültigen Werten startet die API nicht. Die verwendbare Adresse steht nach dem Start in `lamarzocco.0.info.httpApiUrl`; enthält sie ein IPv6-Literal, sind die nötigen eckigen Klammern bereits enthalten.

Ein Token kann auf dem Mac im Terminal erzeugt werden:

```bash
openssl rand -hex 24
```

## Statistiken einrichten

1. Adapter wie oben beschrieben auf den aktuellen Stand bringen und die Instanz neu starten.
2. In der Adapterkonfiguration den Reiter **Statistiken** öffnen und **Statistiken aktivieren** ankreuzen.
3. **Statistikintervall** zunächst bei 300 Sekunden belassen.
4. **Zeitraum** auf 7 Tage setzen.
5. **Maximale Anzahl letzter Bezüge** auf 10 setzen.
6. Speichern und schließen; die Instanz startet neu.
7. Unter **Objekte** diese Datenpunkte prüfen:

```text
lamarzocco.0.statistics.available
lamarzocco.0.statistics.totalCoffee
lamarzocco.0.statistics.totalFlush
lamarzocco.0.statistics.lastEspresso.valid
lamarzocco.0.statistics.lastEspresso.extractionSeconds
lamarzocco.0.statistics.recent.json
lamarzocco.0.statistics.recent.espresso01.time
lamarzocco.0.statistics.recent.espresso01.extractionSeconds
```

8. Die Werte mit der offiziellen La-Marzocco-App vergleichen. Gesamtzähler und letzte Bezüge müssen übereinstimmen.
9. Einen Espresso beziehen.
10. Prüfen, ob der neue Bezug erscheint — automatisch etwa zwölf Sekunden nach Ende des Bezugs, spätestens beim nächsten Statistikintervall.
11. `lamarzocco.0.commands.refreshStatistics` auf `true` setzen und prüfen, dass der Wert sofort auf `false` zurückspringt und `statistics.lastAttempt` sich aktualisiert.

Hinweis: Die Statistiken nutzen eine nicht öffentlich dokumentierte Cloud-Schnittstelle. Ein Statistikfehler beeinträchtigt die Maschinensteuerung nicht.

## Anleitung im Adapter

Die Adapterkonfiguration enthält einen Reiter **Anleitung**, der Einrichtung, Datenpunkte, Statistiken und den Mac-Kurzbefehl erklärt. Über das Auswahlfeld oben lässt sich die Anleitung zwischen Deutsch, Englisch, Italienisch, Spanisch und Französisch umschalten.

## macOS-Kurzbefehl

1. Kurzbefehle-App öffnen und einen neuen Kurzbefehl `Micra starten` erstellen.
2. Aktion `Inhalte von URL abrufen` hinzufügen.
3. URL eintragen:

```text
http://IOBROKER-IP:32123/api/power/on
```

4. Methode **POST** verwenden, keinen Anfragekörper mitsenden und unter Header `Authorization` mit dem Wert `Bearer DEIN_TOKEN` eintragen. Ein Token in der URL wird nicht akzeptiert.
5. In den Details des Kurzbefehls `In Menüleiste anheften` aktivieren.

Für Standby denselben Kurzbefehl duplizieren und `/power/off` verwenden.

Jede Aktion ist vollständig durch ihre URL festgelegt. Deshalb lehnt die API einen Anfragekörper mit `413` ab. Sind bereits acht Schaltanfragen gleichzeitig in Bearbeitung, antwortet eine weitere mit `429`; der Kurzbefehl kann sie später erneut versuchen. `/api/status` wird mit `GET` und ebenfalls ohne Anfragekörper aufgerufen.
