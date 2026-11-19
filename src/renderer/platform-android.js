'use strict';
/* global PIT */
// Android (Capacitor): ten sam interfejs `window.api` co w Electronie (preload.js).
// Dane i skany – w prywatnym katalogu aplikacji na telefonie. Do AI (klucz API Claude lub lokalny
// Ollama) trafia wyłącznie treść sprawdzona przez tego samego strażnika prywatności co na komputerze.
(function () {
  if (window.api || !window.Capacitor || !window.Capacitor.isNativePlatform || !window.Capacitor.isNativePlatform()) return;
  const cap = window.Capacitor;
  const P = { Filesystem: cap.registerPlugin('Filesystem'), Preferences: cap.registerPlugin('Preferences'), Share: cap.registerPlugin('Share') };
  const FS = P.Filesystem;
  const PREF = P.Preferences;
  const DATA = 'DATA';
  const FILE = 'asystent-pit-dane.json';
  const VERSION = '1.0.0';
  const PARAMS_URL = 'https://raw.githubusercontent.com/z0z6/tax/main/params/params.json';

  const DEFAULT_SETTINGS = {
    ai: { provider: 'api', model: 'sonnet', apiModel: 'claude-sonnet-5-5', claudePath: '', useWebSearch: true, ollamaUrl: 'http://127.0.0.1:11434', ollamaModel: 'qwen2.5:14b' },
    params: { autoCheck: true, lastCheck: null, lastRemoteVersion: null },
    ui: { theme: 'system', year: new Date().getFullYear() }
  };
  const DEFAULT_PROFILE = { firstName: '', lastName: '', pesel: '', birthDate: '', address: '', exemptYouth: false, exemptSenior: false, exemptFamily4: false, exemptReturn: false, married: false, joint: false, spouseName: '', spouseBase: 0, spouseAdvances: 0, singleParent: false, children: 0, childShare: 'full', deductIncome: 0, deductTax: 0 };
  const KEYS = ['profile', 'years', 'paramOverrides', 'paramLog', 'knownNames'];

  function deepMerge(base, extra) {
    if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
    if (base && typeof base === 'object') {
      const out = { ...base };
      if (extra && typeof extra === 'object' && !Array.isArray(extra)) for (const k of Object.keys(extra)) out[k] = k in base ? deepMerge(base[k], extra[k]) : extra[k];
      return out;
    }
    return extra === undefined ? base : extra;
  }

  let data = null;
  const fresh = () => ({ settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), profile: { ...DEFAULT_PROFILE }, years: {}, paramOverrides: {}, paramLog: [], knownNames: [], outbox: [] });
  async function load() {
    if (data) return data;
    try {
      const r = await FS.readFile({ path: FILE, directory: DATA, encoding: 'utf8' });
      const raw = JSON.parse(r.data);
      data = Object.assign(fresh(), raw, { settings: deepMerge(DEFAULT_SETTINGS, raw.settings), profile: deepMerge(DEFAULT_PROFILE, raw.profile) });
    } catch (_) { data = fresh(); }
    return data;
  }
  let saving = Promise.resolve();
  function save() {
    saving = saving.then(() => FS.writeFile({ path: FILE, directory: DATA, encoding: 'utf8', data: JSON.stringify(data) })).catch((e) => console.error(e));
    return saving;
  }
  const snapshot = () => ({ settings: data.settings, profile: data.profile, years: data.years, paramOverrides: data.paramOverrides, paramLog: data.paramLog, knownNames: data.knownNames, outbox: data.outbox });

  async function getKey() { const r = await PREF.get({ key: 'anthropic_api_key' }); return r.value || ''; }
  function isLoopback(u) { try { return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(u).hostname); } catch (_) { return false; } }

  function allSecrets() {
    const jobs = [];
    for (const y of Object.values(data.years || {})) jobs.push(...((y && y.jobs) || []));
    const extra = [];
    for (const n of data.knownNames || []) { extra.push({ value: n, ph: 'OSOBA' }); for (const t of String(n).split(/\s+/)) if (t.length >= 3) extra.push({ value: t, ph: 'OSOBA', kind: 'name' }); }
    return PIT.privacy.secretsFrom({ profile: data.profile, jobs, extra });
  }

  async function anthropic({ system, prompt, webSearch }) {
    const key = await getKey();
    if (!key) throw new Error('Brak klucza API. Wklej klucz w Ustawieniach → AI.');
    const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }];
    const body = { model: data.settings.ai.apiModel || 'claude-sonnet-5-5', max_tokens: 8000, system, messages };
    if (webSearch) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 }];
    let texts = [];
    for (let i = 0; i < 5; i++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify(body)
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error('Claude API: ' + ((j.error && j.error.message) || res.status));
      texts = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text);
      if (j.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: j.content }); continue; }
      break;
    }
    return { text: texts.join('\n') };
  }

  async function ollama({ system, prompt }) {
    const url = (data.settings.ai.ollamaUrl || '').replace(/\/$/, '');
    const res = await fetch(url + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: data.settings.ai.ollamaModel, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }) });
    if (!res.ok) throw new Error('Ollama: ' + res.status);
    const j = await res.json();
    return { text: (j.message && j.message.content) || '' };
  }

  async function share(name, base64, title) {
    const r = await FS.writeFile({ path: 'eksport/' + name, directory: 'CACHE', data: base64, recursive: true });
    try { await P.Share.share({ title: name, url: r.uri, dialogTitle: title || 'Zapisz lub wyślij plik' }); } catch (_) { /* anulowano */ }
    return { path: name };
  }

  window.api = {
    info: async () => ({ version: VERSION, platform: 'android', dataDir: 'pamięć aplikacji na urządzeniu', portable: false, today: new Date().toISOString(), mobile: true, paramsUrl: PARAMS_URL }),
    windowControl: async () => false,
    getState: async () => { await load(); return { ...snapshot(), hasApiKey: !!(await getKey()), claudePath: null }; },
    setSettings: async (patch) => { await load(); data.settings = deepMerge(data.settings, patch); await save(); return data.settings; },
    setData: async (key, value) => { await load(); if (!KEYS.includes(key)) throw new Error('Nieznany klucz danych'); data[key] = key === 'profile' ? deepMerge(DEFAULT_PROFILE, value) : value; await save(); return data[key]; },
    resetData: async () => { await load(); const s = data.settings; data = fresh(); data.settings = s; await save(); try { await FS.rmdir({ path: 'skany', directory: DATA, recursive: true }); } catch (_) { /* brak */ } return snapshot(); },
    saveScan: async (base64) => { const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.jpg`; await FS.writeFile({ path: `skany/${id}`, directory: DATA, data: base64, recursive: true }); return id; },
    readScan: async (id) => { const r = await FS.readFile({ path: `skany/${id}`, directory: DATA }); return 'data:image/jpeg;base64,' + r.data; },
    deleteScan: async (id) => { try { await FS.deleteFile({ path: `skany/${id}`, directory: DATA }); } catch (_) { /* brak */ } return true; },
    fetchParams: async () => {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
      try { const res = await fetch(PARAMS_URL + '?t=' + Date.now(), { signal: ctrl.signal }); if (!res.ok) throw new Error('kod ' + res.status); return await res.json(); }
      catch (e) { throw new Error('Nie udało się pobrać aktualnych parametrów: ' + e.message); } finally { clearTimeout(t); }
    },
    setApiKey: async (k) => { if (k && k.trim()) await PREF.set({ key: 'anthropic_api_key', value: k.trim() }); else await PREF.remove({ key: 'anthropic_api_key' }); return !!(await getKey()); },
    testAi: async () => {
      await load();
      const p = data.settings.ai.provider;
      if (p === 'offline') return 'Tryb bez AI – obliczenia działają lokalnie.';
      const r = p === 'ollama' ? await ollama({ system: 'Test', prompt: 'Odpowiedz: {"ok":true}' }) : await anthropic({ system: 'Jesteś testem połączenia.', prompt: 'Odpowiedz dokładnie tekstem: {"ok":true}' });
      return 'Połączenie działa: ' + r.text.trim().slice(0, 40);
    },
    aiRun: async (req) => {
      await load();
      const p = data.settings.ai.provider === 'claude-code' ? 'api' : data.settings.ai.provider;
      if (p === 'offline') throw new Error('Wybrano tryb bez AI.');
      const local = p === 'ollama' && isLoopback(data.settings.ai.ollamaUrl);
      const leaks = PIT.privacy.findLeaks(`${req.system}\n${req.prompt}`, allSecrets());
      if (leaks.length && !local) throw new Error('Strażnik prywatności zablokował wysyłkę do AI – w treści wykryto: ' + [...new Set(leaks.map((l) => `${l.kind} (${l.sample})`))].slice(0, 5).join(', ') + '.');
      data.outbox.unshift({ at: new Date().toISOString(), task: req.task, provider: p === 'ollama' ? 'Ollama' : 'Klucz API Claude', local, chars: (req.system || '').length + (req.prompt || '').length, webSearch: !!req.webSearch, preview: String(req.prompt || '').slice(0, 6000) });
      data.outbox = data.outbox.slice(0, 80);
      await save();
      return p === 'ollama' ? ollama(req) : anthropic({ ...req, webSearch: !!req.webSearch && data.settings.ai.useWebSearch });
    },
    privacyCheck: async (text) => { await load(); return PIT.privacy.findLeaks(text, allSecrets()); },
    claudeStatus: async () => ({ installed: false, loggedIn: false, unsupported: true }),
    claudeInstall: async () => { throw new Error('Na Androidzie użyj klucza API.'); },
    claudeLogin: async () => { throw new Error('Na Androidzie użyj klucza API.'); },
    claudeCode: async () => false,
    claudeCancel: async () => true,
    claudeLogout: async () => ({ installed: false, loggedIn: false }),
    browseClaude: async () => null,
    saveFile: async ({ name, base64 }) => share(name, base64),
    openFile: async () => new Promise((resolve) => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
      inp.onchange = async () => { const f = inp.files[0]; resolve(f ? await f.text() : null); };
      inp.click();
    }),
    showFile: async () => true,
    openExternal: async (u) => { if (/^https:\/\//.test(u)) window.open(u, '_system'); },
    on: () => () => {}
  };
})();
