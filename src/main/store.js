'use strict';
// Trwały magazyn danych w pliku JSON (zapis atomowy). Wszystko zostaje na tym komputerze.
const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  ai: {
    provider: 'claude-code', // 'claude-code' | 'api' | 'ollama' | 'offline'
    model: 'sonnet',
    apiModel: 'claude-sonnet-5-5',
    claudePath: '',
    useWebSearch: true,
    ollamaUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'qwen2.5:14b'
  },
  params: { autoCheck: true, lastCheck: null, lastRemoteVersion: null },
  ui: { theme: 'system', year: new Date().getFullYear() }
};

const DEFAULT_PROFILE = {
  firstName: '', lastName: '', pesel: '', birthDate: '', address: '',
  exemptYouth: false, exemptSenior: false, exemptFamily4: false, exemptReturn: false,
  married: false, joint: false, spouseName: '', spouseBase: 0, spouseAdvances: 0, singleParent: false,
  children: 0, childShare: 'full', deductIncome: 0, deductTax: 0
};

const DEFAULT_DATA = {
  version: 1,
  settings: DEFAULT_SETTINGS,
  profile: DEFAULT_PROFILE,
  years: {}, // rok -> { jobs: [...], months: [...] }
  paramOverrides: {}, // rok -> parametry zaakceptowane z pliku zdalnego lub weryfikacji AI
  paramLog: [], // historia aktualizacji parametrów
  knownNames: [], // nazwiska odczytane z dokumentów (tylko do strażnika prywatności)
  outbox: [] // dziennik wysyłek do AI
};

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

class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'asystent-pit-dane.json');
    this.data = this._load();
  }

  _load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const d = deepMerge(DEFAULT_DATA, raw);
      d.years = raw.years || {};
      d.paramOverrides = raw.paramOverrides || {};
      return d;
    } catch (e) {
      if (fs.existsSync(this.file)) { try { fs.copyFileSync(this.file, this.file + '.uszkodzony-' + Date.now()); } catch (_) { /* ignore */ } }
      return JSON.parse(JSON.stringify(DEFAULT_DATA));
    }
  }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  get settings() { return this.data.settings; }

  snapshot() {
    const d = this.data;
    return { settings: d.settings, profile: d.profile, years: d.years, paramOverrides: d.paramOverrides, paramLog: d.paramLog, knownNames: d.knownNames, outbox: d.outbox };
  }

  updateSettings(patch) {
    this.data.settings = deepMerge(this.data.settings, patch);
    this.save();
    return this.data.settings;
  }

  setKey(key, value) {
    if (!KEYS.includes(key)) throw new Error('Nieznany klucz danych: ' + key);
    this.data[key] = key === 'profile' ? deepMerge(DEFAULT_PROFILE, value || {}) : value;
    this.save();
    return this.data[key];
  }

  reset() {
    const settings = this.data.settings;
    this.data = JSON.parse(JSON.stringify(DEFAULT_DATA));
    this.data.settings = settings;
    this.save();
  }

  logOutbox(entry) {
    this.data.outbox.unshift({ at: new Date().toISOString(), ...entry });
    this.data.outbox = this.data.outbox.slice(0, 80);
    this.save();
  }
}

module.exports = { Store, DEFAULT_SETTINGS, DEFAULT_PROFILE, deepMerge };
