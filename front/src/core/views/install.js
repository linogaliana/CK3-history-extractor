// Installation page "Installer Chronique" / "Installing Chronique" (route #/installation).
// Static text only: how to download, launch and unblock the Windows executable (SmartScreen warning included), and what it does on first use.
import { h, article, section } from '../ui.js';
import { makeT } from '../i18n.js';
import './install.css';
import smartscreenShot from './img/smartscreen-fr.png';

const t = makeT({
  fr: {
    docTitle: 'Installer Chronique — Chronique',
    pageTitle: 'Installer Chronique',
    lead:
      'Chronique s’installe comme un simple exécutable Windows. Ces étapes vont du téléchargement à la première partie convertie.',
    // 1. Download
    downloadA: 'Téléchargez le fichier ',
    downloadFile: 'Chronique-<version>-windows-x64.zip',
    downloadB: ' depuis ',
    downloadLink: 'la dernière version',
    downloadC: ' sur GitHub.',
    downloadUnzip:
      'Décompressez-le (clic droit > « Extraire tout… ») ; ne lancez pas l’exécutable depuis l’intérieur du zip.',
    downloadKeepA: 'Gardez le dossier ',
    downloadKeepB: ' à côté de ',
    downloadKeepC: ' : l’exécutable en a besoin pour afficher Chronique.',
    downloadOs: 'Chronique fonctionne uniquement sous Windows 64 bits.',
    // 2. SmartScreen
    smartA: 'Au premier lancement de ',
    smartFile: 'chronique.exe',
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
    // 3. Choosing campaigns
    chooseSettings:
      'Sur la page Paramètres, les dossiers des jeux et des sauvegardes sont détectés automatiquement ; sinon, indiquez-les.',
    chooseSave:
      'Choisissez une sauvegarde : Chronique l’extrait, puis construit les cartes et les blasons à partir des fichiers de votre jeu.',
    chooseSameCampaign:
      'Les parties CK3 et EU4 d’une même partie convertie vont dans la même campagne.',
    chooseFolder: 'Tout est rangé dans ',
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
      'Chronique installs as a simple Windows executable. These steps go from the download to the first converted campaign.',
    downloadA: 'Download the file ',
    downloadFile: 'Chronique-<version>-windows-x64.zip',
    downloadB: ' from ',
    downloadLink: 'the latest release',
    downloadC: ' on GitHub.',
    downloadUnzip:
      'Unzip it (right click > “Extract All…”); do not run the executable from inside the zip.',
    downloadKeepA: 'Keep the ',
    downloadKeepB: ' folder next to ',
    downloadKeepC: ': the executable needs it to display Chronique.',
    downloadOs: 'Chronique works only on 64-bit Windows.',
    smartA: 'On the first launch of ',
    smartFile: 'chronique.exe',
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
    chooseSettings:
      'On the Settings page, the game and save folders are detected automatically; otherwise, enter them yourself.',
    chooseSave:
      'Choose a save: Chronique extracts it, then builds the maps and coats of arms from your game files.',
    chooseSameCampaign:
      'The CK3 and EU4 parts of the same converted playthrough go into the same campaign.',
    chooseFolder: 'Everything is stored in ',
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
    h2: 'First launch: the Windows warning',
    h3: 'Choosing your campaigns',
    h4: 'Ironman saves',
    h5: 'AI biographies',
    h6: 'Sharing your chronicle',
  },
});

const RELEASES_URL = 'https://github.com/linogaliana/CK3-history-extractor/releases/latest';

// Keeps a file or command name in a <code> element.
function code(text) {
  return h('code', null, text);
}

export async function render(root) {
  document.title = t('docTitle');

  root.append(
    article(
      t('pageTitle'),
      { lead: h('p', null, t('lead')) },
      section(
        t('h1'),
        h(
          'p',
          null,
          t('downloadA'),
          code(t('downloadFile')),
          t('downloadB'),
          h('a', { href: RELEASES_URL, target: '_blank', rel: 'noopener' }, t('downloadLink')),
          t('downloadC'),
        ),
        h('p', null, t('downloadUnzip')),
        h(
          'p',
          null,
          t('downloadKeepA'),
          code('site'),
          t('downloadKeepB'),
          code(t('smartFile')),
          t('downloadKeepC'),
        ),
        h('p', null, t('downloadOs')),
      ),
      section(
        t('hLaunch'),
        h('p', null, t('launchA'), code(t('smartFile')), t('launchB')),
        h('p', null, t('launchWarn')),
        h('p', null, t('launchConsole')),
        h('p', null, t('launchNoBrowser')),
        h('p', null, t('launchKeepOpen')),
      ),
      section(
        t('h2'),
        h('p', null, t('smartA'), code(t('smartFile')), t('smartB')),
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
      ),
      section(
        t('h3'),
        h('p', null, t('chooseSettings')),
        h('p', null, t('chooseSave')),
        h('p', null, t('chooseSameCampaign')),
        h('p', null, t('chooseFolder'), code('Documents\\Chronique\\')),
      ),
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
        h('p', null, code('chronique.exe --export-site <dossier>'), t('shareA'), t('shareWarn')),
      ),
    ),
  );
}
