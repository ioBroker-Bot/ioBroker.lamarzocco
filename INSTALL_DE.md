# Installation auf ioBroker

## Voraussetzungen

- Node.js 20 oder neuer
- js-controller 6.0.11 oder neuer
- Admin-Adapter 7.6.17 oder neuer

## Variante A: Paket auf den ioBroker-Rechner kopieren

1. Die Datei `iobroker.lamarzocco-0.1.6.tgz` auf den ioBroker-Rechner kopieren, zum Beispiel nach `/tmp`.
2. Per SSH anmelden.
3. Ausführen:

```bash
cd /opt/iobroker
sudo -u iobroker npm install /tmp/iobroker.lamarzocco-0.1.6.tgz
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

## macOS-Kurzbefehl

1. Kurzbefehle-App öffnen und einen neuen Kurzbefehl `Micra starten` erstellen.
2. Aktion `Inhalte von URL abrufen` hinzufügen.
3. URL eintragen:

```text
http://IOBROKER-IP:32123/api/power/on?token=DEIN_TOKEN
```

4. Methode `GET` verwenden.
5. In den Details des Kurzbefehls `In Menüleiste anheften` aktivieren.

Für Standby denselben Kurzbefehl duplizieren und `/power/off` verwenden.
