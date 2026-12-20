/* Gemini Neon Guard — content script.
 *
 * Keeps the Gemini web app on model "Neon" with thinking effort "High".
 * Gemini silently reverts these (sometimes on reload, sometimes mid-chat),
 * so we watch the composer picker and re-apply whenever it drifts.
 *
 * Handles both composer variants Gemini A/B-tests:
 *   A: <button aria-label="Open mode picker, currently Neon High">
 *      menu: gem-menu[data-test-id="gem-mode-menu"], items with
 *            role=menuitemradio + data-mode-id / data-test-id="bard-mode-option-<id>",
 *            "Thinking level" row: [value="thinking_level"].
 *   B: <button aria-label="Selected model: Neon High">
 *      menu: div[role=menu] with role=menuitemradio items carrying
 *            data-test-id="bard-mode-option-<id>", "Thinking level" row: role=menuitem[aria-haspopup="menu"].
 *
 * Thinking effort has no id hooks, so effort options are matched by their
 * visible text token (Low / Medium / High). When effort is Low the chip shows
 * only the model name, so a missing effort label means "not High".
 */
(() => {
  'use strict';
  if (window.__geminiNeonGuardLoaded) return;
  window.__geminiNeonGuardLoaded = true;

  const VERSION = '1.0.0';
  const TARGET_MODEL = 'Neon';
  const TARGET_EFFORT = 'High';
  const TARGET_MODEL_ID = 'e6fa609c3fa255c0';
  const TARGET_OPTION_TESTID = 'bard-mode-option-' + TARGET_MODEL_ID;
  const EFFORT_WORD = /\b(High|Medium|Low)\b/i;
  const POLL_MS = 40;

  // ---------- small DOM helpers ----------

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function waitFor(fn, timeout = 3000) {
    const end = Date.now() + timeout;
    for (;;) {
      try {
        const value = fn();
        if (value) return value;
      } catch (e) { /* ignore */ }
      if (Date.now() >= end) return null;
      await sleep(POLL_MS);
    }
  }

  function textOf(el) {
    return ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim();
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
  }

  function findPicker() {
    let fallback = null;
    for (const b of document.querySelectorAll('button[aria-label]')) {
      const label = b.getAttribute('aria-label') || '';
      if (!/^(Open mode picker|Selected model)/i.test(label)) continue;
      if (isVisible(b)) return b;
      if (!fallback) fallback = b;
    }
    return fallback;
  }

  function parsePickerLabel(label) {
    let s = String(label || '').trim();
    const prefix = s.match(/^(?:Open mode picker\s*,\s*currently|Selected model)\s*:?\s*/i);
    if (prefix) s = s.slice(prefix[0].length);
    s = s.replace(/\s+/g, ' ').trim();
    const effortMatch = s.match(EFFORT_WORD);
    let effort = null;
    if (effortMatch) {
      effort = effortMatch[1].charAt(0).toUpperCase() + effortMatch[1].slice(1).toLowerCase();
    }
    const model = s.replace(EFFORT_WORD, '').replace(/\s+/g, ' ').trim() || null;
    return { model, effort };
  }

  function readState() {
    const btn = findPicker();
    if (!btn) return null;
    const label = btn.getAttribute('aria-label') || '';
    let parsed = parsePickerLabel(label);
    if (!parsed.model) {
      const alt = parsePickerLabel(textOf(btn));
      if (alt.model) parsed = alt;
    }
    return { model: parsed.model, effort: parsed.effort, label };
  }

  function isTargetState(st) {
    return !!st && st.model === TARGET_MODEL && st.effort === TARGET_EFFORT;
  }

  function isModelOption(el) {
    return el.hasAttribute('data-mode-id') ||
      /^bard-mode-option-/.test(el.getAttribute('data-test-id') || '');
  }

  function modelOptionNodes() {
    const out = [];
    for (const el of document.querySelectorAll('[role="menuitemradio"]')) {
      if (isModelOption(el) && isVisible(el)) out.push(el);
    }
    return out;
  }

  function effortOptionNodes() {
    const out = [];
    for (const el of document.querySelectorAll('[role="menuitemradio"]')) {
      if (isModelOption(el) || !isVisible(el)) continue;
      if (EFFORT_WORD.test(textOf(el))) out.push(el);
    }
    return out;
  }

  function findModelOption() {
    const opts = modelOptionNodes();
    const byId = opts.find(el =>
      el.getAttribute('data-mode-id') === TARGET_MODEL_ID ||
      el.getAttribute('data-test-id') === TARGET_OPTION_TESTID);
    if (byId) return byId;
    const re = new RegExp('\\b' + TARGET_MODEL + '\\b', 'i');
    return opts.find(el => re.test(textOf(el))) || null;
  }

  function findThinkingRow() {
    let fallback = null;
    const nodes = document.querySelectorAll(
      '[value="thinking_level"], [role="menuitem"][aria-haspopup="menu"], [role="menuitem"][aria-haspopup="true"]'
    );
    for (const el of nodes) {
      if (!isVisible(el)) continue;
      if (/^Thinking level\b/i.test(textOf(el))) return el;
      if (!fallback && el.getAttribute('value') === 'thinking_level') fallback = el;
    }
    if (fallback) return fallback;
    for (const el of document.querySelectorAll('[role="menuitem"], gem-menu-item')) {
      if (isVisible(el) && /^Thinking level\b/i.test(textOf(el))) return el;
    }
    return null;
  }

  function findEffortOption(level) {
    const re = new RegExp('\\b' + level + '\\b', 'i');
    return effortOptionNodes().find(el => re.test(textOf(el))) || null;
  }

  async function openModeMenu() {
    if (modelOptionNodes().length) return true;
    for (let attempt = 0; attempt < 2; attempt++) {
      const btn = findPicker();
      if (!btn) return false;
      btn.click();
      if (await waitFor(() => modelOptionNodes().length > 0, 2500)) return true;
      await sleep(120);
    }
    return false;
  }

  // ---------- fix steps ----------

  async function ensureModel() {
    const before = readState();
    if (!before || before.model === TARGET_MODEL) return false;
    if (!(await openModeMenu())) throw new Error('Mode menu did not open');
    const opt = await waitFor(findModelOption, 1200);
    if (!opt) throw new Error(TARGET_MODEL + ' option not found');
    opt.click();
    const switched = await waitFor(() => {
      const st = readState();
      return st && st.model === TARGET_MODEL;
    }, 3500);
    if (!switched) throw new Error('Model did not switch to ' + TARGET_MODEL);
    await waitFor(() => modelOptionNodes().length === 0 && effortOptionNodes().length === 0, 2000);
    return true;
  }

  async function ensureEffort() {
    const before = readState();
    if (!before || before.effort === TARGET_EFFORT) return false;
    if (!(await openModeMenu())) throw new Error('Mode menu did not open');
    const row = await waitFor(findThinkingRow, 1500);
    if (!row) throw new Error('Thinking level row not found');
    row.click();
    const opt = await waitFor(() => findEffortOption(TARGET_EFFORT), 2500);
    if (!opt) throw new Error('Thinking level ' + TARGET_EFFORT + ' not found');
    opt.click();
    const switched = await waitFor(() => {
      const st = readState();
      return st && st.effort === TARGET_EFFORT;
    }, 3500);
    if (!switched) throw new Error('Effort did not switch to ' + TARGET_EFFORT);
    await waitFor(() => modelOptionNodes().length === 0 && effortOptionNodes().length === 0, 2000);
    return true;
  }

  // ---------- state / status ----------

  let enabled = true;
  let lastFixAt = 0;
  let lastError = '';
  let lastResult = null;
  let activeFix = null;
  let failStreak = 0;
  let nextAutoAt = 0;

  function currentStatus() {
    const st = readState();
    const model = st ? st.model : null;
    const effort = st ? st.effort : null;
    return {
      supported: true,
      enabled,
      model,
      effort,
      ok: !!st && model === TARGET_MODEL && effort === TARGET_EFFORT,
      lastFixAt,
      error: lastError,
      lastResult
    };
  }

  function publish(result) {
    if (result !== undefined) lastResult = result || null;
    const payload = currentStatus();
    try {
      const p = chrome.runtime.sendMessage({ type: 'gemini-fix:state', payload });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) { /* extension was reloaded */ }
    return payload;
  }

  function fixNow(source) {
    if (activeFix) return activeFix;
    activeFix = (async () => {
      let changedAny = false;
      let err = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const st = readState();
          if (!st) throw new Error('Model picker not found');
          if (st.model !== TARGET_MODEL) {
            changedAny = (await ensureModel()) || changedAny;
          }
          const mid = readState();
          if (mid && mid.effort !== TARGET_EFFORT) {
            changedAny = (await ensureEffort()) || changedAny;
          }
          const end = readState();
          if (isTargetState(end)) {
            err = null;
            break;
          }
          err = new Error('Could not reach ' + TARGET_MODEL + ' · ' + TARGET_EFFORT);
        } catch (e) {
          err = e;
          await sleep(350);
        }
      }
      const end = readState();
      const ok = isTargetState(end);
      if (ok) {
        lastError = '';
        if (changedAny) lastFixAt = Date.now();
        failStreak = 0;
        nextAutoAt = 0;
      } else {
        lastError = (err && err.message) || ('Could not apply ' + TARGET_MODEL + ' · ' + TARGET_EFFORT);
        failStreak++;
      }
      const result = {
        ok,
        changed: changedAny,
        source: source || 'auto',
        model: end ? end.model : null,
        effort: end ? end.effort : null,
        error: ok ? '' : lastError
      };
      publish(result);
      return result;
    })().finally(() => { activeFix = null; });
    return activeFix;
  }

  // ---------- watchdog ----------

  let observer = null;
  let intervalId = 0;
  let checkTimer = 0;
  let settleSeq = 0;

  async function autoCheck() {
    if (!enabled || activeFix) return;
    if (Date.now() < nextAutoAt) return;
    const st = readState();
    if (!st || isTargetState(st)) return;
    // Let the app finish rendering/initializing before acting.
    const seq = ++settleSeq;
    await sleep(350);
    if (seq !== settleSeq || !enabled || activeFix) return;
    if (Date.now() < nextAutoAt) return;
    const st2 = readState();
    if (!st2 || isTargetState(st2)) return;
    const res = await fixNow('auto');
    if (!res.ok) {
      const delay = Math.min(60000, 4000 * Math.pow(2, Math.min(failStreak - 1, 4)));
      nextAutoAt = Date.now() + delay;
    }
  }

  function scheduleCheck(delay) {
    if (!enabled || checkTimer) return;
    checkTimer = setTimeout(() => {
      checkTimer = 0;
      autoCheck();
    }, typeof delay === 'number' ? delay : 150);
  }

  function startWatch() {
    if (observer) return;
    observer = new MutationObserver(() => scheduleCheck(150));
    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label']
    });
    intervalId = setInterval(() => scheduleCheck(0), 1500);
    scheduleCheck(0);
  }

  function stopWatch() {
    if (observer) { observer.disconnect(); observer = null; }
    if (intervalId) { clearInterval(intervalId); intervalId = 0; }
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = 0; }
  }

  function setEnabled(value) {
    const next = value !== false;
    if (next === enabled) return currentStatus();
    enabled = next;
    if (enabled) {
      nextAutoAt = 0;
      startWatch();
    } else {
      stopWatch();
    }
    return publish();
  }

  // ---------- init ----------

  function registerListeners() {
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes && changes.enabled) {
          setEnabled(changes.enabled.newValue !== false);
        }
      });
    } catch (e) { /* ignore */ }

    try {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (!msg || typeof msg.type !== 'string') return;
        if (msg.type === 'gemini-fix:status') {
          sendResponse(currentStatus());
          return;
        }
        if (msg.type === 'gemini-fix:set-enabled') {
          sendResponse(setEnabled(msg.enabled !== false));
          return;
        }
        if (msg.type === 'gemini-fix:apply') {
          fixNow('manual')
            .then(result => sendResponse(Object.assign(currentStatus(), { result })))
            .catch(err => sendResponse(Object.assign(currentStatus(), {
              result: { ok: false, changed: false, error: String((err && err.message) || err) }
            })));
          return true;
        }
      });
    } catch (e) { /* ignore */ }
  }

  async function init() {
    try {
      const stored = await chrome.storage.sync.get({ enabled: true });
      enabled = stored.enabled !== false;
    } catch (e) {
      enabled = true;
    }
    if (enabled) startWatch();
    publish(null);
  }

  // Exposed for the mock test page; in production this lives in the content
  // script's isolated world and is not reachable from the page.
  window.__geminiNeonGuard = {
    version: VERSION,
    target: { model: TARGET_MODEL, effort: TARGET_EFFORT },
    readState,
    parsePickerLabel,
    currentStatus,
    fixNow,
    setEnabled,
    publish
  };

  registerListeners();
  init().catch(() => {});
})();
