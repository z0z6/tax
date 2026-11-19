'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, safeStorage, protocol, session } = require('electron');
const path = require('path');
const fs = require('fs');

const { Store } = require('./store');
const { ClaudeAccount } = require('./claude-account');
const { ClaudeCodeProvider, ApiProvider, OllamaProvider, findClaude } = require('./ai/providers');
const privacy = require('../renderer/lib/privacy');

const APP_NAME = 'Asystent PIT';
const PARAMS_URL = 'https://raw.githubusercontent.com/z0z6/tax/main/params/params.json';
app.setName(APP_NAME);
app.commandLine.appendSwitch('lang', 'pl');
if (process.platform === 'win32') app.setAppUserModelId('pl.z0z6.asystentpit');

// Wersja portable (Windows): dane obok pliku .exe
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
const dataDir = process.env.APP_DATA_DIR || (portableDir ? path.join(portableDir, 'Asystent PIT - dane') : path.join(app.getPath('userData'), 'dane'));
const scansDir = () => path.join(dataDir, 'skany');
const RENDERER = path.join(__dirname, '..', 'renderer');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let quitting = false;
let store, account;

const secretsFile = () => path.join(dataDir, 'klucz.bin');
function getApiKey() {
  try {
    const raw = fs.readFileSync(secretsFile());
    if (raw.slice(0, 4).toString() === 'b64:') return Buffer.from(raw.slice(4).toString(), 'base64').toString('utf8');
    return safeStorage.decryptString(raw);
  } catch (_) { return null; }
}
function setApiKey(key) {
  if (!key) { try { fs.unlinkSync(secretsFile()); } catch (_) { /* brak */ } return; }
  if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(secretsFile(), safeStorage.encryptString(key));
  else fs.writeFileSync(secretsFile(), 'b64:' + Buffer.from(key, 'utf8').toString('base64'));
}

function getProvider() {
  const s = store.settings;
  if (s.ai.provider === 'api') return new ApiProvider(s, getApiKey);
  if (s.ai.provider === 'ollama') return new OllamaProvider(s);
  if (s.ai.provider === 'offline') return null;
  return new ClaudeCodeProvider(s);
}

// ─────────── strażnik prywatności ───────────
// Każde zapytanie do AI przechodzi tutaj. Gdy w treści są dane podatnika (imię, nazwisko, PESEL,
// adres, NIP, numer konta, nazwy płatników…), a model nie działa lokalnie – wysyłka jest blokowana.
function allSecrets() {
  const d = store.data;
  const jobs = [];
  for (const y of Object.values(d.years || {})) jobs.push(...((y && y.jobs) || []));
  const extra = (d.knownNames || []).map((n) => ({ value: n, ph: 'OSOBA' }));
  for (const n of d.knownNames || []) for (const t of String(n).split(/\s+/)) if (t.length >= 3) extra.push({ value: t, ph: 'OSOBA', kind: 'name' });
  return privacy.secretsFrom({ profile: d.profile, jobs, extra });
}

function guard(text, provider) {
  const leaks = privacy.findLeaks(text, allSecrets());
  if (leaks.length && !(provider && provider.isLocal)) {
    const what = [...new Set(leaks.map((l) => `${l.kind} (${l.sample})`))].slice(0, 5).join(', ');
    const err = new Error(`Strażnik prywatności zablokował wysyłkę do AI – w treści wykryto: ${what}. Usuń te dane z tekstu i spróbuj ponownie.`);
    err.code = 'PRIVACY_BLOCK';
    throw err;
  }
  return leaks;
}

function emit(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function iconPath() { return path.join(__dirname, '..', 'assets', 'icon.png'); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.gz': 'application/gzip' };

function registerAppProtocol() {
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(RENDERER, rel));
    if (!file.startsWith(RENDERER)) return new Response('forbidden', { status: 403 });
    try {
      const buf = await fs.promises.readFile(file);
      return new Response(buf, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' } });
    } catch (_) { return new Response('not found', { status: 404 }); }
  });
}

// Okno aplikacji nie ma dostępu do internetu – tylko lokalne pliki. Sieć obsługuje wyłącznie proces główny:
// AI (po kontroli strażnika) i pobranie publicznego pliku z parametrami podatkowymi (bez wysyłania danych).
function lockDownNetwork() {
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => cb({ cancel: !/^(app|data|blob|devtools|chrome-extension):/i.test(details.url) }));
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'));
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 1020, minHeight: 660, show: false,
    frame: isMac, titleBarStyle: isMac ? 'hiddenInset' : undefined,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#f5f5f7',
    icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  win.setMenuBarVisibility(false);
  win.loadURL('app://local/index.html');
  win.once('ready-to-show', () => win.show());
  if (process.env.APP_SHOTS) win.webContents.on('console-message', (...a) => { const e = a[0]; console.log('[renderer]', e && e.message ? e.message : a.slice(1).join(' ')); });
  if (process.env.APP_SHOTS) win.webContents.once('did-finish-load', () => devScreenshots(process.env.APP_SHOTS));
  win.on('maximize', () => emit('window:state', { maximized: true }));
  win.on('unmaximize', () => emit('window:state', { maximized: false }));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

// Tryb deweloperski: zrzuty ekranu (APP_SHOTS=katalog, APP_STEPS="nazwa=<JS>=<ms>,...")
async function devScreenshots(dir) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fs.mkdirSync(dir, { recursive: true });
  const steps = (process.env.APP_STEPS || 'pulpit').split(',');
  await wait(1800);
  if (process.env.APP_TEST_FILE) {
    const files = process.env.APP_TEST_FILE.split(';').map((f) => ({ name: path.basename(f), b64: fs.readFileSync(f).toString('base64') }));
    await win.webContents.executeJavaScript(`window.__testFiles = ${JSON.stringify(files)}; true`);
  }
  for (const step of steps) {
    const [name, js, delay] = step.split('=');
    let result;
    if (js) result = await win.webContents.executeJavaScript(decodeURIComponent(js)).catch((e) => console.error(e));
    if (/\.(docx|csv|json)$/.test(name)) { if (result) fs.writeFileSync(path.join(dir, name), Buffer.from(result, 'base64')); continue; }
    await wait(Number(delay) || 1000);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG());
  }
  quitting = true;
  app.quit();
}

function showWindow() { if (!win || win.isDestroyed()) createWindow(); win.show(); win.focus(); }

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (err) { return { ok: false, error: err.message || String(err) }; }
  });
}

const safeName = (s) => String(s || 'plik').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120);

async function fetchRemoteParams() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(PARAMS_URL + '?t=' + Date.now(), { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`serwer odpowiedział kodem ${res.status}`);
    const text = await res.text();
    if (text.length > 300000) throw new Error('plik parametrów jest zbyt duży');
    return JSON.parse(text);
  } catch (e) {
    throw new Error('Nie udało się pobrać aktualnych parametrów: ' + (e.name === 'AbortError' ? 'przekroczono czas oczekiwania' : e.message));
  } finally { clearTimeout(t); }
}

function registerIpc() {
  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, dataDir, portable: !!portableDir, today: new Date().toISOString(), mobile: false, paramsUrl: PARAMS_URL }));
  handle('window:control', (action) => {
    if (!win) return false;
    if (action === 'close') { win.close(); return false; }
    if (action === 'minimize') { win.minimize(); return win.isMaximized(); }
    if (action === 'maximize') { const target = !win.isMaximized(); if (target) win.maximize(); else win.unmaximize(); return target; }
    return win.isMaximized();
  });

  handle('state:get', () => ({ ...store.snapshot(), hasApiKey: !!getApiKey(), claudePath: findClaude(store.settings.ai.claudePath) }));
  handle('settings:set', (patch) => {
    const s = store.updateSettings(patch);
    if (patch && patch.ui && patch.ui.theme) nativeTheme.themeSource = patch.ui.theme;
    return s;
  });
  handle('data:set', (key, value) => store.setKey(key, value));
  handle('data:reset', () => { store.reset(); try { fs.rmSync(scansDir(), { recursive: true, force: true }); } catch (_) { /* brak */ } return store.snapshot(); });

  // skany dokumentów płacowych – tylko na dysku tego komputera
  handle('scan:save', (base64) => {
    fs.mkdirSync(scansDir(), { recursive: true });
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.jpg`;
    fs.writeFileSync(path.join(scansDir(), id), Buffer.from(base64, 'base64'));
    return id;
  });
  handle('scan:read', (id) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(scansDir(), path.basename(id))).toString('base64'));
  handle('scan:delete', (id) => { try { fs.unlinkSync(path.join(scansDir(), path.basename(id))); } catch (_) { /* brak */ } return true; });

  handle('params:remote', () => fetchRemoteParams());

  handle('apikey:set', (key) => { setApiKey((key || '').trim()); return !!getApiKey(); });
  handle('ai:test', async () => { const p = getProvider(); if (!p) return 'Tryb bez AI – obliczenia działają lokalnie, bez internetu.'; return p.test(); });
  handle('ai:run', async (req) => {
    const p = getProvider();
    if (!p) throw new Error('Wybrano tryb bez AI. Włącz Claude w Ustawieniach → AI.');
    const { task, system, prompt, webSearch } = req || {};
    guard(`${system}\n${prompt}`, p);
    store.logOutbox({ task, provider: p.label, local: p.isLocal, chars: (system || '').length + (prompt || '').length, webSearch: !!webSearch, preview: String(prompt || '').slice(0, 6000) });
    const r = await p.run({ system, prompt, webSearch: !!webSearch && store.settings.ai.useWebSearch });
    return { text: r.text };
  });
  handle('privacy:check', (text) => privacy.findLeaks(text, allSecrets()));

  handle('claude:status', () => account.status());
  handle('claude:install', () => account.install());
  handle('claude:login', () => { store.updateSettings({ ai: { provider: 'claude-code' } }); return account.startLogin(); });
  handle('claude:code', (code) => account.submitCode(code));
  handle('claude:cancel', () => { account.cancelLogin(); return true; });
  handle('claude:logout', () => account.logout());
  handle('ai:browseClaude', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Wskaż program Claude Code', properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    store.updateSettings({ ai: { claudePath: r.filePaths[0] } });
    return r.filePaths[0];
  });

  handle('file:save', async ({ name, base64 }) => {
    const ext = path.extname(name).slice(1).toLowerCase();
    const filters = { docx: [{ name: 'Dokument Word', extensions: ['docx'] }], csv: [{ name: 'Arkusz CSV', extensions: ['csv'] }], json: [{ name: 'Kopia danych (JSON)', extensions: ['json'] }] }[ext] || [];
    const r = await dialog.showSaveDialog(win, { title: 'Zapisz plik', defaultPath: path.join(app.getPath('documents'), safeName(name)), filters });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(base64, 'base64'));
    return { path: r.filePath };
  });
  handle('file:open', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Wczytaj kopię danych', properties: ['openFile'], filters: [{ name: 'Kopia danych (JSON)', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return fs.readFileSync(r.filePaths[0], 'utf8');
  });
  handle('shell:showFile', (p) => shell.showItemInFolder(p));
  handle('shell:openExternal', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
}

app.on('second-instance', () => showWindow());

app.whenReady().then(() => {
  store = new Store(dataDir);
  nativeTheme.themeSource = process.env.APP_THEME || store.settings.ui.theme || 'system';
  account = new ClaudeAccount({ getSettings: () => store.settings, emit });
  registerAppProtocol();
  lockDownNetwork();
  registerIpc();
  createWindow();
  app.on('activate', showWindow);
});

app.on('before-quit', () => { quitting = true; if (account) account.cancelLogin(); });
app.on('window-all-closed', () => app.quit());
