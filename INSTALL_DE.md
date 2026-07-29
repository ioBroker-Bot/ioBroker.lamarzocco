# Installation auf ioBroker

## Voraussetzungen

- Node.js 22 oder neuer
- js-controller 6.0.11 oder neuer
- Admin-Adapter 7.6.17 oder neuer

## Variante A: Paket auf den ioBroker-Rechner kopieren

1. Die Datei `iobroker.lamarzocco-0.6.0.tgz` auf den ioBroker-Rechner kopieren, zum Beispiel nach `/tmp`.
2. Per SSH anmelden.
3. Ausführen:

```bash
cd /opt/iobroker
sudo -u iobroker npm install /tmp/iobroker.lamarzocco-0.6.0.tgz
sudo -u iobroker iobroker upload lamarzocco
sudo -u iobroker iobroker add lamarzocco
```

4. ioBroker Admin öffnen, die zunächst deaktivierte Instanz `lamarzocco.0` konfigurieren, anschließend aktivieren und starten.

Bei einem Update einer vorhandenen Instanz nur `npm install` und `iobroker upload lamarzocco` ausführen. `iobroker add lamarzocco` darf dann entfallen; die vorhandene Instanz anschließend neu starten und die Admin-Oberfläche neu laden.

## Konfiguration

- Im Reiter **Haftungsausschluss** den Hinweis lesen und bestätigen. Ohne diese Bestätigung lässt sich die Konfiguration nicht speichern und die Instanz baut keine Verbindung auf.
- E-Mail/Benutzername und Passwort aus der offiziellen La-Marzocco-App eintragen.
- Seriennummer zunächst leer lassen.
- Intervall 30 Sekunden belassen.
- Für den Mac-Kurzbefehl die lokale HTTP-Steuerung aktivieren und ein zufälliges Token mit mindestens 24 Zeichen setzen.

Ein Token kann auf dem Mac im Terminal erzeugt werden:

```bash
openssl rand -hex 24
```

## Statistiken einrichten

1. Adapter wie oben beschrieben auf 0.5.0 aktualisieren und die Instanz neu starten.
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

Die Adapterkonfiguration enthält einen Reiter **Anleitung**, der Einrichtung, Datenpunkte, Statistiken und den Mac-Kurzbefehl erklärt. Über das Auswahlfeld oben lässt sich die Anleitung zwischen Deutsch und Englisch umschalten.

## macOS-Kurzbefehl

1. Kurzbefehle-App öffnen und einen neuen Kurzbefehl `Micra starten` erstellen.
2. Aktion `Inhalte von URL abrufen` hinzufügen.
3. URL eintragen:

```text
http://IOBROKER-IP:32123/api/power/on
```

4. Methode **POST** verwenden und unter Header `Authorization` mit dem Wert `Bearer DEIN_TOKEN` eintragen. Ein Token in der URL wird seit 0.6.0 nicht mehr akzeptiert.
5. In den Details des Kurzbefehls `In Menüleiste anheften` aktivieren.

Für Standby denselben Kurzbefehl duplizieren und `/power/off` verwenden.
