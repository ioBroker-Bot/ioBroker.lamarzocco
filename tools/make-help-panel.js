'use strict';

// Generates the "Guide" panel of admin/jsonConfig.json.
//
// jsonConfig has no rich text: a staticText renders as a single block without
// line breaks. Readability therefore comes from structure - one short item per
// step, headers per section and dividers between them. The guide is aimed at
// someone who has never opened the Shortcuts app, so it prefers many small
// numbered steps over few dense paragraphs.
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

// Placeholder values used consistently across the worked example.
const IP = '192.168.1.50';
const TOKEN = 'a1b2c3d4e5f6a7b8c9d0e1f2';

const SECTIONS = [
    {
        id: 'about',
        heading: {
            de: 'Was dieser Adapter tut',
            en: 'What this adapter does',
            it: 'Cosa fa questo adapter',
            es: 'Qué hace este adaptador',
            fr: 'Ce que fait cet adaptateur',
        },
        paragraphs: [
            {
                de: 'Er verbindet ioBroker mit deiner La-Marzocco-Maschine über das Internet — über dieselbe Verbindung, die auch die offizielle App nutzt. Du kannst die Maschine damit ein- und ausschalten und ihren Zustand sehen.',
                en: 'It connects ioBroker to your La Marzocco machine over the internet, using the same connection as the official app. You can switch the machine on and off and see its state.',
                it: 'Collega ioBroker alla tua macchina La Marzocco tramite internet, con la stessa connessione usata dall\'app ufficiale. Puoi accendere e spegnere la macchina e vederne lo stato.',
                es: 'Conecta ioBroker con su máquina La Marzocco a través de internet, con la misma conexión que usa la app oficial. Puede encender y apagar la máquina y ver su estado.',
                fr: 'Il relie ioBroker à votre machine La Marzocco via internet, avec la même connexion que l\'application officielle. Vous pouvez allumer et éteindre la machine et voir son état.',
            },
            {
                de: 'Wichtig: Die Maschine muss am mechanischen Hauptschalter eingeschaltet bleiben. Ist sie dort ausgeschaltet, ist sie auch über das Internet nicht erreichbar.',
                en: 'Important: the machine has to stay switched on at its mechanical main switch. If it is off there, it cannot be reached over the internet either.',
                it: 'Importante: la macchina deve restare accesa tramite l\'interruttore principale meccanico. Se è spenta lì, non è raggiungibile nemmeno via internet.',
                es: 'Importante: la máquina debe permanecer encendida en su interruptor principal mecánico. Si está apagada allí, tampoco es accesible por internet.',
                fr: 'Important : la machine doit rester allumée via son interrupteur principal mécanique. Si elle est éteinte, elle n\'est pas non plus joignable par internet.',
            },
        ],
    },
    {
        id: 'setup',
        heading: {
            de: 'Einrichtung Schritt für Schritt',
            en: 'Setup step by step',
            it: 'Configurazione passo per passo',
            es: 'Configuración paso a paso',
            fr: 'Configuration pas à pas',
        },
        paragraphs: [
            {
                de: 'Schritt 1: Oben auf den Reiter „Haftungsausschluss" klicken, den Text lesen und den Haken setzen. Ohne diesen Haken lässt sich nichts speichern.',
                en: 'Step 1: click the "Disclaimer" tab at the top, read the text and tick the box. Nothing can be saved without that tick.',
                it: 'Passo 1: in alto, aprire la scheda "Esclusione di responsabilità", leggere il testo e mettere la spunta. Senza questa spunta non si può salvare nulla.',
                es: 'Paso 1: arriba, abra la pestaña "Exención de responsabilidad", lea el texto y marque la casilla. Sin esa marca no se puede guardar nada.',
                fr: 'Étape 1 : en haut, ouvrez l\'onglet « Clause de non-responsabilité », lisez le texte et cochez la case. Sans cette case, rien ne peut être enregistré.',
            },
            {
                de: 'Schritt 2: Auf den Reiter „La Marzocco Cloud" wechseln. Dort E-Mail-Adresse und Passwort eintragen — genau die Zugangsdaten, mit denen du dich auch in der offiziellen La-Marzocco-App anmeldest.',
                en: 'Step 2: switch to the "La Marzocco Cloud" tab. Enter the e-mail address and password — exactly the credentials you use to sign in to the official La Marzocco app.',
                it: 'Passo 2: passare alla scheda "La Marzocco Cloud". Inserire indirizzo e-mail e password: esattamente le credenziali con cui accedi all\'app ufficiale La Marzocco.',
                es: 'Paso 2: cambie a la pestaña "La Marzocco Cloud". Introduzca el correo electrónico y la contraseña: exactamente las credenciales con las que entra en la app oficial de La Marzocco.',
                fr: 'Étape 2 : passez à l\'onglet « La Marzocco Cloud ». Saisissez l\'adresse e-mail et le mot de passe — exactement les identifiants avec lesquels vous vous connectez à l\'application officielle La Marzocco.',
            },
            {
                de: 'Schritt 3: Das Feld „Seriennummer" leer lassen, solange du nur eine Maschine besitzt. Der Adapter findet sie dann von selbst.',
                en: 'Step 3: leave the "Serial number" field empty as long as you own a single machine. The adapter finds it by itself.',
                it: 'Passo 3: lasciare vuoto il campo "Numero di serie" finché possiedi una sola macchina. L\'adapter la trova da solo.',
                es: 'Paso 3: deje vacío el campo "Número de serie" mientras tenga una sola máquina. El adaptador la encuentra por sí mismo.',
                fr: 'Étape 3 : laissez le champ « Numéro de série » vide tant que vous ne possédez qu\'une machine. L\'adaptateur la trouve tout seul.',
            },
            {
                de: 'Schritt 4: Unten rechts auf „Speichern und schließen" klicken. Die Instanz startet daraufhin neu.',
                en: 'Step 4: click "Save and close" at the bottom right. The instance then restarts.',
                it: 'Passo 4: in basso a destra fare clic su "Salva e chiudi". L\'istanza si riavvia.',
                es: 'Paso 4: abajo a la derecha, haga clic en "Guardar y cerrar". La instancia se reinicia.',
                fr: 'Étape 4 : en bas à droite, cliquez sur « Enregistrer et fermer ». L\'instance redémarre alors.',
            },
            {
                de: 'Schritt 5: Etwa eine halbe Minute warten. In der Instanzliste muss der Punkt neben „lamarzocco.0" grün werden. Grün bedeutet: Die Verbindung steht.',
                en: 'Step 5: wait about half a minute. In the instance list the dot next to "lamarzocco.0" has to turn green. Green means the connection is up.',
                it: 'Passo 5: attendere circa mezzo minuto. Nell\'elenco istanze il punto accanto a "lamarzocco.0" deve diventare verde. Verde significa che la connessione è attiva.',
                es: 'Paso 5: espere aproximadamente medio minuto. En la lista de instancias el punto junto a "lamarzocco.0" debe ponerse verde. Verde significa que la conexión está establecida.',
                fr: 'Étape 5 : patientez environ une demi-minute. Dans la liste des instances, le point à côté de « lamarzocco.0 » doit devenir vert. Vert signifie que la connexion est établie.',
            },
            {
                de: 'Bleibt der Punkt rot? Dann links im Menü auf „Objekte" gehen und den Wert lamarzocco.0.info.lastError ansehen. Dort steht im Klartext, was fehlt.',
                en: 'Still red? Then go to "Objects" in the left menu and look at the value lamarzocco.0.info.lastError. It states in plain words what is missing.',
                it: 'Il punto resta rosso? Allora nel menu a sinistra aprire "Oggetti" e guardare il valore lamarzocco.0.info.lastError. Indica in chiaro cosa manca.',
                es: '¿Sigue en rojo? Entonces vaya a "Objetos" en el menú izquierdo y mire el valor lamarzocco.0.info.lastError. Ahí se indica en texto claro qué falta.',
                fr: 'Le point reste rouge ? Allez alors dans « Objets » dans le menu de gauche et regardez la valeur lamarzocco.0.info.lastError. Elle indique en clair ce qui manque.',
            },
        ],
    },
    {
        id: 'control',
        heading: {
            de: 'Die Maschine schalten',
            en: 'Switching the machine',
            it: 'Comandare la macchina',
            es: 'Controlar la máquina',
            fr: 'Commander la machine',
        },
        paragraphs: [
            {
                de: 'Zum Schalten gibt es genau zwei Werte. Du findest sie in ioBroker links unter „Objekte" im Ordner lamarzocco.0.control.',
                en: 'There are exactly two values for switching. You find them in ioBroker under "Objects" in the folder lamarzocco.0.control.',
                it: 'Per comandare esistono esattamente due valori. Li trovi in ioBroker sotto "Oggetti" nella cartella lamarzocco.0.control.',
                es: 'Para controlar hay exactamente dos valores. Los encuentra en ioBroker en "Objetos", en la carpeta lamarzocco.0.control.',
                fr: 'Il existe exactement deux valeurs pour commander. Vous les trouvez dans ioBroker sous « Objets », dans le dossier lamarzocco.0.control.',
            },
            {
                de: 'control.power auf true = die Maschine läuft. Auf false = die Maschine geht in den Standby.',
                en: 'control.power set to true = the machine runs. Set to false = the machine goes to standby.',
                it: 'control.power su true = la macchina è in funzione. Su false = la macchina va in standby.',
                es: 'control.power en true = la máquina funciona. En false = la máquina pasa a standby.',
                fr: 'control.power à true = la machine fonctionne. À false = la machine passe en veille.',
            },
            {
                de: 'control.steam auf true = der Dampfboiler ist an. Auf false = er ist aus.',
                en: 'control.steam set to true = the steam boiler is on. Set to false = it is off.',
                it: 'control.steam su true = la caldaia vapore è accesa. Su false = è spenta.',
                es: 'control.steam en true = la caldera de vapor está encendida. En false = está apagada.',
                fr: 'control.steam à true = la chaudière vapeur est allumée. À false = elle est éteinte.',
            },
            {
                de: 'So probierst du es aus: Unter „Objekte" in der Zeile control.power ganz rechts auf das Stift-Symbol klicken, als Wert true eintragen und bestätigen. Die Maschine sollte binnen weniger Sekunden anspringen.',
                en: 'How to try it: under "Objects", in the row control.power, click the pencil icon on the far right, enter true as the value and confirm. The machine should start within a few seconds.',
                it: 'Come provarlo: in "Oggetti", nella riga control.power, fare clic sull\'icona della matita a destra, inserire true come valore e confermare. La macchina dovrebbe avviarsi in pochi secondi.',
                es: 'Cómo probarlo: en "Objetos", en la fila control.power, haga clic en el icono del lápiz a la derecha, introduzca true como valor y confirme. La máquina debería arrancar en pocos segundos.',
                fr: 'Pour l\'essayer : sous « Objets », dans la ligne control.power, cliquez sur l\'icône crayon à droite, saisissez true comme valeur et confirmez. La machine devrait démarrer en quelques secondes.',
            },
            {
                de: 'Etwa zweieinhalb Sekunden nach dem Schalten fragt der Adapter bei der Maschine nach, ob sie den Befehl wirklich angenommen hat. Springt der Wert danach zurück, hat die Maschine ihn abgelehnt — meist, weil sie am Hauptschalter aus ist.',
                en: 'About two and a half seconds after switching, the adapter asks the machine whether it really accepted the command. If the value jumps back, the machine refused it — usually because it is off at the main switch.',
                it: 'Circa due secondi e mezzo dopo il comando, l\'adapter chiede alla macchina se lo ha davvero accettato. Se il valore torna indietro, la macchina lo ha rifiutato, di solito perché è spenta all\'interruttore principale.',
                es: 'Unos dos segundos y medio después de conmutar, el adaptador pregunta a la máquina si realmente aceptó el comando. Si el valor vuelve atrás, la máquina lo rechazó, normalmente porque está apagada en el interruptor principal.',
                fr: 'Environ deux secondes et demie après la commande, l\'adaptateur demande à la machine si elle l\'a réellement acceptée. Si la valeur revient en arrière, la machine l\'a refusée, généralement parce qu\'elle est éteinte à l\'interrupteur principal.',
            },
        ],
    },
    {
        id: 'status',
        heading: {
            de: 'Den Zustand ablesen',
            en: 'Reading the state',
            it: 'Leggere lo stato',
            es: 'Leer el estado',
            fr: 'Lire l\'état',
        },
        paragraphs: [
            {
                de: 'Alle Werte im Ordner lamarzocco.0.status sind reine Anzeige. Du kannst sie nicht verändern, nur ablesen.',
                en: 'All values in the folder lamarzocco.0.status are display only. You cannot change them, only read them.',
                it: 'Tutti i valori nella cartella lamarzocco.0.status sono di sola visualizzazione. Non puoi modificarli, solo leggerli.',
                es: 'Todos los valores de la carpeta lamarzocco.0.status son solo de visualización. No puede modificarlos, solo leerlos.',
                fr: 'Toutes les valeurs du dossier lamarzocco.0.status sont en affichage seul. Vous ne pouvez pas les modifier, seulement les lire.',
            },
            {
                de: 'status.ready = true bedeutet: Die Maschine ist aufgeheizt und bereit für den Espresso.',
                en: 'status.ready = true means the machine is up to temperature and ready to brew.',
                it: 'status.ready = true significa che la macchina è in temperatura e pronta per l\'espresso.',
                es: 'status.ready = true significa que la máquina está caliente y lista para el espresso.',
                fr: 'status.ready = true signifie que la machine est à température et prête pour l\'espresso.',
            },
            {
                de: 'status.heating = true bedeutet: Sie heizt gerade auf. status.waterEmpty = true bedeutet: Der Wassertank ist leer.',
                en: 'status.heating = true means it is warming up. status.waterEmpty = true means the water tank is empty.',
                it: 'status.heating = true significa che si sta riscaldando. status.waterEmpty = true significa che il serbatoio è vuoto.',
                es: 'status.heating = true significa que se está calentando. status.waterEmpty = true significa que el depósito está vacío.',
                fr: 'status.heating = true signifie qu\'elle chauffe. status.waterEmpty = true signifie que le réservoir est vide.',
            },
            {
                de: 'status.machineStatus zeigt den Text, den die Maschine selbst meldet: PoweredOn wenn sie an ist, Brewing während eines Bezugs, StandBy im Ruhezustand.',
                en: 'status.machineStatus shows the text the machine reports itself: PoweredOn when it is on, Brewing during an extraction, StandBy when idle.',
                it: 'status.machineStatus mostra il testo che la macchina stessa riporta: PoweredOn quando è accesa, Brewing durante un\'erogazione, StandBy a riposo.',
                es: 'status.machineStatus muestra el texto que la propia máquina informa: PoweredOn cuando está encendida, Brewing durante una extracción, StandBy en reposo.',
                fr: 'status.machineStatus affiche le texte que la machine rapporte elle-même : PoweredOn lorsqu\'elle est allumée, Brewing pendant une extraction, StandBy au repos.',
            },
            {
                de: 'Der Adapter fragt den Zustand alle 30 Sekunden ab. Willst du nicht warten, setze commands.refresh auf true — der Wert springt danach von selbst auf false zurück, das ist ein Taster und kein Schalter.',
                en: 'The adapter polls the state every 30 seconds. If you do not want to wait, set commands.refresh to true — the value falls back to false on its own, it is a button and not a switch.',
                it: 'L\'adapter interroga lo stato ogni 30 secondi. Se non vuoi attendere, imposta commands.refresh su true: il valore torna da solo a false, è un pulsante e non un interruttore.',
                es: 'El adaptador consulta el estado cada 30 segundos. Si no quiere esperar, ponga commands.refresh en true: el valor vuelve solo a false, es un botón y no un interruptor.',
                fr: 'L\'adaptateur interroge l\'état toutes les 30 secondes. Si vous ne voulez pas attendre, mettez commands.refresh à true — la valeur revient seule à false, c\'est un bouton et non un interrupteur.',
            },
        ],
    },
    {
        id: 'statistics',
        heading: {
            de: 'Statistiken',
            en: 'Statistics',
            it: 'Statistiche',
            es: 'Estadísticas',
            fr: 'Statistiques',
        },
        paragraphs: [
            {
                de: 'Die Statistik ist ab Werk ausgeschaltet. Einschalten im Reiter „Statistiken". Danach zählt der Adapter, wie viele Kaffees und Spülungen die Maschine insgesamt gemacht hat, und zeigt die letzten Bezüge einzeln an.',
                en: 'Statistics are off by default. Switch them on in the "Statistics" tab. The adapter then reads how many coffees and flushes the machine has made in total, and lists the recent extractions one by one.',
                it: 'Le statistiche sono disattivate di fabbrica. Attivale nella scheda "Statistiche". L\'adapter legge quindi quanti caffè e risciacqui ha fatto la macchina in totale e mostra singolarmente le ultime erogazioni.',
                es: 'Las estadísticas están desactivadas de fábrica. Actívelas en la pestaña "Estadísticas". El adaptador lee entonces cuántos cafés y enjuagues ha hecho la máquina en total y muestra individualmente las últimas extracciones.',
                fr: 'Les statistiques sont désactivées d\'origine. Activez-les dans l\'onglet « Statistiques ». L\'adaptateur lit alors combien de cafés et de rinçages la machine a effectués au total et affiche individuellement les dernières extractions.',
            },
            {
                de: 'statistics.totalCoffee und statistics.totalFlush sind die Gesamtzähler. Sie entsprechen den Werten in der offiziellen App — ein guter Test, ob alles stimmt.',
                en: 'statistics.totalCoffee and statistics.totalFlush are the lifetime counters. They match the values in the official app, which is a good way to check everything works.',
                it: 'statistics.totalCoffee e statistics.totalFlush sono i contatori totali. Corrispondono ai valori dell\'app ufficiale: un buon modo per verificare che sia tutto corretto.',
                es: 'statistics.totalCoffee y statistics.totalFlush son los contadores totales. Coinciden con los valores de la app oficial, lo que es una buena forma de comprobar que todo funciona.',
                fr: 'statistics.totalCoffee et statistics.totalFlush sont les compteurs totaux. Ils correspondent aux valeurs de l\'application officielle, ce qui permet de vérifier que tout fonctionne.',
            },
            {
                de: 'Die letzten Bezüge stehen unter statistics.recent.espresso01, espresso02 und so weiter. espresso01 ist immer der neueste. Bei jedem steht unter extractionSeconds, wie lange der Bezug gedauert hat.',
                en: 'The recent extractions are under statistics.recent.espresso01, espresso02 and so on. espresso01 is always the newest. Each one shows under extractionSeconds how long the shot took.',
                it: 'Le ultime erogazioni sono sotto statistics.recent.espresso01, espresso02 e così via. espresso01 è sempre la più recente. Per ciascuna, extractionSeconds indica quanto è durata.',
                es: 'Las últimas extracciones están en statistics.recent.espresso01, espresso02 y así sucesivamente. espresso01 es siempre la más reciente. En cada una, extractionSeconds indica cuánto duró.',
                fr: 'Les dernières extractions se trouvent sous statistics.recent.espresso01, espresso02 et ainsi de suite. espresso01 est toujours la plus récente. Pour chacune, extractionSeconds indique la durée.',
            },
            {
                de: 'Jeder Zeitpunkt steht doppelt da: time als lange Zahl für Skripte und timeIso als lesbares Datum. Bei doseMode bedeutet Continuous, dass du den Bezug von Hand per Taste gestartet und gestoppt hast, statt eine gespeicherte Menge abzurufen.',
                en: 'Every time is given twice: time as a long number for scripts and timeIso as a readable date. Under doseMode, Continuous means you started and stopped the shot manually by button instead of calling up a stored dose.',
                it: 'Ogni istante è indicato due volte: time come numero lungo per gli script e timeIso come data leggibile. In doseMode, Continuous significa che hai avviato e fermato l\'erogazione a mano con il tasto invece di richiamare una dose memorizzata.',
                es: 'Cada instante aparece dos veces: time como número largo para scripts y timeIso como fecha legible. En doseMode, Continuous significa que inició y detuvo la extracción a mano con el botón en lugar de usar una dosis guardada.',
                fr: 'Chaque instant est indiqué deux fois : time sous forme de long nombre pour les scripts et timeIso sous forme de date lisible. Dans doseMode, Continuous signifie que vous avez démarré et arrêté l\'extraction à la main au bouton au lieu d\'appeler une dose enregistrée.',
            },
            {
                de: 'Das Intervall von 300 Sekunden solltest du so lassen. Häufigere Abfragen belasten den Hersteller-Server unnötig. Nach jedem Espresso lädt der Adapter ohnehin automatisch nach.',
                en: 'Leave the interval at 300 seconds. More frequent polling puts needless load on the manufacturer server. After every espresso the adapter reloads automatically anyway.',
                it: 'Lascia l\'intervallo a 300 secondi. Interrogazioni più frequenti caricano inutilmente il server del produttore. Dopo ogni espresso l\'adapter ricarica comunque in automatico.',
                es: 'Deje el intervalo en 300 segundos. Consultas más frecuentes cargan innecesariamente el servidor del fabricante. Tras cada espresso el adaptador recarga automáticamente de todos modos.',
                fr: 'Laissez l\'intervalle à 300 secondes. Des interrogations plus fréquentes chargent inutilement le serveur du fabricant. Après chaque espresso, l\'adaptateur recharge de toute façon automatiquement.',
            },
        ],
    },
    {
        id: 'macwhy',
        heading: {
            de: 'Mac-Kurzbefehl: wozu ist das gut?',
            en: 'Mac shortcut: what is it for?',
            it: 'Comando rapido Mac: a cosa serve?',
            es: 'Atajo de Mac: ¿para qué sirve?',
            fr: 'Raccourci Mac : à quoi ça sert ?',
        },
        paragraphs: [
            {
                de: 'Stell dir vor, du sitzt am Mac und willst die Maschine anwerfen, ohne erst ioBroker zu öffnen. Genau dafür ist dieser Teil gedacht.',
                en: 'Imagine sitting at your Mac and wanting to start the machine without opening ioBroker first. That is exactly what this part is for.',
                it: 'Immagina di essere al Mac e di voler avviare la macchina senza aprire prima ioBroker. Questa parte serve esattamente a questo.',
                es: 'Imagine que está en su Mac y quiere arrancar la máquina sin abrir primero ioBroker. Esta parte sirve exactamente para eso.',
                fr: 'Imaginez : vous êtes devant votre Mac et vous voulez démarrer la machine sans ouvrir ioBroker. C\'est exactement à cela que sert cette partie.',
            },
            {
                de: 'Der Adapter stellt dazu im Heimnetz eine Art Klingelknopf bereit: eine Internetadresse, die beim Aufruf die Maschine schaltet. Wird sie aufgerufen, geht die Maschine an — mehr passiert nicht.',
                en: 'For that the adapter provides a kind of doorbell on your home network: a web address that switches the machine when it is called. Call it and the machine turns on — nothing more happens.',
                it: 'Per questo l\'adapter mette a disposizione nella rete domestica una sorta di campanello: un indirizzo web che, se richiamato, comanda la macchina. Lo richiami e la macchina si accende, nient\'altro.',
                es: 'Para ello el adaptador ofrece en la red doméstica una especie de timbre: una dirección web que, al llamarla, conmuta la máquina. Al llamarla, la máquina se enciende; nada más.',
                fr: 'Pour cela, l\'adaptateur met à disposition sur le réseau domestique une sorte de sonnette : une adresse web qui commande la machine lorsqu\'elle est appelée. On l\'appelle, la machine s\'allume — rien de plus.',
            },
            {
                de: 'Die App „Kurzbefehle", die auf jedem Mac vorinstalliert ist, ruft diese Adresse auf. Den fertigen Kurzbefehl kannst du auf eine Taste legen, ins Dock stellen oder über die Spotlight-Suche starten.',
                en: 'The "Shortcuts" app, preinstalled on every Mac, calls that address. The finished shortcut can be bound to a key, placed in the Dock or started from Spotlight search.',
                it: 'L\'app "Comandi rapidi", preinstallata su ogni Mac, richiama quell\'indirizzo. Il comando finito può essere assegnato a un tasto, messo nel Dock o avviato dalla ricerca Spotlight.',
                es: 'La app "Atajos", preinstalada en todos los Mac, llama a esa dirección. El atajo terminado puede asignarse a una tecla, colocarse en el Dock o iniciarse desde la búsqueda de Spotlight.',
                fr: 'L\'application « Raccourcis », préinstallée sur chaque Mac, appelle cette adresse. Le raccourci terminé peut être associé à une touche, placé dans le Dock ou lancé depuis la recherche Spotlight.',
            },
        ],
    },
    {
        id: 'macprep',
        heading: {
            de: 'Teil 1: Vorbereitung in ioBroker',
            en: 'Part 1: preparation in ioBroker',
            it: 'Parte 1: preparazione in ioBroker',
            es: 'Parte 1: preparación en ioBroker',
            fr: 'Partie 1 : préparation dans ioBroker',
        },
        paragraphs: [
            {
                de: 'Schritt 1: Auf den Reiter „Mac-Kurzbefehl" wechseln und den Haken bei „Lokale HTTP-Steuerung aktivieren" setzen.',
                en: 'Step 1: switch to the "Mac shortcut" tab and tick "Enable local HTTP control".',
                it: 'Passo 1: passare alla scheda "Comando rapido per Mac" e spuntare "Attiva il controllo HTTP locale".',
                es: 'Paso 1: cambie a la pestaña "Atajo para Mac" y marque "Activar control HTTP local".',
                fr: 'Étape 1 : passez à l\'onglet « Raccourci pour Mac » et cochez « Activer le contrôle HTTP local ».',
            },
            {
                de: 'Schritt 2: Das Feld „Bind-Adresse" auf 0.0.0.0 stehen lassen. Nur so ist der Klingelknopf vom Mac aus erreichbar.',
                en: 'Step 2: leave the "Bind address" field at 0.0.0.0. Only then is the doorbell reachable from the Mac.',
                it: 'Passo 2: lasciare il campo "Indirizzo di bind" su 0.0.0.0. Solo così il campanello è raggiungibile dal Mac.',
                es: 'Paso 2: deje el campo "Dirección de enlace" en 0.0.0.0. Solo así el timbre es accesible desde el Mac.',
                fr: 'Étape 2 : laissez le champ « Adresse de liaison » sur 0.0.0.0. Ce n\'est qu\'ainsi que la sonnette est joignable depuis le Mac.',
            },
            {
                de: 'Schritt 3: Ins Feld „API-Token" ein langes Passwort eintragen, mindestens 24 Zeichen. Es verhindert, dass jemand anderes im Netz deine Maschine schaltet.',
                en: 'Step 3: enter a long password of at least 24 characters into the "API token" field. It stops anyone else on the network from switching your machine.',
                it: 'Passo 3: inserire nel campo "Token API" una password lunga, almeno 24 caratteri. Impedisce che altri nella rete comandino la tua macchina.',
                es: 'Paso 3: introduzca en el campo "Token de API" una contraseña larga, de al menos 24 caracteres. Impide que otra persona en la red controle su máquina.',
                fr: 'Étape 3 : saisissez dans le champ « Jeton d\'API » un long mot de passe d\'au moins 24 caractères. Il empêche quiconque d\'autre sur le réseau de commander votre machine.',
            },
            {
                de: 'Tipp: Ein gutes Token erzeugst du auf dem Mac selbst. Öffne die App „Terminal", tippe openssl rand -hex 24 ein und drücke die Eingabetaste. Die ausgegebene Zeichenkette kopierst du in das Feld.',
                en: 'Tip: generate a good token on the Mac itself. Open the "Terminal" app, type openssl rand -hex 24 and press Enter. Copy the string it prints into the field.',
                it: 'Suggerimento: genera un buon token sul Mac stesso. Apri l\'app "Terminale", digita openssl rand -hex 24 e premi Invio. Copia nel campo la stringa mostrata.',
                es: 'Consejo: genere un buen token en el propio Mac. Abra la app "Terminal", escriba openssl rand -hex 24 y pulse Intro. Copie en el campo la cadena que aparece.',
                fr: 'Astuce : générez un bon jeton sur le Mac lui-même. Ouvrez l\'application « Terminal », tapez openssl rand -hex 24 puis appuyez sur Entrée. Copiez la chaîne affichée dans le champ.',
            },
            {
                de: 'Wichtig: Notiere dir dieses Token. ioBroker speichert es verschlüsselt, du kannst es später nicht mehr auslesen. Hast du es vergessen, trage einfach ein neues ein.',
                en: 'Important: write that token down. ioBroker stores it encrypted and you cannot read it back later. If you forget it, simply enter a new one.',
                it: 'Importante: annota questo token. ioBroker lo memorizza cifrato e non potrai rileggerlo in seguito. Se lo dimentichi, inseriscine semplicemente uno nuovo.',
                es: 'Importante: anote ese token. ioBroker lo guarda cifrado y no podrá volver a leerlo. Si lo olvida, simplemente introduzca uno nuevo.',
                fr: 'Important : notez ce jeton. ioBroker le stocke chiffré et vous ne pourrez plus le relire ensuite. Si vous l\'oubliez, saisissez-en simplement un nouveau.',
            },
            {
                de: 'Schritt 4: Speichern und schließen, dann etwa eine halbe Minute warten.',
                en: 'Step 4: save and close, then wait about half a minute.',
                it: 'Passo 4: salvare e chiudere, poi attendere circa mezzo minuto.',
                es: 'Paso 4: guarde y cierre, luego espere aproximadamente medio minuto.',
                fr: 'Étape 4 : enregistrez et fermez, puis patientez environ une demi-minute.',
            },
            {
                de: `Schritt 5: Links auf „Objekte" gehen und den Wert lamarzocco.0.info.httpApiUrl ansehen. Dort steht deine persönliche Adresse, zum Beispiel http://${IP}:32123/api — diese brauchst du gleich. Notiere sie dir.`,
                en: `Step 5: go to "Objects" on the left and look at the value lamarzocco.0.info.httpApiUrl. It holds your personal address, for example http://${IP}:32123/api — you need it in a moment. Note it down.`,
                it: `Passo 5: a sinistra aprire "Oggetti" e guardare il valore lamarzocco.0.info.httpApiUrl. Contiene il tuo indirizzo personale, ad esempio http://${IP}:32123/api: ti servirà tra poco. Annotalo.`,
                es: `Paso 5: vaya a "Objetos" a la izquierda y mire el valor lamarzocco.0.info.httpApiUrl. Contiene su dirección personal, por ejemplo http://${IP}:32123/api: la necesitará enseguida. Anótela.`,
                fr: `Étape 5 : allez dans « Objets » à gauche et regardez la valeur lamarzocco.0.info.httpApiUrl. Elle contient votre adresse personnelle, par exemple http://${IP}:32123/api — vous en aurez besoin dans un instant. Notez-la.`,
            },
        ],
    },
    {
        id: 'macexample',
        heading: {
            de: 'Teil 2: Beispiel „Micra an" komplett',
            en: 'Part 2: complete example "Micra on"',
            it: 'Parte 2: esempio completo "Micra accesa"',
            es: 'Parte 2: ejemplo completo "Micra encendida"',
            fr: 'Partie 2 : exemple complet « Micra allumée »',
        },
        paragraphs: [
            {
                de: `Angenommen, unter info.httpApiUrl steht http://${IP}:32123/api und dein Token lautet ${TOKEN}. Dann geht es genau so weiter:`,
                en: `Assume info.httpApiUrl shows http://${IP}:32123/api and your token is ${TOKEN}. Then continue exactly like this:`,
                it: `Supponiamo che in info.httpApiUrl ci sia http://${IP}:32123/api e che il tuo token sia ${TOKEN}. Allora si procede esattamente così:`,
                es: `Supongamos que en info.httpApiUrl aparece http://${IP}:32123/api y que su token es ${TOKEN}. Entonces continúe exactamente así:`,
                fr: `Supposons que info.httpApiUrl affiche http://${IP}:32123/api et que votre jeton soit ${TOKEN}. Poursuivez alors exactement ainsi :`,
            },
            {
                de: 'Schritt 1: Auf dem Mac die App „Kurzbefehle" öffnen. Du findest sie über die Spotlight-Suche mit Befehlstaste und Leertaste, dann Kurzbefehle eintippen.',
                en: 'Step 1: open the "Shortcuts" app on the Mac. Find it via Spotlight search with Command and Space, then type Shortcuts.',
                it: 'Passo 1: sul Mac aprire l\'app "Comandi rapidi". La trovi con la ricerca Spotlight premendo Comando e Spazio e digitando Comandi rapidi.',
                es: 'Paso 1: en el Mac abra la app "Atajos". La encuentra con la búsqueda de Spotlight pulsando Comando y Espacio y escribiendo Atajos.',
                fr: 'Étape 1 : sur le Mac, ouvrez l\'application « Raccourcis ». Trouvez-la via Spotlight avec Commande et Espace, puis tapez Raccourcis.',
            },
            {
                de: 'Schritt 2: Oben links auf das Plus-Symbol klicken. Ein leeres Fenster öffnet sich.',
                en: 'Step 2: click the plus symbol at the top left. An empty window opens.',
                it: 'Passo 2: in alto a sinistra fare clic sul simbolo più. Si apre una finestra vuota.',
                es: 'Paso 2: haga clic en el símbolo más arriba a la izquierda. Se abre una ventana vacía.',
                fr: 'Étape 2 : cliquez sur le symbole plus en haut à gauche. Une fenêtre vide s\'ouvre.',
            },
            {
                de: 'Schritt 3: Ganz oben im Fenster den Namen eintragen, zum Beispiel Micra an.',
                en: 'Step 3: enter the name at the very top of the window, for example Micra on.',
                it: 'Passo 3: in cima alla finestra inserire il nome, ad esempio Micra accesa.',
                es: 'Paso 3: en la parte superior de la ventana escriba el nombre, por ejemplo Micra encendida.',
                fr: 'Étape 3 : tout en haut de la fenêtre, saisissez le nom, par exemple Micra allumée.',
            },
            {
                de: 'Schritt 4: Rechts im Suchfeld URL eingeben. In der Trefferliste erscheint „Inhalte von URL abrufen". Diesen Eintrag mit der Maus in die leere Fläche in der Mitte ziehen.',
                en: 'Step 4: type URL into the search field on the right. The result list shows "Get Contents of URL". Drag that entry into the empty area in the middle.',
                it: 'Passo 4: nel campo di ricerca a destra digitare URL. Nell\'elenco appare "Ottieni contenuto dall\'URL". Trascina quella voce nell\'area vuota al centro.',
                es: 'Paso 4: escriba URL en el campo de búsqueda de la derecha. En la lista aparece "Obtener contenido de URL". Arrastre esa entrada al área vacía del centro.',
                fr: 'Étape 4 : tapez URL dans le champ de recherche à droite. La liste affiche « Obtenir le contenu de l\'URL ». Faites glisser cette entrée dans la zone vide au centre.',
            },
            {
                de: `Schritt 5: In der Aktion steht nun ein blaues Feld mit dem Wort URL. Klicke hinein und trage genau das ein: http://${IP}:32123/api/power/on`,
                en: `Step 5: the action now shows a blue field with the word URL. Click into it and enter exactly this: http://${IP}:32123/api/power/on`,
                it: `Passo 5: nell'azione compare un campo blu con la parola URL. Fai clic dentro e inserisci esattamente questo: http://${IP}:32123/api/power/on`,
                es: `Paso 5: en la acción aparece un campo azul con la palabra URL. Haga clic dentro e introduzca exactamente esto: http://${IP}:32123/api/power/on`,
                fr: `Étape 5 : l'action affiche maintenant un champ bleu avec le mot URL. Cliquez dedans et saisissez exactement ceci : http://${IP}:32123/api/power/on`,
            },
            {
                de: 'Schritt 6: Rechts in der Aktion auf den kleinen Pfeil klicken. Die Aktion klappt auf und zeigt die Zeilen „Methode" und „Header".',
                en: 'Step 6: click the small arrow on the right of the action. It expands and shows the rows "Method" and "Headers".',
                it: 'Passo 6: fare clic sulla piccola freccia a destra nell\'azione. Si espande e mostra le righe "Metodo" e "Intestazioni".',
                es: 'Paso 6: haga clic en la pequeña flecha a la derecha de la acción. Se despliega y muestra las filas "Método" y "Cabeceras".',
                fr: 'Étape 6 : cliquez sur la petite flèche à droite de l\'action. Elle se déploie et affiche les lignes « Méthode » et « En-têtes ».',
            },
            {
                de: 'Schritt 7: Bei „Methode" den Eintrag GET auswählen.',
                en: 'Step 7: choose GET under "Method".',
                it: 'Passo 7: in "Metodo" selezionare GET.',
                es: 'Paso 7: en "Método" seleccione GET.',
                fr: 'Étape 7 : sous « Méthode », sélectionnez GET.',
            },
            {
                de: 'Schritt 8: Unter „Header" auf das Plus-Symbol klicken. Es erscheint eine Zeile mit zwei Feldern: links der Schlüssel, rechts der Wert.',
                en: 'Step 8: click the plus symbol under "Headers". A row with two fields appears: the key on the left, the value on the right.',
                it: 'Passo 8: sotto "Intestazioni" fare clic sul simbolo più. Compare una riga con due campi: a sinistra la chiave, a destra il valore.',
                es: 'Paso 8: bajo "Cabeceras" haga clic en el símbolo más. Aparece una fila con dos campos: a la izquierda la clave, a la derecha el valor.',
                fr: 'Étape 8 : sous « En-têtes », cliquez sur le symbole plus. Une ligne apparaît avec deux champs : la clé à gauche, la valeur à droite.',
            },
            {
                de: 'Schritt 9: Ins linke Feld genau dieses Wort schreiben: Authorization',
                en: 'Step 9: write exactly this word into the left field: Authorization',
                it: 'Passo 9: nel campo di sinistra scrivere esattamente questa parola: Authorization',
                es: 'Paso 9: escriba exactamente esta palabra en el campo izquierdo: Authorization',
                fr: 'Étape 9 : écrivez exactement ce mot dans le champ de gauche : Authorization',
            },
            {
                de: `Schritt 10: Ins rechte Feld genau das schreiben: Bearer ${TOKEN}`,
                en: `Step 10: write exactly this into the right field: Bearer ${TOKEN}`,
                it: `Passo 10: nel campo di destra scrivere esattamente: Bearer ${TOKEN}`,
                es: `Paso 10: escriba exactamente esto en el campo derecho: Bearer ${TOKEN}`,
                fr: `Étape 10 : écrivez exactement ceci dans le champ de droite : Bearer ${TOKEN}`,
            },
            {
                de: 'Achtung, zwei häufige Fehler: Zwischen dem Wort Bearer und dem Token steht genau ein Leerzeichen. Und Authorization wird mit t in der Mitte geschrieben — bei einem Tippfehler passiert gar nichts.',
                en: 'Careful, two common mistakes: there is exactly one space between the word Bearer and the token. And Authorization is spelled with a t in the middle — with a typo nothing happens at all.',
                it: 'Attenzione, due errori frequenti: tra la parola Bearer e il token c\'è esattamente uno spazio. E Authorization si scrive con la t al centro: con un errore di battitura non succede nulla.',
                es: 'Atención, dos errores frecuentes: entre la palabra Bearer y el token hay exactamente un espacio. Y Authorization se escribe con t en el medio: con una errata no ocurre nada.',
                fr: 'Attention, deux erreurs fréquentes : il y a exactement une espace entre le mot Bearer et le jeton. Et Authorization s\'écrit avec un t au milieu — avec une faute de frappe, rien ne se passe.',
            },
            {
                de: 'Schritt 11: Oben rechts auf den Wiedergabe-Pfeil klicken. Erscheint unten die Antwort {"ok":true,"power":true}, stimmt alles — und die Maschine läuft an.',
                en: 'Step 11: click the play arrow at the top right. If the answer {"ok":true,"power":true} appears below, everything is right — and the machine starts.',
                it: 'Passo 11: in alto a destra fare clic sulla freccia di riproduzione. Se sotto compare la risposta {"ok":true,"power":true}, è tutto corretto e la macchina si avvia.',
                es: 'Paso 11: haga clic en la flecha de reproducción arriba a la derecha. Si abajo aparece la respuesta {"ok":true,"power":true}, todo es correcto y la máquina arranca.',
                fr: 'Étape 11 : cliquez sur la flèche de lecture en haut à droite. Si la réponse {"ok":true,"power":true} apparaît en dessous, tout est correct — et la machine démarre.',
            },
            {
                de: 'Schritt 12: Das Fenster schließen. Der Kurzbefehl ist automatisch gespeichert und erscheint in der Übersicht.',
                en: 'Step 12: close the window. The shortcut is saved automatically and appears in the overview.',
                it: 'Passo 12: chiudere la finestra. Il comando è salvato automaticamente e compare nella panoramica.',
                es: 'Paso 12: cierre la ventana. El atajo se guarda automáticamente y aparece en la vista general.',
                fr: 'Étape 12 : fermez la fenêtre. Le raccourci est enregistré automatiquement et apparaît dans la vue d\'ensemble.',
            },
            {
                de: 'Für „Micra aus": In der Übersicht den fertigen Kurzbefehl mit rechts anklicken, „Duplizieren" wählen, den Namen ändern und in der Adresse nur power/on durch power/off ersetzen. Alles andere bleibt gleich.',
                en: 'For "Micra off": right-click the finished shortcut in the overview, choose "Duplicate", change the name and in the address replace only power/on with power/off. Everything else stays the same.',
                it: 'Per "Micra spenta": nella panoramica fare clic destro sul comando, scegliere "Duplica", cambiare il nome e nell\'indirizzo sostituire solo power/on con power/off. Tutto il resto resta uguale.',
                es: 'Para "Micra apagada": en la vista general haga clic derecho en el atajo, elija "Duplicar", cambie el nombre y en la dirección sustituya solo power/on por power/off. Todo lo demás queda igual.',
                fr: 'Pour « Micra éteinte » : dans la vue d\'ensemble, faites un clic droit sur le raccourci, choisissez « Dupliquer », changez le nom et dans l\'adresse remplacez uniquement power/on par power/off. Tout le reste demeure identique.',
            },
            {
                de: 'Zum Schluss: Rechts auf das i-Symbol klicken. Dort kannst du unter „In Spotlight anzeigen" den Kurzbefehl über die Suche startbar machen oder unter „Ausführen mit" eine Tastenkombination festlegen.',
                en: 'Finally: click the i symbol on the right. There you can make the shortcut launchable from search under "Show in Spotlight", or assign a key combination under "Run with".',
                it: 'Infine: fare clic sul simbolo i a destra. Lì puoi rendere il comando avviabile dalla ricerca con "Mostra in Spotlight" oppure assegnare una combinazione di tasti in "Esegui con".',
                es: 'Por último: haga clic en el símbolo i de la derecha. Allí puede hacer que el atajo se inicie desde la búsqueda con "Mostrar en Spotlight" o asignar una combinación de teclas en "Ejecutar con".',
                fr: 'Enfin : cliquez sur le symbole i à droite. Vous pouvez y rendre le raccourci lançable depuis la recherche via « Afficher dans Spotlight » ou définir une combinaison de touches sous « Exécuter avec ».',
            },
        ],
    },
    {
        id: 'endpoints',
        heading: {
            de: 'Teil 3: Alle Adressen im Überblick',
            en: 'Part 3: all addresses at a glance',
            it: 'Parte 3: tutti gli indirizzi in sintesi',
            es: 'Parte 3: todas las direcciones de un vistazo',
            fr: 'Partie 3 : toutes les adresses en un coup d\'œil',
        },
        paragraphs: [
            {
                de: 'Alle folgenden Adressen hängst du hinten an deine Basisadresse an. Die Basisadresse steht in info.httpApiUrl.',
                en: 'Append each of the following to your base address. The base address is in info.httpApiUrl.',
                it: 'Ognuno dei seguenti va aggiunto in coda al tuo indirizzo base. L\'indirizzo base è in info.httpApiUrl.',
                es: 'Cada una de las siguientes se añade al final de su dirección base. La dirección base está en info.httpApiUrl.',
                fr: 'Chacune des adresses suivantes s\'ajoute à la fin de votre adresse de base. L\'adresse de base figure dans info.httpApiUrl.',
            },
            {
                de: '/api/power/on schaltet die Maschine ein. Antwort: {"ok":true,"power":true}',
                en: '/api/power/on switches the machine on. Response: {"ok":true,"power":true}',
                it: '/api/power/on accende la macchina. Risposta: {"ok":true,"power":true}',
                es: '/api/power/on enciende la máquina. Respuesta: {"ok":true,"power":true}',
                fr: '/api/power/on allume la machine. Réponse : {"ok":true,"power":true}',
            },
            {
                de: '/api/power/off schickt die Maschine in den Standby. Antwort: {"ok":true,"power":false}',
                en: '/api/power/off sends the machine to standby. Response: {"ok":true,"power":false}',
                it: '/api/power/off mette la macchina in standby. Risposta: {"ok":true,"power":false}',
                es: '/api/power/off envía la máquina a standby. Respuesta: {"ok":true,"power":false}',
                fr: '/api/power/off met la machine en veille. Réponse : {"ok":true,"power":false}',
            },
            {
                de: '/api/steam/on schaltet den Dampfboiler ein, /api/steam/off schaltet ihn wieder aus.',
                en: '/api/steam/on switches the steam boiler on, /api/steam/off switches it off again.',
                it: '/api/steam/on accende la caldaia vapore, /api/steam/off la spegne.',
                es: '/api/steam/on enciende la caldera de vapor, /api/steam/off la apaga.',
                fr: '/api/steam/on allume la chaudière vapeur, /api/steam/off l\'éteint.',
            },
            {
                de: '/api/status schaltet nichts, sondern meldet nur den Zustand: {"ok":true,"power":true,"ready":false,"heating":true,"steam":true}. Damit kannst du dir im Kurzbefehl anzeigen lassen, ob die Maschine schon bereit ist.',
                en: '/api/status switches nothing and only reports the state: {"ok":true,"power":true,"ready":false,"heating":true,"steam":true}. A shortcut can use it to show you whether the machine is ready yet.',
                it: '/api/status non comanda nulla, riporta solo lo stato: {"ok":true,"power":true,"ready":false,"heating":true,"steam":true}. Un comando può usarlo per mostrarti se la macchina è già pronta.',
                es: '/api/status no conmuta nada, solo informa del estado: {"ok":true,"power":true,"ready":false,"heating":true,"steam":true}. Un atajo puede usarlo para mostrarle si la máquina ya está lista.',
                fr: '/api/status ne commande rien et signale seulement l\'état : {"ok":true,"power":true,"ready":false,"heating":true,"steam":true}. Un raccourci peut s\'en servir pour vous indiquer si la machine est prête.',
            },
        ],
    },
    {
        id: 'trouble',
        heading: {
            de: 'Wenn es nicht klappt',
            en: 'If it does not work',
            it: 'Se non funziona',
            es: 'Si no funciona',
            fr: 'Si cela ne fonctionne pas',
        },
        paragraphs: [
            {
                de: 'Antwort {"ok":false,"error":"unauthorized"}: Das Token stimmt nicht. Prüfe die Schreibweise von Authorization, das Leerzeichen hinter Bearer und ob das Token genau dem entspricht, das du in ioBroker eingetragen hast.',
                en: 'Answer {"ok":false,"error":"unauthorized"}: the token does not match. Check the spelling of Authorization, the space after Bearer, and whether the token is exactly the one you entered in ioBroker.',
                it: 'Risposta {"ok":false,"error":"unauthorized"}: il token non corrisponde. Verifica la grafia di Authorization, lo spazio dopo Bearer e che il token sia esattamente quello inserito in ioBroker.',
                es: 'Respuesta {"ok":false,"error":"unauthorized"}: el token no coincide. Compruebe la ortografía de Authorization, el espacio tras Bearer y que el token sea exactamente el que introdujo en ioBroker.',
                fr: 'Réponse {"ok":false,"error":"unauthorized"} : le jeton ne correspond pas. Vérifiez l\'orthographe d\'Authorization, l\'espace après Bearer et que le jeton est exactement celui saisi dans ioBroker.',
            },
            {
                de: 'Antwort {"ok":false,"error":"adapter_not_ready"}: Der Adapter ist noch nicht mit der Cloud verbunden. Prüfe in der Instanzliste, ob der Punkt neben lamarzocco.0 grün ist.',
                en: 'Answer {"ok":false,"error":"adapter_not_ready"}: the adapter is not connected to the cloud yet. Check in the instance list whether the dot next to lamarzocco.0 is green.',
                it: 'Risposta {"ok":false,"error":"adapter_not_ready"}: l\'adapter non è ancora connesso al cloud. Verifica nell\'elenco istanze se il punto accanto a lamarzocco.0 è verde.',
                es: 'Respuesta {"ok":false,"error":"adapter_not_ready"}: el adaptador aún no está conectado a la nube. Compruebe en la lista de instancias si el punto junto a lamarzocco.0 está verde.',
                fr: 'Réponse {"ok":false,"error":"adapter_not_ready"} : l\'adaptateur n\'est pas encore connecté au cloud. Vérifiez dans la liste des instances si le point à côté de lamarzocco.0 est vert.',
            },
            {
                de: 'Gar keine Antwort oder ein Verbindungsfehler: Prüfe, ob die Adresse stimmt und ob der Mac im selben Heimnetz hängt wie der ioBroker-Rechner. Über Mobilfunk oder aus dem Büro funktioniert es nicht.',
                en: 'No answer at all or a connection error: check that the address is right and that the Mac is on the same home network as the ioBroker machine. It does not work over mobile data or from the office.',
                it: 'Nessuna risposta o errore di connessione: verifica che l\'indirizzo sia corretto e che il Mac sia nella stessa rete domestica del computer ioBroker. Da rete mobile o dall\'ufficio non funziona.',
                es: 'Ninguna respuesta o un error de conexión: compruebe que la dirección es correcta y que el Mac está en la misma red doméstica que el equipo ioBroker. Por datos móviles o desde la oficina no funciona.',
                fr: 'Aucune réponse ou une erreur de connexion : vérifiez que l\'adresse est correcte et que le Mac est sur le même réseau domestique que la machine ioBroker. Cela ne fonctionne pas en données mobiles ni depuis le bureau.',
            },
            {
                de: 'Funktionierte es und geht plötzlich nicht mehr? Dann hat der ioBroker-Rechner womöglich eine neue Adresse bekommen. Vergib ihm im Router eine feste Adresse, dann bleibt der Kurzbefehl dauerhaft gültig.',
                en: 'Worked before and suddenly stopped? The ioBroker machine may have been given a new address. Assign it a fixed address in your router and the shortcut stays valid permanently.',
                it: 'Funzionava e all\'improvviso no? Forse il computer ioBroker ha ricevuto un nuovo indirizzo. Assegnagli un indirizzo fisso nel router e il comando resterà valido.',
                es: '¿Funcionaba y de repente no? Puede que el equipo ioBroker haya recibido una dirección nueva. Asígnele una dirección fija en el router y el atajo seguirá siendo válido.',
                fr: 'Cela fonctionnait et soudain plus ? La machine ioBroker a peut-être reçu une nouvelle adresse. Attribuez-lui une adresse fixe dans votre routeur et le raccourci restera valable.',
            },
        ],
    },
    {
        id: 'security',
        heading: {
            de: 'Sicherheit',
            en: 'Security',
            it: 'Sicurezza',
            es: 'Seguridad',
            fr: 'Sécurité',
        },
        paragraphs: [
            {
                de: 'Die lokale HTTP-Steuerung läuft ohne Verschlüsselung und gehört ausschließlich ins eigene Heimnetz. Gib den Port niemals im Router nach außen frei. Wer das Token kennt, kann deine Maschine schalten.',
                en: 'The local HTTP control runs without encryption and belongs on your own home network only. Never forward the port through your router. Anyone who knows the token can switch your machine.',
                it: 'Il controllo HTTP locale funziona senza cifratura e va usato solo nella propria rete domestica. Non aprire mai la porta sul router verso l\'esterno. Chi conosce il token può comandare la tua macchina.',
                es: 'El control HTTP local funciona sin cifrado y solo debe usarse en su propia red doméstica. Nunca abra el puerto hacia el exterior en el router. Quien conozca el token puede controlar su máquina.',
                fr: 'La commande HTTP locale fonctionne sans chiffrement et n\'a sa place que sur votre propre réseau domestique. N\'ouvrez jamais le port sur votre routeur. Quiconque connaît le jeton peut commander votre machine.',
            },
            {
                de: 'Dieser Adapter ist ein inoffizielles Projekt ohne Verbindung zu La Marzocco und nutzt eine nicht öffentlich dokumentierte Schnittstelle. Änderungen daran können ihn jederzeit beeinträchtigen. Der Betrieb der Maschine liegt allein in deiner Verantwortung.',
                en: 'This adapter is an unofficial project without any connection to La Marzocco and uses an interface that is not publicly documented. Changes to it can affect the adapter at any time. Operating the machine is solely your responsibility.',
                it: 'Questo adapter è un progetto non ufficiale senza legami con La Marzocco e usa un\'interfaccia non documentata pubblicamente. Sue modifiche possono comprometterlo in qualsiasi momento. Il funzionamento della macchina è di tua esclusiva responsabilità.',
                es: 'Este adaptador es un proyecto no oficial sin relación con La Marzocco y usa una interfaz no documentada públicamente. Sus cambios pueden afectarlo en cualquier momento. El funcionamiento de la máquina es responsabilidad exclusiva suya.',
                fr: 'Cet adaptateur est un projet non officiel sans lien avec La Marzocco et utilise une interface non documentée publiquement. Ses modifications peuvent l\'affecter à tout moment. L\'utilisation de la machine relève de votre seule responsabilité.',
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

module.exports = { LANGUAGES, SECTIONS, buildHelpPanel };

if (require.main === module) {
    const target = path.join(__dirname, '..', 'admin', 'jsonConfig.json');
    const config = JSON.parse(fs.readFileSync(target, 'utf8'));
    config.items.help = buildHelpPanel();
    fs.writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    const count = Object.keys(config.items.help.items).length;
    console.log(`written ${target} with ${count} guide items in ${LANGUAGES.length} languages`);
}
