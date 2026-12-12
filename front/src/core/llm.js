// LLM client for the biography feature. Calls go directly from the browser to the provider (no backend proxy),
// so the access token stays in this browser's localStorage and the provider must accept browser calls (CORS).
import './llm.css';
import { h, section, errorBox } from './ui.js';

const STORAGE_KEY = 'chronique.llm';
const ANTHROPIC_VERSION = '2023-06-01';
const CORS_MESSAGE =
  'Appel impossible : le fournisseur refuse peut-être les appels depuis le navigateur (CORS), ou l\'adresse est incorrecte.';

export const PROVIDERS = {
  openai: { label: 'OpenAI', url: 'https://api.openai.com/v1', format: 'openai' },
  anthropic: { label: 'Anthropic', url: 'https://api.anthropic.com/v1', format: 'anthropic' },
  mistral: { label: 'Mistral', url: 'https://api.mistral.ai/v1', format: 'openai' },
  sspcloud: { label: 'SSPCloud LLM', url: 'https://llm.lab.sspcloud.fr/api', format: 'openai' },
  custom: { label: 'Personnalisé (compatible OpenAI)', url: '', format: 'openai' },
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
    if (err instanceof TypeError) throw new Error(CORS_MESSAGE);
    throw err;
  }

  if (!response.ok) {
    let detail = '';
    try {
      detail = providerMessage(await response.json());
    } catch {
      detail = '';
    }
    throw new Error(`Erreur ${response.status} du fournisseur IA${detail ? ` : ${detail}` : '.'}`);
  }

  try {
    return await response.json();
  } catch {
    throw new Error('Réponse inattendue du fournisseur IA.');
  }
}

// Model ids of the provider, sorted.
export async function listModels(settings) {
  const url = baseUrl(settings);
  if (!url) throw new Error('Indiquez l\'adresse du fournisseur.');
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
  if (!url) throw new Error('Indiquez l\'adresse du fournisseur.');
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
    if (!text.trim()) throw new Error('Réponse vide du fournisseur IA.');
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
  if (typeof text !== 'string' || !text.trim()) throw new Error('Réponse vide du fournisseur IA.');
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
    placeholder: 'Nom du modèle',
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
          message.replaceChildren(h('span', { class: 'muted' }, `${models.length} modèle(s) chargé(s).`));
        } catch (err) {
          message.replaceChildren(errorBox(err));
        } finally {
          loadButton.disabled = false;
        }
      },
    },
    'Charger les modèles',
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
          message.replaceChildren(h('span', { class: 'llm-saved' }, 'Enregistré.'));
        } catch (err) {
          message.replaceChildren(errorBox(err));
        }
      },
    },
    'Enregistrer',
  );

  return section(
    'Biographies IA',
    h(
      'p',
      { class: 'muted saves-form-help' },
      'Les biographies des personnages sont rédigées par un modèle d’IA. La Chronique appelle directement ' +
        'le fournisseur depuis ce navigateur : le jeton d’accès n’est conservé que dans ce navigateur, ' +
        'et certains fournisseurs refusent les appels venant d’un navigateur.',
    ),
    h(
      'label',
      { class: 'saves-field' },
      h('span', null, 'Fournisseur'),
      providerSelect,
    ),
    h('label', { class: 'saves-field' }, h('span', null, 'Adresse de l’API'), urlInput),
    h('label', { class: 'saves-field' }, h('span', null, 'Jeton d’accès'), tokenInput),
    h(
      'div',
      { class: 'saves-field' },
      h('span', null, 'Modèle'),
      h('div', { class: 'llm-model-row' }, modelInput, loadButton),
      modelList,
    ),
    h('div', { class: 'saves-actions' }, saveButton),
    message,
  );
}
