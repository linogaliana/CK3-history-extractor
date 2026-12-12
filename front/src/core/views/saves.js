// Launcher page "Sauvegardes" (route #/sauvegardes): active campaign, per-game detection and saves,
// extraction and job progress. Only reachable when the launcher API is present (see main.js).
import './saves.css';
import { h, article, section, subsection, wikitable, errorBox, ckDate } from '../ui.js';
import { GAME_INFO } from '../games.js';
import {
  fetchLauncherStatus,
  getSaves,
  startExtract,
  activateCampaign,
  startAssets,
  saveSettings,
  getJob,
} from '../launcher.js';

const GAME_ORDER = ['ck3', 'eu4'];
const POLL_MS = 1000;
const LOG_TAIL = 200;
const CAMPAIGN_MAX = 64;
const LANGUAGES = ['english', 'french', 'german', 'korean', 'russian', 'simp_chinese', 'spanish'];
const LANGUAGE_LABEL = {
  english: 'Anglais',
  french: 'Français',
  german: 'Allemand',
  korean: 'Coréen',
  russian: 'Russe',
  simp_chinese: 'Chinois simplifié',
  spanish: 'Espagnol',
};
const BINARY_NOTE =
  'Format binaire (ironman) : non pris en charge. Voir la documentation pour obtenir une sauvegarde en texte.';

function formatDate(unix) {
  if (unix === null || unix === undefined) return '—';
  return new Date(unix * 1000).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
}

function formatSize(bytes) {
  if (bytes === null || bytes === undefined) return '—';
  const mb = bytes / (1024 * 1024);
  return `${mb.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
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

// Disables every action control while a job runs. Controls meant to stay disabled (binary saves) carry no data-busy.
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
      : `${gameLabel(job.game)}${job.campaign ? ` dans la campagne « ${job.campaign} »` : ''}`;
  const title = job.kind === 'assets' ? `Génération des images : ${target}` : `Extraction : ${target}`;

  let stateNode;
  if (job.state === 'running') {
    stateNode = h(
      'div',
      { class: 'saves-job-state' },
      h('span', { class: 'saves-spinner', 'aria-hidden': 'true' }),
      'En cours…',
    );
  } else if (job.state === 'done') {
    stateNode = h(
      'div',
      { class: 'saves-job-state saves-job-done' },
      job.kind === 'assets' ? 'Images générées.' : 'Extraction terminée.',
    );
  } else {
    stateNode = errorBox(new Error(job.error || 'L’opération a échoué.'));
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
    'aria-label': 'Nom de la campagne',
  });
  const error = h('div', { class: 'saves-form-error' });
  const submit = h('button', { type: 'submit', class: 'saves-button saves-button-primary', 'data-busy': '' }, 'Lancer l’extraction');
  const cancel = h(
    'button',
    { type: 'button', class: 'saves-button', 'data-busy': '', onclick: () => extractRow.remove() },
    'Annuler',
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
          error.replaceChildren(errorBox(new Error('Indiquez un nom de campagne.')));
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
    h(
      'p',
      { class: 'muted saves-form-help' },
      'Extraire dans une campagne existante remplace les données de ce jeu dans cette campagne ; ' +
        'les parties CK3 et EU4 d’une même partie convertie doivent aller dans la même campagne.',
    ),
    h('label', { class: 'saves-field' }, h('span', null, 'Campagne'), input),
    h('div', { class: 'saves-actions' }, submit, cancel),
    error,
  );

  extractRow.appendChild(form);
  row.after(extractRow);
  input.focus();
}

async function generateAssets(state, game, slot) {
  slot.replaceChildren();
  try {
    const { job } = await startAssets(game);
    watchJob(state, job);
  } catch (err) {
    slot.replaceChildren(errorBox(err));
  }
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

function campaignGames(campaign) {
  const keys = GAME_ORDER.filter((key) => campaign.games?.[key]);
  return keys.length ? keys.map((key) => GAME_INFO[key]?.short ?? key).join(', ') : '—';
}

function campaignSection(state, status) {
  const campaigns = status.campaigns ?? [];
  const active = campaigns.find((c) => c.name === status.active_campaign) ?? null;
  const children = [];
  const slot = h('div', { class: 'saves-form-error' });

  if (!active) {
    children.push(h('p', { class: 'muted' }, 'Aucune campagne active. Extrayez une sauvegarde pour commencer.'));
  } else {
    children.push(h('p', null, 'Campagne : ', h('strong', null, active.name)));
    children.push(
      wikitable(
        ['Jeu', 'Sauvegarde', 'Extraite le', 'Version du jeu'],
        GAME_ORDER.map((key) => {
          const data = active.games?.[key];
          if (!data) return [gameLabel(key), h('span', { class: 'muted' }, 'Aucune donnée'), '—', '—'];
          return [gameLabel(key), data.save ?? '—', formatDate(data.extracted_at), data.game_version ?? '—'];
        }),
      ),
    );
  }

  // The list appears with several campaigns, or with a single one that is not active.
  if (campaigns.length > 1 || (campaigns.length === 1 && !active)) {
    children.push(
      subsection(
        'Campagnes',
        wikitable(
          ['Campagne', 'Jeux', ''],
          campaigns.map((c) => [
            c.name,
            campaignGames(c),
            c === active
              ? h('span', { class: 'muted' }, 'Active')
              : h(
                  'button',
                  {
                    type: 'button',
                    class: 'saves-button',
                    'data-busy': '',
                    onclick: () => openCampaign(state, c.name, slot),
                  },
                  'Ouvrir',
                ),
          ]),
        ),
      ),
    );
  }
  children.push(slot);
  return section('Campagne active', ...children);
}

function settingsForm(state, game, key, status) {
  const installInitial = game.install_dir ?? '';
  const saveInitial = game.save_dir ?? '';
  const installInput = h('input', {
    type: 'text',
    class: 'saves-input',
    name: 'install_dir',
    value: installInitial,
    placeholder: 'Détection automatique',
  });
  const saveInput = h('input', {
    type: 'text',
    class: 'saves-input',
    name: 'save_dir',
    value: saveInitial,
    placeholder: 'Détection automatique',
  });
  const language = h(
    'select',
    { name: 'language', class: 'saves-input' },
    LANGUAGES.map((code) =>
      h('option', { value: code, selected: code === status.language }, LANGUAGE_LABEL[code] ?? code),
    ),
  );
  const error = h('div', { class: 'saves-form-error' });

  return h(
    'details',
    { class: 'saves-settings' },
    h('summary', null, 'Réglages'),
    h(
      'form',
      {
        class: 'saves-settings-form',
        onsubmit: async (event) => {
          event.preventDefault();
          error.replaceChildren();
          // Only changed folders are sent, so an override the user did not touch is left alone.
          // An empty value means auto-detection.
          const gamePatch = {};
          const install = installInput.value.trim();
          const saves = saveInput.value.trim();
          if (install !== installInitial) gamePatch.install_dir = install;
          if (saves !== saveInitial) gamePatch.save_dir = saves;
          const patch = { language: language.value };
          if (Object.keys(gamePatch).length > 0) patch.games = { [key]: gamePatch };
          try {
            await saveSettings(patch);
            await load(state);
          } catch (err) {
            error.replaceChildren(errorBox(err));
          }
        },
      },
      h('label', { class: 'saves-field' }, h('span', null, 'Dossier d’installation'), installInput),
      h('label', { class: 'saves-field' }, h('span', null, 'Dossier des sauvegardes'), saveInput),
      h('label', { class: 'saves-field' }, h('span', null, 'Langue du jeu'), language),
      h('p', { class: 'muted saves-form-help' }, 'Laissez un dossier vide pour la détection automatique.'),
      h('div', { class: 'saves-actions' }, h('button', { type: 'submit', class: 'saves-button saves-button-primary', 'data-busy': '' }, 'Enregistrer')),
      error,
    ),
  );
}

// One save as a row: title (or file name), meta line underneath, and its Extraire button.
function saveItem(state, key, save, older) {
  const binary = save.format === 'binary';
  const button = h(
    'button',
    {
      type: 'button',
      class: 'saves-button',
      disabled: binary,
      ...(binary ? {} : { 'data-busy': '' }),
      onclick: (event) => openExtractForm(state, key, save, event.currentTarget.closest('.saves-item')),
    },
    'Extraire',
  );

  const meta = [];
  if (save.game_date) meta.push(`Date du jeu : ${gameDateLabel(save.game_date)}`);
  meta.push(save.name, `modifiée le ${formatDate(save.modified)}`, formatSize(save.size));

  return h(
    'div',
    { class: older ? 'saves-item saves-item-older' : 'saves-item' },
    h(
      'div',
      { class: 'saves-item-info' },
      h('div', { class: 'saves-item-title' }, save.title || baseName(save.name)),
      h('div', { class: 'saves-item-meta' }, meta.join(' · ')),
      binary ? h('div', { class: 'saves-note' }, BINARY_NOTE) : null,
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
    const label =
      older.length === 1
        ? '+1 sauvegarde plus ancienne'
        : `+${older.length} sauvegardes plus anciennes`;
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
      label,
    );
    children.push(h('div', { class: 'saves-toggle-row' }, toggle), olderBox);
  }

  return h('div', { class: 'saves-group' }, children);
}

// Scrollable list of the playthroughs, so a long list does not push the other game out of view.
function saveList(state, key, game, result) {
  if (result.error) return errorBox(result.error);
  if (!result.dir) {
    const message = game.detected
      ? 'Dossier des sauvegardes introuvable : renseignez-le dans les réglages.'
      : 'Jeu non détecté : renseignez ses dossiers dans les réglages.';
    return h('p', { class: 'muted' }, message);
  }
  if (result.saves.length === 0) return h('p', { class: 'muted' }, 'Aucune sauvegarde dans ce dossier.');
  return h(
    'div',
    { class: 'saves-list-scroll' },
    h('div', { class: 'saves-list' }, groupSaves(result.saves).map((group) => playthroughGroup(state, key, group))),
  );
}

// A folder line: the path is shortened with an ellipsis, the full path is in the tooltip.
function pathItem(label, path) {
  return h(
    'li',
    null,
    `${label} : `,
    h('span', { class: 'saves-path', title: path ?? null }, path ?? 'introuvable'),
  );
}

// One column of the grid: one game.
function gameColumn(state, key, status, result) {
  const game = status.games?.[key] ?? {};
  const children = [];

  children.push(
    h(
      'ul',
      { class: 'saves-facts' },
      h('li', null, 'Jeu : ', game.detected ? 'détecté' : 'non détecté'),
      pathItem('Dossier d’installation', game.install_dir),
      pathItem('Dossier des sauvegardes', game.save_dir),
    ),
  );

  if (!game.assets_ready && game.install_dir) {
    const slot = h('div', { class: 'saves-form-error' });
    children.push(
      h(
        'div',
        { class: 'saves-assets' },
        h('span', { class: 'muted' }, 'Images du jeu manquantes (blasons, carte).'),
        h(
          'button',
          {
            type: 'button',
            class: 'saves-button',
            'data-busy': '',
            onclick: () => generateAssets(state, key, slot),
          },
          'Générer les images',
        ),
        slot,
      ),
    );
  }

  children.push(settingsForm(state, game, key, status));
  children.push(saveList(state, key, game, result));

  const column = section(gameLabel(key), ...children);
  column.classList.add('saves-game');
  return column;
}

// Fetches the status and the saves of each game, then rebuilds the page.
async function load(state) {
  const status = await fetchLauncherStatus();
  if (!status) {
    state.page.replaceChildren(
      errorBox(new Error('Cette page n’est disponible qu’avec le lanceur Chronique.')),
    );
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
    panel,
    campaignSection(state, status),
    h(
      'div',
      { class: 'saves-games' },
      GAME_ORDER.map((key) => gameColumn(state, key, status, results[key] ?? { saves: [] })),
    ),
  ];

  page.replaceChildren(
    article('Sauvegardes', { tagline: 'Gestion des sauvegardes et des campagnes.' }, ...body),
    h('datalist', { id: 'saves-campaign-list' }, campaignNames.map((name) => h('option', { value: name }))),
  );

  renderJob(state, state.job);
  setBusy(state, isRunning(state.job));
  if (isRunning(state.job)) schedulePoll(state);
}

export async function render(root, params) {
  document.title = 'Sauvegardes — Chronique';
  const page = h('div', { class: 'saves-page' });
  root.append(page);
  const state = createState(page);
  await load(state);
}
