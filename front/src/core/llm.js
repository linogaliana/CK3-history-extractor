// LLM client for the biography feature. Calls go directly from the browser to the provider (no backend proxy),
// so the access token stays in this browser's localStorage and the provider must accept browser calls (CORS).
import './llm.css';
import { h, section, errorBox } from './ui.js';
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
    aiBios: 'Biographies IA',
    aiHelp:
      'Les biographies des personnages sont rédigées par un modèle d’IA. La Chronique appelle directement ' +
      'le fournisseur depuis ce navigateur : le jeton d’accès n’est conservé que dans ce navigateur, ' +
      'et certains fournisseurs refusent les appels venant d’un navigateur.',
    provider: 'Fournisseur',
    apiUrl: 'Adresse de l’API',
    accessToken: 'Jeton d’accès',
    model: 'Modèle',
    modelName: 'Nom du modèle',
    loadModels: 'Charger les modèles',
    modelsLoaded: ({ count }) => `${count} modèle(s) chargé(s).`,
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
    aiBios: 'AI biographies',
    aiHelp:
      'Character biographies are written by an AI model. Chronique calls the provider directly from this browser: ' +
      'the access token is only kept in this browser, and some providers refuse calls made from a browser.',
    provider: 'Provider',
    apiUrl: 'API address',
    accessToken: 'Access token',
    model: 'Model',
    modelName: 'Model name',
    loadModels: 'Load models',
    modelsLoaded: ({ count }) => `${count} model(s) loaded.`,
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
  sspcloud: { label: 'SSPCloud LLM', url: 'https://llm.lab.sspcloud.fr/api', format: 'openai' },
  custom: { label: t('customProvider'), url: '', format: 'openai' },
};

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

  const provider = Object.prototype.hasOwnProperty.call(PROVIDERS, data.provider) ? data.provider : 'openai';
  const text = (value, fallback) => (typeof value === 'string' ? value : fallback);
  return {
    provider,
    url: text(data.url, PROVIDERS[provider].url),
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

// Settings block of the Sauvegardes page.
export function llmSettingsPanel() {
  const initial = loadLlmSettings();

  const providerSelect = h(
    'select',
    {
      name: 'provider',
      class: 'saves-input',
      onchange: () => {
        urlInput.value = PROVIDERS[providerSelect.value]?.url ?? '';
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
  });
  const modelList = h('datalist', { id: 'llm-model-list' });
  const modelInput = h('input', {
    type: 'text',
    name: 'model',
    class: 'saves-input',
    list: 'llm-model-list',
    value: initial.model,
    placeholder: t('modelName'),
  });
  const tokenInput = h('input', {
    type: 'password',
    name: 'token',
    class: 'saves-input',
    value: initial.token,
    autocomplete: 'off',
  });
  const message = h('div', { class: 'saves-form-error llm-message', role: 'status' });

  const currentSettings = () => ({
    provider: providerSelect.value,
    url: urlInput.value.trim(),
    model: modelInput.value.trim(),
    token: tokenInput.value.trim(),
  });

  const loadButton = h(
    'button',
    {
      type: 'button',
      class: 'saves-button',
      onclick: async () => {
        loadButton.disabled = true;
        message.replaceChildren();
        try {
          const models = await listModels(currentSettings());
          modelList.replaceChildren(...models.map((id) => h('option', { value: id })));
          message.replaceChildren(h('span', { class: 'muted' }, t('modelsLoaded', { count: models.length })));
        } catch (err) {
          message.replaceChildren(errorBox(err));
        } finally {
          loadButton.disabled = false;
        }
      },
    },
    t('loadModels'),
  );

  const saveButton = h(
    'button',
    {
      type: 'button',
      class: 'saves-button saves-button-primary',
      onclick: () => {
        message.replaceChildren();
        try {
          saveLlmSettings(currentSettings());
          message.replaceChildren(h('span', { class: 'llm-saved' }, t('saved')));
        } catch (err) {
          message.replaceChildren(errorBox(err));
        }
      },
    },
    t('save'),
  );

  return section(
    t('aiBios'),
    h('p', { class: 'muted saves-form-help' }, t('aiHelp')),
    h(
      'label',
      { class: 'saves-field' },
      h('span', null, t('provider')),
      providerSelect,
    ),
    h('label', { class: 'saves-field' }, h('span', null, t('apiUrl')), urlInput),
    h('label', { class: 'saves-field' }, h('span', null, t('accessToken')), tokenInput),
    h(
      'div',
      { class: 'saves-field' },
      h('span', null, t('model')),
      h('div', { class: 'llm-model-row' }, modelInput, loadButton),
      modelList,
    ),
    h('div', { class: 'saves-actions' }, saveButton),
    message,
  );
}
