// LLM client for the biography feature. Calls go directly from the browser to the provider (no backend proxy),
// so the access token stays in this browser's localStorage and the provider must accept browser calls (CORS).
import './llm.css';
import { h, section } from './ui.js';
import { makeT } from './i18n.js';

const t = makeT({
  fr: {
    corsError:
      'Appel impossible : le fournisseur refuse peut-être les appels depuis le navigateur (CORS), ou l\'adresse est incorrecte.',
    customProvider: 'Personnalisé (compatible OpenAI)',
    providerError: ({ status, detail }) =>
      detail ? `Erreur ${status} du fournisseur IA : ${detail}` : `Erreur ${status} du fournisseur IA.`,
    unexpectedResponse: 'Réponse inattendue du fournisseur IA.',
    enterUrl: 'Indiquez l\'adresse du fournisseur.',
    emptyResponse: 'Réponse vide du fournisseur IA.',
    noModels: 'Le fournisseur n’a renvoyé aucun modèle.',
    aiBios: 'Biographies IA',
    aiHelp:
      'Les biographies des personnages sont rédigées par un modèle d’IA. La Chronique appelle directement ' +
      'le fournisseur depuis ce navigateur : le jeton d’accès n’est conservé que dans ce navigateur, ' +
      'et certains fournisseurs refusent les appels venant d’un navigateur.',
    panelTitle: 'Fournisseur IA',
    provider: 'Fournisseur',
    apiUrl: 'Adresse de l’API',
    accessToken: 'Jeton d’accès',
    showToken: 'Afficher',
    hideToken: 'Masquer',
    testConnection: 'Tester la connexion',
    statusNotTested: 'Non testé',
    statusConfigured: 'Configuré',
    statusTesting: 'Test en cours…',
    statusConnected: '✓ Connecté',
    statusFailed: '✗ Échec',
    model: 'Modèle',
    oneModel: '1 modèle disponible',
    modelsAvailable: ({ count }) => `${count} modèles disponibles`,
    testToChange: 'Testez la connexion pour changer de modèle.',
    save: 'Enregistrer',
    saved: 'Enregistré.',
  },
  en: {
    corsError:
      'Call failed: the provider may refuse calls made from the browser (CORS), or the address is incorrect.',
    customProvider: 'Custom (OpenAI-compatible)',
    providerError: ({ status, detail }) =>
      detail ? `AI provider error ${status}: ${detail}` : `AI provider error ${status}.`,
    unexpectedResponse: 'Unexpected response from the AI provider.',
    enterUrl: 'Enter the address of the provider.',
    emptyResponse: 'Empty response from the AI provider.',
    noModels: 'The provider returned no model.',
    aiBios: 'AI biographies',
    aiHelp:
      'Character biographies are written by an AI model. Chronique calls the provider directly from this browser: ' +
      'the access token is only kept in this browser, and some providers refuse calls made from a browser.',
    panelTitle: 'AI provider',
    provider: 'Provider',
    apiUrl: 'API address',
    accessToken: 'Access token',
    showToken: 'Show',
    hideToken: 'Hide',
    testConnection: 'Test connection',
    statusNotTested: 'Not tested',
    statusConfigured: 'Configured',
    statusTesting: 'Testing…',
    statusConnected: '✓ Connected',
    statusFailed: '✗ Failed',
    model: 'Model',
    oneModel: '1 model available',
    modelsAvailable: ({ count }) => `${count} models available`,
    testToChange: 'Test the connection to change the model.',
    save: 'Save',
    saved: 'Saved.',
  },
});

const STORAGE_KEY = 'chronique.llm';
const ANTHROPIC_VERSION = '2023-06-01';

export const PROVIDERS = {
  openai: { label: 'OpenAI', url: 'https://api.openai.com/v1', format: 'openai' },
  anthropic: { label: 'Anthropic', url: 'https://api.anthropic.com/v1', format: 'anthropic' },
  mistral: { label: 'Mistral', url: 'https://api.mistral.ai/v1', format: 'openai' },
  custom: { label: t('customProvider'), url: '', format: 'openai' },
};

// Model to preselect for some known addresses, when the saved one is not in the list.
const DEFAULT_MODELS_BY_URL = { 'https://llm.lab.sspcloud.fr/api': 'qwen4-35b-moe' };

// Model to preselect for the address of the settings when the saved one is not in the list, or undefined.
function defaultModelFor(settings, models) {
  const wanted = DEFAULT_MODELS_BY_URL[baseUrl(settings).toLowerCase()];
  if (!wanted) return undefined;
  return models.find((id) => {
    const lower = id.toLowerCase();
    return lower === wanted || lower.endsWith(`/${wanted}`);
  });
}

function defaultSettings() {
  return { provider: 'openai', url: PROVIDERS.openai.url, model: '', token: '' };
}

// Stored settings, or the defaults when nothing (or something unreadable) is stored.
export function loadLlmSettings() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return defaultSettings();
  }
  if (!raw) return defaultSettings();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultSettings();
  }
  if (!data || typeof data !== 'object') return defaultSettings();

  // The former SSPCloud preset is now the custom provider.
  const storedProvider = data.provider === 'sspcloud' ? 'custom' : data.provider;
  const provider = Object.prototype.hasOwnProperty.call(PROVIDERS, storedProvider) ? storedProvider : 'openai';
  const text = (value, fallback) => (typeof value === 'string' ? value : fallback);
  return {
    provider,
    url: text(data.url, data.provider === 'sspcloud' ? 'https://llm.lab.sspcloud.fr/api' : PROVIDERS[provider].url),
    model: text(data.model, ''),
    token: text(data.token, ''),
  };
}

export function saveLlmSettings(settings) {
  const { provider, url, model, token } = settings;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ provider, url, model, token }));
}

// True when the address, the model and the token are all filled in.
export function llmConfigured(settings) {
  return ['url', 'model', 'token'].every((key) => String(settings?.[key] ?? '').trim() !== '');
}

function formatOf(settings) {
  return PROVIDERS[settings.provider]?.format ?? 'openai';
}

function baseUrl(settings) {
  return String(settings.url ?? '').trim().replace(/\/+$/, '');
}

function authHeaders(settings) {
  const token = String(settings.token ?? '').trim();
  if (formatOf(settings) === 'anthropic') {
    return {
      'x-api-key': token,
      'anthropic-version': ANTHROPIC_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true',
    };
  }
  return { Authorization: `Bearer ${token}` };
}

// Error message from a provider error body: {error:{message}}, {error:'...'} or {detail:'...'}.
function providerMessage(data) {
  if (!data || typeof data !== 'object') return '';
  if (data.error && typeof data.error === 'object' && typeof data.error.message === 'string') {
    return data.error.message;
  }
  if (typeof data.error === 'string') return data.error;
  if (typeof data.detail === 'string') return data.detail;
  return '';
}

// Performs one call and returns the parsed JSON body. Network failures (TypeError from fetch) are reported as CORS problems.
async function send(url, init) {
  let response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    if (err instanceof TypeError) throw new Error(t('corsError'));
    throw err;
  }

  if (!response.ok) {
    let detail = '';
    try {
      detail = providerMessage(await response.json());
    } catch {
      detail = '';
    }
    throw new Error(t('providerError', { status: response.status, detail }));
  }

  try {
    return await response.json();
  } catch {
    throw new Error(t('unexpectedResponse'));
  }
}

// Model ids of the provider, sorted.
export async function listModels(settings) {
  const url = baseUrl(settings);
  if (!url) throw new Error(t('enterUrl'));
  // Anthropic pages its list (20 by default).
  const query = formatOf(settings) === 'anthropic' ? '?limit=1000' : '';
  const data = await send(`${url}/models${query}`, { method: 'GET', headers: authHeaders(settings) });
  const ids = (Array.isArray(data?.data) ? data.data : [])
    .map((model) => model?.id)
    .filter((id) => typeof id === 'string' && id !== '');
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}

// Sends one system + user prompt and returns the text of the answer.
export async function complete(settings, { system, user, maxTokens = 8192 }) {
  const url = baseUrl(settings);
  if (!url) throw new Error(t('enterUrl'));
  const model = String(settings.model ?? '').trim();
  const headers = { ...authHeaders(settings), 'Content-Type': 'application/json' };

  if (formatOf(settings) === 'anthropic') {
    const data = await send(`${url}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });
    const text = (Array.isArray(data?.content) ? data.content : [])
      .filter((item) => item?.type === 'text')
      .map((item) => item.text ?? '')
      .join('');
    if (!text.trim()) throw new Error(t('emptyResponse'));
    return text;
  }

  const data = await send(`${url}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      // OpenAI's recent models refuse max_tokens; the other OpenAI-compatible servers expect it.
      [settings.provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
    }),
  });
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error(t('emptyResponse'));
  return text;
}

// Small "label | control" row of the provider card: stacked on narrow screens, two columns on wide ones.
function llmRow(label, ...controls) {
  return h(
    'div',
    { class: 'llm-row' },
    h('span', { class: 'llm-label' }, label),
    h('div', { class: 'llm-control' }, ...controls),
  );
}

// AI provider card of the settings page. The model list appears only after a successful connection test.
export function llmSettingsPanel() {
  const initial = loadLlmSettings();
  const wasConfigured = llmConfigured(initial);
  // Model saved last, used to preselect the model after a new test.
  let savedModel = initial.model;
  // True once a test of the current provider, address and token succeeded.
  let connected = false;
  // Bumped on every change of the form, so a test still running for older values cannot update the card.
  let runId = 0;
  let flashTimer = null;

  const badge = h('span', { class: 'llm-badge llm-badge-neutral', role: 'status' });
  const setBadge = (kind, text) => {
    badge.className = `llm-badge llm-badge-${kind}`;
    badge.textContent = text;
  };

  const error = h('p', { class: 'llm-error', role: 'alert' });
  const showError = (message) => {
    error.textContent = message;
    error.hidden = false;
  };
  const clearError = () => {
    error.textContent = '';
    error.hidden = true;
  };

  const providerSelect = h(
    'select',
    {
      name: 'provider',
      class: 'saves-input',
      onchange: () => {
        urlInput.value = PROVIDERS[providerSelect.value]?.url ?? '';
        formChanged();
      },
    },
    Object.entries(PROVIDERS).map(([key, preset]) =>
      h('option', { value: key, selected: key === initial.provider }, preset.label),
    ),
  );
  const urlInput = h('input', {
    type: 'text',
    name: 'url',
    class: 'saves-input',
    value: initial.url,
    placeholder: 'https://…',
    oninput: () => formChanged(),
  });
  const tokenInput = h('input', {
    type: 'password',
    name: 'token',
    class: 'saves-input',
    value: initial.token,
    autocomplete: 'off',
    oninput: () => formChanged(),
  });
  const tokenToggle = h(
    'button',
    {
      type: 'button',
      class: 'llm-toggle',
      'aria-pressed': 'false',
      onclick: () => {
        const showing = tokenInput.type === 'text';
        tokenInput.type = showing ? 'password' : 'text';
        tokenToggle.textContent = showing ? t('showToken') : t('hideToken');
        tokenToggle.setAttribute('aria-pressed', String(!showing));
      },
    },
    t('showToken'),
  );

  const currentSettings = () => ({
    provider: providerSelect.value,
    url: urlInput.value.trim(),
    model: modelSelect.value,
    token: tokenInput.value.trim(),
  });

  const testButton = h('button', { type: 'button', class: 'saves-button', onclick: () => runTest() }, t('testConnection'));

  const savedText = h('span', { class: 'llm-saved-model' }, savedModel);
  const savedRow = llmRow(
    t('model'),
    savedText,
    h('p', { class: 'muted llm-hint' }, t('testToChange')),
  );
  savedRow.hidden = !wasConfigured;

  const modelSelect = h('select', { name: 'model', class: 'saves-input', onchange: () => updateSave() });
  const modelCount = h('span', { class: 'muted' });
  const modelRow = llmRow(t('model'), modelSelect, modelCount);
  modelRow.hidden = true;

  const flash = h('span', { class: 'llm-saved', role: 'status' });
  const saveButton = h(
    'button',
    {
      type: 'button',
      class: 'saves-button saves-button-primary',
      disabled: true,
      onclick: () => {
        const settings = currentSettings();
        try {
          saveLlmSettings(settings);
        } catch (err) {
          showError(err?.message ?? String(err));
          return;
        }
        savedModel = settings.model;
        showConfigured(settings.model);
        flash.textContent = t('saved');
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
          flash.textContent = '';
        }, 2500);
      },
    },
    t('save'),
  );

  // Save needs a successful test with a model selected.
  function updateSave() {
    saveButton.disabled = !(connected && modelSelect.value);
  }

  // Neutral state for a stored configuration: its model is shown read-only until a new test.
  function showConfigured(model) {
    connected = false;
    runId += 1;
    savedText.textContent = model;
    savedRow.hidden = false;
    modelRow.hidden = true;
    clearError();
    setBadge('neutral', t('statusConfigured'));
    testButton.disabled = false;
    updateSave();
  }

  // Any change of provider, address or token invalidates the last test.
  function formChanged() {
    runId += 1;
    connected = false;
    setBadge('neutral', t('statusNotTested'));
    savedRow.hidden = true;
    modelRow.hidden = true;
    clearError();
    testButton.disabled = false;
    updateSave();
  }

  function showModels(models) {
    const preferred = models.includes(savedModel)
      ? savedModel
      : (defaultModelFor(currentSettings(), models) ?? models[0]);
    modelSelect.replaceChildren(
      ...models.map((id) => h('option', { value: id, selected: id === preferred }, id)),
    );
    modelSelect.value = preferred;
    modelCount.textContent = models.length === 1 ? t('oneModel') : t('modelsAvailable', { count: models.length });
    modelRow.hidden = false;
    savedRow.hidden = true;
  }

  async function runTest() {
    const id = ++runId;
    connected = false;
    testButton.disabled = true;
    clearError();
    modelRow.hidden = true;
    setBadge('neutral', t('statusTesting'));
    updateSave();
    try {
      const models = await listModels(currentSettings());
      if (id !== runId) return;
      if (models.length === 0) throw new Error(t('noModels'));
      showModels(models);
      connected = true;
      setBadge('success', t('statusConnected'));
      updateSave();
    } catch (err) {
      if (id !== runId) return;
      setBadge('failure', t('statusFailed'));
      showError(err?.message ?? String(err));
    } finally {
      if (id === runId) testButton.disabled = false;
    }
  }

  const card = h(
    'div',
    { class: 'llm-card' },
    h(
      'div',
      { class: 'llm-card-header' },
      h('h3', { class: 'llm-card-title' }, t('panelTitle')),
      badge,
    ),
    llmRow(t('provider'), providerSelect),
    llmRow(t('apiUrl'), urlInput),
    llmRow(t('accessToken'), tokenInput, tokenToggle),
    llmRow('', testButton, error),
    savedRow,
    modelRow,
    h('div', { class: 'llm-actions' }, saveButton, flash),
    h('p', { class: 'muted llm-note' }, t('aiHelp')),
  );

  if (wasConfigured) showConfigured(initial.model);
  else setBadge('neutral', t('statusNotTested'));

  return section(t('aiBios'), card);
}
