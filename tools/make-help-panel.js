'use strict';

// Generates the "Guide" panel of admin/jsonConfig.json.
//
// jsonConfig has no rich text: a staticText renders as a single block without
// line breaks. Readability therefore comes from structure - one item per
// paragraph, headers per section and dividers between them.
//
// The guide exists in five languages. Admin renders the language of its own
// interface, so an explicit switch is implemented with one block per language
// and a `hidden` expression bound to the helpLanguage setting. Generating that
// from a single content table is what keeps the translations aligned.

const fs = require('node:fs');
const path = require('node:path');

const LANGUAGES = [
    { code: 'de', label: 'Deutsch' },
    { code: 'en', label: 'English' },
    { code: 'it', label: 'Italiano' },
    { code: 'es', label: 'Español' },
    { code: 'fr', label: 'Français' },
];

const SECTIONS = [
    {
        id: 'start',
        heading: {
            de: '1. Erste Einrichtung',
            en: '1. First-time setup',
            it: '1. Prima configurazione',
            es: '1. Configuración inicial',
            fr: '1. Première configuration',
        },
        paragraphs: [
            {
                de: 'Schritt 1: Im Reiter Haftungsausschluss den Hinweis lesen und bestätigen. Ohne diesen Haken lässt sich die Konfiguration nicht speichern und die Instanz bleibt untätig — keine Anmeldung, keine Abfrage, keine Befehle.',
                en: 'Step 1: read and accept the notice on the Disclaimer tab. Without that tick the configuration cannot be saved and the instance stays idle — no sign-in, no polling, no commands.',
                it: 'Passo 1: leggere e accettare l\'avviso nella scheda Esclusione di responsabilità. Senza questa spunta la configurazione non può essere salvata e l\'istanza resta inattiva — nessun accesso, nessuna interrogazione, nessun comando.',
                es: 'Paso 1: lea y acepte el aviso en la pestaña Exención de responsabilidad. Sin esa marca no se puede guardar la configuración y la instancia permanece inactiva: sin inicio de sesión, sin consultas, sin comandos.',
                fr: 'Étape 1 : lisez et acceptez l\'avis dans l\'onglet Clause de non-responsabilité. Sans cette case cochée, la configuration ne peut pas être enregistrée et l\'instance reste inactive — pas de connexion, pas d\'interrogation, pas de commande.',
            },
            {
                de: 'Schritt 2: Im Reiter La Marzocco Cloud die E-Mail-Adresse und das Passwort der offiziellen La-Marzocco-App eintragen. Die Seriennummer bleibt leer, solange nur eine Maschine im Konto ist. Das Abfrageintervall von 30 Sekunden ist ein guter Startwert.',
                en: 'Step 2: on the La Marzocco Cloud tab enter the e-mail address and password of the official La Marzocco app. Leave the serial number empty as long as the account holds a single machine. The 30 second polling interval is a good starting value.',
                it: 'Passo 2: nella scheda La Marzocco Cloud inserire l\'indirizzo e-mail e la password dell\'app ufficiale La Marzocco. Lasciare vuoto il numero di serie finché l\'account contiene una sola macchina. L\'intervallo di 30 secondi è un buon valore iniziale.',
                es: 'Paso 2: en la pestaña La Marzocco Cloud introduzca el correo electrónico y la contraseña de la app oficial de La Marzocco. Deje vacío el número de serie mientras la cuenta tenga una sola máquina. El intervalo de 30 segundos es un buen valor inicial.',
                fr: 'Étape 2 : dans l\'onglet La Marzocco Cloud, saisissez l\'adresse e-mail et le mot de passe de l\'application officielle La Marzocco. Laissez le numéro de série vide tant que le compte ne contient qu\'une machine. L\'intervalle de 30 secondes est une bonne valeur de départ.',
            },
            {
                de: 'Schritt 3: Speichern und schließen. Die Instanz startet neu und meldet sich an der Cloud an. Prüfen Sie anschließend unter Objekte, ob lamarzocco.0.info.connection auf true steht. Bleibt der Wert false, steht der Grund im Klartext in info.lastError.',
                en: 'Step 3: save and close. The instance restarts and signs in to the cloud. Then check under Objects whether lamarzocco.0.info.connection is true. If it stays false, the reason is spelled out in info.lastError.',
                it: 'Passo 3: salvare e chiudere. L\'istanza si riavvia e accede al cloud. Verificare quindi in Oggetti se lamarzocco.0.info.connection è true. Se resta false, il motivo è indicato in chiaro in info.lastError.',
                es: 'Paso 3: guarde y cierre. La instancia se reinicia e inicia sesión en la nube. Compruebe después en Objetos si lamarzocco.0.info.connection está en true. Si permanece en false, el motivo aparece en texto claro en info.lastError.',
                fr: 'Étape 3 : enregistrez et fermez. L\'instance redémarre et se connecte au cloud. Vérifiez ensuite sous Objets si lamarzocco.0.info.connection vaut true. Si la valeur reste false, la raison figure en clair dans info.lastError.',
            },
            {
                de: 'Wichtig: Die Maschine muss am mechanischen Hauptschalter eingeschaltet bleiben. Ist sie dort ausgeschaltet, ist sie auch über die Cloud nicht erreichbar — der Adapter kann sie dann nicht wecken.',
                en: 'Important: the machine must stay switched on at its mechanical main switch. If it is off there, the cloud cannot reach it either, and the adapter cannot wake it.',
                it: 'Importante: la macchina deve restare accesa tramite l\'interruttore principale meccanico. Se è spenta lì, non è raggiungibile nemmeno dal cloud e l\'adapter non può riattivarla.',
                es: 'Importante: la máquina debe permanecer encendida en su interruptor principal mecánico. Si está apagada allí, tampoco es accesible a través de la nube y el adaptador no puede despertarla.',
                fr: 'Important : la machine doit rester allumée via son interrupteur principal mécanique. Si elle est éteinte à cet endroit, le cloud ne peut pas l\'atteindre et l\'adaptateur ne peut pas la réveiller.',
            },
        ],
    },
    {
        id: 'control',
        heading: {
            de: '2. Schalten: welcher Wert bewirkt was',
            en: '2. Switching: which value does what',
            it: '2. Comandi: quale valore fa cosa',
            es: '2. Control: qué valor hace qué',
            fr: '2. Commandes : quelle valeur fait quoi',
        },
        paragraphs: [
            {
                de: 'Nur zwei Datenpunkte sind beschreibbar. control.power auf true schaltet die Maschine in den Betrieb (die Cloud erhält den Modus BrewingMode), auf false schickt sie in den Standby. control.steam auf true schaltet den Dampfboiler ein, auf false aus.',
                en: 'Only two data points are writable. Setting control.power to true switches the machine into operation (the cloud receives the mode BrewingMode), false sends it to standby. Setting control.steam to true switches the steam boiler on, false switches it off.',
                it: 'Solo due punti dati sono scrivibili. control.power su true accende la macchina (il cloud riceve la modalità BrewingMode), su false la mette in standby. control.steam su true accende la caldaia vapore, su false la spegne.',
                es: 'Solo dos puntos de datos son escribibles. control.power en true pone la máquina en funcionamiento (la nube recibe el modo BrewingMode), en false la envía a standby. control.steam en true enciende la caldera de vapor, en false la apaga.',
                fr: 'Seuls deux points de données sont accessibles en écriture. control.power à true met la machine en marche (le cloud reçoit le mode BrewingMode), à false la met en veille. control.steam à true allume la chaudière vapeur, à false l\'éteint.',
            },
            {
                de: 'Nach dem Schreiben bestätigt der Adapter den Wert und fragt rund zweieinhalb Sekunden später den echten Zustand bei der Maschine ab. Weicht dieser ab, gewinnt die Maschine — der Datenpunkt wird korrigiert.',
                en: 'After a write the adapter acknowledges the value and re-reads the real state from the machine roughly two and a half seconds later. If they differ, the machine wins and the data point is corrected.',
                it: 'Dopo la scrittura l\'adapter conferma il valore e rilegge lo stato reale dalla macchina circa due secondi e mezzo dopo. In caso di differenza prevale la macchina e il punto dati viene corretto.',
                es: 'Tras la escritura, el adaptador confirma el valor y vuelve a leer el estado real de la máquina unos dos segundos y medio después. Si difieren, gana la máquina y el punto de datos se corrige.',
                fr: 'Après une écriture, l\'adaptateur confirme la valeur puis relit l\'état réel de la machine environ deux secondes et demie plus tard. En cas d\'écart, la machine l\'emporte et le point de données est corrigé.',
            },
            {
                de: 'Alles unterhalb von status. ist reine Anzeige und nicht beschreibbar. status.ready wird true, sobald gebrüht werden kann. status.heating zeigt das Aufheizen. status.waterEmpty meldet den leeren Tank. status.machineStatus enthält den Rohwert der Maschine, etwa PoweredOn, Brewing oder StandBy. status.coffeeTargetTemperature nennt die Solltemperatur des Kaffeeboilers in Grad Celsius.',
                en: 'Everything below status. is read-only. status.ready becomes true as soon as brewing is possible. status.heating shows the warm-up. status.waterEmpty reports an empty tank. status.machineStatus carries the raw machine value such as PoweredOn, Brewing or StandBy. status.coffeeTargetTemperature gives the coffee boiler target temperature in degrees Celsius.',
                it: 'Tutto ciò che sta sotto status. è di sola lettura. status.ready diventa true appena è possibile erogare. status.heating indica il riscaldamento. status.waterEmpty segnala il serbatoio vuoto. status.machineStatus contiene il valore grezzo della macchina, ad esempio PoweredOn, Brewing o StandBy. status.coffeeTargetTemperature indica la temperatura target della caldaia caffè in gradi Celsius.',
                es: 'Todo lo que está bajo status. es de solo lectura. status.ready pasa a true en cuanto se puede extraer. status.heating muestra el calentamiento. status.waterEmpty avisa del depósito vacío. status.machineStatus contiene el valor bruto de la máquina, por ejemplo PoweredOn, Brewing o StandBy. status.coffeeTargetTemperature indica la temperatura objetivo de la caldera de café en grados Celsius.',
                fr: 'Tout ce qui se trouve sous status. est en lecture seule. status.ready passe à true dès que l\'extraction est possible. status.heating indique la chauffe. status.waterEmpty signale le réservoir vide. status.machineStatus contient la valeur brute de la machine, par exemple PoweredOn, Brewing ou StandBy. status.coffeeTargetTemperature donne la température cible de la chaudière café en degrés Celsius.',
            },
            {
                de: 'commands.refresh auf true holt den Status sofort, statt auf das Abfrageintervall zu warten. Der Datenpunkt springt danach automatisch auf false zurück — das ist ein Taster, kein Schalter.',
                en: 'Setting commands.refresh to true fetches the status immediately instead of waiting for the polling interval. The data point falls back to false on its own — it is a button, not a switch.',
                it: 'commands.refresh su true recupera subito lo stato senza attendere l\'intervallo. Il punto dati torna automaticamente a false: è un pulsante, non un interruttore.',
                es: 'commands.refresh en true obtiene el estado de inmediato en lugar de esperar al intervalo. El punto de datos vuelve solo a false: es un botón, no un interruptor.',
                fr: 'commands.refresh à true récupère l\'état immédiatement au lieu d\'attendre l\'intervalle. Le point de données revient seul à false : c\'est un bouton, pas un interrupteur.',
            },
        ],
    },
    {
        id: 'statistics',
        heading: {
            de: '3. Statistiken verstehen',
            en: '3. Understanding the statistics',
            it: '3. Capire le statistiche',
            es: '3. Entender las estadísticas',
            fr: '3. Comprendre les statistiques',
        },
        paragraphs: [
            {
                de: 'Die Statistik ist ab Werk ausgeschaltet, damit ein Update nicht ungefragt zusätzliche Cloud-Anfragen erzeugt. Einschalten im Reiter Statistiken. Das Intervall von 300 Sekunden sollte nicht ohne Not verkürzt werden: Es handelt sich um eine nicht dokumentierte Schnittstelle, die jederzeit ein Anfragelimit durchsetzen kann.',
                en: 'Statistics are off by default so an update does not create extra cloud requests unasked. Switch them on in the Statistics tab. Do not shorten the 300 second interval without need: this is an undocumented interface that may enforce rate limiting at any time.',
                it: 'Le statistiche sono disattivate per impostazione predefinita, così un aggiornamento non genera richieste cloud aggiuntive senza chiedere. Attivarle nella scheda Statistiche. Non ridurre l\'intervallo di 300 secondi senza necessità: si tratta di un\'interfaccia non documentata che può imporre limiti di frequenza in qualsiasi momento.',
                es: 'Las estadísticas están desactivadas de fábrica para que una actualización no genere peticiones adicionales a la nube sin preguntar. Actívelas en la pestaña Estadísticas. No acorte el intervalo de 300 segundos sin necesidad: es una interfaz no documentada que puede aplicar límites de peticiones en cualquier momento.',
                fr: 'Les statistiques sont désactivées par défaut afin qu\'une mise à jour ne génère pas de requêtes cloud supplémentaires sans demander. Activez-les dans l\'onglet Statistiques. Ne raccourcissez pas l\'intervalle de 300 secondes sans nécessité : il s\'agit d\'une interface non documentée pouvant imposer une limitation à tout moment.',
            },
            {
                de: 'statistics.totalCoffee und statistics.totalFlush sind die Gesamtzähler über die Lebensdauer der Maschine und entsprechen den Werten in der offiziellen App. statistics.lastEspresso enthält den neuesten Bezug, darunter extractionSeconds als Extraktionsdauer in Sekunden.',
                en: 'statistics.totalCoffee and statistics.totalFlush are the lifetime counters of the machine and match the values in the official app. statistics.lastEspresso holds the newest extraction, including extractionSeconds as the extraction time in seconds.',
                it: 'statistics.totalCoffee e statistics.totalFlush sono i contatori totali della macchina e corrispondono ai valori dell\'app ufficiale. statistics.lastEspresso contiene l\'erogazione più recente, con extractionSeconds come durata di estrazione in secondi.',
                es: 'statistics.totalCoffee y statistics.totalFlush son los contadores totales de la máquina y coinciden con los valores de la app oficial. statistics.lastEspresso contiene la extracción más reciente, con extractionSeconds como duración en segundos.',
                fr: 'statistics.totalCoffee et statistics.totalFlush sont les compteurs totaux de la machine et correspondent aux valeurs de l\'application officielle. statistics.lastEspresso contient l\'extraction la plus récente, avec extractionSeconds comme durée d\'extraction en secondes.',
            },
            {
                de: 'Die letzten Bezüge liegen zusätzlich einzeln unter statistics.recent.espresso01 bis espresso20, je nach eingestellter Anzahl. espresso01 ist immer der neueste. Nicht belegte Plätze stehen auf valid = false und sind geleert, damit dort keine veralteten Werte stehen bleiben.',
                en: 'Recent extractions are additionally available one by one under statistics.recent.espresso01 to espresso20, depending on the configured count. espresso01 is always the newest. Unused slots carry valid = false and are emptied so no stale values remain.',
                it: 'Le ultime erogazioni sono disponibili anche singolarmente sotto statistics.recent.espresso01 fino a espresso20, secondo il numero configurato. espresso01 è sempre la più recente. Le posizioni non occupate hanno valid = false e vengono svuotate, così non restano valori obsoleti.',
                es: 'Las últimas extracciones están además disponibles individualmente bajo statistics.recent.espresso01 hasta espresso20, según la cantidad configurada. espresso01 es siempre la más reciente. Las posiciones sin usar tienen valid = false y se vacían para que no queden valores obsoletos.',
                fr: 'Les dernières extractions sont également disponibles une par une sous statistics.recent.espresso01 à espresso20, selon le nombre configuré. espresso01 est toujours la plus récente. Les emplacements inutilisés portent valid = false et sont vidés afin qu\'aucune valeur obsolète ne subsiste.',
            },
            {
                de: 'Jeder Zeitpunkt liegt doppelt vor: time als Unix-Zeitstempel in Millisekunden für Berechnungen und Skripte, timeIso als lesbare Zeichenkette nach ISO 8601. doseMode und doseIndex geben den Dosiermodus wieder. Der Wert Continuous bedeutet, dass der Bezug manuell per Taste gestartet und gestoppt wurde, statt eine programmierte Dosis abzurufen.',
                en: 'Every timestamp is provided twice: time as a Unix timestamp in milliseconds for calculations and scripts, timeIso as a readable ISO 8601 string. doseMode and doseIndex describe the dosing mode. The value Continuous means the shot was started and stopped manually by button instead of using a programmed dose.',
                it: 'Ogni istante è fornito due volte: time come timestamp Unix in millisecondi per calcoli e script, timeIso come stringa leggibile ISO 8601. doseMode e doseIndex indicano la modalità di dosaggio. Il valore Continuous significa che l\'erogazione è stata avviata e fermata manualmente con il tasto, senza usare una dose programmata.',
                es: 'Cada instante se ofrece dos veces: time como marca de tiempo Unix en milisegundos para cálculos y scripts, timeIso como cadena legible ISO 8601. doseMode y doseIndex describen el modo de dosificación. El valor Continuous significa que la extracción se inició y detuvo manualmente con el botón en lugar de usar una dosis programada.',
                fr: 'Chaque horodatage est fourni deux fois : time comme horodatage Unix en millisecondes pour les calculs et les scripts, timeIso comme chaîne lisible ISO 8601. doseMode et doseIndex décrivent le mode de dosage. La valeur Continuous signifie que l\'extraction a été démarrée et arrêtée manuellement au bouton au lieu d\'utiliser une dose programmée.',
            },
            {
                de: 'statistics.available ist nur true, wenn Zähler und letzte Bezüge geladen wurden. Schlägt ein Teil fehl, bleiben dessen letzte gute Werte stehen, statt mit Nullen überschrieben zu werden — der Grund steht in statistics.lastError. Ein Statistikfehler beeinflusst weder die Maschinensteuerung noch info.connection.',
                en: 'statistics.available is only true when both counters and recent extractions were loaded. If one part fails, its last good values are kept instead of being overwritten with zeroes — the reason appears in statistics.lastError. A statistics failure affects neither machine control nor info.connection.',
                it: 'statistics.available è true solo se sono stati caricati sia i contatori sia le ultime erogazioni. Se una parte fallisce, i suoi ultimi valori validi restano invece di essere sovrascritti con zeri: il motivo appare in statistics.lastError. Un errore statistico non influisce né sul controllo della macchina né su info.connection.',
                es: 'statistics.available solo es true cuando se cargaron tanto los contadores como las últimas extracciones. Si una parte falla, se conservan sus últimos valores válidos en lugar de sobrescribirlos con ceros: el motivo aparece en statistics.lastError. Un fallo de estadísticas no afecta ni al control de la máquina ni a info.connection.',
                fr: 'statistics.available n\'est true que si les compteurs et les dernières extractions ont été chargés. Si une partie échoue, ses dernières valeurs valides sont conservées au lieu d\'être écrasées par des zéros — la raison figure dans statistics.lastError. Une erreur de statistiques n\'affecte ni la commande de la machine ni info.connection.',
            },
            {
                de: 'commands.refreshStatistics auf true aktualisiert sofort. Nach einem Espressobezug lädt der Adapter ohnehin automatisch rund zwölf Sekunden nach Ende des Bezugs nach. Es wird keine Cloud-Rohantwort gespeichert — in die Datenpunkte gelangen ausschließlich die hier beschriebenen Felder.',
                en: 'Setting commands.refreshStatistics to true updates immediately. After an extraction the adapter reloads automatically about twelve seconds after it ends anyway. No raw cloud response is stored — only the fields described here ever reach a data point.',
                it: 'commands.refreshStatistics su true aggiorna subito. Dopo un\'erogazione l\'adapter ricarica comunque automaticamente circa dodici secondi dopo la fine. Nessuna risposta grezza del cloud viene salvata: nei punti dati finiscono solo i campi descritti qui.',
                es: 'commands.refreshStatistics en true actualiza de inmediato. Tras una extracción el adaptador recarga automáticamente unos doce segundos después de terminar. No se guarda ninguna respuesta bruta de la nube: a los puntos de datos solo llegan los campos aquí descritos.',
                fr: 'commands.refreshStatistics à true met à jour immédiatement. Après une extraction, l\'adaptateur recharge de toute façon automatiquement environ douze secondes après la fin. Aucune réponse brute du cloud n\'est stockée — seuls les champs décrits ici parviennent aux points de données.',
            },
        ],
    },
    {
        id: 'mac',
        heading: {
            de: '4. Mac-Kurzbefehl: Idee und Einrichtung',
            en: '4. Mac shortcut: idea and setup',
            it: '4. Comando rapido su Mac: idea e configurazione',
            es: '4. Atajo de Mac: idea y configuración',
            fr: '4. Raccourci Mac : principe et configuration',
        },
        paragraphs: [
            {
                de: 'Die Idee: Der Adapter öffnet im Heimnetz einen kleinen HTTP-Endpunkt. Die Kurzbefehle-App des Mac ruft eine Adresse davon auf, und die Maschine schaltet — ohne dass ioBroker geöffnet werden muss. Ein Kurzbefehl lässt sich auf eine Taste legen, ins Dock stellen oder über Spotlight starten.',
                en: 'The idea: the adapter opens a small HTTP endpoint on the home network. The macOS Shortcuts app calls one of its addresses and the machine switches — without opening ioBroker. A shortcut can be bound to a key, placed in the Dock or started via Spotlight.',
                it: 'L\'idea: l\'adapter apre un piccolo endpoint HTTP nella rete domestica. L\'app Comandi rapidi del Mac richiama uno dei suoi indirizzi e la macchina commuta, senza dover aprire ioBroker. Un comando rapido può essere assegnato a un tasto, messo nel Dock o avviato da Spotlight.',
                es: 'La idea: el adaptador abre un pequeño punto final HTTP en la red doméstica. La app Atajos del Mac llama a una de sus direcciones y la máquina conmuta, sin abrir ioBroker. Un atajo puede asignarse a una tecla, colocarse en el Dock o iniciarse con Spotlight.',
                fr: 'Le principe : l\'adaptateur ouvre un petit point de terminaison HTTP sur le réseau domestique. L\'application Raccourcis du Mac appelle l\'une de ses adresses et la machine commute, sans ouvrir ioBroker. Un raccourci peut être associé à une touche, placé dans le Dock ou lancé via Spotlight.',
            },
            {
                de: 'Einrichtung im Reiter Mac-Menüleisten-Kurzbefehl: Haken bei Lokale HTTP-Steuerung setzen, Bind-Adresse auf 0.0.0.0 belassen (nur so ist der Endpunkt aus dem Heimnetz erreichbar) und ein Token mit mindestens 24 Zeichen eintragen. Ein geeignetes Token erzeugt auf dem Mac der Befehl: openssl rand -hex 24',
                en: 'Setup on the macOS menu bar shortcut tab: tick Enable local HTTP control, keep the bind address at 0.0.0.0 (only then is the endpoint reachable from the home network) and enter a token of at least 24 characters. A suitable token is produced on the Mac by: openssl rand -hex 24',
                it: 'Configurazione nella scheda Comando rapido barra menu Mac: spuntare Attiva controllo HTTP locale, lasciare l\'indirizzo di bind su 0.0.0.0 (solo così l\'endpoint è raggiungibile dalla rete domestica) e inserire un token di almeno 24 caratteri. Un token adatto si genera sul Mac con: openssl rand -hex 24',
                es: 'Configuración en la pestaña Atajo de barra de menús de Mac: marque Activar control HTTP local, deje la dirección de enlace en 0.0.0.0 (solo así el punto final es accesible desde la red doméstica) e introduzca un token de al menos 24 caracteres. Un token adecuado se genera en el Mac con: openssl rand -hex 24',
                fr: 'Configuration dans l\'onglet Raccourci de barre de menus Mac : cochez Activer le contrôle HTTP local, conservez l\'adresse de liaison 0.0.0.0 (c\'est la seule façon de rendre le point de terminaison accessible depuis le réseau domestique) et saisissez un jeton d\'au moins 24 caractères. Un jeton approprié se génère sur le Mac avec : openssl rand -hex 24',
            },
            {
                de: 'Nach dem Speichern steht die fertige Basis-Adresse im Datenpunkt info.httpApiUrl, zum Beispiel http://192.168.1.50:32123/api — der Adapter setzt dort die tatsächlich erreichbare Adresse ein, nicht 0.0.0.0.',
                en: 'After saving, the ready-made base address appears in the data point info.httpApiUrl, for example http://192.168.1.50:32123/api — the adapter fills in the actually reachable address there, not 0.0.0.0.',
                it: 'Dopo il salvataggio l\'indirizzo base pronto compare nel punto dati info.httpApiUrl, ad esempio http://192.168.1.50:32123/api: l\'adapter vi inserisce l\'indirizzo effettivamente raggiungibile, non 0.0.0.0.',
                es: 'Tras guardar, la dirección base lista aparece en el punto de datos info.httpApiUrl, por ejemplo http://192.168.1.50:32123/api: el adaptador coloca allí la dirección realmente accesible, no 0.0.0.0.',
                fr: 'Après enregistrement, l\'adresse de base prête à l\'emploi apparaît dans le point de données info.httpApiUrl, par exemple http://192.168.1.50:32123/api — l\'adaptateur y inscrit l\'adresse réellement joignable, pas 0.0.0.0.',
            },
        ],
    },
    {
        id: 'endpoints',
        heading: {
            de: '5. Die fünf Adressen und ihre Wirkung',
            en: '5. The five addresses and what they do',
            it: '5. I cinque indirizzi e il loro effetto',
            es: '5. Las cinco direcciones y su efecto',
            fr: '5. Les cinq adresses et leur effet',
        },
        paragraphs: [
            {
                de: 'Einschalten — /api/power/on — setzt die Maschine in den Betrieb, entspricht control.power = true. Antwort: {"ok":true,"power":true}',
                en: 'Switch on — /api/power/on — puts the machine into operation, equals control.power = true. Response: {"ok":true,"power":true}',
                it: 'Accensione — /api/power/on — mette la macchina in funzione, equivale a control.power = true. Risposta: {"ok":true,"power":true}',
                es: 'Encender — /api/power/on — pone la máquina en funcionamiento, equivale a control.power = true. Respuesta: {"ok":true,"power":true}',
                fr: 'Allumer — /api/power/on — met la machine en marche, équivaut à control.power = true. Réponse : {"ok":true,"power":true}',
            },
            {
                de: 'Standby — /api/power/off — schickt die Maschine in den Standby, entspricht control.power = false. Antwort: {"ok":true,"power":false}',
                en: 'Standby — /api/power/off — sends the machine to standby, equals control.power = false. Response: {"ok":true,"power":false}',
                it: 'Standby — /api/power/off — mette la macchina in standby, equivale a control.power = false. Risposta: {"ok":true,"power":false}',
                es: 'Standby — /api/power/off — envía la máquina a standby, equivale a control.power = false. Respuesta: {"ok":true,"power":false}',
                fr: 'Veille — /api/power/off — met la machine en veille, équivaut à control.power = false. Réponse : {"ok":true,"power":false}',
            },
            {
                de: 'Dampf ein — /api/steam/on — schaltet den Dampfboiler ein, entspricht control.steam = true. Dampf aus — /api/steam/off — schaltet ihn wieder aus.',
                en: 'Steam on — /api/steam/on — switches the steam boiler on, equals control.steam = true. Steam off — /api/steam/off — switches it off again.',
                it: 'Vapore acceso — /api/steam/on — accende la caldaia vapore, equivale a control.steam = true. Vapore spento — /api/steam/off — la spegne.',
                es: 'Vapor encendido — /api/steam/on — enciende la caldera de vapor, equivale a control.steam = true. Vapor apagado — /api/steam/off — la apaga.',
                fr: 'Vapeur activée — /api/steam/on — allume la chaudière vapeur, équivaut à control.steam = true. Vapeur désactivée — /api/steam/off — l\'éteint.',
            },
            {
                de: 'Abfrage — /api/status — schaltet nichts, sondern liefert den Zustand: {"ok":true,"serialNumber":"...","power":true,"ready":false,"heating":true,"steam":true}. Damit lässt sich im Kurzbefehl zum Beispiel eine Mitteilung anzeigen, ob die Maschine schon bereit ist.',
                en: 'Query — /api/status — switches nothing and returns the state instead: {"ok":true,"serialNumber":"...","power":true,"ready":false,"heating":true,"steam":true}. A shortcut can use this to show a notification about whether the machine is ready yet.',
                it: 'Interrogazione — /api/status — non commuta nulla ma restituisce lo stato: {"ok":true,"serialNumber":"...","power":true,"ready":false,"heating":true,"steam":true}. Un comando rapido può usarlo per mostrare una notifica sullo stato di pronto della macchina.',
                es: 'Consulta — /api/status — no conmuta nada, sino que devuelve el estado: {"ok":true,"serialNumber":"...","power":true,"ready":false,"heating":true,"steam":true}. Un atajo puede usarlo para mostrar una notificación sobre si la máquina ya está lista.',
                fr: 'Interrogation — /api/status — ne commute rien mais renvoie l\'état : {"ok":true,"serialNumber":"...","power":true,"ready":false,"heating":true,"steam":true}. Un raccourci peut s\'en servir pour afficher une notification indiquant si la machine est prête.',
            },
            {
                de: 'Alle Adressen werden mit der Methode GET aufgerufen. Ohne gültiges Token antwortet der Endpunkt mit dem Code 401 und dem Inhalt {"ok":false,"error":"unauthorized"}. Ist der Adapter noch nicht mit der Cloud verbunden, kommt 503 mit adapter_not_ready.',
                en: 'All addresses are called with the GET method. Without a valid token the endpoint answers with code 401 and the body {"ok":false,"error":"unauthorized"}. If the adapter is not connected to the cloud yet, 503 with adapter_not_ready is returned.',
                it: 'Tutti gli indirizzi si richiamano con il metodo GET. Senza un token valido l\'endpoint risponde con il codice 401 e il contenuto {"ok":false,"error":"unauthorized"}. Se l\'adapter non è ancora connesso al cloud, restituisce 503 con adapter_not_ready.',
                es: 'Todas las direcciones se llaman con el método GET. Sin un token válido el punto final responde con el código 401 y el contenido {"ok":false,"error":"unauthorized"}. Si el adaptador aún no está conectado a la nube, devuelve 503 con adapter_not_ready.',
                fr: 'Toutes les adresses s\'appellent avec la méthode GET. Sans jeton valide, le point de terminaison répond avec le code 401 et le contenu {"ok":false,"error":"unauthorized"}. Si l\'adaptateur n\'est pas encore connecté au cloud, il renvoie 503 avec adapter_not_ready.',
            },
        ],
    },
    {
        id: 'shortcut',
        heading: {
            de: '6. Kurzbefehl Schritt für Schritt',
            en: '6. Building the shortcut step by step',
            it: '6. Comando rapido passo per passo',
            es: '6. El atajo paso a paso',
            fr: '6. Le raccourci pas à pas',
        },
        paragraphs: [
            {
                de: 'Kurzbefehle-App öffnen, mit Befehl-N einen neuen Kurzbefehl anlegen und ihm oben einen Namen geben, zum Beispiel Micra an.',
                en: 'Open the Shortcuts app, create a new shortcut with Command-N and give it a name at the top, for example Micra on.',
                it: 'Aprire l\'app Comandi rapidi, creare un nuovo comando con Comando-N e assegnargli in alto un nome, ad esempio Micra accesa.',
                es: 'Abra la app Atajos, cree un atajo nuevo con Comando-N y asígnele un nombre arriba, por ejemplo Micra encendida.',
                fr: 'Ouvrez l\'application Raccourcis, créez un nouveau raccourci avec Commande-N et donnez-lui un nom en haut, par exemple Micra allumée.',
            },
            {
                de: 'Die Aktion Inhalte von URL abrufen aus der Liste rechts in den Ablauf ziehen. Als URL die Basis-Adresse aus info.httpApiUrl gefolgt vom gewünschten Pfad eintragen, zum Beispiel http://192.168.1.50:32123/api/power/on',
                en: 'Drag the action Get Contents of URL from the list on the right into the flow. As the URL enter the base address from info.httpApiUrl followed by the desired path, for example http://192.168.1.50:32123/api/power/on',
                it: 'Trascinare l\'azione Ottieni contenuto dall\'URL dall\'elenco a destra nel flusso. Come URL inserire l\'indirizzo base da info.httpApiUrl seguito dal percorso desiderato, ad esempio http://192.168.1.50:32123/api/power/on',
                es: 'Arrastre la acción Obtener contenido de URL desde la lista de la derecha al flujo. Como URL introduzca la dirección base de info.httpApiUrl seguida de la ruta deseada, por ejemplo http://192.168.1.50:32123/api/power/on',
                fr: 'Faites glisser l\'action Obtenir le contenu de l\'URL depuis la liste de droite vers le flux. Comme URL, saisissez l\'adresse de base issue de info.httpApiUrl suivie du chemin souhaité, par exemple http://192.168.1.50:32123/api/power/on',
            },
            {
                de: 'Die Aktion über den Pfeil aufklappen, als Methode GET wählen und unter Header einen Eintrag anlegen: Schlüssel Authorization, Wert Bearer gefolgt von einem Leerzeichen und dem Token. Achten Sie auf die genaue Schreibweise von Authorization — ein Tippfehler führt zu 401.',
                en: 'Expand the action via the arrow, choose GET as the method and add a header entry: key Authorization, value Bearer followed by a space and the token. Mind the exact spelling of Authorization — a typo results in 401.',
                it: 'Espandere l\'azione con la freccia, scegliere GET come metodo e aggiungere un\'intestazione: chiave Authorization, valore Bearer seguito da uno spazio e dal token. Attenzione alla grafia esatta di Authorization: un errore di battitura produce 401.',
                es: 'Despliegue la acción con la flecha, elija GET como método y añada una cabecera: clave Authorization, valor Bearer seguido de un espacio y el token. Cuide la ortografía exacta de Authorization: una errata provoca 401.',
                fr: 'Développez l\'action via la flèche, choisissez GET comme méthode et ajoutez un en-tête : clé Authorization, valeur Bearer suivie d\'un espace et du jeton. Attention à l\'orthographe exacte d\'Authorization — une faute de frappe entraîne un 401.',
            },
            {
                de: 'Das Token gehört in den Header und nicht als ?token=... in die Adresse. URLs tauchen in Protokollen und Verläufen auf, Header nicht. Beide Wege funktionieren, der Header ist der sicherere.',
                en: 'The token belongs in the header rather than in the address as ?token=... URLs appear in logs and histories, headers do not. Both ways work; the header is the safer one.',
                it: 'Il token va nell\'intestazione e non nell\'indirizzo come ?token=... Gli URL compaiono nei log e nelle cronologie, le intestazioni no. Entrambe le vie funzionano, l\'intestazione è la più sicura.',
                es: 'El token va en la cabecera y no en la dirección como ?token=... Las URL aparecen en registros e historiales, las cabeceras no. Ambas vías funcionan; la cabecera es la más segura.',
                fr: 'Le jeton doit figurer dans l\'en-tête et non dans l\'adresse sous la forme ?token=... Les URL apparaissent dans les journaux et les historiques, pas les en-têtes. Les deux méthodes fonctionnent ; l\'en-tête est la plus sûre.',
            },
            {
                de: 'Zum Prüfen den Wiedergabe-Knopf oben rechts drücken. Erscheint {"ok":true,"power":true}, ist alles richtig. Für Standby den Kurzbefehl duplizieren, umbenennen und in der Adresse power/on durch power/off ersetzen.',
                en: 'To test, press the play button in the top right. If {"ok":true,"power":true} appears, everything is correct. For standby duplicate the shortcut, rename it and replace power/on with power/off in the address.',
                it: 'Per verificare, premere il pulsante di riproduzione in alto a destra. Se compare {"ok":true,"power":true} è tutto corretto. Per lo standby duplicare il comando, rinominarlo e sostituire power/on con power/off nell\'indirizzo.',
                es: 'Para comprobarlo, pulse el botón de reproducción arriba a la derecha. Si aparece {"ok":true,"power":true}, todo es correcto. Para standby duplique el atajo, renómbrelo y sustituya power/on por power/off en la dirección.',
                fr: 'Pour tester, appuyez sur le bouton de lecture en haut à droite. Si {"ok":true,"power":true} s\'affiche, tout est correct. Pour la veille, dupliquez le raccourci, renommez-le et remplacez power/on par power/off dans l\'adresse.',
            },
            {
                de: 'Im Informationsbereich rechts lässt sich der Kurzbefehl unter Als Schnellaktion verwenden bereitstellen, in Spotlight anzeigen oder über Ausführen mit auf eine Tastenkombination legen. Ein Symbol in der Menüleiste bietet macOS für Kurzbefehle nicht mehr an; Dock, Spotlight oder eine Taste sind die verbleibenden Wege.',
                en: 'In the info pane on the right the shortcut can be offered as a Quick Action, shown in Spotlight or bound to a key combination via Run with. macOS no longer offers a menu bar icon for shortcuts; the Dock, Spotlight or a key are the remaining routes.',
                it: 'Nel pannello informazioni a destra il comando può essere offerto come Azione rapida, mostrato in Spotlight o associato a una combinazione di tasti tramite Esegui con. macOS non offre più un\'icona nella barra dei menu per i comandi rapidi; restano Dock, Spotlight o un tasto.',
                es: 'En el panel de información de la derecha el atajo puede ofrecerse como Acción rápida, mostrarse en Spotlight o asignarse a una combinación de teclas mediante Ejecutar con. macOS ya no ofrece un icono en la barra de menús para los atajos; quedan el Dock, Spotlight o una tecla.',
                fr: 'Dans le volet d\'informations à droite, le raccourci peut être proposé comme Action rapide, affiché dans Spotlight ou associé à une combinaison de touches via Exécuter avec. macOS ne propose plus d\'icône de barre de menus pour les raccourcis ; il reste le Dock, Spotlight ou une touche.',
            },
        ],
    },
    {
        id: 'security',
        heading: {
            de: '7. Sicherheit und Grenzen',
            en: '7. Security and limits',
            it: '7. Sicurezza e limiti',
            es: '7. Seguridad y límites',
            fr: '7. Sécurité et limites',
        },
        paragraphs: [
            {
                de: 'Die lokale HTTP-Steuerung läuft bewusst ohne Verschlüsselung und gehört ausschließlich in ein vertrauenswürdiges Heimnetz. Geben Sie den Port niemals im Router nach außen frei. Wer das Token kennt, kann die Maschine schalten.',
                en: 'The local HTTP control deliberately runs without encryption and belongs on a trusted home network only. Never forward the port through your router. Anyone who knows the token can switch the machine.',
                it: 'Il controllo HTTP locale funziona volutamente senza cifratura e va usato solo in una rete domestica affidabile. Non aprire mai la porta sul router verso l\'esterno. Chi conosce il token può comandare la macchina.',
                es: 'El control HTTP local funciona deliberadamente sin cifrado y solo debe usarse en una red doméstica de confianza. Nunca abra el puerto hacia el exterior en el router. Quien conozca el token puede controlar la máquina.',
                fr: 'La commande HTTP locale fonctionne délibérément sans chiffrement et n\'a sa place que sur un réseau domestique de confiance. N\'ouvrez jamais le port sur votre routeur vers l\'extérieur. Quiconque connaît le jeton peut commander la machine.',
            },
            {
                de: 'Dieser Adapter ist ein inoffizielles Projekt ohne Verbindung zu La Marzocco und nutzt eine nicht öffentlich dokumentierte Cloud-Schnittstelle. Änderungen daran können den Adapter jederzeit beeinträchtigen. Der Betrieb der Maschine liegt allein in Ihrer Verantwortung.',
                en: 'This adapter is an unofficial project without any connection to La Marzocco and uses an undocumented cloud interface. Changes to it can affect the adapter at any time. Operating the machine is solely your responsibility.',
                it: 'Questo adapter è un progetto non ufficiale senza alcun legame con La Marzocco e utilizza un\'interfaccia cloud non documentata pubblicamente. Sue modifiche possono compromettere l\'adapter in qualsiasi momento. Il funzionamento della macchina è di vostra esclusiva responsabilità.',
                es: 'Este adaptador es un proyecto no oficial sin relación con La Marzocco y utiliza una interfaz de nube no documentada públicamente. Sus cambios pueden afectar al adaptador en cualquier momento. El funcionamiento de la máquina es responsabilidad exclusiva suya.',
                fr: 'Cet adaptateur est un projet non officiel sans lien avec La Marzocco et utilise une interface cloud non documentée publiquement. Ses modifications peuvent affecter l\'adaptateur à tout moment. L\'utilisation de la machine relève de votre seule responsabilité.',
            },
        ],
    },
];

function buildHelpPanel() {
    const items = {
        helpLanguage: {
            type: 'select',
            label: {
                de: 'Sprache dieser Anleitung',
                en: 'Language of this guide',
                it: 'Lingua di questa guida',
                es: 'Idioma de esta guía',
                fr: 'Langue de ce guide',
            },
            options: LANGUAGES.map(({ code, label }) => ({ label, value: code })),
            newLine: true,
            xs: 12,
            sm: 6,
            md: 4,
            lg: 3,
            xl: 3,
        },
    };

    for (const { code } of LANGUAGES) {
        // One block per language; only the selected one is visible.
        const hidden = `data.helpLanguage !== '${code}'`;
        SECTIONS.forEach((section, sectionIndex) => {
            if (sectionIndex > 0) {
                items[`_${code}_${section.id}_divider`] = { type: 'divider', hidden, newLine: true };
            }
            items[`_${code}_${section.id}_heading`] = {
                type: 'header',
                size: 3,
                text: section.heading[code],
                hidden,
                newLine: true,
            };
            section.paragraphs.forEach((paragraph, index) => {
                items[`_${code}_${section.id}_p${index}`] = {
                    type: 'staticText',
                    text: paragraph[code],
                    hidden,
                    newLine: true,
                };
            });
        });
    }

    return {
        type: 'panel',
        label: {
            de: 'Anleitung',
            en: 'Guide',
            it: 'Guida',
            es: 'Guía',
            fr: 'Guide',
        },
        items,
    };
}

module.exports = { LANGUAGES, buildHelpPanel };

if (require.main === module) {
    const target = path.join(__dirname, '..', 'admin', 'jsonConfig.json');
    const config = JSON.parse(fs.readFileSync(target, 'utf8'));
    config.items.help = buildHelpPanel();
    fs.writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    const count = Object.keys(config.items.help.items).length;
    console.log(`written ${target} with ${count} guide items in ${LANGUAGES.length} languages`);
}
