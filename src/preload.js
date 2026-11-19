'use strict';
// Most między oknem a procesem głównym. Na Androidzie ten sam interfejs `window.api`
// dostarcza src/renderer/platform-android.js.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

contextBridge.exposeInMainWorld('api', {
  info: () => call('app:info'),
  windowControl: (a) => call('window:control', a),
  getState: () => call('state:get'),
  setSettings: (patch) => call('settings:set', patch),
  setData: (key, value) => call('data:set', key, value),
  resetData: () => call('data:reset'),
  saveScan: (base64) => call('scan:save', base64),
  readScan: (id) => call('scan:read', id),
  deleteScan: (id) => call('scan:delete', id),
  fetchParams: () => call('params:remote'),
  setApiKey: (k) => call('apikey:set', k),
  testAi: () => call('ai:test'),
  aiRun: (req) => call('ai:run', req),
  privacyCheck: (text) => call('privacy:check', text),
  claudeStatus: () => call('claude:status'),
  claudeInstall: () => call('claude:install'),
  claudeLogin: () => call('claude:login'),
  claudeCode: (code) => call('claude:code', code),
  claudeCancel: () => call('claude:cancel'),
  claudeLogout: () => call('claude:logout'),
  browseClaude: () => call('ai:browseClaude'),
  saveFile: (f) => call('file:save', f),
  openFile: () => call('file:open'),
  showFile: (p) => call('shell:showFile', p),
  openExternal: (u) => call('shell:openExternal', u),
  on: (channel, fn) => {
    const allowed = ['window:state', 'claude:log', 'claude:login'];
    if (!allowed.includes(channel)) return () => {};
    const h = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  }
});
