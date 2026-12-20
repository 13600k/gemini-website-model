/* Gemini Neon Guard — background service worker (badge only). */
'use strict';

const COLORS = {
  ok: '#188038',
  drift: '#f9ab00',
  off: '#5f6368'
};

function setBadge(tabId, text, color, title) {
  try {
    chrome.action.setBadgeText({ tabId, text });
    chrome.action.setBadgeBackgroundColor({ tabId, color });
    chrome.action.setTitle({ tabId, title });
  } catch (e) {
    /* tab may already be gone */
  }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== 'gemini-fix:state' || !sender || !sender.tab) return;
  const tabId = sender.tab.id;
  const p = msg.payload || {};

  if (p.enabled === false) {
    setBadge(tabId, 'off', COLORS.off, 'Gemini Neon Guard — auto-enforce is off');
  } else if (p.ok) {
    setBadge(tabId, '✓', COLORS.ok, 'Gemini Neon Guard — ' + (p.model || 'Neon') + ' · ' + (p.effort || 'High'));
  } else {
    const state = (p.model || '?') + ' · ' + (p.effort || 'Low');
    const title = 'Gemini Neon Guard — ' + state + (p.error ? ' — ' + p.error : '');
    setBadge(tabId, '!', COLORS.drift, title);
  }
});
