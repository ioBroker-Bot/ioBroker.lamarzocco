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
const REPOSITORY_LANGUAGES = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
const FULL_WIDTH = { xs: 12, sm: 12, md: 12, lg: 12, xl: 12 };

function completeInlineTranslations(translations) {
    return Object.fromEntries(
        REPOSITORY_LANGUAGES.map(language => [language, translations[language] || translations.en]),
    );
}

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
                it: "Collega ioBroker alla tua macchina La Marzocco tramite internet, con la stessa connessione usata dall'app ufficiale. Puoi accendere e spegnere la macchina e vederne lo stato.",
                es: 'Conecta ioBroker con su máquina La Marzocco a través de internet, con la misma conexión que usa la app oficial. Puede encender y apagar la máquina y ver su estado.',
                fr: "Il relie ioBroker à votre machine La Marzocco via internet, avec la même connexion que l'application officielle. Vous pouvez allumer et éteindre la machine et voir son état.",
            },
            {
                de: 'Wichtig: Die Maschine muss am mechanischen Hauptschalter eingeschaltet bleiben. Ist sie dort ausgeschaltet, ist sie auch über das Internet nicht erreichbar.',
                en: 'Important: the machine has to stay switched on at its mechanical main switch. If it is off there, it cannot be reached over the internet either.',
                it: "Importante: la macchina deve restare accesa tramite l'interruttore principale meccanico. Se è spenta lì, non è raggiungibile nemmeno via internet.",
                es: 'Importante: la máquina debe permanecer encendida en su interruptor principal mecánico. Si está apagada allí, tampoco es accesible por internet.',
                fr: "Important : la machine doit rester allumée via son interrupteur principal mécanique. Si elle est éteinte, elle n'est pas non plus joignable par internet.",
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
                fr: "Étape 1 : en haut, ouvrez l'onglet « Clause de non-responsabilité », lisez le texte et cochez la case. Sans cette case, rien ne peut être enregistré.",
            },
            {
                de: 'Schritt 2: Auf den Reiter „La Marzocco Cloud" wechseln. Dort E-Mail-Adresse und Passwort eintragen — genau die Zugangsdaten, mit denen du dich auch in der offiziellen La-Marzocco-App anmeldest.',
                en: 'Step 2: switch to the "La Marzocco Cloud" tab. Enter the e-mail address and password — exactly the credentials you use to sign in to the official La Marzocco app.',
                it: 'Passo 2: passare alla scheda "La Marzocco Cloud". Inserire indirizzo e-mail e password: esattamente le credenziali con cui accedi all\'app ufficiale La Marzocco.',
                es: 'Paso 2: cambie a la pestaña "La Marzocco Cloud". Introduzca el correo electrónico y la contraseña: exactamente las credenciales con las que entra en la app oficial de La Marzocco.',
                fr: "Étape 2 : passez à l'onglet « La Marzocco Cloud ». Saisissez l'adresse e-mail et le mot de passe — exactement les identifiants avec lesquels vous vous connectez à l'application officielle La Marzocco.",
            },
            {
                de: 'Schritt 3: Das Feld „Seriennummer" leer lassen, solange du nur eine Maschine besitzt. Der Adapter findet sie dann von selbst.',
                en: 'Step 3: leave the "Serial number" field empty as long as you own a single machine. The adapter finds it by itself.',
                it: 'Passo 3: lasciare vuoto il campo "Numero di serie" finché possiedi una sola macchina. L\'adapter la trova da solo.',
                es: 'Paso 3: deje vacío el campo "Número de serie" mientras tenga una sola máquina. El adaptador la encuentra por sí mismo.',
                fr: "Étape 3 : laissez le champ « Numéro de série » vide tant que vous ne possédez qu'une machine. L'adaptateur la trouve tout seul.",
            },
            {
                de: 'Schritt 4: Unten rechts auf „Speichern und schließen" klicken. Die Instanz startet daraufhin neu.',
                en: 'Step 4: click "Save and close" at the bottom right. The instance then restarts.',
                it: 'Passo 4: in basso a destra fare clic su "Salva e chiudi". L\'istanza si riavvia.',
                es: 'Paso 4: abajo a la derecha, haga clic en "Guardar y cerrar". La instancia se reinicia.',
                fr: "Étape 4 : en bas à droite, cliquez sur « Enregistrer et fermer ». L'instance redémarre alors.",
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
                de: 'So probierst du es aus: Unter „Objekte" in der Zeile control.power auf den Wert in der Spalte „Wert" klicken — nicht auf das Stift-Symbol rechts, das öffnet nur die Objektbeschreibung. Es erscheint das Fenster „Wert schreiben".',
                en: 'How to try it: under "Objects", in the row control.power, click the value in the "Value" column — not the pencil icon on the right, which only opens the object description. The "Write value" dialog appears.',
                it: 'Come provarlo: in "Oggetti", nella riga control.power, fare clic sul valore nella colonna "Valore", non sull\'icona della matita a destra, che apre solo la descrizione dell\'oggetto. Compare la finestra "Scrivi valore".',
                es: 'Cómo probarlo: en "Objetos", en la fila control.power, haga clic en el valor de la columna "Valor", no en el icono del lápiz de la derecha, que solo abre la descripción del objeto. Aparece la ventana "Escribir valor".',
                fr: "Pour l'essayer : sous « Objets », dans la ligne control.power, cliquez sur la valeur dans la colonne « Valeur » — pas sur l'icône crayon à droite, qui n'ouvre que la description de l'objet. La fenêtre « Écrire la valeur » apparaît.",
            },
            {
                de: 'Dort den Schalter auf TRUE stellen und — ganz wichtig — den Haken bei „Bestätigt" ENTFERNEN. Dann auf „Wert setzen". Die Maschine sollte binnen weniger Sekunden anspringen.',
                en: 'Set the switch to TRUE there and — this is essential — REMOVE the tick at "Acknowledged". Then click "Set value". The machine should start within a few seconds.',
                it: 'Lì impostare l\'interruttore su TRUE e — molto importante — TOGLIERE la spunta da "Confermato". Poi fare clic su "Imposta valore". La macchina dovrebbe avviarsi in pochi secondi.',
                es: 'Allí ponga el interruptor en TRUE y —muy importante— QUITE la marca de "Confirmado". Luego haga clic en "Establecer valor". La máquina debería arrancar en pocos segundos.',
                fr: "Réglez-y l'interrupteur sur TRUE et — c'est essentiel — RETIREZ la coche « Confirmé ». Cliquez ensuite sur « Définir la valeur ». La machine devrait démarrer en quelques secondes.",
            },
            {
                de: 'Warum das Häkchen so wichtig ist: Ohne Haken bedeutet der Wert „das ist ein Befehl an den Adapter". Mit Haken bedeutet er „das ist eine Rückmeldung, so ist der Zustand bereits". Der Adapter reagiert absichtlich nur auf Befehle, sonst würde er auf seine eigenen Rückmeldungen antworten und sich im Kreis drehen. Setzt du einen Schalter mit Haken, passiert deshalb schlicht gar nichts — ohne Fehlermeldung.',
                en: 'Why that tick matters: without it the value means "this is a command for the adapter". With it, the value means "this is a confirmation, the state is already like this". The adapter deliberately reacts to commands only, otherwise it would answer its own confirmations and go in circles. Setting a switch with the tick therefore does nothing at all — without any error message.',
                it: 'Perché quella spunta è importante: senza spunta il valore significa "questo è un comando per l\'adapter". Con la spunta significa "questa è una conferma, lo stato è già così". L\'adapter reagisce di proposito solo ai comandi, altrimenti risponderebbe alle proprie conferme girando in tondo. Impostando un interruttore con la spunta non succede quindi nulla, senza alcun messaggio di errore.',
                es: 'Por qué esa marca importa: sin ella el valor significa "esto es una orden para el adaptador". Con ella significa "esto es una confirmación, el estado ya es así". El adaptador reacciona a propósito solo a las órdenes; de lo contrario respondería a sus propias confirmaciones y giraría en círculos. Por eso, poner un interruptor con la marca no hace absolutamente nada, sin mensaje de error.',
                fr: "Pourquoi cette coche compte : sans elle, la valeur signifie « ceci est une commande pour l'adaptateur ». Avec elle, elle signifie « ceci est une confirmation, l'état est déjà ainsi ». L'adaptateur ne réagit volontairement qu'aux commandes, sinon il répondrait à ses propres confirmations et tournerait en rond. Régler un interrupteur avec la coche ne fait donc absolument rien, sans message d'erreur.",
            },
            {
                de: 'Das gilt für jeden Schalter und jeden Taster dieses Adapters: control.power, control.steam, commands.refresh, commands.modeEspresso, commands.testNotification und so weiter. Immer ohne den Haken „Bestätigt".',
                en: 'This applies to every switch and button of this adapter: control.power, control.steam, commands.refresh, commands.modeEspresso, commands.testNotification and so on. Always without the "Acknowledged" tick.',
                it: 'Vale per ogni interruttore e pulsante di questo adapter: control.power, control.steam, commands.refresh, commands.modeEspresso, commands.testNotification e così via. Sempre senza la spunta "Confermato".',
                es: 'Esto vale para cada interruptor y botón de este adaptador: control.power, control.steam, commands.refresh, commands.modeEspresso, commands.testNotification, etc. Siempre sin la marca "Confirmado".',
                fr: 'Cela vaut pour chaque interrupteur et bouton de cet adaptateur : control.power, control.steam, commands.refresh, commands.modeEspresso, commands.testNotification, etc. Toujours sans la coche « Confirmé ».',
            },
            {
                de: 'Etwa zweieinhalb Sekunden nach dem Schalten fragt der Adapter bei der Maschine nach, ob sie den Befehl wirklich angenommen hat. Springt der Wert danach zurück, hat die Maschine ihn abgelehnt — meist, weil sie am Hauptschalter aus ist.',
                en: 'About two and a half seconds after switching, the adapter asks the machine whether it really accepted the command. If the value jumps back, the machine refused it — usually because it is off at the main switch.',
                it: "Circa due secondi e mezzo dopo il comando, l'adapter chiede alla macchina se lo ha davvero accettato. Se il valore torna indietro, la macchina lo ha rifiutato, di solito perché è spenta all'interruttore principale.",
                es: 'Unos dos segundos y medio después de conmutar, el adaptador pregunta a la máquina si realmente aceptó el comando. Si el valor vuelve atrás, la máquina lo rechazó, normalmente porque está apagada en el interruptor principal.',
                fr: "Environ deux secondes et demie après la commande, l'adaptateur demande à la machine si elle l'a réellement acceptée. Si la valeur revient en arrière, la machine l'a refusée, généralement parce qu'elle est éteinte à l'interrupteur principal.",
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
            fr: "Lire l'état",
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
                it: "status.ready = true significa che la macchina è in temperatura e pronta per l'espresso.",
                es: 'status.ready = true significa que la máquina está caliente y lista para el espresso.',
                fr: "status.ready = true signifie que la machine est à température et prête pour l'espresso.",
            },
            {
                de: 'status.heating = true bedeutet: Sie heizt gerade auf. status.waterEmpty = true bedeutet: Der Wassertank ist leer.',
                en: 'status.heating = true means it is warming up. status.waterEmpty = true means the water tank is empty.',
                it: 'status.heating = true significa che si sta riscaldando. status.waterEmpty = true significa che il serbatoio è vuoto.',
                es: 'status.heating = true significa que se está calentando. status.waterEmpty = true significa que el depósito está vacío.',
                fr: "status.heating = true signifie qu'elle chauffe. status.waterEmpty = true signifie que le réservoir est vide.",
            },
            {
                de: 'status.machineStatus zeigt den Text, den die Maschine selbst meldet: PoweredOn wenn sie an ist, Brewing während eines Bezugs, StandBy im Ruhezustand.',
                en: 'status.machineStatus shows the text the machine reports itself: PoweredOn when it is on, Brewing during an extraction, StandBy when idle.',
                it: "status.machineStatus mostra il testo che la macchina stessa riporta: PoweredOn quando è accesa, Brewing durante un'erogazione, StandBy a riposo.",
                es: 'status.machineStatus muestra el texto que la propia máquina informa: PoweredOn cuando está encendida, Brewing durante una extracción, StandBy en reposo.',
                fr: "status.machineStatus affiche le texte que la machine rapporte elle-même : PoweredOn lorsqu'elle est allumée, Brewing pendant une extraction, StandBy au repos.",
            },
            {
                de: 'Der Adapter fragt den Zustand alle 30 Sekunden ab. Willst du nicht warten, setze commands.refresh auf true — der Wert springt danach von selbst auf false zurück, das ist ein Taster und kein Schalter.',
                en: 'The adapter polls the state every 30 seconds. If you do not want to wait, set commands.refresh to true — the value falls back to false on its own, it is a button and not a switch.',
                it: "L'adapter interroga lo stato ogni 30 secondi. Se non vuoi attendere, imposta commands.refresh su true: il valore torna da solo a false, è un pulsante e non un interruttore.",
                es: 'El adaptador consulta el estado cada 30 segundos. Si no quiere esperar, ponga commands.refresh en true: el valor vuelve solo a false, es un botón y no un interruptor.',
                fr: "L'adaptateur interroge l'état toutes les 30 secondes. Si vous ne voulez pas attendre, mettez commands.refresh à true — la valeur revient seule à false, c'est un bouton et non un interrupteur.",
            },
        ],
    },
    {
        id: 'modes',
        heading: {
            de: 'Espresso ohne Dampf, danach wieder normal',
            en: 'Espresso without steam, then back to normal',
            it: 'Espresso senza vapore, poi di nuovo normale',
            es: 'Espresso sin vapor y luego normal de nuevo',
            fr: 'Espresso sans vapeur, puis retour à la normale',
        },
        paragraphs: [
            {
                de: 'Meistens läuft die Maschine mit Dampf, weil du Cappuccino machst. Manchmal willst du nur einen Espresso und der Dampfboiler soll aus bleiben. Genau dafür gibt es zwei Modi.',
                en: 'Most of the time the machine runs with steam because you make cappuccino. Sometimes you only want an espresso and the steam boiler should stay off. That is what the two modes are for.',
                it: 'Di solito la macchina lavora con il vapore perché fai cappuccino. A volte vuoi solo un espresso e la caldaia vapore deve restare spenta. Le due modalità servono esattamente a questo.',
                es: 'La mayoría de las veces la máquina funciona con vapor porque prepara cappuccino. A veces solo quiere un espresso y la caldera de vapor debe permanecer apagada. Para eso están los dos modos.',
                fr: "La plupart du temps, la machine fonctionne avec la vapeur parce que vous faites un cappuccino. Parfois, vous ne voulez qu'un espresso et la chaudière vapeur doit rester éteinte. C'est à cela que servent les deux modes.",
            },
            {
                de: 'Cappuccino-Modus: Maschine an, Dampfboiler an. Das ist dein Normalzustand. Datenpunkt commands.modeCappuccino oder Adresse /api/mode/cappuccino.',
                en: 'Cappuccino mode: machine on, steam boiler on. That is your normal state. Data point commands.modeCappuccino or address /api/mode/cappuccino.',
                it: 'Modalità cappuccino: macchina accesa, caldaia vapore accesa. È il tuo stato normale. Punto dati commands.modeCappuccino o indirizzo /api/mode/cappuccino.',
                es: 'Modo cappuccino: máquina encendida, caldera de vapor encendida. Es su estado normal. Punto de datos commands.modeCappuccino o dirección /api/mode/cappuccino.',
                fr: "Mode cappuccino : machine allumée, chaudière vapeur allumée. C'est votre état normal. Point de données commands.modeCappuccino ou adresse /api/mode/cappuccino.",
            },
            {
                de: 'Espresso-Modus: Maschine an, Dampfboiler aus. Datenpunkt commands.modeEspresso oder Adresse /api/mode/espresso.',
                en: 'Espresso mode: machine on, steam boiler off. Data point commands.modeEspresso or address /api/mode/espresso.',
                it: 'Modalità espresso: macchina accesa, caldaia vapore spenta. Punto dati commands.modeEspresso o indirizzo /api/mode/espresso.',
                es: 'Modo espresso: máquina encendida, caldera de vapor apagada. Punto de datos commands.modeEspresso o dirección /api/mode/espresso.',
                fr: 'Mode espresso : machine allumée, chaudière vapeur éteinte. Point de données commands.modeEspresso ou adresse /api/mode/espresso.',
            },
            {
                de: 'Der Espresso-Modus gilt nur für diese eine Sitzung. Sobald die Maschine in den Standby geht — egal ob von Hand, über die App oder automatisch — schaltet der Adapter den Dampfboiler von selbst wieder ein. Beim nächsten Start ist also wieder alles wie gewohnt, ohne dass du daran denken musst.',
                en: 'Espresso mode applies to that one session only. As soon as the machine goes to standby — by hand, via the app or automatically — the adapter switches the steam boiler back on by itself. The next start is therefore back to normal without you having to remember anything.',
                it: "La modalità espresso vale solo per quella sessione. Appena la macchina va in standby — a mano, dall'app o automaticamente — l'adapter riaccende da solo la caldaia vapore. Al prossimo avvio tutto è di nuovo come sempre, senza doverci pensare.",
                es: 'El modo espresso se aplica solo a esa sesión. En cuanto la máquina pasa a standby —a mano, desde la app o automáticamente— el adaptador vuelve a encender la caldera de vapor por sí mismo. El siguiente arranque es normal de nuevo sin que tenga que acordarse.',
                fr: "Le mode espresso ne vaut que pour cette session. Dès que la machine passe en veille — à la main, via l'application ou automatiquement — l'adaptateur rallume lui-même la chaudière vapeur. Le prochain démarrage est donc de nouveau normal sans que vous ayez à y penser.",
            },
            {
                de: 'Ob eine solche Rückstellung aussteht, siehst du am Datenpunkt control.steamRestorePending. Er überlebt auch einen Neustart des Adapters. Abschalten lässt sich das Verhalten im Reiter „La Marzocco Cloud" mit dem Haken „Dampf nach Espresso-Modus beim Standby wieder einschalten".',
                en: 'Whether such a restore is pending shows in the data point control.steamRestorePending. It survives an adapter restart too. The behaviour can be switched off on the "La Marzocco Cloud" tab with the tick "Restore steam after espresso mode".',
                it: 'Se un ripristino è in sospeso lo vedi nel punto dati control.steamRestorePending. Sopravvive anche a un riavvio dell\'adapter. Il comportamento si disattiva nella scheda "La Marzocco Cloud" con la spunta "Riattiva il vapore dopo la modalità espresso".',
                es: 'Si hay una restauración pendiente lo ve en el punto de datos control.steamRestorePending. Sobrevive incluso a un reinicio del adaptador. El comportamiento se desactiva en la pestaña "La Marzocco Cloud" con la casilla "Reactivar el vapor tras el modo espresso".',
                fr: "Un rétablissement en attente apparaît dans le point de données control.steamRestorePending. Il survit aussi à un redémarrage de l'adaptateur. Le comportement se désactive dans l'onglet « La Marzocco Cloud » via la case « Réactiver la vapeur après le mode espresso ».",
            },
            {
                de: 'Für den Mac legst du dir am besten zwei Kurzbefehle an: einen auf /api/mode/cappuccino und einen auf /api/mode/espresso. Beide ersetzen die bisherigen zwei Aktionen durch eine einzige.',
                en: 'On the Mac it is best to create two shortcuts: one pointing at /api/mode/cappuccino and one at /api/mode/espresso. Each replaces the previous two actions with a single one.',
                it: 'Sul Mac conviene creare due comandi rapidi: uno su /api/mode/cappuccino e uno su /api/mode/espresso. Ciascuno sostituisce le due azioni precedenti con una sola.',
                es: 'En el Mac lo mejor es crear dos atajos: uno a /api/mode/cappuccino y otro a /api/mode/espresso. Cada uno sustituye las dos acciones anteriores por una sola.',
                fr: 'Sur le Mac, créez de préférence deux raccourcis : un vers /api/mode/cappuccino et un vers /api/mode/espresso. Chacun remplace les deux actions précédentes par une seule.',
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
                fr: "Les statistiques sont désactivées d'origine. Activez-les dans l'onglet « Statistiques ». L'adaptateur lit alors combien de cafés et de rinçages la machine a effectués au total et affiche individuellement les dernières extractions.",
            },
            {
                de: 'statistics.totalCoffee und statistics.totalFlush sind die Gesamtzähler. Sie entsprechen den Werten in der offiziellen App — ein guter Test, ob alles stimmt.',
                en: 'statistics.totalCoffee and statistics.totalFlush are the lifetime counters. They match the values in the official app, which is a good way to check everything works.',
                it: "statistics.totalCoffee e statistics.totalFlush sono i contatori totali. Corrispondono ai valori dell'app ufficiale: un buon modo per verificare che sia tutto corretto.",
                es: 'statistics.totalCoffee y statistics.totalFlush son los contadores totales. Coinciden con los valores de la app oficial, lo que es una buena forma de comprobar que todo funciona.',
                fr: "statistics.totalCoffee et statistics.totalFlush sont les compteurs totaux. Ils correspondent aux valeurs de l'application officielle, ce qui permet de vérifier que tout fonctionne.",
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
                it: "Ogni istante è indicato due volte: time come numero lungo per gli script e timeIso come data leggibile. In doseMode, Continuous significa che hai avviato e fermato l'erogazione a mano con il tasto invece di richiamare una dose memorizzata.",
                es: 'Cada instante aparece dos veces: time como número largo para scripts y timeIso como fecha legible. En doseMode, Continuous significa que inició y detuvo la extracción a mano con el botón en lugar de usar una dosis guardada.',
                fr: "Chaque instant est indiqué deux fois : time sous forme de long nombre pour les scripts et timeIso sous forme de date lisible. Dans doseMode, Continuous signifie que vous avez démarré et arrêté l'extraction à la main au bouton au lieu d'appeler une dose enregistrée.",
            },
            {
                de: 'Das Intervall von 300 Sekunden solltest du so lassen. Häufigere Abfragen belasten den Hersteller-Server unnötig. Nach jedem Espresso lädt der Adapter ohnehin automatisch nach.',
                en: 'Leave the interval at 300 seconds. More frequent polling puts needless load on the manufacturer server. After every espresso the adapter reloads automatically anyway.',
                it: "Lascia l'intervallo a 300 secondi. Interrogazioni più frequenti caricano inutilmente il server del produttore. Dopo ogni espresso l'adapter ricarica comunque in automatico.",
                es: 'Deje el intervalo en 300 segundos. Consultas más frecuentes cargan innecesariamente el servidor del fabricante. Tras cada espresso el adaptador recarga automáticamente de todos modos.',
                fr: "Laissez l'intervalle à 300 secondes. Des interrogations plus fréquentes chargent inutilement le serveur du fabricant. Après chaque espresso, l'adaptateur recharge de toute façon automatiquement.",
            },
        ],
    },
    {
        id: 'push',
        heading: {
            de: 'Push-Nachricht nach jedem Espresso',
            en: 'Push message after every espresso',
            it: 'Notifica push dopo ogni espresso',
            es: 'Notificación push tras cada espresso',
            fr: 'Notification push après chaque espresso',
        },
        paragraphs: [
            {
                de: 'Der Adapter kann dir nach jedem Bezug eine Nachricht aufs Handy schicken, mit der Extraktionsdauer in Sekunden. Du musst die La-Marzocco-App dafür nicht öffnen.',
                en: 'The adapter can send a message to your phone after every extraction, including the extraction time in seconds. You do not have to open the La Marzocco app for that.',
                it: "L'adapter può inviarti un messaggio sul telefono dopo ogni erogazione, con la durata di estrazione in secondi. Non devi aprire l'app La Marzocco.",
                es: 'El adaptador puede enviarle un mensaje al móvil tras cada extracción, con la duración en segundos. No necesita abrir la app de La Marzocco.',
                fr: "L'adaptateur peut vous envoyer un message sur votre téléphone après chaque extraction, avec la durée en secondes. Vous n'avez pas besoin d'ouvrir l'application La Marzocco.",
            },
            {
                de: 'Voraussetzung: Die Statistiken müssen aktiviert sein, denn von dort kommen die Daten. Ohne Statistik gibt es keine Bezugsdauer und damit auch keine Nachricht.',
                en: 'Requirement: statistics have to be enabled, because that is where the data comes from. Without statistics there is no extraction time and therefore no message.',
                it: "Requisito: le statistiche devono essere attive, perché i dati provengono da lì. Senza statistiche non c'è durata e quindi nessun messaggio.",
                es: 'Requisito: las estadísticas deben estar activadas, porque de ahí vienen los datos. Sin estadísticas no hay duración y por tanto no hay mensaje.',
                fr: 'Condition : les statistiques doivent être activées, car les données en proviennent. Sans statistiques, pas de durée et donc pas de message.',
            },
            {
                de: 'Zweite Voraussetzung: In ioBroker muss bereits ein Nachrichten-Adapter eingerichtet und funktionsfähig sein, zum Beispiel Telegram. Der La-Marzocco-Adapter verschickt nicht selbst, er übergibt die Nachricht an diesen Adapter.',
                en: 'Second requirement: a messenger adapter has to be set up and working in ioBroker already, for example Telegram. The La Marzocco adapter does not send by itself, it hands the message to that adapter.',
                it: "Secondo requisito: in ioBroker deve già essere configurato e funzionante un adapter di messaggistica, ad esempio Telegram. L'adapter La Marzocco non invia da solo, passa il messaggio a quell'adapter.",
                es: 'Segundo requisito: en ioBroker ya debe haber un adaptador de mensajería configurado y en funcionamiento, por ejemplo Telegram. El adaptador La Marzocco no envía por sí mismo, entrega el mensaje a ese adaptador.',
                fr: "Deuxième condition : un adaptateur de messagerie doit déjà être configuré et fonctionnel dans ioBroker, par exemple Telegram. L'adaptateur La Marzocco n'envoie pas lui-même, il transmet le message à cet adaptateur.",
            },
            {
                de: 'Unterstützt werden Telegram, WhatsApp, Signal, Pushover, E-Mail und Discord. Jeder dieser Dienste braucht seinen eigenen ioBroker-Adapter — der La-Marzocco-Adapter übergibt die Nachricht nur an ihn.',
                en: 'Supported are Telegram, WhatsApp, Signal, Pushover, e-mail and Discord. Each of them needs its own ioBroker adapter — the La Marzocco adapter only hands the message over to it.',
                it: "Sono supportati Telegram, WhatsApp, Signal, Pushover, e-mail e Discord. Ognuno richiede il proprio adapter ioBroker: l'adapter La Marzocco si limita a passargli il messaggio.",
                es: 'Se admiten Telegram, WhatsApp, Signal, Pushover, correo electrónico y Discord. Cada uno necesita su propio adaptador de ioBroker: el adaptador La Marzocco solo le entrega el mensaje.',
                fr: "Sont pris en charge Telegram, WhatsApp, Signal, Pushover, e-mail et Discord. Chacun nécessite son propre adaptateur ioBroker — l'adaptateur La Marzocco ne fait que lui transmettre le message.",
            },
            {
                de: 'Einrichtung: Reiter „Benachrichtigungen" öffnen, Haken setzen und den Dienst auswählen. Die Ziel-Instanz füllt sich dabei automatisch passend aus, bei Telegram also telegram.0. Ändern musst du sie nur, wenn du eine andere Instanznummer nutzt, etwa telegram.1.',
                en: 'Setup: open the "Notifications" tab, tick the box and choose the service. The target instance fills in automatically to match, so telegram.0 for Telegram. You only need to change it if you use a different instance number such as telegram.1.',
                it: 'Configurazione: aprire la scheda "Notifiche", mettere la spunta e scegliere il servizio. L\'istanza di destinazione si compila automaticamente, quindi telegram.0 per Telegram. Va cambiata solo se usi un altro numero di istanza, ad esempio telegram.1.',
                es: 'Configuración: abra la pestaña "Notificaciones", marque la casilla y elija el servicio. La instancia de destino se rellena automáticamente, es decir telegram.0 para Telegram. Solo debe cambiarla si usa otro número de instancia, por ejemplo telegram.1.',
                fr: "Configuration : ouvrez l'onglet « Notifications », cochez la case et choisissez le service. L'instance cible se remplit automatiquement, soit telegram.0 pour Telegram. Vous ne devez la modifier que si vous utilisez un autre numéro d'instance, par exemple telegram.1.",
            },
            {
                de: 'Ist der Adapter des gewählten Dienstes noch nicht installiert, erscheint darunter ein Knopf mit seinem Namen, zum Beispiel „Adapter telegram installieren". Er bringt dich zur Adapterliste, wo du ihn installierst. Wichtig: vorher speichern, sonst gehen deine Eingaben verloren. Ist der Adapter schon da, ignorierst du den Knopf einfach.',
                en: 'If the adapter of the chosen service is not installed yet, a button with its name appears below, for example "Install the telegram adapter". It takes you to the adapter list where you install it. Important: save first, otherwise your entries are lost. If the adapter is already there, simply ignore the button.',
                it: "Se l'adapter del servizio scelto non è ancora installato, sotto compare un pulsante con il suo nome, ad esempio \"Installa l'adapter telegram\". Ti porta all'elenco degli adapter dove installarlo. Importante: salva prima, altrimenti perdi le modifiche. Se l'adapter c'è già, ignora il pulsante.",
                es: 'Si el adaptador del servicio elegido aún no está instalado, debajo aparece un botón con su nombre, por ejemplo "Instalar el adaptador telegram". Le lleva a la lista de adaptadores para instalarlo. Importante: guarde antes, si no perderá sus entradas. Si el adaptador ya está, ignore el botón.',
                fr: "Si l'adaptateur du service choisi n'est pas encore installé, un bouton portant son nom apparaît en dessous, par exemple « Installer l'adaptateur telegram ». Il vous mène à la liste des adaptateurs pour l'installer. Important : enregistrez d'abord, sinon vos saisies seront perdues. Si l'adaptateur est déjà présent, ignorez simplement le bouton.",
            },
            {
                de: 'Ein Hinweis zu WhatsApp und Signal: Beide laufen über den Dienst CallMeBot, weil eine direkte Anbindung nicht möglich ist. Dort musst du dich einmalig freischalten lassen und bekommst einen Schlüssel, den du im jeweiligen Adapter einträgst. Als Empfänger gibst du bei mir dann deine Telefonnummer international an, also mit +49.',
                en: 'A note on WhatsApp and Signal: both run through the CallMeBot service because a direct connection is not possible. You have to authorise yourself there once and receive a key that goes into the respective adapter. As the recipient here you then enter your phone number in international form, so with +49.',
                it: 'Nota su WhatsApp e Signal: entrambi passano dal servizio CallMeBot, perché una connessione diretta non è possibile. Lì devi autorizzarti una volta e ricevi una chiave da inserire nel rispettivo adapter. Come destinatario qui indichi poi il tuo numero in forma internazionale, quindi con +49.',
                es: 'Nota sobre WhatsApp y Signal: ambos funcionan a través del servicio CallMeBot, porque no es posible una conexión directa. Allí debe autorizarse una vez y recibe una clave que se introduce en el adaptador correspondiente. Como destinatario aquí indica su número en formato internacional, es decir con +49.',
                fr: "Remarque sur WhatsApp et Signal : les deux passent par le service CallMeBot, car une connexion directe est impossible. Vous devez vous y autoriser une fois et recevez une clé à saisir dans l'adaptateur correspondant. Comme destinataire ici, indiquez ensuite votre numéro au format international, donc avec +49.",
            },
            {
                de: 'Das Feld „Empfänger" bleibt bei Telegram meist leer, dann geht die Nachricht an alle dort registrierten Nutzer. Bei Signal und WhatsApp gehört dort die Telefonnummer hinein, bei E-Mail die Adresse. Discord erwartet eine Benutzer-ID für eine Direktnachricht oder Server-ID/Kanal-ID für einen Kanal.',
                en: 'The "Recipient" field usually stays empty for Telegram, so the message goes to all users registered there. For Signal and WhatsApp it takes the phone number, for e-mail the address. Discord expects a user ID for a direct message, or serverId/channelId for a channel.',
                it: 'Il campo "Destinatario" per Telegram di solito resta vuoto, così il messaggio va a tutti gli utenti registrati. Per Signal e WhatsApp inserisci il numero di telefono, per l\'e-mail l\'indirizzo. Discord richiede un ID utente per un messaggio diretto oppure serverId/channelId per un canale.',
                es: 'El campo "Destinatario" suele quedar vacío en Telegram, así el mensaje va a todos los usuarios registrados. Para Signal y WhatsApp se pone el número de teléfono, para el correo la dirección. Discord requiere un ID de usuario para un mensaje directo o serverId/channelId para un canal.',
                fr: "Le champ « Destinataire » reste généralement vide pour Telegram, le message part alors à tous les utilisateurs enregistrés. Pour Signal et WhatsApp, indiquez le numéro de téléphone, pour l'e-mail l'adresse. Discord attend un identifiant utilisateur pour un message direct ou serverId/channelId pour un canal.",
            },
            {
                de: 'Den Text bestimmst du selbst. Voreingestellt ist: ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge. In geschweiften Klammern stehen Platzhalter, die der Adapter ersetzt: {seconds} Extraktionsdauer, {time} Uhrzeit, {timeIso} volles Datum, {totalCoffee} und {totalFlush} die Gesamtzähler, {doseMode} der Dosiermodus, {machine} der Name der Maschine.',
                en: 'You define the text yourself. The default is: ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge. Placeholders in curly braces are replaced by the adapter: {seconds} extraction time, {time} clock time, {timeIso} full date, {totalCoffee} and {totalFlush} the counters, {doseMode} the dose mode, {machine} the machine name.',
                it: "Il testo lo decidi tu. Predefinito: ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge. Tra parentesi graffe ci sono i segnaposto che l'adapter sostituisce: {seconds} durata, {time} ora, {timeIso} data completa, {totalCoffee} e {totalFlush} i contatori, {doseMode} la modalità, {machine} il nome della macchina.",
                es: 'El texto lo define usted. Por defecto: ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge. Entre llaves van los marcadores que el adaptador sustituye: {seconds} duración, {time} hora, {timeIso} fecha completa, {totalCoffee} y {totalFlush} los contadores, {doseMode} el modo, {machine} el nombre de la máquina.',
                fr: "Vous définissez le texte vous-même. Par défaut : ShotTimer: {seconds} s um {time} Uhr & {totalCoffee} Bezüge. Entre accolades figurent les espaces réservés que l'adaptateur remplace : {seconds} durée, {time} heure, {timeIso} date complète, {totalCoffee} et {totalFlush} les compteurs, {doseMode} le mode, {machine} le nom de la machine.",
            },
            {
                de: 'Zum Ausprobieren gibt es im Reiter „Benachrichtigungen" den Knopf „Testnachricht senden". Er verwendet die gespeicherten Einstellungen, Änderungen also zuerst speichern. Alternativ gibt es den Datenpunkt commands.testNotification. Setzt du ihn auf true, schickt der Adapter sofort eine Testnachricht — mit deinem letzten echten Bezug, oder mit Beispielwerten, falls noch keiner vorliegt. So prüfst du die Einrichtung, ohne einen Espresso zu beziehen.',
                en: 'For a quick check the "Notifications" tab has a "Send test message" button. It uses the saved settings, so save any change first. Alternatively there is the data point commands.testNotification. Setting it to true sends a test message right away — using your last real extraction, or sample values when there is none yet. That verifies the setup without pulling a shot.',
                it: 'Per una prova la scheda "Notifiche" ha il pulsante "Invia messaggio di prova". Usa le impostazioni salvate, quindi salva prima le modifiche. In alternativa c\'è il punto dati commands.testNotification. Impostandolo su true l\'adapter invia subito un messaggio di prova, con la tua ultima erogazione reale oppure con valori di esempio se non ce n\'è ancora una. Così verifichi la configurazione senza fare un espresso.',
                es: 'Para probarlo, la pestaña "Notificaciones" tiene el botón "Enviar mensaje de prueba". Usa los ajustes guardados, así que guarde primero los cambios. Como alternativa está el punto de datos commands.testNotification. Al ponerlo en true, el adaptador envía de inmediato un mensaje de prueba, con su última extracción real o con valores de ejemplo si aún no hay ninguna. Así verifica la configuración sin preparar un espresso.',
                fr: "Pour un essai, l'onglet « Notifications » propose le bouton « Envoyer un message de test ». Il utilise les réglages enregistrés : enregistrez donc d'abord vos modifications. Il existe aussi le point de données commands.testNotification. En le mettant à true, l'adaptateur envoie aussitôt un message de test — avec votre dernière extraction réelle, ou des valeurs d'exemple s'il n'y en a pas encore. Cela vérifie la configuration sans faire d'espresso.",
            },
            {
                de: 'Die Testnachricht ist am Vorsatz [Test] erkennbar und verändert nichts: Der zuletzt gemeldete Bezug bleibt unberührt, dein nächster echter Espresso wird also trotzdem gemeldet.',
                en: 'The test message is recognisable by the [Test] prefix and changes nothing: the last announced extraction stays untouched, so your next real espresso is still announced.',
                it: "Il messaggio di prova si riconosce dal prefisso [Test] e non modifica nulla: l'ultima erogazione annunciata resta invariata, quindi il prossimo espresso reale viene comunque annunciato.",
                es: 'El mensaje de prueba se reconoce por el prefijo [Test] y no cambia nada: la última extracción anunciada queda intacta, así que su próximo espresso real se anuncia igualmente.',
                fr: 'Le message de test se reconnaît au préfixe [Test] et ne change rien : la dernière extraction annoncée reste intacte, votre prochain espresso réel est donc bien annoncé.',
            },
            {
                de: 'Wichtig zum Zeitpunkt: Die Nachricht kommt nicht in der Sekunde, in der du die Tasse wegstellst. Der Adapter lädt die Statistik etwa zwölf Sekunden nach Ende des Bezugs nach — so lange dauert es also mindestens.',
                en: 'Important about timing: the message does not arrive the second you put the cup down. The adapter reloads the statistics about twelve seconds after the extraction ends, so that is the minimum delay.',
                it: "Importante sui tempi: il messaggio non arriva nell'istante in cui posi la tazza. L'adapter ricarica le statistiche circa dodici secondi dopo la fine dell'erogazione, quindi tanto è il ritardo minimo.",
                es: 'Importante sobre el momento: el mensaje no llega en el segundo en que deja la taza. El adaptador recarga las estadísticas unos doce segundos después del final de la extracción, ese es el retraso mínimo.',
                fr: "Important sur le délai : le message n'arrive pas à la seconde où vous posez la tasse. L'adaptateur recharge les statistiques environ douze secondes après la fin de l'extraction, c'est donc le délai minimal.",
            },
            {
                de: 'Nach einem Neustart des Adapters wird der bereits bekannte letzte Bezug nicht erneut gemeldet. Ob und wann zuletzt gesendet wurde, steht in notifications.lastNotified und notifications.lastMessage; Probleme mit dem Messenger landen in notifications.lastError und beeinträchtigen weder Maschine noch Statistik.',
                en: 'After an adapter restart the already known last extraction is not announced again. Whether and when something was last sent is in notifications.lastNotified and notifications.lastMessage; messenger problems end up in notifications.lastError and affect neither the machine nor the statistics.',
                it: "Dopo un riavvio dell'adapter l'ultima erogazione già nota non viene annunciata di nuovo. Se e quando è stato inviato l'ultimo messaggio lo trovi in notifications.lastNotified e notifications.lastMessage; i problemi del messenger finiscono in notifications.lastError e non influiscono né sulla macchina né sulle statistiche.",
                es: 'Tras reiniciar el adaptador, la última extracción ya conocida no se anuncia de nuevo. Si y cuándo se envió lo último está en notifications.lastNotified y notifications.lastMessage; los problemas del mensajero acaban en notifications.lastError y no afectan ni a la máquina ni a las estadísticas.',
                fr: "Après un redémarrage de l'adaptateur, la dernière extraction déjà connue n'est pas annoncée à nouveau. Si et quand le dernier envoi a eu lieu figure dans notifications.lastNotified et notifications.lastMessage ; les problèmes du messager aboutissent dans notifications.lastError et n'affectent ni la machine ni les statistiques.",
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
                fr: "Imaginez : vous êtes devant votre Mac et vous voulez démarrer la machine sans ouvrir ioBroker. C'est exactement à cela que sert cette partie.",
            },
            {
                de: 'Der Adapter stellt dazu im Heimnetz eine Art Klingelknopf bereit: eine Internetadresse, die beim Aufruf die Maschine schaltet. Wird sie aufgerufen, geht die Maschine an — mehr passiert nicht.',
                en: 'For that the adapter provides a kind of doorbell on your home network: a web address that switches the machine when it is called. Call it and the machine turns on — nothing more happens.',
                it: "Per questo l'adapter mette a disposizione nella rete domestica una sorta di campanello: un indirizzo web che, se richiamato, comanda la macchina. Lo richiami e la macchina si accende, nient'altro.",
                es: 'Para ello el adaptador ofrece en la red doméstica una especie de timbre: una dirección web que, al llamarla, conmuta la máquina. Al llamarla, la máquina se enciende; nada más.',
                fr: "Pour cela, l'adaptateur met à disposition sur le réseau domestique une sorte de sonnette : une adresse web qui commande la machine lorsqu'elle est appelée. On l'appelle, la machine s'allume — rien de plus.",
            },
            {
                de: 'Die App „Kurzbefehle", die auf jedem Mac vorinstalliert ist, ruft diese Adresse auf. Den fertigen Kurzbefehl kannst du auf eine Taste legen, ins Dock stellen oder über die Spotlight-Suche starten.',
                en: 'The "Shortcuts" app, preinstalled on every Mac, calls that address. The finished shortcut can be bound to a key, placed in the Dock or started from Spotlight search.',
                it: 'L\'app "Comandi rapidi", preinstallata su ogni Mac, richiama quell\'indirizzo. Il comando finito può essere assegnato a un tasto, messo nel Dock o avviato dalla ricerca Spotlight.',
                es: 'La app "Atajos", preinstalada en todos los Mac, llama a esa dirección. El atajo terminado puede asignarse a una tecla, colocarse en el Dock o iniciarse desde la búsqueda de Spotlight.',
                fr: "L'application « Raccourcis », préinstallée sur chaque Mac, appelle cette adresse. Le raccourci terminé peut être associé à une touche, placé dans le Dock ou lancé depuis la recherche Spotlight.",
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
                fr: "Étape 1 : passez à l'onglet « Raccourci pour Mac » et cochez « Activer le contrôle HTTP local ».",
            },
            {
                de: 'Schritt 2: Für die einfache Einrichtung im Heimnetz das Feld „Bind-Adresse" auf 0.0.0.0 stehen lassen. Alternativ kannst du gezielt eine vom Mac erreichbare LAN-IP, IPv6-Adresse oder einen Hostnamen des ioBroker-Rechners eintragen.',
                en: 'Step 2: for the simplest home-network setup, leave the "Bind address" field at 0.0.0.0. Alternatively, enter a LAN IP, IPv6 address or host name of the ioBroker host that the Mac can reach.',
                it: 'Passo 2: per la configurazione più semplice nella rete domestica, lasciare il campo "Indirizzo di bind" su 0.0.0.0. In alternativa si può indicare un indirizzo IP LAN, un indirizzo IPv6 o un nome host del computer ioBroker raggiungibile dal Mac.',
                es: 'Paso 2: para la configuración más sencilla en la red doméstica, deje el campo "Dirección de enlace" en 0.0.0.0. Como alternativa, introduzca una IP LAN, una dirección IPv6 o un nombre de host del equipo ioBroker que sea accesible desde el Mac.',
                fr: "Étape 2 : pour la configuration la plus simple sur le réseau domestique, laissez le champ « Adresse de liaison » sur 0.0.0.0. Vous pouvez aussi saisir une adresse IP du réseau local, une adresse IPv6 ou un nom d'hôte de la machine ioBroker accessible depuis le Mac.",
            },
            {
                de: 'Schritt 3: Ins Feld „API-Token" ein langes Passwort eintragen, mindestens 24 Zeichen. Es verhindert, dass jemand anderes im Netz deine Maschine schaltet.',
                en: 'Step 3: enter a long password of at least 24 characters into the "API token" field. It stops anyone else on the network from switching your machine.',
                it: 'Passo 3: inserire nel campo "Token API" una password lunga, almeno 24 caratteri. Impedisce che altri nella rete comandino la tua macchina.',
                es: 'Paso 3: introduzca en el campo "Token de API" una contraseña larga, de al menos 24 caracteres. Impide que otra persona en la red controle su máquina.',
                fr: "Étape 3 : saisissez dans le champ « Jeton d'API » un long mot de passe d'au moins 24 caractères. Il empêche quiconque d'autre sur le réseau de commander votre machine.",
            },
            {
                de: 'Tipp: Ein gutes Token erzeugst du auf dem Mac selbst. Öffne die App „Terminal", tippe openssl rand -hex 24 ein und drücke die Eingabetaste. Die ausgegebene Zeichenkette kopierst du in das Feld.',
                en: 'Tip: generate a good token on the Mac itself. Open the "Terminal" app, type openssl rand -hex 24 and press Enter. Copy the string it prints into the field.',
                it: 'Suggerimento: genera un buon token sul Mac stesso. Apri l\'app "Terminale", digita openssl rand -hex 24 e premi Invio. Copia nel campo la stringa mostrata.',
                es: 'Consejo: genere un buen token en el propio Mac. Abra la app "Terminal", escriba openssl rand -hex 24 y pulse Intro. Copie en el campo la cadena que aparece.',
                fr: "Astuce : générez un bon jeton sur le Mac lui-même. Ouvrez l'application « Terminal », tapez openssl rand -hex 24 puis appuyez sur Entrée. Copiez la chaîne affichée dans le champ.",
            },
            {
                de: 'Wichtig: Notiere dir dieses Token. ioBroker speichert es verschlüsselt, du kannst es später nicht mehr auslesen. Hast du es vergessen, trage einfach ein neues ein.',
                en: 'Important: write that token down. ioBroker stores it encrypted and you cannot read it back later. If you forget it, simply enter a new one.',
                it: 'Importante: annota questo token. ioBroker lo memorizza cifrato e non potrai rileggerlo in seguito. Se lo dimentichi, inseriscine semplicemente uno nuovo.',
                es: 'Importante: anote ese token. ioBroker lo guarda cifrado y no podrá volver a leerlo. Si lo olvida, simplemente introduzca uno nuevo.',
                fr: "Important : notez ce jeton. ioBroker le stocke chiffré et vous ne pourrez plus le relire ensuite. Si vous l'oubliez, saisissez-en simplement un nouveau.",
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
                fr: "Étape 1 : sur le Mac, ouvrez l'application « Raccourcis ». Trouvez-la via Spotlight avec Commande et Espace, puis tapez Raccourcis.",
            },
            {
                de: 'Schritt 2: Oben links auf das Plus-Symbol klicken. Ein leeres Fenster öffnet sich.',
                en: 'Step 2: click the plus symbol at the top left. An empty window opens.',
                it: 'Passo 2: in alto a sinistra fare clic sul simbolo più. Si apre una finestra vuota.',
                es: 'Paso 2: haga clic en el símbolo más arriba a la izquierda. Se abre una ventana vacía.',
                fr: "Étape 2 : cliquez sur le symbole plus en haut à gauche. Une fenêtre vide s'ouvre.",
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
                it: "Passo 4: nel campo di ricerca a destra digitare URL. Nell'elenco appare \"Ottieni contenuto dall'URL\". Trascina quella voce nell'area vuota al centro.",
                es: 'Paso 4: escriba URL en el campo de búsqueda de la derecha. En la lista aparece "Obtener contenido de URL". Arrastre esa entrada al área vacía del centro.',
                fr: "Étape 4 : tapez URL dans le champ de recherche à droite. La liste affiche « Obtenir le contenu de l'URL ». Faites glisser cette entrée dans la zone vide au centre.",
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
                fr: "Étape 6 : cliquez sur la petite flèche à droite de l'action. Elle se déploie et affiche les lignes « Méthode » et « En-têtes ».",
            },
            {
                de: 'Schritt 7: Bei „Methode" den Eintrag POST auswählen — Schaltbefehle funktionieren nur noch mit POST.',
                en: 'Step 7: choose POST under "Method" — switching commands only work with POST.',
                it: 'Passo 7: in "Metodo" selezionare POST: i comandi funzionano solo con POST.',
                es: 'Paso 7: en "Método" seleccione POST: los comandos solo funcionan con POST.',
                fr: "Étape 7 : sous « Méthode », sélectionnez POST — les commandes ne fonctionnent qu'avec POST.",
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
                it: "Attenzione, due errori frequenti: tra la parola Bearer e il token c'è esattamente uno spazio. E Authorization si scrive con la t al centro: con un errore di battitura non succede nulla.",
                es: 'Atención, dos errores frecuentes: entre la palabra Bearer y el token hay exactamente un espacio. Y Authorization se escribe con t en el medio: con una errata no ocurre nada.',
                fr: "Attention, deux erreurs fréquentes : il y a exactement une espace entre le mot Bearer et le jeton. Et Authorization s'écrit avec un t au milieu — avec une faute de frappe, rien ne se passe.",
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
                fr: "Étape 12 : fermez la fenêtre. Le raccourci est enregistré automatiquement et apparaît dans la vue d'ensemble.",
            },
            {
                de: 'Für „Micra aus": In der Übersicht den fertigen Kurzbefehl mit rechts anklicken, „Duplizieren" wählen, den Namen ändern und in der Adresse nur power/on durch power/off ersetzen. Alles andere bleibt gleich.',
                en: 'For "Micra off": right-click the finished shortcut in the overview, choose "Duplicate", change the name and in the address replace only power/on with power/off. Everything else stays the same.',
                it: 'Per "Micra spenta": nella panoramica fare clic destro sul comando, scegliere "Duplica", cambiare il nome e nell\'indirizzo sostituire solo power/on con power/off. Tutto il resto resta uguale.',
                es: 'Para "Micra apagada": en la vista general haga clic derecho en el atajo, elija "Duplicar", cambie el nombre y en la dirección sustituya solo power/on por power/off. Todo lo demás queda igual.',
                fr: "Pour « Micra éteinte » : dans la vue d'ensemble, faites un clic droit sur le raccourci, choisissez « Dupliquer », changez le nom et dans l'adresse remplacez uniquement power/on par power/off. Tout le reste demeure identique.",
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
            fr: "Partie 3 : toutes les adresses en un coup d'œil",
        },
        paragraphs: [
            {
                de: 'Alle folgenden Adressen hängst du hinten an deine Basisadresse an. Die Basisadresse steht in info.httpApiUrl.',
                en: 'Append each of the following to your base address. The base address is in info.httpApiUrl.',
                it: "Ognuno dei seguenti va aggiunto in coda al tuo indirizzo base. L'indirizzo base è in info.httpApiUrl.",
                es: 'Cada una de las siguientes se añade al final de su dirección base. La dirección base está en info.httpApiUrl.',
                fr: "Chacune des adresses suivantes s'ajoute à la fin de votre adresse de base. L'adresse de base figure dans info.httpApiUrl.",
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
                de: '/api/mode/cappuccino schaltet ein mit Dampf. Antwort: {"ok":true,"mode":"cappuccino","power":true,"steam":true}',
                en: '/api/mode/cappuccino switches on with steam. Response: {"ok":true,"mode":"cappuccino","power":true,"steam":true}',
                it: '/api/mode/cappuccino accende con vapore. Risposta: {"ok":true,"mode":"cappuccino","power":true,"steam":true}',
                es: '/api/mode/cappuccino enciende con vapor. Respuesta: {"ok":true,"mode":"cappuccino","power":true,"steam":true}',
                fr: '/api/mode/cappuccino allume avec vapeur. Réponse : {"ok":true,"mode":"cappuccino","power":true,"steam":true}',
            },
            {
                de: '/api/mode/espresso schaltet ein ohne Dampf und stellt den Dampf beim nächsten Standby automatisch zurück. Antwort: {"ok":true,"mode":"espresso","power":true,"steam":false}',
                en: '/api/mode/espresso switches on without steam and restores steam automatically at the next standby. Response: {"ok":true,"mode":"espresso","power":true,"steam":false}',
                it: '/api/mode/espresso accende senza vapore e ripristina il vapore al prossimo standby. Risposta: {"ok":true,"mode":"espresso","power":true,"steam":false}',
                es: '/api/mode/espresso enciende sin vapor y restaura el vapor en el siguiente standby. Respuesta: {"ok":true,"mode":"espresso","power":true,"steam":false}',
                fr: '/api/mode/espresso allume sans vapeur et rétablit la vapeur à la prochaine veille. Réponse : {"ok":true,"mode":"espresso","power":true,"steam":false}',
            },
            {
                de: '/api/steam/on schaltet den Dampfboiler ein, /api/steam/off schaltet ihn wieder aus.',
                en: '/api/steam/on switches the steam boiler on, /api/steam/off switches it off again.',
                it: '/api/steam/on accende la caldaia vapore, /api/steam/off la spegne.',
                es: '/api/steam/on enciende la caldera de vapor, /api/steam/off la apaga.',
                fr: "/api/steam/on allume la chaudière vapeur, /api/steam/off l'éteint.",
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
                it: "Nessuna risposta o errore di connessione: verifica che l'indirizzo sia corretto e che il Mac sia nella stessa rete domestica del computer ioBroker. Da rete mobile o dall'ufficio non funziona.",
                es: 'Ninguna respuesta o un error de conexión: compruebe que la dirección es correcta y que el Mac está en la misma red doméstica que el equipo ioBroker. Por datos móviles o desde la oficina no funciona.',
                fr: "Aucune réponse ou une erreur de connexion : vérifiez que l'adresse est correcte et que le Mac est sur le même réseau domestique que la machine ioBroker. Cela ne fonctionne pas en données mobiles ni depuis le bureau.",
            },
            {
                de: 'Funktionierte es und geht plötzlich nicht mehr? Dann hat der ioBroker-Rechner womöglich eine neue Adresse bekommen. Vergib ihm im Router eine feste Adresse, dann bleibt der Kurzbefehl dauerhaft gültig.',
                en: 'Worked before and suddenly stopped? The ioBroker machine may have been given a new address. Assign it a fixed address in your router and the shortcut stays valid permanently.',
                it: "Funzionava e all'improvviso no? Forse il computer ioBroker ha ricevuto un nuovo indirizzo. Assegnagli un indirizzo fisso nel router e il comando resterà valido.",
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
                it: "Il controllo HTTP locale funziona senza cifratura e va usato solo nella propria rete domestica. Non aprire mai la porta sul router verso l'esterno. Chi conosce il token può comandare la tua macchina.",
                es: 'El control HTTP local funciona sin cifrado y solo debe usarse en su propia red doméstica. Nunca abra el puerto hacia el exterior en el router. Quien conozca el token puede controlar su máquina.',
                fr: "La commande HTTP locale fonctionne sans chiffrement et n'a sa place que sur votre propre réseau domestique. N'ouvrez jamais le port sur votre routeur. Quiconque connaît le jeton peut commander votre machine.",
            },
            {
                de: 'Dieser Adapter ist ein inoffizielles Projekt ohne Verbindung zu La Marzocco und nutzt eine nicht öffentlich dokumentierte Schnittstelle. Änderungen daran können ihn jederzeit beeinträchtigen. Der Betrieb der Maschine liegt allein in deiner Verantwortung.',
                en: 'This adapter is an unofficial project without any connection to La Marzocco and uses an interface that is not publicly documented. Changes to it can affect the adapter at any time. Operating the machine is solely your responsibility.',
                it: "Questo adapter è un progetto non ufficiale senza legami con La Marzocco e usa un'interfaccia non documentata pubblicamente. Sue modifiche possono comprometterlo in qualsiasi momento. Il funzionamento della macchina è di tua esclusiva responsabilità.",
                es: 'Este adaptador es un proyecto no oficial sin relación con La Marzocco y usa una interfaz no documentada públicamente. Sus cambios pueden afectarlo en cualquier momento. El funcionamiento de la máquina es responsabilidad exclusiva suya.',
                fr: "Cet adaptateur est un projet non officiel sans lien avec La Marzocco et utilise une interface non documentée publiquement. Ses modifications peuvent l'affecter à tout moment. L'utilisation de la machine relève de votre seule responsabilité.",
            },
        ],
    },
];

/**
 * Builds the guide items for every language from the single content table
 * above.
 *
 * @returns {Record<string, object>} The jsonConfig items of the guide panel.
 */
function buildHelpPanel() {
    const items = {
        helpLanguage: {
            type: 'select',
            label: completeInlineTranslations({
                de: 'Sprache dieser Anleitung',
                en: 'Language of this guide',
                it: 'Lingua di questa guida',
                es: 'Idioma de esta guía',
                fr: 'Langue de ce guide',
            }),
            // The endonyms stay identical in every language - a language
            // picker that translates its own entries is unusable. They still
            // have to be inline translation objects, because with i18n=false
            // Admin renders a plain string verbatim (W5617).
            options: LANGUAGES.map(({ code, label }) => ({
                label: completeInlineTranslations({ en: label }),
                value: code,
            })),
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
                items[`_${code}_${section.id}_divider`] = {
                    type: 'divider',
                    hidden,
                    newLine: true,
                    ...FULL_WIDTH,
                };
            }
            items[`_${code}_${section.id}_heading`] = {
                type: 'header',
                size: 3,
                text: section.heading[code],
                hidden,
                newLine: true,
                ...FULL_WIDTH,
            };
            section.paragraphs.forEach((paragraph, index) => {
                items[`_${code}_${section.id}_p${index}`] = {
                    type: 'staticText',
                    text: paragraph[code],
                    hidden,
                    newLine: true,
                    ...FULL_WIDTH,
                };
            });
        });
    }

    return {
        type: 'panel',
        label: completeInlineTranslations({
            de: 'Anleitung',
            en: 'Guide',
            it: 'Guida',
            es: 'Guía',
            fr: 'Guide',
        }),
        items,
    };
}

module.exports = { LANGUAGES, SECTIONS, buildHelpPanel };

if (require.main === module) {
    const target = path.join(__dirname, '..', 'admin', 'jsonConfig.json');
    const config = JSON.parse(fs.readFileSync(target, 'utf8'));
    config.items.guide = buildHelpPanel();
    delete config.items.help;
    fs.writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    const count = Object.keys(config.items.guide.items).length;
    console.log(`written ${target} with ${count} guide items in ${LANGUAGES.length} languages`);
}
