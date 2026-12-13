// Client for the local launcher API (chronique.exe), relative to the page: api/status, api/saves, ...
// When the site is served statically (published, npm run dev) the API is absent and every call fails.

import { makeT } from './i18n.js';

const t = makeT({
  fr: { httpError: ({ status }) => `Erreur ${status}` },
  en: { httpError: ({ status }) => `Error ${status}` },
});

let launcher = false;

// True when the launcher answered fetchLauncherStatus(). Only meaningful after that call has run.
export function isLauncher() {
  return launcher;
}

// Status payload, or null when the API is absent (network error, non-OK status, or a non-JSON answer).
// In Vite dev a missing path answers with index.html (status 200), hence the content-type and key checks.
export async function fetchLauncherStatus() {
  try {
    const response = await fetch('api/status', { cache: 'no-store' });
    if (!response.ok) return null;
    if (!(response.headers.get('content-type') ?? '').includes('application/json')) return null;
    const data = await response.json();
    if (!data || typeof data !== 'object' || !('games' in data)) return null;
    launcher = true;
    return data;
  } catch {
    return null;
  }
}

// Calls one endpoint. A body means POST with a JSON payload. Errors carry the server's French "error" message.
async function request(path, body) {
  const init = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  const response = await fetch(`api/${path}`, { cache: 'no-store', ...init });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error ?? t('httpError', { status: response.status }));
    error.status = response.status;
    throw error;
  }
  return data;
}

export function getSaves(game) {
  return request(`saves?game=${encodeURIComponent(game)}`);
}

// Resolves to { job }.
export function startExtract(game, save, campaign) {
  return request('extract', { game, save, campaign });
}

// Resolves to the status payload.
export function activateCampaign(name) {
  return request('campaigns/activate', { name });
}

// Resolves to { job }.
export function startAssets(game) {
  return request('assets', { game });
}

// Resolves to the status payload.
export function saveSettings(patch) {
  return request('settings', patch);
}

// Opens the native folder dialog on the launcher's desktop (Windows, macOS, and Linux with zenity or kdialog;
// 501 when unavailable).
// Resolves to { path }, the path being null when the dialog was cancelled.
export function pickFolder(initial, title) {
  return request('pick-folder', { initial, title });
}

// Resolves to { job }, the job being null when none was ever started.
export function getJob() {
  return request('job');
}

// POST of a JSON body to any endpoint (path relative to api/), for feature modules that own their endpoint.
export function postApi(path, body) {
  return request(path, body);
}
