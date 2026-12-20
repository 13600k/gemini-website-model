/* Gemini Neon Guard — popup UI. */
(() => {
  'use strict';

  const TARGET_MODEL = 'Neon';
  const TARGET_EFFORT = 'High';
  const $ = id => document.getElementById(id);

  let tab = null;
  let status = null;
  let enabled = true;
  let note = '';
  let busy = false;

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function isGemini(t) {
    return !!t && /^https:\/\/gemini\.google\.com\//.test(t.url || '');
  }

  function sendToTab(tabId, msg) {
    return new Promise(resolve => {
      try {
        chrome.tabs.sendMessage(tabId, msg, response => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(response || null);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  async function inject(tabId) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      return true;
    } catch (e) {
      return false;
    }
  }

  function fmtAgo(ts) {
    if (!ts) return '';
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 5) return 'just now';
    if (s < 60) return s + 's ago';
    const m = Math.round(s / 60);
    if (m < 60) return m + 'm ago';
    return Math.round(m / 60) + 'h ago';
  }

  function render() {
    const toggle = $('toggle');
    const dot = $('dot');
    const stateText = $('stateText');
    const hint = $('hint');
    const apply = $('apply');
    const last = $('last');

    toggle.checked = enabled;
    $('toggleText').textContent = enabled ? 'On' : 'Off';

    if (!isGemini(tab)) {
      dot.className = 'dot idle';
      stateText.textContent = 'No Gemini tab';
      hint.textContent = 'Open gemini.google.com to use this.';
      apply.disabled = true;
      apply.textContent = 'Apply ' + TARGET_MODEL + ' · ' + TARGET_EFFORT + ' now';
      last.textContent = '';
      return;
    }

    if (!status) {
      dot.className = 'dot idle';
      stateText.textContent = 'Not connected';
      hint.textContent = note || 'Reload this Gemini tab to connect.';
      apply.disabled = busy;
      apply.textContent = busy ? 'Applying…' : 'Apply ' + TARGET_MODEL + ' · ' + TARGET_EFFORT + ' now';
      last.textContent = '';
      return;
    }

    const model = status.model || '?';
    const effort = status.effort || 'Low';
    stateText.textContent = model + ' · ' + effort;

    const isOk = status.ok === true;
    const isOff = status.enabled === false;
    dot.className = 'dot ' + (isOff ? 'idle' : isOk ? 'ok' : 'drift');

    if (note) hint.textContent = note;
    else if (isOff) hint.textContent = 'Auto-enforce is off. Apply now still works.';
    else if (isOk) hint.textContent = 'Locked in. Auto-fixes any revert.';
    else if (status.error) hint.textContent = status.error;
    else hint.textContent = 'Wrong setting detected — fixing automatically…';

    apply.disabled = busy;
    apply.textContent = busy ? 'Applying…' : 'Apply ' + TARGET_MODEL + ' · ' + TARGET_EFFORT + ' now';
    last.textContent = status.lastFixAt ? 'Last fix: ' + fmtAgo(status.lastFixAt) : 'Last fix: —';
  }

  async function refreshStatus() {
    if (!isGemini(tab)) return;
    let st = await sendToTab(tab.id, { type: 'gemini-fix:status' });
    if (!st) {
      // Content script missing (tab opened before install/reload): inject it once.
      const injected = await inject(tab.id);
      if (injected) {
        await sleep(120);
        st = await sendToTab(tab.id, { type: 'gemini-fix:status' });
      }
      if (!st) note = 'Reload this Gemini tab to connect.';
    }
    status = st;
  }

  async function init() {
    try {
      const stored = await chrome.storage.sync.get({ enabled: true });
      enabled = stored.enabled !== false;
    } catch (e) {
      enabled = true;
    }
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      tab = tabs && tabs[0] ? tabs[0] : null;
    } catch (e) {
      tab = null;
    }
    render();
    await refreshStatus();
    render();
  }

  $('toggle').addEventListener('change', async () => {
    enabled = $('toggle').checked;
    try {
      await chrome.storage.sync.set({ enabled });
    } catch (e) { /* ignore */ }
    if (isGemini(tab)) {
      const st = await sendToTab(tab.id, { type: 'gemini-fix:set-enabled', enabled });
      if (st) status = st;
    }
    note = '';
    render();
  });

  $('apply').addEventListener('click', async () => {
    if (busy || !isGemini(tab)) return;
    busy = true;
    note = '';
    render();
    let res = await sendToTab(tab.id, { type: 'gemini-fix:apply' });
    if (!res) {
      await inject(tab.id);
      await sleep(120);
      res = await sendToTab(tab.id, { type: 'gemini-fix:apply' });
    }
    busy = false;
    if (!res) {
      note = 'Reload this Gemini tab to connect.';
      render();
      return;
    }
    status = res;
    const r = res.result || {};
    if (r.ok) {
      note = r.changed
        ? 'Fixed → ' + (res.model || TARGET_MODEL) + ' · ' + (res.effort || TARGET_EFFORT)
        : 'Already ' + (res.model || TARGET_MODEL) + ' · ' + (res.effort || TARGET_EFFORT);
    } else {
      note = 'Could not apply: ' + (r.error || res.error || 'unknown error');
    }
    render();
  });

  try {
    chrome.runtime.onMessage.addListener((msg, sender) => {
      if (!msg || msg.type !== 'gemini-fix:state' || !sender || !sender.tab) return;
      if (!tab || sender.tab.id !== tab.id) return;
      status = msg.payload || status;
      render();
    });
  } catch (e) { /* previewing outside the extension */ }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { init(); });
  } else {
    init();
  }
})();
