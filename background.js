/* global chrome, importScripts, VkuStorage */
importScripts('lib/storage.js');

async function ensureMigratedStorage() {
  try {
    const state = await VkuStorage.loadState();
    await VkuStorage.saveState(state);
  } catch (err) {
    console.error('[VKU Helper] Storage migration failed:', err);
  }
}

async function openOrFocusWorkspace(initialTab) {
  const baseUrl = chrome.runtime.getURL('workspace.html');
  const targetUrl = initialTab ? `${baseUrl}#${encodeURIComponent(initialTab)}` : baseUrl;
  const existingTabs = await chrome.tabs.query({ url: `${baseUrl}*` });

  if (existingTabs && existingTabs.length > 0) {
    const tab = existingTabs[0];
    const updateProps = { active: true };
    if (initialTab) {
      updateProps.url = targetUrl;
    }
    await chrome.tabs.update(tab.id, updateProps);
    if (typeof tab.windowId === 'number') {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return { ok: true, tabId: tab.id, reused: true };
  }

  const created = await chrome.tabs.create({ url: targetUrl });
  return { ok: true, tabId: created.id, reused: false };
}

chrome.runtime.onInstalled.addListener(() => {
  ensureMigratedStorage();
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || !request.action) return false;

  if (request.action === 'openWorkspace') {
    openOrFocusWorkspace(request.tab)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err ? err.message : 'Cannot open workspace' }));
    return true;
  }

  return false;
});
