// Launcher page "Paramètres" / "Settings" (route #/parameters): active campaign, per-game detection and
// folders, saves, extraction and job progress. Only reachable when the launcher API is present (see main.js).
// The file keeps its historical name; the route used to be #/sauvegardes and main.js still redirects it.
import './saves.css';
import { h, article, section, wikitable, errorBox, ckDate } from '../ui.js';
import { GAME_INFO } from '../games.js';
import { llmSettingsPanel } from '../llm.js';
import { makeT, fmtNum, locale } from '../i18n.js';
import {
  fetchLauncherStatus,
  getSaves,
  startExtract,
  activateCampaign,
  saveSettings,
  pickFolder,
  getJob,
} from '../launcher.js';

const t = makeT({
  fr: {
    docTitle: 'Paramètres — Chronique',
    pageTitle: 'Paramètres',
    tagline: 'Gestion des sauvegardes et des campagnes.',
    sizeMb: '{size} Mo',
    binaryNote:
      'Format binaire (ironman) : non pris en charge. Voir la documentation pour obtenir une sauvegarde en texte.',
    modifiedOn: 'modifiée le {date}',
    inCampaign: ' dans la campagne « {campaign} »',
    assetsTitle: 'Génération des images : {target}',
    extractTitle: 'Extraction : {target}',
    running: 'En cours…',
    assetsDone: 'Images générées.',
    extractDone: 'Extraction terminée.',
    operationFailed: 'L’opération a échoué.',
    campaignName: 'Nom de la campagne',
    launchExtract: 'Lancer l’extraction',
    cancel: 'Annuler',
    campaignRequired: 'Indiquez un nom de campagne.',
    extractHelp:
      'Extraire dans une campagne existante remplace les données de ce jeu dans cette campagne ; ' +
      'les parties CK3 et EU4 d’une même partie convertie doivent aller dans la même campagne.',
    campaign: 'Campagne',
    noActiveCampaign: 'Aucune campagne active. Extrayez une sauvegarde pour commencer.',
    colGame: 'Jeu',
    colSave: 'Sauvegarde',
    colExtractedOn: 'Extraite le',
    colGameVersion: 'Version du jeu',
    noData: 'Aucune donnée',
    campaigns: 'Campagnes',
    active: 'Active',
    open: 'Ouvrir',
    autoDetect: 'Introuvable',
    folderValid: 'Dossier valide',
    folderInvalid: 'Dossier introuvable ou invalide',
    installFolder: 'Dossier d’installation',
    savesFolder: 'Dossier des sauvegardes',
    pickInstallTitle: ({ game }) => `Dossier d’installation de ${game}`,
    pickSaveTitle: ({ game }) => `Dossier des sauvegardes de ${game}`,
    choosing: 'Sélection en cours…',
    pickerHint: 'La fenêtre de sélection s’ouvre sur le bureau.',
    pickerPrompt: 'Le sélecteur de dossier n’est pas disponible sur ce système. Collez le chemin complet du dossier :',
    reset: 'Réinitialiser',
    extract: 'Extraire',
    gameDate: 'Date du jeu : {date}',
    olderSaves: ({ count }) =>
      count === 1 ? '+1 sauvegarde plus ancienne' : `+${count} sauvegardes plus anciennes`,
    binarySummary: ({ count }) =>
      count === 1
        ? '1 sauvegarde au format binaire (ironman), non prise en charge'
        : `${count} sauvegardes au format binaire (ironman), non prises en charge`,
    saveDirMissing: 'Dossier des sauvegardes introuvable : renseignez-le dans les réglages.',
    gameNotDetected: 'Jeu non détecté : renseignez ses dossiers dans les réglages.',
    noSaves: 'Aucune sauvegarde dans ce dossier.',
    extractNote: 'Chaque sauvegarde est extraite en français et en anglais.',
    launcherOnly: 'Cette page n’est disponible qu’avec le lanceur Chronique.',
    ironmanTitle: 'Sauvegardes Ironman non prises en charge',
    ironmanWarning:
      'Chronique ne lit que les sauvegardes au format texte. Les sauvegardes Ironman (format binaire) sont refusées. Pour Crusader Kings III, lancez le jeu en mode debug (option de lancement -debug_mode), chargez la sauvegarde et laissez passer un mois : le jeu la réenregistre en texte. Pour Europa Universalis IV, jouez une partie sans Ironman.',
    ironmanLink: 'Explications détaillées',
  },
  en: {
    docTitle: 'Settings — Chronique',
    pageTitle: 'Settings',
    tagline: 'Managing saves and campaigns.',
    sizeMb: '{size} MB',
    binaryNote:
      'Binary format (ironman): not supported. See the documentation to get a save in text format.',
    modifiedOn: 'modified {date}',
    inCampaign: ' in campaign “{campaign}”',
    assetsTitle: 'Generating images: {target}',
    extractTitle: 'Extraction: {target}',
    running: 'In progress…',
    assetsDone: 'Images generated.',
    extractDone: 'Extraction complete.',
    operationFailed: 'The operation failed.',
    campaignName: 'Campaign name',
    launchExtract: 'Start extraction',
    cancel: 'Cancel',
    campaignRequired: 'Enter a campaign name.',
    extractHelp:
      'Extracting into an existing campaign replaces this game’s data in that campaign; ' +
      'the CK3 and EU4 parts of the same converted playthrough must go into the same campaign.',
    campaign: 'Campaign',
    noActiveCampaign: 'No active campaign. Extract a save to get started.',
    colGame: 'Game',
    colSave: 'Save',
    colExtractedOn: 'Extracted on',
    colGameVersion: 'Game version',
    noData: 'No data',
    campaigns: 'Campaigns',
    active: 'Active',
    open: 'Open',
    autoDetect: 'Not found',
    folderValid: 'Valid folder',
    folderInvalid: 'Folder not found or invalid',
    installFolder: 'Installation folder',
    savesFolder: 'Saves folder',
    pickInstallTitle: ({ game }) => `Installation folder of ${game}`,
    pickSaveTitle: ({ game }) => `Saves folder of ${game}`,
    choosing: 'Choosing…',
    pickerHint: 'The folder dialog opens on the desktop.',
    pickerPrompt: 'The folder picker is not available on this system. Paste the full path of the folder:',
    reset: 'Reset',
    extract: 'Extract',
    gameDate: 'Game date: {date}',
    olderSaves: ({ count }) => (count === 1 ? '+1 older save' : `+${count} older saves`),
    binarySummary: ({ count }) =>
      count === 1
        ? '1 binary-format (ironman) save, not supported'
        : `${count} binary-format (ironman) saves, not supported`,
    saveDirMissing: 'Saves folder not found: enter it in the settings.',
    gameNotDetected: 'Game not detected: enter its folders in the settings.',
    noSaves: 'No saves in this folder.',
    extractNote: 'Each save is extracted in French and in English.',
    launcherOnly: 'This page is only available with the Chronique launcher.',
    ironmanTitle: 'Ironman saves are not supported',
    ironmanWarning:
      'Chronique only reads text saves. Ironman (binary) saves are refused. For Crusader Kings III, start the game in debug mode (launch option -debug_mode), load the save and let one month pass: the game saves it again as text. For Europa Universalis IV, play a non-Ironman game.',
    ironmanLink: 'Detailed explanation',
  },
});

// CK3 wiki section on debug mode, the way to turn an Ironman save into a text save.
const IRONMAN_HELP_URL = 'https://ck3.paradoxwikis.com/Console_commands#Debug_mode';

const GAME_ORDER = ['ck3', 'eu4'];
const POLL_MS = 1000;
const LOG_TAIL = 200;
const CAMPAIGN_MAX = 64;

function formatDate(unix) {
  if (unix === null || unix === undefined) return '—';
  return new Date(unix * 1000).toLocaleString(locale(), { dateStyle: 'long', timeStyle: 'short' });
}

function formatSize(bytes) {
  if (bytes === null || bytes === undefined) return '—';
  const mb = bytes / (1024 * 1024);
  return t('sizeMb', { size: fmtNum(mb, { maximumFractionDigits: 1 }) });
}

// In-game date in French ("5 février 1452"), or the raw string when it does not parse.
function gameDateLabel(raw) {
  const formatted = ckDate(raw);
  return formatted === '—' ? raw : formatted;
}

function isRunning(job) {
  return Boolean(job) && job.state === 'running';
}

// File name without its extension.
function baseName(file) {
  return file.replace(/\.[^.]+$/, '');
}

// Default campaign name for a save: file name without extension and trailing _YYYY_MM_DD, disallowed characters blanked.
function campaignFromSave(file) {
  const base = baseName(file)
    .replace(/_\d{4}_\d{2}_\d{2}$/, '')
    .replace(/[^\p{L}\p{N} _-]/gu, ' ')
    .trim()
    .slice(0, CAMPAIGN_MAX)
    .trim();
  return base;
}

// Default campaign name for a save with an in-game title: disallowed characters blanked, spaces collapsed.
function campaignFromTitle(title) {
  if (!title) return '';
  return title
    .replace(/[^\p{L}\p{N} _-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CAMPAIGN_MAX)
    .trim();
}

// Groups the saves of one game by playthrough, keeping the newest-first order: each group's first save is its newest.
// A save without a playthrough is a group of its own.
function groupSaves(saves) {
  const groups = new Map();
  for (const save of saves) {
    const key = save.playthrough ? `p:${save.playthrough}` : `f:${save.name}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(save);
  }
  return [...groups.values()];
}

function gameLabel(key) {
  return GAME_INFO[key]?.label ?? key;
}

// Page state shared by the handlers below. Each render() call owns one.
function createState(page) {
  return {
    page,
    status: null,
    panel: null,
    job: null,
    watchedId: null,
    timer: null,
  };
}

// Disables every action control (data-busy) while a job runs.
function setBusy(state, busy) {
  state.page.querySelectorAll('[data-busy]').forEach((el) => {
    el.disabled = busy;
  });
}

function renderJob(state, job) {
  const panel = state.panel;
  if (!panel) return;
  state.job = job ?? null;
  if (!job) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  panel.hidden = false;

  const target =
    job.kind === 'assets'
      ? gameLabel(job.game)
      : `${gameLabel(job.game)}${job.campaign ? t('inCampaign', { campaign: job.campaign }) : ''}`;
  const title = job.kind === 'assets' ? t('assetsTitle', { target }) : t('extractTitle', { target });

  let stateNode;
  if (job.state === 'running') {
    stateNode = h(
      'div',
      { class: 'saves-job-state' },
      h('span', { class: 'saves-spinner', 'aria-hidden': 'true' }),
      t('running'),
    );
  } else if (job.state === 'done') {
    stateNode = h(
      'div',
      { class: 'saves-job-state saves-job-done' },
      job.kind === 'assets' ? t('assetsDone') : t('extractDone'),
    );
  } else {
    stateNode = errorBox(new Error(job.error || t('operationFailed')));
  }

  const lines = (job.log ?? []).slice(-LOG_TAIL);
  panel.replaceChildren(
    h('h3', null, title),
    stateNode,
    lines.length ? h('pre', { class: 'saves-log' }, lines.join('\n')) : null,
  );
  const pre = panel.querySelector('.saves-log');
  if (pre) pre.scrollTop = pre.scrollHeight;
}

// Polls the job every second while it runs, updating only the job panel and the busy state.
function schedulePoll(state) {
  if (state.timer === null) state.timer = setTimeout(() => pollJob(state), POLL_MS);
}

async function pollJob(state) {
  state.timer = null;
  if (!state.page.isConnected) return; // the view was left

  let job;
  try {
    ({ job } = await getJob());
  } catch (err) {
    if (!state.page.isConnected) return;
    state.panel.hidden = false;
    state.panel.replaceChildren(errorBox(err));
    setBusy(state, false);
    return;
  }
  if (!state.page.isConnected) return;

  renderJob(state, job);
  setBusy(state, isRunning(job));
  if (isRunning(job)) {
    schedulePoll(state);
    return;
  }
  if (job && job.id === state.watchedId) {
    state.watchedId = null;
    if (job.state === 'done' && job.kind === 'extract') {
      // The site reads the new data at startup: go back to the encyclopedia and reload it.
      setTimeout(() => {
        window.location.hash = '#/';
        window.location.reload();
      }, 1500);
    } else if (job.state === 'done') {
      load(state);
    }
  }
}

// Starts watching a job the launcher just accepted.
function watchJob(state, job) {
  state.watchedId = job.id;
  renderJob(state, job);
  setBusy(state, true);
  schedulePoll(state);
}

function campaignDefault(status, save) {
  if (status.active_campaign) return status.active_campaign;
  return campaignFromTitle(save.title) || campaignFromSave(save.name);
}

function closeExtractForms(page) {
  page.querySelectorAll('.saves-extract-row').forEach((row) => row.remove());
}

// Inline extraction form, placed under the save row.
function openExtractForm(state, game, save, row) {
  const status = state.status;
  closeExtractForms(state.page);

  const extractRow = h('div', { class: 'saves-extract-row' });
  const input = h('input', {
    type: 'text',
    name: 'campaign',
    class: 'saves-input',
    list: 'saves-campaign-list',
    maxlength: CAMPAIGN_MAX,
    required: true,
    value: campaignDefault(status, save),
    'aria-label': t('campaignName'),
  });
  const error = h('div', { class: 'saves-form-error' });
  const submit = h('button', { type: 'submit', class: 'saves-button saves-button-primary', 'data-busy': '' }, t('launchExtract'));
  const cancel = h(
    'button',
    { type: 'button', class: 'saves-button', 'data-busy': '', onclick: () => extractRow.remove() },
    t('cancel'),
  );

  const form = h(
    'form',
    {
      class: 'saves-extract-form',
      onsubmit: async (event) => {
        event.preventDefault();
        const campaign = input.value.trim();
        error.replaceChildren();
        if (!campaign) {
          error.replaceChildren(errorBox(new Error(t('campaignRequired'))));
          return;
        }
        try {
          const { job } = await startExtract(game, save.name, campaign);
          extractRow.remove();
          watchJob(state, job);
        } catch (err) {
          error.replaceChildren(errorBox(err));
        }
      },
    },
    h('p', { class: 'muted saves-form-help' }, t('extractHelp')),
    h('label', { class: 'saves-field' }, h('span', null, t('campaign')), input),
    h('div', { class: 'saves-actions' }, submit, cancel),
    error,
  );

  extractRow.appendChild(form);
  row.after(extractRow);
  input.focus();
}

async function openCampaign(state, name, slot) {
  slot.replaceChildren();
  try {
    await activateCampaign(name);
    window.location.hash = '#/';
    window.location.reload();
  } catch (err) {
    slot.replaceChildren(errorBox(err));
  }
}

// Rows of one campaign: one per game. The name and the action cells span them (rowspan), so they are
// added to the first row only. A campaign without any game gets a single row of dashes.
function campaignRows(state, campaign, active, slot) {
  const isActive = campaign === active;
  const keys = GAME_ORDER.filter((key) => campaign.games?.[key]);
  const rowCount = Math.max(keys.length, 1);

  const name = h('td', { rowspan: rowCount }, isActive ? h('strong', null, campaign.name) : campaign.name);
  const action = h(
    'td',
    { rowspan: rowCount },
    isActive
      ? h('span', { class: 'muted' }, t('active'))
      : h(
          'button',
          {
            type: 'button',
            class: 'saves-button',
            'data-busy': '',
            onclick: () => openCampaign(state, campaign.name, slot),
          },
          t('open'),
        ),
  );

  const dataRows = keys.length
    ? keys.map((key) => {
        const data = campaign.games[key];
        return [gameLabel(key), data.save ?? '—', formatDate(data.extracted_at), data.game_version ?? '—'];
      })
    : [['—', '—', '—', '—']];

  return dataRows.map((cells, index) =>
    h(
      'tr',
      null,
      index === 0 ? name : null,
      cells.map((cell) => h('td', null, cell)),
      index === 0 ? action : null,
    ),
  );
}

// The single campaigns table: the active campaign first, then the others in their order.
function campaignSection(state, status) {
  const campaigns = status.campaigns ?? [];
  const active = campaigns.find((c) => c.name === status.active_campaign) ?? null;
  const slot = h('div', { class: 'saves-form-error' });
  const children = [];

  if (!active) children.push(h('p', { class: 'muted' }, t('noActiveCampaign')));

  if (campaigns.length > 0) {
    const ordered = active ? [active, ...campaigns.filter((c) => c !== active)] : campaigns;
    const table = wikitable(
      [t('campaign'), t('colGame'), t('colSave'), t('colExtractedOn'), t('colGameVersion'), ''],
      [],
    );
    table.classList.add('saves-campaigns');
    table.tBodies[0].append(...ordered.flatMap((c) => campaignRows(state, c, active, slot)));
    children.push(table);
  }

  children.push(slot);
  return section(t('campaigns'), ...children);
}

// One folder of one game: a button showing the current folder (or the automatic detection), a reset link,
// and the native folder dialog opened by the button. Each chosen folder is saved on its own.
// The reset link sends null, which puts the folder back to automatic detection.
function folderField(state, game, key, field, pickerTitle, error) {
  const current = game[field] ?? null;
  const shown = current ?? t('autoDetect');
  const pathNode = h('span', { class: current ? 'saves-folder-path' : 'saves-folder-path saves-folder-auto' }, shown);
  const hint = h('p', { class: 'muted saves-form-help', hidden: true }, t('pickerHint'));

  const button = h(
    'button',
    {
      type: 'button',
      class: 'saves-folder',
      title: shown,
      onclick: async () => {
        error.replaceChildren();
        button.disabled = true;
        reset.disabled = true;
        pathNode.textContent = t('choosing');
        hint.hidden = false;
        try {
          let path;
          try {
            ({ path } = await pickFolder(current, pickerTitle));
          } catch (err) {
            if (err.status !== 501) throw err;
            // No native picker on this system: the user pastes the path instead.
            path = window.prompt(t('pickerPrompt'), current ?? '')?.trim() || null;
          }
          if (path === null) return; // dialog cancelled or empty path: nothing to save
          await saveSettings({ games: { [key]: { [field]: path } } });
          await load(state);
        } catch (err) {
          error.replaceChildren(errorBox(err));
        } finally {
          // Restores the control after a cancel or an error; after a save, load() has replaced it anyway.
          button.disabled = false;
          reset.disabled = false;
          pathNode.textContent = shown;
          hint.hidden = true;
        }
      },
    },
    h('span', { class: 'saves-folder-icon', 'aria-hidden': 'true' }, '📁'),
    pathNode,
  );

  const reset = h(
    'button',
    {
      type: 'button',
      class: 'saves-link-button',
      onclick: async () => {
        error.replaceChildren();
        try {
          await saveSettings({ games: { [key]: { [field]: null } } });
          await load(state);
        } catch (err) {
          error.replaceChildren(errorBox(err));
        }
      },
    },
    t('reset'),
  );

  return h(
    'div',
    { class: 'saves-folder-field' },
    h(
      'div',
      { class: 'saves-field' },
      button,
      // Only a folder chosen by hand can be reset to automatic detection.
      game[field === 'install_dir' ? 'install_override' : 'save_override'] ? reset : null,
    ),
    hint,
  );
}

// Green check when the folder exists (and holds the game data for the install), red cross otherwise.
function statusMark(ok) {
  const title = ok ? t('folderValid') : t('folderInvalid');
  return h(
    'span',
    { class: ok ? 'saves-mark saves-mark-ok' : 'saves-mark saves-mark-bad', title, role: 'img', 'aria-label': title },
    ok ? '✓' : '✗',
  );
}

// The two folders of one game: label, status mark, folder control.
function folderTable(state, game, key, error) {
  const name = gameLabel(key);
  const rows = [
    {
      field: 'install_dir',
      label: t('installFolder'),
      ok: game.install_ok,
      pickerTitle: t('pickInstallTitle', { game: name }),
    },
    {
      field: 'save_dir',
      label: t('savesFolder'),
      ok: game.save_ok,
      pickerTitle: t('pickSaveTitle', { game: name }),
    },
  ];
  return h(
    'table',
    { class: 'wikitable saves-folders' },
    h(
      'tbody',
      null,
      rows.map(({ field, label, ok, pickerTitle }) =>
        h(
          'tr',
          null,
          h('th', { scope: 'row' }, label),
          h('td', null, statusMark(ok)),
          h('td', null, folderField(state, game, key, field, pickerTitle, error)),
        ),
      ),
    ),
  );
}

// One save as a row: title (or file name), meta line underneath, and its Extraire button.
function saveItem(state, key, save, older) {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'saves-button',
      'data-busy': '',
      onclick: (event) => openExtractForm(state, key, save, event.currentTarget.closest('.saves-item')),
    },
    t('extract'),
  );

  const meta = [];
  if (save.game_date) meta.push(t('gameDate', { date: gameDateLabel(save.game_date) }));
  meta.push(save.name, t('modifiedOn', { date: formatDate(save.modified) }), formatSize(save.size));

  return h(
    'div',
    { class: older ? 'saves-item saves-item-older' : 'saves-item' },
    h(
      'div',
      { class: 'saves-item-info' },
      h('div', { class: 'saves-item-title' }, save.title || baseName(save.name)),
      h('div', { class: 'saves-item-meta' }, meta.join(' · ')),
    ),
    h('div', { class: 'saves-item-action' }, button),
  );
}

// One playthrough: its newest save, and the older ones behind a toggle.
function playthroughGroup(state, key, group) {
  const [latest, ...older] = group;
  const children = [saveItem(state, key, latest, false)];

  if (older.length > 0) {
    const olderBox = h(
      'div',
      { class: 'saves-older', hidden: true },
      older.map((save) => saveItem(state, key, save, true)),
    );
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'saves-toggle',
        'aria-expanded': 'false',
        onclick: (event) => {
          const expand = olderBox.hidden;
          olderBox.hidden = !expand;
          event.currentTarget.setAttribute('aria-expanded', String(expand));
        },
      },
      t('olderSaves', { count: older.length }),
    );
    children.push(h('div', { class: 'saves-toggle-row' }, toggle), olderBox);
  }

  return h('div', { class: 'saves-group' }, children);
}

// Binary saves (ironman) cannot be extracted: one collapsed line at the end of the list, with the files underneath.
function binarySaves(saves) {
  const count = saves.length;
  return h(
    'details',
    { class: 'saves-binary' },
    h('summary', null, t('binarySummary', { count })),
    h('p', { class: 'saves-note' }, t('binaryNote')),
    h(
      'ul',
      { class: 'saves-binary-list' },
      saves.map((save) =>
        h('li', null, `${save.name} · ${t('modifiedOn', { date: formatDate(save.modified) })} · ${formatSize(save.size)}`),
      ),
    ),
  );
}

// Scrollable list of the playthroughs, so a long list does not push the other game out of view.
function saveList(state, key, game, result) {
  if (result.error) return errorBox(result.error);
  if (!result.dir) {
    const message = game.detected ? t('saveDirMissing') : t('gameNotDetected');
    return h('p', { class: 'muted' }, message);
  }
  if (result.saves.length === 0) return h('p', { class: 'muted' }, t('noSaves'));
  const binary = result.saves.filter((save) => save.format === 'binary');
  const text = result.saves.filter((save) => save.format !== 'binary');
  return h(
    'div',
    { class: 'saves-list-scroll' },
    h('div', { class: 'saves-list' }, groupSaves(text).map((group) => playthroughGroup(state, key, group))),
    binary.length > 0 ? binarySaves(binary) : null,
  );
}

// One column of the grid: one game.
function gameColumn(state, key, status, result) {
  const game = status.games?.[key] ?? {};
  const error = h('div', { class: 'saves-form-error' });
  const children = [folderTable(state, game, key, error), error];

  children.push(saveList(state, key, game, result));
  if (result.saves?.length) children.push(h('p', { class: 'muted saves-form-help' }, t('extractNote')));

  const column = section(gameLabel(key), ...children);
  column.classList.add('saves-game');
  return column;
}

// Fetches the status and the saves of each game, then rebuilds the page.
async function load(state) {
  const status = await fetchLauncherStatus();
  if (!status) {
    state.page.replaceChildren(errorBox(new Error(t('launcherOnly'))));
    return;
  }

  const results = {};
  await Promise.all(
    GAME_ORDER.map(async (key) => {
      try {
        results[key] = await getSaves(key);
      } catch (err) {
        results[key] = { error: err };
      }
    }),
  );

  state.status = status;
  draw(state, status, results);
}

function draw(state, status, results) {
  const { page } = state;
  const campaigns = status.campaigns ?? [];
  const campaignNames = campaigns.map((c) => c.name);

  const panel = h('div', { class: 'saves-job', hidden: true });
  state.panel = panel;
  state.job = status.job ?? null;
  // A job already running when the page opens is one we follow; a finished one is only displayed.
  if (isRunning(state.job)) state.watchedId = state.job.id;

  const body = [
    h(
      'div',
      { class: 'saves-warning', role: 'note' },
      h('strong', { class: 'saves-warning-title' }, t('ironmanTitle')),
      h(
        'p',
        null,
        t('ironmanWarning'),
        ' ',
        h(
          'a',
          { href: IRONMAN_HELP_URL, target: '_blank', rel: 'noopener noreferrer' },
          t('ironmanLink'),
        ),
      ),
    ),
    panel,
    campaignSection(state, status),
    h(
      'div',
      { class: 'saves-games' },
      GAME_ORDER.map((key) => gameColumn(state, key, status, results[key] ?? { saves: [] })),
    ),
    llmSettingsPanel(),
  ];

  page.replaceChildren(
    article(t('pageTitle'), { tagline: t('tagline') }, ...body),
    h('datalist', { id: 'saves-campaign-list' }, campaignNames.map((name) => h('option', { value: name }))),
  );

  renderJob(state, state.job);
  setBusy(state, isRunning(state.job));
  if (isRunning(state.job)) schedulePoll(state);
}

export async function render(root, params) {
  document.title = t('docTitle');
  const page = h('div', { class: 'saves-page' });
  root.append(page);
  const state = createState(page);
  await load(state);
}
