// Installation page "Installer Chronique" / "Installing Chronique" (route #/installation).
// Numbered steps per OS (Windows, macOS, Linux): download, unblock (macOS, Windows warning), launch, choosing a save, and other topics. The OS selector defaults to the one detected from the browser.
import { h, article, section, subsection } from '../ui.js';
import { makeT } from '../i18n.js';
import './install.css';
import smartscreenShot from './img/smartscreen-fr.png';

const t = makeT({
  fr: {
    docTitle: 'Installer Chronique — Chronique',
    pageTitle: 'Installer Chronique',
    lead: 'Chronique est un petit programme qui tourne sur votre ordinateur et s’affiche dans votre navigateur. L’installation prend environ cinq minutes.',
    osLabel: 'Votre système',
    osHint: 'Détecté d’après votre navigateur ; cliquez pour changer.',
    copy: 'Copier',
    copied: 'Copié',
    otherWay: 'Autre méthode',
    hDownload: 'Télécharger',
    dlA: 'Téléchargez ',
    dlB: ' depuis ',
    dlLink: 'la dernière version sur GitHub',
    dlC: '.',
    dlUnzipWin: 'Décompressez-le : clic droit > « Extraire tout… ». Ne lancez rien depuis l’intérieur du zip.',
    dlUnzipMac: 'Décompressez-le en double-cliquant dessus dans le Finder.',
    dlUnzipLinux: 'Décompressez-le, par exemple avec `unzip`.',
    reqWin: 'Pour Windows 64 bits.',
    reqMac: 'Pour les Mac à puce Apple (M1 ou plus récent) ; les Mac Intel ne sont pas pris en charge.',
    reqLinux: 'Pour les PC 64 bits sous une distribution récente (Ubuntu 22.04 ou plus récent).',
    keepSite: ({ exe }) => `Le dossier \`site\` doit rester à côté de \`${exe}\`.`,
    newA: 'Versions récentes et peu testées : ',
    newLink: 'signalez tout problème sur GitHub',
    newB: '.',
    hMac: 'Débloquer Chronique (une seule fois)',
    macIntro: 'macOS refuse d’ouvrir les programmes qui ne sont pas signés par Apple. Retirez ce blocage une fois :',
    macStep1: 'Ouvrez le Terminal (Applications > Utilitaires > Terminal).',
    macStep2: 'Tapez ou copiez cette commande, sans appuyer sur Entrée :',
    macStep3: 'Faites glisser le dossier Chronique dans la fenêtre du Terminal, puis appuyez sur Entrée. Rien ne s’affiche : c’est normal.',
    whyMacTitle: 'Pourquoi ce blocage ?',
    whyWinTitle: 'Pourquoi cet avertissement ?',
    why: 'Chronique n’est pas signé avec un certificat payant. Ce n’est pas une détection de virus. Ne le faites que pour un fichier téléchargé depuis la page officielle des versions.',
    macAlt: 'Essayez d’ouvrir `chronique`, puis allez dans Réglages Système > Confidentialité et sécurité et cliquez sur « Ouvrir quand même ». Il faudra recommencer pour les deux programmes d’extraction lors de la première extraction.',
    hLaunch: 'Lancer Chronique',
    winLaunch1: 'Double-cliquez sur `chronique.exe`.',
    winLaunch2: 'La première fois, Windows affiche un avertissement sur fond bleu : passez-le comme indiqué dans la section suivante.',
    winLaunch3: 'Une fenêtre noire s’ouvre, puis Chronique s’affiche dans votre navigateur.',
    winKeep: 'Laissez la fenêtre noire ouverte : la fermer arrête Chronique.',
    winNoBrowser: 'Le navigateur ne s’ouvre pas ? Copiez dans votre navigateur l’adresse affichée dans la fenêtre noire (par exemple `http://127.0.0.1:8642/`).',
    macLaunch1: 'Double-cliquez sur `chronique` dans le dossier Chronique.',
    macLaunch2: 'Une fenêtre du Terminal s’ouvre, puis Chronique s’affiche dans votre navigateur.',
    linuxLaunch1: 'Ouvrez un terminal dans le dossier Chronique.',
    linuxLaunch2: 'Lancez :',
    linuxLaunch3: 'Chronique s’affiche dans votre navigateur.',
    linuxPerm: '« Permission denied » ? Rendez d’abord les programmes exécutables :',
    termKeep: 'Laissez le terminal ouvert : le fermer, ou appuyer sur Ctrl+C, arrête Chronique.',
    termNoBrowser: 'Le navigateur ne s’ouvre pas ? Copiez dans votre navigateur l’adresse affichée dans le terminal (par exemple `http://127.0.0.1:8642/`).',
    hWarn: 'L’avertissement de Windows',
    warnIntro: 'Au premier lancement, Windows affiche « Windows a protégé votre ordinateur ».',
    smartShotAlt:
      'Fenêtre « Windows a protégé votre ordinateur », avec une flèche vers le lien « Informations complémentaires ».',
    smartShotCaption: 'Cliquez sur « Informations complémentaires », pas sur « Ne pas exécuter ».',
    warnStep1: 'Cliquez sur le lien « Informations complémentaires », sous le texte. N’utilisez pas le bouton « Ne pas exécuter ».',
    warnStep2: 'Vérifiez que l’application indiquée est `chronique.exe`.',
    warnStep3: 'Cliquez sur « Exécuter quand même », qui apparaît en bas.',
    warnOnce: 'Windows ne le redemandera plus pour ce fichier.',
    winAlt: 'Avant de décompresser : clic droit sur le zip > Propriétés > cocher « Débloquer » > OK.',
    hChoose: 'Choisir une partie',
    choose1: 'Dans Chronique, ouvrez la page Paramètres. Les dossiers du jeu et des sauvegardes y sont détectés automatiquement ; sinon, choisissez-les.',
    choose2: 'Choisissez une sauvegarde : Chronique l’extrait, puis dessine les cartes et les blasons à partir des fichiers de votre jeu.',
    chooseLinux: 'Pour choisir un dossier, Chronique utilise `zenity` ou `kdialog` ; si aucun n’est installé, collez le chemin du dossier.',
    chooseNote: ({ dir }) =>
      `Les parties CK3 et EU4 d’une même partie convertie vont dans la même campagne. Tout est rangé dans \`${dir}\`.`,
    hMore: 'Bon à savoir',
    hIronman: 'Sauvegardes Ironman',
    ironmanIntro: 'Seules les sauvegardes en texte sont lisibles.',
    ironmanCk3: 'CK3 : lancez le jeu avec l’option `-debug_mode`, chargez la sauvegarde et laissez passer un mois : elle est réenregistrée en texte.',
    ironmanEu4: 'EU4 : jouez sans Ironman.',
    hAi: 'Biographies par IA',
    aiText: 'Dans la page Paramètres, choisissez un fournisseur et saisissez votre clé d’API, qui reste dans votre navigateur. Sur la page d’un personnage, cliquez ensuite sur « Générer la biographie ».',
    hShare: 'Partager votre chronique',
    shareText: 'Cette commande écrit une copie statique du site, à héberger où vous voulez (par exemple GitHub Pages) :',
    shareFolder: 'dossier',
    shareWarn: 'Cette copie contient les données de votre sauvegarde : ne la publiez que si cela vous convient.',
  },
  en: {
    docTitle: 'Installing Chronique — Chronique',
    pageTitle: 'Installing Chronique',
    lead: 'Chronique is a small program that runs on your computer and shows up in your browser. Installing it takes about five minutes.',
    osLabel: 'Your system',
    osHint: 'Detected from your browser; click to change.',
    copy: 'Copy',
    copied: 'Copied',
    otherWay: 'Another way',
    hDownload: 'Download',
    dlA: 'Download ',
    dlB: ' from ',
    dlLink: 'the latest release on GitHub',
    dlC: '.',
    dlUnzipWin: 'Unzip it: right click > “Extract All…”. Do not run anything from inside the zip.',
    dlUnzipMac: 'Unzip it by double-clicking it in the Finder.',
    dlUnzipLinux: 'Unzip it, for example with `unzip`.',
    reqWin: 'For 64-bit Windows.',
    reqMac: 'For Macs with Apple silicon (M1 or later); Intel Macs are not supported.',
    reqLinux: 'For 64-bit PCs running a recent distribution (Ubuntu 22.04 or later).',
    keepSite: ({ exe }) => `Keep the \`site\` folder next to \`${exe}\`.`,
    newA: 'New and little-tested builds: ',
    newLink: 'please report any problem on GitHub',
    newB: '.',
    hMac: 'Unblock Chronique (once)',
    macIntro: 'macOS refuses to open programs that are not signed by Apple. Remove this block once:',
    macStep1: 'Open Terminal (Applications > Utilities > Terminal).',
    macStep2: 'Type or copy this command, without pressing Enter:',
    macStep3: 'Drag the Chronique folder into the Terminal window, then press Enter. Nothing is printed: that is normal.',
    whyMacTitle: 'Why this block?',
    whyWinTitle: 'Why this warning?',
    why: 'Chronique is not signed with a paid certificate. This is not a virus detection. Only do this for a file downloaded from the official releases page.',
    macAlt: 'Try to open `chronique`, then go to System Settings > Privacy & Security and click “Open Anyway”. You will have to do it again for the two extraction programs at the first extraction.',
    hLaunch: 'Start Chronique',
    winLaunch1: 'Double-click `chronique.exe`.',
    winLaunch2: 'The first time, Windows shows a warning on a blue background: get past it as shown in the next section.',
    winLaunch3: 'A black window opens, then Chronique shows up in your browser.',
    winKeep: 'Keep the black window open: closing it stops Chronique.',
    winNoBrowser: 'The browser does not open? Copy the address shown in the black window (for example `http://127.0.0.1:8642/`) into your browser.',
    macLaunch1: 'Double-click `chronique` in the Chronique folder.',
    macLaunch2: 'A Terminal window opens, then Chronique shows up in your browser.',
    linuxLaunch1: 'Open a terminal in the Chronique folder.',
    linuxLaunch2: 'Run:',
    linuxLaunch3: 'Chronique shows up in your browser.',
    linuxPerm: '“Permission denied”? First make the programs executable:',
    termKeep: 'Keep the terminal open: closing it, or pressing Ctrl+C, stops Chronique.',
    termNoBrowser: 'The browser does not open? Copy the address shown in the terminal (for example `http://127.0.0.1:8642/`) into your browser.',
    hWarn: 'The Windows warning',
    warnIntro: 'On the first launch, Windows shows “Windows protected your PC”.',
    smartShotAlt: '“Windows protected your PC” window, with an arrow pointing at the “More info” link.',
    smartShotCaption: 'Click “More info” (here in French: « Informations complémentaires »), not “Don’t run”.',
    warnStep1: 'Click the “More info” link below the text. Do not use the “Don’t run” button.',
    warnStep2: 'Check that the app shown is `chronique.exe`.',
    warnStep3: 'Click “Run anyway”, which appears at the bottom.',
    warnOnce: 'Windows will not ask again for this file.',
    winAlt: 'Before unzipping: right click the zip > Properties > tick “Unblock” > OK.',
    hChoose: 'Pick a save',
    choose1: 'In Chronique, open the Settings page. The game and save folders are detected automatically; otherwise, choose them.',
    choose2: 'Pick a save: Chronique extracts it, then draws the maps and coats of arms from your game files.',
    chooseLinux: 'To choose a folder, Chronique uses `zenity` or `kdialog`; if neither is installed, paste the folder’s path.',
    chooseNote: ({ dir }) =>
      `The CK3 and EU4 parts of the same converted playthrough go into the same campaign. Everything is stored in \`${dir}\`.`,
    hMore: 'Good to know',
    hIronman: 'Ironman saves',
    ironmanIntro: 'Only text saves can be read.',
    ironmanCk3: 'CK3: start the game with the `-debug_mode` option, load the save and let one month pass: it is saved again as text.',
    ironmanEu4: 'EU4: play without Ironman.',
    hAi: 'AI biographies',
    aiText: 'On the Settings page, choose a provider and enter your API key, which stays in your browser. Then, on a character’s page, click “Generate the biography”.',
    hShare: 'Share your chronicle',
    shareText: 'This command writes a static copy of the site, to host wherever you like (for example GitHub Pages):',
    shareFolder: 'folder',
    shareWarn: 'This copy contains your save’s data: publish it only if you are comfortable with that.',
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

const UNZIP_KEY = { windows: 'dlUnzipWin', macos: 'dlUnzipMac', linux: 'dlUnzipLinux' };
const REQUIREMENTS_KEY = { windows: 'reqWin', macos: 'reqMac', linux: 'reqLinux' };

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

// Splits text on `backtick pairs`: the quoted parts become <code>, the rest stays text.
function rich(text) {
  return text
    .split(/`([^`]*)`/)
    .map((part, i) => (i % 2 === 1 ? code(part) : part))
    .filter((part) => part !== '');
}

// Copy button for a command; omitted when the clipboard API is unavailable.
function copyButton(text) {
  if (navigator.clipboard === undefined) return null;
  return h(
    'button',
    {
      type: 'button',
      class: 'install-copy',
      onclick: (event) => {
        const button = event.currentTarget;
        navigator.clipboard
          .writeText(text)
          .then(() => {
            button.textContent = t('copied');
            setTimeout(() => {
              button.textContent = t('copy');
            }, 1500);
          })
          .catch(() => {});
      },
    },
    t('copy'),
  );
}

// Command in a copyable block.
function cmd(text) {
  return h('div', { class: 'install-cmd' }, h('pre', null, h('code', null, text)), copyButton(text));
}

// Explanation (kind 'info') or warning (kind 'warn') box.
function note(kind, title, ...children) {
  return h(
    'div',
    { class: `install-note install-note-${kind}` },
    title ? h('p', { class: 'install-note-title' }, title) : null,
    ...children,
  );
}

// Collapsible secondary content.
function more(summary, ...children) {
  return h('details', { class: 'install-more' }, h('summary', null, summary), ...children);
}

// Numbered steps.
function steps(...items) {
  return h('ol', { class: 'install-steps' }, ...items);
}

// Selector of the reader's system; onSelect(key) is called when a button is clicked.
function osSelector(os, onSelect) {
  return h(
    'div',
    { class: 'install-os' },
    h('span', { class: 'install-os-label' }, t('osLabel')),
    h(
      'div',
      { class: 'install-os-buttons', role: 'group', 'aria-label': t('osLabel') },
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
    ),
    h('span', { class: 'install-os-hint muted' }, t('osHint')),
  );
}

// The whole article for one OS.
function buildArticle(os, onSelect) {
  const info = OS_INFO[os];
  const isWindows = os === 'windows';
  const isMac = os === 'macos';
  const isLinux = os === 'linux';

  const download = section(
    t('hDownload'),
    steps(
      h(
        'li',
        null,
        t('dlA'),
        code(info.file),
        t('dlB'),
        h('a', { href: RELEASES_URL, target: '_blank', rel: 'noopener' }, t('dlLink')),
        t('dlC'),
      ),
      h('li', null, rich(t(UNZIP_KEY[os]))),
    ),
    h('p', { class: 'muted' }, t(REQUIREMENTS_KEY[os]), ' ', rich(t('keepSite', { exe: info.exe }))),
    isWindows
      ? null
      : note(
          'warn',
          null,
          h(
            'p',
            null,
            t('newA'),
            h('a', { href: ISSUES_URL, target: '_blank', rel: 'noopener' }, t('newLink')),
            t('newB'),
          ),
        ),
  );

  const unblockMac = isMac
    ? section(
        t('hMac'),
        h('p', null, t('macIntro')),
        steps(
          h('li', null, t('macStep1')),
          h('li', null, t('macStep2'), cmd('xattr -dr com.apple.quarantine ')),
          h('li', null, t('macStep3')),
        ),
        note('info', t('whyMacTitle'), h('p', null, t('why'))),
        more(t('otherWay'), h('p', null, rich(t('macAlt')))),
      )
    : null;

  const launch = isWindows
    ? section(
        t('hLaunch'),
        steps(
          h('li', null, rich(t('winLaunch1'))),
          h('li', null, t('winLaunch2')),
          h('li', null, t('winLaunch3')),
        ),
        h('p', null, t('winKeep')),
        h('p', { class: 'muted' }, rich(t('winNoBrowser'))),
      )
    : isMac
      ? section(
          t('hLaunch'),
          steps(h('li', null, rich(t('macLaunch1'))), h('li', null, t('macLaunch2'))),
          h('p', null, t('termKeep')),
          h('p', { class: 'muted' }, rich(t('termNoBrowser'))),
        )
      : section(
          t('hLaunch'),
          steps(
            h('li', null, t('linuxLaunch1')),
            h('li', null, t('linuxLaunch2'), cmd(info.run)),
            h('li', null, t('linuxLaunch3')),
          ),
          h('p', null, t('termKeep')),
          h('p', { class: 'muted' }, rich(t('termNoBrowser'))),
          h('p', null, t('linuxPerm')),
          cmd('chmod +x chronique ck3_history_extractor eu4_history_extractor'),
        );

  const smartscreen = isWindows
    ? section(
        t('hWarn'),
        h('p', null, t('warnIntro')),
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
        steps(
          h('li', null, t('warnStep1')),
          h('li', null, rich(t('warnStep2'))),
          h('li', null, t('warnStep3')),
        ),
        h('p', { class: 'muted' }, t('warnOnce')),
        note('info', t('whyWinTitle'), h('p', null, t('why'))),
        more(t('otherWay'), h('p', null, t('winAlt'))),
      )
    : null;

  const choose = section(
    t('hChoose'),
    steps(h('li', null, t('choose1')), h('li', null, t('choose2'))),
    isLinux ? h('p', null, rich(t('chooseLinux'))) : null,
    h('p', { class: 'muted' }, rich(t('chooseNote', { dir: info.dataDir }))),
  );

  const extras = section(
    t('hMore'),
    subsection(
      t('hIronman'),
      h('p', null, t('ironmanIntro')),
      h('ul', null, h('li', null, rich(t('ironmanCk3'))), h('li', null, t('ironmanEu4'))),
    ),
    subsection(t('hAi'), h('p', null, t('aiText'))),
    subsection(
      t('hShare'),
      h('p', null, t('shareText')),
      cmd(`${info.run} --export-site <${t('shareFolder')}>`),
      note('warn', null, h('p', null, t('shareWarn'))),
    ),
  );

  return article(
    t('pageTitle'),
    // The lead and the system selector sit above the steps.
    { lead: [h('p', null, t('lead')), osSelector(os, onSelect)] },
    download,
    unblockMac,
    launch,
    smartscreen,
    choose,
    extras,
  );
}

export async function render(root) {
  document.title = t('docTitle');

  const holder = h('div', { class: 'install' });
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
