/* global chrome, Choices, VkuParser, VkuScheduleParser, VkuStorage */
(function () {
  'use strict';

  const VKU_TAB_PATTERNS = [
    'https://daotao.vku.udn.vn/*',
    'https://dk1.vku.udn.vn/*',
    'https://dk2.vku.udn.vn/*'
  ];

  const ui = {
    state: VkuStorage.createDefaultState(),
    selectedCourses: [],
    catalogSignature: '',
    restoringChoices: false,
    liveTab: null,
    choicesInstance: null,
    armedCancelKey: null
  };

  const el = {};

  function cacheDom() {
    el.portalBadge = document.getElementById('popupPortalBadge');
    el.originBadge = document.getElementById('popupOriginBadge');
    el.creditBadge = document.getElementById('popupCreditBadge');
    el.openWorkspaceBtn = document.getElementById('openWorkspaceBtn');
    el.exportBtn = document.getElementById('popupExportBtn');
    el.loadingMessage = document.getElementById('loadingMessage');
    el.selectEl = document.getElementById('choices-multiple-remove-button');
    el.searchBtn = document.getElementById('searchBtn');
    el.showAllCoursesBtn = document.getElementById('showAllCoursesBtn');
    el.rescanBtn = document.getElementById('rescanBtn');
    el.resetBtn = document.getElementById('resetBtn');
    el.errorMessage = document.getElementById('errorMessage');
    el.openVaultBtn = document.getElementById('openVaultBtn');
    el.registeredList = document.getElementById('registeredList');
    el.conflictBox = document.getElementById('popupConflictBox');
    el.schedule = document.getElementById('schedule');
  }

  let messageTimer = null;
  function showStatus(msg, isError) {
    el.errorMessage.textContent = msg;
    el.errorMessage.className = isError
      ? 'error-message is-error show'
      : 'error-message show';
    if (messageTimer) clearTimeout(messageTimer);
    messageTimer = setTimeout(() => {
      el.errorMessage.classList.remove('show');
    }, 4500);
  }

  function sendTabMessage(tabId, payload) {
    return new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, payload, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response);
      });
    });
  }

  function sendRuntimeMessage(payload) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response);
      });
    });
  }

  function isLoggedInVkuUrl(url) {
    return Boolean(
      url &&
      /^https:\/\/(daotao|dk1|dk2)\.vku\.udn\.vn\//i.test(url) &&
      !/\/(login|dang-nhap)\b/i.test(url)
    );
  }

  function sortTabsByRecency(tabs) {
    return tabs.slice().sort((a, b) => {
      const activeDiff = (b.active ? 1 : 0) - (a.active ? 1 : 0);
      if (activeDiff !== 0) return activeDiff;
      const accessDiff = (b.lastAccessed || 0) - (a.lastAccessed || 0);
      if (accessDiff !== 0) return accessDiff;
      return (b.id || 0) - (a.id || 0);
    });
  }

  async function findActiveOrVkuTab() {
    const allVku = sortTabsByRecency(
      (await chrome.tabs.query({ url: VKU_TAB_PATTERNS })).filter((t) =>
        isLoggedInVkuUrl(t.url)
      )
    );
    if (allVku.length === 0) return null;

    const regTab = allVku.find((t) => /dang-ky-tin-chi/i.test(t.url || ''));
    if (regTab) return regTab;

    const lichHocTab = allVku.find((t) => /lich-hoc/i.test(t.url || ''));
    if (lichHocTab) return lichHocTab;

    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active && isLoggedInVkuUrl(active.url)) {
      return active;
    }
    return allVku[0];
  }

  async function ensureContentScripts(tabId) {
    try {
      const ping = await sendTabMessage(tabId, { action: 'ping' });
      if (ping && ping.ok) return;
    } catch (_) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['lib/vku-parser.js', 'lib/storage.js', 'content.js']
      });
    }
  }

  function computeCatalogSignature(catalogItems) {
    return catalogItems
      .map((c) => `${c.id}:${c.code}:${c.name}`)
      .sort()
      .join('|');
  }

  function initChoicesFromCatalog(forceRebuild) {
    if (typeof Choices === 'undefined') {
      showStatus('Không tải được Choices.js.', true);
      return;
    }

    const dedupMap = new Map();
    Object.values(ui.state.catalog || {}).forEach((c) => {
      if (c && c.id && !dedupMap.has(String(c.id))) {
        dedupMap.set(String(c.id), c);
      }
    });
    const catalogItems = Array.from(dedupMap.values());

    if (catalogItems.length === 0) {
      ui.catalogSignature = '';
      el.loadingMessage.textContent = 'Chưa có danh mục học phần. Hãy mở trang đăng ký VKU rồi bấm "Quét lại trang VKU".';
      el.loadingMessage.style.display = 'block';
      el.searchBtn.disabled = true;
      el.showAllCoursesBtn.disabled = true;
      return;
    }

    el.loadingMessage.style.display = 'none';
    el.selectEl.style.display = 'block';
    el.searchBtn.disabled = false;
    el.showAllCoursesBtn.disabled = false;

    const nextSig = computeCatalogSignature(catalogItems);
    if (!forceRebuild && ui.choicesInstance && nextSig === ui.catalogSignature) {
      return;
    }
    ui.catalogSignature = nextSig;

    const options = catalogItems.map((c) => ({
      value: String(c.id),
      label: `${c.code} - ${c.name} (ID:${c.id})`,
      customProperties: {
        searchText: VkuParser.normalizeSearchText(`${c.id} ${c.code} ${c.name}`)
      }
    }));

    if (ui.choicesInstance) {
      ui.choicesInstance.destroy();
      ui.choicesInstance = null;
    }
    el.selectEl.innerHTML = '';

    ui.choicesInstance = new Choices(el.selectEl, {
      choices: options,
      removeItemButton: true,
      duplicateItemsAllowed: false,
      searchResultLimit: 30,
      searchFields: ['label', 'value', 'customProperties.searchText'],
      fuseOptions: {
        threshold: 0.32,
        ignoreLocation: true
      },
      placeholder: true,
      placeholderValue: 'Nhập mã, tên môn (không cần dấu), hoặc ID...',
      noResultsText: 'Không tìm thấy học phần phù hợp',
      itemSelectText: 'Chọn'
    });

    const uniqueSelected = Array.from(new Set(ui.selectedCourses.map(String)));
    ui.selectedCourses = uniqueSelected;
    if (uniqueSelected.length > 0) {
      const validIds = new Set(options.map((o) => o.value));
      const toRestore = uniqueSelected.filter((id) => validIds.has(id));
      if (toRestore.length > 0) {
        ui.restoringChoices = true;
        try {
          ui.choicesInstance.setChoiceByValue(toRestore);
        } finally {
          ui.restoringChoices = false;
        }
      }
    }
  }

  function renderHeader() {
    if (ui.liveTab && ui.liveTab.url) {
      el.portalBadge.textContent = `Live: ${new URL(ui.liveTab.url).host}`;
      el.portalBadge.className = 'badge badge-live';
    } else {
      el.portalBadge.textContent = 'Offline Cache';
      el.portalBadge.className = 'badge badge-offline';
    }

    if (ui.state.portalOrigin) {
      el.originBadge.textContent = ui.state.portalOrigin.replace('https://', '');
      el.originBadge.classList.remove('hidden');
    } else {
      el.originBadge.classList.add('hidden');
    }

    const regCredits = ui.state.creditLimits.registeredCredits ||
      (ui.state.registeredCourses || []).reduce((s, c) => s + (Number(c.credits) || 0), 0);
    const plannedCredits = Object.values(ui.state.plannedClasses || {}).reduce(
      (s, c) => s + (Number(c.credits) || 0),
      0
    );
    const maxCredits = ui.state.creditLimits.maxCredits || '?';
    el.creditBadge.textContent = `${regCredits} + ${plannedCredits} / ${maxCredits} TC`;
  }

  function renderRegisteredAndPlannedList() {
    const reg = ui.state.registeredCourses || [];
    const planned = Object.values(ui.state.plannedClasses || {});

    if (reg.length === 0 && planned.length === 0) {
      el.registeredList.innerHTML = '<div class="empty-note">Chưa có học phần đã đăng ký hoặc dự kiến. Hãy quét trang VKU hoặc ghim lớp trong Workspace.</div>';
      return;
    }

    const regHtml = reg.map((c) => {
      const origin = c.portalOrigin || ui.state.portalOrigin;
      const cancelUrl = c.cancelUrl || VkuParser.buildCancelUrl(c.courseId, origin);
      const key = `reg:${c.courseId || c.code}`;
      const isArmed = ui.armedCancelKey === key;
      const sessionsText = (c.sessions || [])
        .map((s) => `${s.scheduleRaw}${s.weeksRaw ? ` (Tuần ${s.weeksRaw})` : ''}`)
        .join(' • ');

      return `
        <div class="course-item">
          <div class="course-info">
            <strong>${VkuParser.escapeHtml(c.name)}</strong>
            <span class="badge badge-neutral tabular-nums">ID:${VkuParser.escapeHtml(c.courseId || '?')}</span>
            <p>${VkuParser.escapeHtml(c.code)} • ${VkuParser.escapeHtml(String(c.credits))} TC • ${VkuParser.escapeHtml(c.lecturer || '')}</p>
            ${sessionsText ? `<p class="tabular-nums">Lịch: ${VkuParser.escapeHtml(sessionsText)}</p>` : ''}
          </div>
          <div class="course-actions">
            ${cancelUrl ? `<button type="button" class="btn-secondary-sm btn-xs copy-url-btn" data-url="${VkuParser.escapeHtml(cancelUrl)}">Copy Hủy</button>
            <button type="button" class="${isArmed ? 'reset-btn' : 'btn-danger-outline'} btn-xs cancel-open-btn" data-key="${VkuParser.escapeHtml(key)}" data-url="${VkuParser.escapeHtml(cancelUrl)}">${isArmed ? 'Xác nhận Hủy!' : 'Hủy'}</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const planHtml = planned.map((p) => {
      const sessionsText = (p.sessions || [])
        .map((s) => `${s.scheduleRaw}${s.weeksRaw ? ` (T${s.weeksRaw})` : ''}`)
        .join(' • ');

      return `
        <div class="course-item planned">
          <div class="course-info">
            <strong>[Dự kiến] ${VkuParser.escapeHtml(p.className || p.courseName)}</strong>
            <span class="badge badge-neutral tabular-nums">${VkuParser.escapeHtml(String(p.credits))} TC</span>
            <p>${VkuParser.escapeHtml(p.code)} • ${VkuParser.escapeHtml(p.lecturer || '')}</p>
            ${sessionsText ? `<p class="tabular-nums">Lịch: ${VkuParser.escapeHtml(sessionsText)}</p>` : ''}
          </div>
          <div class="course-actions">
            ${p.registerHref ? `<button type="button" class="btn-xs open-reg-btn" data-href="${VkuParser.escapeHtml(p.registerHref)}">Đăng ký</button>` : ''}
            <button type="button" class="btn-secondary-sm btn-xs unpin-plan-btn" data-class-key="${VkuParser.escapeHtml(p.classKey)}">Bỏ ghim</button>
          </div>
        </div>
      `;
    }).join('');

    el.registeredList.innerHTML = regHtml + planHtml;
  }

  function renderScheduleGrid() {
    const reg = (ui.state.registeredCourses || []).map((c) => ({ ...c, source: 'registered' }));
    const planned = Object.values(ui.state.plannedClasses || {}).map((c) => ({ ...c, source: 'planned' }));
    const pool = [...reg, ...planned];

    if (pool.length === 0) {
      el.conflictBox.classList.add('hidden');
      el.schedule.innerHTML = '<div class="empty-note">Chưa có lịch học để hiển thị.</div>';
      return;
    }

    const conflictsList = [];
    const conflictKeys = new Set();
    for (let i = 0; i < pool.length; i += 1) {
      const item = pool[i];
      const conflicts = VkuScheduleParser.findScheduleConflicts(item, pool);
      if (conflicts.length > 0) {
        conflictKeys.add(item.classKey || `reg:${item.courseId}`);
        conflicts.forEach((c) => conflictsList.push(`${item.className || item.name}: ${c.reason}`));
      }
    }

    if (conflictsList.length > 0) {
      const uniq = Array.from(new Set(conflictsList));
      el.conflictBox.textContent = `Cảnh báo trùng lịch: ${uniq.join(' | ')}`;
      el.conflictBox.classList.remove('hidden');
    } else {
      el.conflictBox.classList.add('hidden');
    }

    const cells = VkuScheduleParser.buildMergedTimetableCells(pool, conflictKeys);
    const headCols = VkuScheduleParser.DAYS.map((d) => `<th>${VkuParser.escapeHtml(d.fullLabel)}</th>`).join('');
    const bodyRows = VkuScheduleParser.PERIODS.map((period) => {
      const periodTime = VkuScheduleParser.PERIOD_TIMES[period] || '';
      const tds = VkuScheduleParser.DAYS.map((dayObj) => {
        const cell = cells.get(`${dayObj.day}:${period}`);
        if (!cell || cell.kind === 'covered') return '';

        if (cell.kind === 'merged') {
          const b = cell.entry;
          const cls = `${b.source === 'registered' ? 'reg' : 'plan'}${b.isConflict ? ' conflict' : ''}`;
          return `
            <td rowspan="${cell.rowspan}" class="tt-merged-td ${cls}">
              <div class="tt-chip ${cls} merged">
                <strong>${VkuParser.escapeHtml(b.title)}</strong>
                ${b.weeksRaw ? `<div style="opacity:0.9">Tuần ${VkuParser.escapeHtml(b.weeksRaw)}</div>` : ''}
              </div>
            </td>
          `;
        }

        const chips = cell.entries.map((c) => `
          <div class="tt-chip ${c.source === 'registered' ? 'reg' : 'plan'} ${c.isConflict ? 'conflict' : ''}">
            <strong>${VkuParser.escapeHtml(c.title)}</strong>
            ${c.weeksRaw ? `<div style="opacity:0.9">T${VkuParser.escapeHtml(c.weeksRaw)}</div>` : ''}
          </div>
        `).join('');
        return `<td><div class="tt-slot">${chips}</div></td>`;
      }).join('');
      return `<tr><td class="period-label tabular-nums">Tiết ${period}${periodTime ? `<div class="period-time">${periodTime}</div>` : ''}</td>${tds}</tr>`;
    }).join('');

    el.schedule.innerHTML = `
      <div class="schedule-table">
        <table>
          <thead><tr><th style="width:60px;">Tiết</th>${headCols}</tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;
  }

  function renderAll() {
    renderHeader();
    initChoicesFromCatalog();
    renderRegisteredAndPlannedList();
    renderScheduleGrid();
  }

  async function scanPortalTab(options = {}) {
    const tab = await findActiveOrVkuTab();
    ui.liveTab = tab;
    if (!tab) {
      renderHeader();
      return false;
    }
    await ensureContentScripts(tab.id);
    const res = await sendTabMessage(tab.id, { action: 'scanPortalPage', auto: Boolean(options.auto) });
    if (res && res.ok) {
      ui.state = await VkuStorage.loadState();
      renderAll();
      return true;
    }
    return false;
  }

  async function openWorkspace(hash) {
    await sendRuntimeMessage({ action: 'openWorkspace', tab: hash });
    window.close();
  }

  function exportJsonBackup() {
    const payload = VkuStorage.exportBackupPayload(ui.state);
    const needsRefreshCount = Object.values((payload.data && payload.data.courseDetails) || {})
      .reduce((sum, det) => sum + (Array.isArray(det && det.classes)
        ? det.classes.filter((c) => c && c.status === 'needs_refresh').length
        : 0), 0);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vku-shared-courses-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showStatus(
      needsRefreshCount > 0
        ? `Đã xuất JSON dùng chung (đã xóa nhãn trùng TKB cá nhân; ${needsRefreshCount} lớp thiếu link sẽ hiện nút "Tải link ĐK").`
        : 'Đã xuất JSON dùng chung (chỉ gồm lớp học phần, link ĐK & hủy — không gồm lịch cá nhân).'
    );
  }

  function bindEvents() {
    el.selectEl.addEventListener('change', () => {
      if (ui.restoringChoices) return;
      const selected = ui.choicesInstance ? ui.choicesInstance.getValue(true) : [];
      ui.selectedCourses = Array.from(new Set(selected.map(String)));
      chrome.storage.local.set({ selectedCourses: ui.selectedCourses });
    });

    el.searchBtn.addEventListener('click', async () => {
      const selected = ui.choicesInstance ? ui.choicesInstance.getValue(true) : ui.selectedCourses;
      const unique = Array.from(new Set((selected || []).map(String)));
      if (unique.length === 0) {
        showStatus('Vui lòng chọn ít nhất một học phần để tìm!', true);
        return;
      }
      await chrome.storage.local.set({ selectedCourses: unique });
      await openWorkspace('autofetch');
    });

    el.showAllCoursesBtn.addEventListener('click', async () => {
      await openWorkspace('all');
    });

    el.openWorkspaceBtn.addEventListener('click', async () => {
      await openWorkspace('classes');
    });

    el.openVaultBtn.addEventListener('click', async () => {
      await openWorkspace('vault');
    });

    el.rescanBtn.addEventListener('click', async () => {
      try {
        el.rescanBtn.disabled = true;
        const ok = await scanPortalTab({ auto: false });
        if (ok) {
          showStatus('Đã quét lại danh mục học phần và lịch đã đăng ký!');
        } else {
          showStatus('Không tìm thấy tab trang đăng ký VKU đang mở.', true);
        }
      } catch (err) {
        showStatus(err.message || 'Lỗi khi quét trang VKU.', true);
      } finally {
        el.rescanBtn.disabled = false;
      }
    });

    el.resetBtn.addEventListener('click', async () => {
      ui.selectedCourses = [];
      await chrome.storage.local.set({ selectedCourses: [] });
      if (ui.choicesInstance) {
        ui.choicesInstance.removeActiveItems();
      }
      showStatus('Đã xóa các môn đang chọn.');
    });

    el.exportBtn.addEventListener('click', exportJsonBackup);

    el.registeredList.addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('.copy-url-btn');
      if (copyBtn) {
        try {
          await navigator.clipboard.writeText(copyBtn.dataset.url);
          showStatus('Đã copy link Hủy học phần!');
        } catch (_) {
          showStatus('Không thể copy tự động.', true);
        }
        return;
      }

      const cancelBtn = e.target.closest('.cancel-open-btn');
      if (cancelBtn) {
        const key = cancelBtn.dataset.key;
        if (ui.armedCancelKey !== key) {
          ui.armedCancelKey = key;
          renderRegisteredAndPlannedList();
          showStatus('Bấm thêm lần nữa vào "Xác nhận Hủy!" để mở link xóa lớp.');
          return;
        }
        ui.armedCancelKey = null;
        await chrome.tabs.create({ url: cancelBtn.dataset.url });
        return;
      }

      const regBtn = e.target.closest('.open-reg-btn');
      if (regBtn) {
        await chrome.tabs.create({ url: regBtn.dataset.href });
        return;
      }

      const unpinBtn = e.target.closest('.unpin-plan-btn');
      if (unpinBtn) {
        const ckey = unpinBtn.dataset.classKey;
        if (ui.state.plannedClasses[ckey]) {
          delete ui.state.plannedClasses[ckey];
          await VkuStorage.saveState(ui.state);
          renderAll();
        }
      }
    });

    chrome.storage.onChanged.addListener(async (changes, areaName) => {
      if (areaName !== 'local') return;
      if (
        changes.registeredCourses ||
        changes.plannedClasses ||
        changes.catalog ||
        changes.creditLimits ||
        changes.lastScanAt
      ) {
        ui.state = await VkuStorage.loadState();
        renderAll();
      }
    });
  }

  async function init() {
    cacheDom();
    bindEvents();

    const [loadedState, rawSelection] = await Promise.all([
      VkuStorage.loadState(),
      chrome.storage.local.get(['selectedCourses'])
    ]);
    ui.state = loadedState;
    ui.selectedCourses = Array.isArray(rawSelection.selectedCourses)
      ? Array.from(new Set(rawSelection.selectedCourses.map(String)))
      : [];

    ui.liveTab = await findActiveOrVkuTab();
    renderAll();

    // Auto-scan live VKU tab silently to keep registered courses & catalog up to date
    if (ui.liveTab) {
      try {
        await scanPortalTab({ auto: true });
      } catch (_) {}
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
