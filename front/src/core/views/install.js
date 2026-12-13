// Installation page "Installer Chronique" / "Installing Chronique" (route #/installation).
// Download, OS selector (default detected from the browser), launch and unblock steps per OS (Windows, macOS, Linux), and what Chronique does on first use.
import { h, article, section } from '../ui.js';
import { makeT } from '../i18n.js';
import './install.css';
import smartscreenShot from './img/smartscreen-fr.png';

const t = makeT({
  fr: {
    docTitle: 'Installer Chronique — Chronique',
    pageTitle: 'Installer Chronique',
    lead:
      'Chronique s’installe comme un simple programme, sous Windows, macOS ou Linux. Choisissez votre système : les étapes s’adaptent.',
    osLabel: 'Votre système',
    osLabelText: 'Votre système :',
    // 1. Download
    downloadA: 'Téléchargez le fichier ',
    downloadB: ' depuis ',
    downloadLink: 'la dernière version',
    downloadC: ' sur GitHub.',
    downloadUnzip:
      'Décompressez-le (clic droit > « Extraire tout… ») ; ne lancez pas l’exécutable depuis l’intérieur du zip.',
    downloadUnzipMac: 'Décompressez-le en double-cliquant dessus dans le Finder.',
    downloadUnzipLinux: 'Décompressez-le, par exemple avec la commande unzip.',
    downloadKeepA: 'Gardez le dossier ',
    downloadKeepB: ' à côté de ',
    downloadKeepC: ' : l’exécutable en a besoin pour afficher Chronique.',
    downloadOs: 'La version Windows fonctionne sous Windows 64 bits.',
    downloadOsMac:
      'Cette version est destinée aux Mac à puce Apple (M1 et suivantes) ; les Mac Intel ne sont pas pris en charge.',
    downloadOsLinux:
      'Cette version est destinée aux PC 64 bits (x86-64) sous une distribution récente : Ubuntu 22.04 ou équivalent, ou plus récente.',
    newA: 'Les versions macOS et Linux sont récentes et encore peu testées : ',
    newLink: 'signalez tout problème sur GitHub',
    newB: '.',
    // 2. SmartScreen (Windows)
    smartA: 'Au premier lancement de ',
    smartB:
      ', Windows peut afficher « Windows a protégé votre ordinateur » et le message « Microsoft Defender SmartScreen a empêché le démarrage d’une application non reconnue ».',
    smartWhy:
      'Ce message apparaît parce que Chronique est un petit projet indépendant dont l’exécutable n’est pas signé par un certificat payant ; il ne signale pas un virus détecté.',
    smartShotAlt:
      'Fenêtre « Windows a protégé votre ordinateur », avec une flèche vers le lien « Informations complémentaires ».',
    smartShotCaption: 'Cliquez sur « Informations complémentaires », pas sur « Ne pas exécuter ».',
    smartStep1:
      'Cliquez sur le lien « Informations complémentaires », sous le message. Le seul bouton visible, « Ne pas exécuter », fermerait la fenêtre sans lancer Chronique.',
    smartStep2:
      'La fenêtre affiche alors « Application : chronique.exe » et « Éditeur : Éditeur inconnu ». Vérifiez que le nom de l’application est bien chronique.exe.',
    smartStep3:
      'Un bouton « Exécuter quand même » apparaît en bas, à côté de « Ne pas exécuter » : cliquez dessus.',
    smartOnce: 'Windows ne le redemande plus ensuite pour ce fichier.',
    smartUnblockA:
      'Autre possibilité, avant de décompresser : clic droit sur le zip > Propriétés > cocher « Débloquer » > OK. ',
    smartUnblockB:
      'Ne faites cela que pour un fichier téléchargé depuis la page officielle des versions.',
    // macOS unblock
    hMac: 'Débloquer Chronique sur macOS',
    macWhy:
      'macOS bloque les programmes téléchargés qui ne sont pas signés par un développeur enregistré auprès d’Apple : sans cette étape, il refuse d’ouvrir Chronique en indiquant qu’Apple ne peut pas vérifier l’absence de logiciel malveillant. Comme sous Windows, cela vient de l’absence de signature payante, pas d’un virus détecté.',
    macStep1: 'Ouvrez le Terminal (Applications > Utilitaires > Terminal).',
    macStep2A: 'Tapez ',
    macStep2B:
      '(avec l’espace final), puis faites glisser le dossier Chronique décompressé dans la fenêtre du Terminal : son chemin s’ajoute à la commande.',
    macStep3: 'Appuyez sur Entrée. La commande n’affiche rien quand elle réussit.',
    macOnce:
      'Cette commande retire le marqueur de quarantaine de Chronique et de ses deux programmes d’extraction. Elle n’est à faire qu’une fois par version téléchargée.',
    macAlt:
      'Autre possibilité : essayez d’ouvrir chronique, puis allez dans Réglages Système > Confidentialité et sécurité et cliquez sur « Ouvrir quand même ». Il faudra recommencer pour chacun des deux programmes d’extraction lors de la première extraction : la commande ci-dessus est plus simple.',
    // 3. Choosing campaigns
    chooseSettings:
      'Sur la page Paramètres, les dossiers des jeux et des sauvegardes sont détectés automatiquement ; sinon, indiquez-les.',
    chooseSave:
      'Choisissez une sauvegarde : Chronique l’extrait, puis construit les cartes et les blasons à partir des fichiers de votre jeu.',
    chooseSameCampaign:
      'Les parties CK3 et EU4 d’une même partie convertie vont dans la même campagne.',
    chooseFolder: 'Tout est rangé dans ',
    chooseLinuxPicker:
      'Pour choisir un dossier, Chronique utilise zenity ou kdialog s’ils sont installés ; sinon, il vous demande de coller le chemin du dossier.',
    // 4. Ironman
    ironmanIntro: 'Seules les sauvegardes en texte sont lisibles.',
    ironmanCk3A: 'CK3 : lancez le jeu avec l’option ',
    ironmanCk3B: ', chargez la sauvegarde et laissez passer un mois en jeu ; elle est alors réenregistrée en texte.',
    ironmanEu4: 'EU4 : jouez sans Ironman.',
    // 5. AI
    aiText:
      'Dans la page Paramètres, choisissez un fournisseur et saisissez votre clé d’API ; elle reste dans votre navigateur. ' +
      'Sur la page d’un personnage, cliquez ensuite sur « Générer la biographie ».',
    // 6. Sharing
    shareA: ' écrit une copie statique du site, à héberger où vous voulez (par exemple GitHub Pages). ',
    shareWarn: 'Elle contient les données de votre sauvegarde : ne la publiez que si cela vous convient.',
    h1: 'Télécharger',
    hLaunch: 'Lancer Chronique',
    launchA: 'Double-cliquez sur ',
    launchB: ' dans le dossier décompressé.',
    launchWarn:
      'La première fois, Windows affichera sans doute un avertissement sur fond bleu : la section suivante explique comment le passer.',
    launchConsole:
      'Une fenêtre noire s’ouvre avec le message « Chronique est disponible sur http://127.0.0.1:8642/ — fermez cette fenêtre pour arrêter. », puis Chronique s’ouvre dans votre navigateur.',
    launchNoBrowser:
      'Si le navigateur ne s’ouvre pas, copiez l’adresse affichée dans la fenêtre noire dans la barre d’adresse de votre navigateur. Le numéro de port peut différer si 8642 est déjà occupé.',
    launchKeepOpen:
      'Laissez cette fenêtre ouverte tant que vous utilisez Chronique ; fermez-la pour l’arrêter.',
    launchMac:
      'Double-cliquez sur chronique dans le dossier décompressé. Une fenêtre du Terminal s’ouvre et affiche l’adresse locale de Chronique (par exemple http://127.0.0.1:8642/), puis Chronique s’ouvre dans votre navigateur.',
    launchLinuxA: 'Ouvrez un terminal dans le dossier décompressé et lancez ',
    launchLinuxPermA:
      'Si le terminal répond « Permission denied », rendez les programmes exécutables : ',
    launchLinuxConsole:
      'Le terminal affiche l’adresse locale de Chronique (par exemple http://127.0.0.1:8642/), puis Chronique s’ouvre dans votre navigateur.',
    launchNoBrowserTerm:
      'Si le navigateur ne s’ouvre pas, copiez l’adresse affichée dans le terminal dans la barre d’adresse de votre navigateur. Le numéro de port peut différer si 8642 est déjà occupé.',
    launchKeepOpenTerm:
      'Laissez le terminal ouvert tant que vous utilisez Chronique ; fermez-le, ou appuyez sur Ctrl+C, pour arrêter Chronique.',
    h2: 'Premier lancement : l’avertissement de Windows',
    h3: 'Choisir vos parties',
    h4: 'Sauvegardes Ironman',
    h5: 'Biographies par IA',
    h6: 'Partager votre chronique',
  },
  en: {
    docTitle: 'Installing Chronique — Chronique',
    pageTitle: 'Installing Chronique',
    lead:
      'Chronique installs as a simple program on Windows, macOS or Linux. Choose your system: the steps adapt.',
    osLabel: 'Your system',
    osLabelText: 'Your system:',
    downloadA: 'Download the file ',
    downloadB: ' from ',
    downloadLink: 'the latest release',
    downloadC: ' on GitHub.',
    downloadUnzip:
      'Unzip it (right click > “Extract All…”); do not run the executable from inside the zip.',
    downloadUnzipMac: 'Unzip it by double-clicking it in the Finder.',
    downloadUnzipLinux: 'Unzip it, for example with the unzip command.',
    downloadKeepA: 'Keep the ',
    downloadKeepB: ' folder next to ',
    downloadKeepC: ': the executable needs it to display Chronique.',
    downloadOs: 'The Windows version works on 64-bit Windows.',
    downloadOsMac:
      'This version is for Macs with Apple silicon (M1 and later); Intel Macs are not supported.',
    downloadOsLinux:
      'This version is for 64-bit (x86-64) PCs running a recent distribution: Ubuntu 22.04 or equivalent, or newer.',
    newA: 'The macOS and Linux versions are new and still little tested: ',
    newLink: 'please report any problem on GitHub',
    newB: '.',
    smartA: 'On the first launch of ',
    smartB:
      ', Windows may show “Windows protected your PC” and the message “Microsoft Defender SmartScreen prevented an unrecognized app from starting”.',
    smartWhy:
      'This message appears because Chronique is a small independent project whose executable is not signed with a paid certificate; it does not report a detected virus.',
    smartShotAlt: '“Windows protected your PC” window, with an arrow pointing at the “More info” link.',
    smartShotCaption: 'Click “More info” (here in French: « Informations complémentaires »), not “Don’t run”.',
    smartStep1:
      'Click the “More info” link below the message. The only visible button, “Don’t run”, would close the window without starting Chronique.',
    smartStep2:
      'The window then shows “App: chronique.exe” and “Publisher: Unknown publisher”. Check that the app name is chronique.exe.',
    smartStep3: 'A “Run anyway” button appears at the bottom, next to “Don’t run”: click it.',
    smartOnce: 'Windows does not ask again for this file.',
    smartUnblockA:
      'Another option, before unzipping: right click the zip > Properties > tick “Unblock” > OK. ',
    smartUnblockB:
      'Only do this for a file downloaded from the official releases page.',
    hMac: 'Unblocking Chronique on macOS',
    macWhy:
      'macOS blocks downloaded programs that are not signed by a developer registered with Apple: without this step, it refuses to open Chronique and says that Apple cannot check it is free of malware. As on Windows, this comes from the missing paid signature, not from a detected virus.',
    macStep1: 'Open Terminal (Applications > Utilities > Terminal).',
    macStep2A: 'Type ',
    macStep2B:
      '(with the trailing space), then drag the unzipped Chronique folder into the Terminal window: its path is added to the command.',
    macStep3: 'Press Enter. The command prints nothing when it succeeds.',
    macOnce:
      'This command removes the quarantine flag from Chronique and its two extraction programs. Do it only once per downloaded version.',
    macAlt:
      'Another option: try to open chronique, then go to System Settings > Privacy & Security and click “Open Anyway”. You will have to do it again for each of the two extraction programs during the first extraction: the command above is simpler.',
    chooseSettings:
      'On the Settings page, the game and save folders are detected automatically; otherwise, enter them yourself.',
    chooseSave:
      'Choose a save: Chronique extracts it, then builds the maps and coats of arms from your game files.',
    chooseSameCampaign:
      'The CK3 and EU4 parts of the same converted playthrough go into the same campaign.',
    chooseFolder: 'Everything is stored in ',
    chooseLinuxPicker:
      'To choose a folder, Chronique uses zenity or kdialog if they are installed; otherwise, it asks you to paste the folder’s path.',
    ironmanIntro: 'Only text saves can be read.',
    ironmanCk3A: 'CK3: start the game with the ',
    ironmanCk3B: ' option, load the save and let one month pass in game; it is then saved again as text.',
    ironmanEu4: 'EU4: play without Ironman.',
    aiText:
      'On the Settings page, choose a provider and enter your API key; it stays in your browser. ' +
      'Then, on a character’s page, click “Generate the biography”.',
    shareA: ' writes a static copy of the site, to host wherever you like (for example GitHub Pages). ',
    shareWarn: 'It contains the data of your save: publish it only if you are comfortable with that.',
    h1: 'Download',
    hLaunch: 'Launching Chronique',
    launchA: 'Double-click ',
    launchB: ' in the unzipped folder.',
    launchWarn:
      'The first time, Windows will probably show a warning on a blue background: the next section explains how to get past it.',
    launchConsole:
      'A black window opens and shows Chronique’s local address (for example http://127.0.0.1:8642/; the message is in French), then Chronique opens in your browser.',
    launchNoBrowser:
      'If the browser does not open, copy the address shown in the black window into your browser’s address bar. The port number may differ if 8642 is already in use.',
    launchKeepOpen:
      'Leave this window open while you use Chronique; close it to stop Chronique.',
    launchMac:
      'Double-click chronique in the unzipped folder. A Terminal window opens and shows Chronique’s local address (for example http://127.0.0.1:8642/; the message is in French), then Chronique opens in your browser.',
    launchLinuxA: 'Open a terminal in the unzipped folder and run ',
    launchLinuxPermA: 'If the terminal answers “Permission denied”, make the programs executable: ',
    launchLinuxConsole:
      'The terminal shows Chronique’s local address (for example http://127.0.0.1:8642/; the message is in French), then Chronique opens in your browser.',
    launchNoBrowserTerm:
      'If the browser does not open, copy the address shown in the terminal into your browser’s address bar. The port number may differ if 8642 is already in use.',
    launchKeepOpenTerm:
      'Leave the terminal open while you use Chronique; close it, or press Ctrl+C, to stop Chronique.',
    h2: 'First launch: the Windows warning',
    h3: 'Choosing your campaigns',
    h4: 'Ironman saves',
    h5: 'AI biographies',
    h6: 'Sharing your chronicle',
  },
});

const RELEASES_URL = 'https://github.com/linogaliana/CK3-history-extractor/releases/latest';
const ISSUES_URL = 'https://github.com/linogaliana/CK3-history-extractor/issues';

// Per-OS file names and commands (not translated).
const OS_INFO = {
  windows: { file: 'Chronique-<version>-windows-x64.zip', exe: 'chronique.exe', run: 'chronique.exe', dataDir: 'Documents\\Chronique\\' },
  macos: { file: 'Chronique-<version>-macos-arm64.zip', exe: 'chronique', run: './chronique', dataDir: '~/Documents/Chronique/' },
  linux: { file: 'Chronique-<version>-linux-x64.zip', exe: 'chronique', run: './chronique', dataDir: '~/Documents/Chronique/' },
};

// Selector buttons, in display order.
const OS_NAMES = [
  ['windows', 'Windows'],
  ['macos', 'macOS'],
  ['linux', 'Linux'],
];

const UNZIP_KEY = { windows: 'downloadUnzip', macos: 'downloadUnzipMac', linux: 'downloadUnzipLinux' };
const OS_REQUIREMENTS_KEY = { windows: 'downloadOs', macos: 'downloadOsMac', linux: 'downloadOsLinux' };

// Guesses the reader's OS from the browser; Windows is the fallback.
function detectOs() {
  const p = (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '').toLowerCase();
  if (p.includes('iphone') || p.includes('ipad') || p.includes('android')) return 'windows';
  if (p.includes('mac')) return 'macos';
  if (p.includes('linux') && !p.includes('android')) return 'linux';
  return 'windows';
}

// Keeps a file or command name in a <code> element.
function code(text) {
  return h('code', null, text);
}

// Selector of the reader's system; onSelect(key) is called when a button is clicked.
function osSelector(os, onSelect) {
  return h(
    'div',
    { class: 'install-os', role: 'group', 'aria-label': t('osLabel') },
    h('span', { class: 'install-os-label' }, t('osLabelText')),
    OS_NAMES.map(([key, name]) =>
      h(
        'button',
        {
          type: 'button',
          class: 'install-os-button',
          'data-os': key,
          'aria-pressed': String(key === os),
          onclick: () => onSelect(key),
        },
        name,
      ),
    ),
  );
}

// The whole article for one OS.
function buildArticle(os, onSelect) {
  const info = OS_INFO[os];
  const isWindows = os === 'windows';
  const isMac = os === 'macos';
  const isLinux = os === 'linux';

  const download = section(
    t('h1'),
    h(
      'p',
      null,
      t('downloadA'),
      code(info.file),
      t('downloadB'),
      h('a', { href: RELEASES_URL, target: '_blank', rel: 'noopener' }, t('downloadLink')),
      t('downloadC'),
    ),
    h('p', null, t(UNZIP_KEY[os])),
    h(
      'p',
      null,
      t('downloadKeepA'),
      code('site'),
      t('downloadKeepB'),
      code(info.exe),
      t('downloadKeepC'),
    ),
    h('p', null, t(OS_REQUIREMENTS_KEY[os])),
    isWindows
      ? null
      : h(
          'p',
          null,
          t('newA'),
          h('a', { href: ISSUES_URL, target: '_blank', rel: 'noopener' }, t('newLink')),
          t('newB'),
        ),
  );

  const unblockMac = isMac
    ? section(
        t('hMac'),
        h('p', null, t('macWhy')),
        h(
          'ol',
          null,
          h('li', null, t('macStep1')),
          h('li', null, t('macStep2A'), code('xattr -dr com.apple.quarantine '), t('macStep2B')),
          h('li', null, t('macStep3')),
        ),
        h('p', null, t('macOnce')),
        h('p', null, t('macAlt')),
        h('p', null, t('smartUnblockB')),
      )
    : null;

  const launch = isWindows
    ? section(
        t('hLaunch'),
        h('p', null, t('launchA'), code('chronique.exe'), t('launchB')),
        h('p', null, t('launchWarn')),
        h('p', null, t('launchConsole')),
        h('p', null, t('launchNoBrowser')),
        h('p', null, t('launchKeepOpen')),
      )
    : isMac
      ? section(
          t('hLaunch'),
          h('p', null, t('launchMac')),
          h('p', null, t('launchNoBrowserTerm')),
          h('p', null, t('launchKeepOpenTerm')),
        )
      : section(
          t('hLaunch'),
          h('p', null, t('launchLinuxA'), code(info.run), '.'),
          h('p', null, t('launchLinuxPermA'), code('chmod +x chronique ck3_history_extractor eu4_history_extractor')),
          h('p', null, t('launchLinuxConsole')),
          h('p', null, t('launchNoBrowserTerm')),
          h('p', null, t('launchKeepOpenTerm')),
        );

  const smartscreen = isWindows
    ? section(
        t('h2'),
        h('p', null, t('smartA'), code('chronique.exe'), t('smartB')),
        h('p', null, t('smartWhy')),
        h(
          'figure',
          { class: 'install-figure' },
          h('img', {
            src: smartscreenShot,
            alt: t('smartShotAlt'),
            width: 653,
            height: 496,
            loading: 'lazy',
          }),
          h('figcaption', null, t('smartShotCaption')),
        ),
        h(
          'ol',
          null,
          h('li', null, t('smartStep1')),
          h('li', null, t('smartStep2')),
          h('li', null, t('smartStep3')),
        ),
        h('p', null, t('smartOnce')),
        h('p', null, t('smartUnblockA'), t('smartUnblockB')),
      )
    : null;

  const choose = section(
    t('h3'),
    h('p', null, t('chooseSettings')),
    h('p', null, t('chooseSave')),
    h('p', null, t('chooseSameCampaign')),
    h('p', null, t('chooseFolder'), code(info.dataDir)),
    isLinux ? h('p', null, t('chooseLinuxPicker')) : null,
  );

  return article(
    t('pageTitle'),
    // The selector comes just after the lead.
    { lead: [h('p', null, t('lead')), osSelector(os, onSelect)] },
    download,
    unblockMac,
    launch,
    smartscreen,
    choose,
    section(
      t('h4'),
      h('p', null, t('ironmanIntro')),
      h(
        'ul',
        null,
        h('li', null, t('ironmanCk3A'), code('-debug_mode'), t('ironmanCk3B')),
        h('li', null, t('ironmanEu4')),
      ),
    ),
    section(t('h5'), h('p', null, t('aiText'))),
    section(
      t('h6'),
      h('p', null, code(`${info.run} --export-site <dossier>`), t('shareA'), t('shareWarn')),
    ),
  );
}

export async function render(root) {
  document.title = t('docTitle');

  const holder = h('div', null);
  root.append(holder);

  let os = detectOs();

  const select = (key) => {
    os = key;
    draw();
    holder.querySelector(`.install-os-button[data-os="${key}"]`)?.focus();
  };

  const draw = () => {
    holder.replaceChildren(buildArticle(os, select));
  };

  draw();
}
