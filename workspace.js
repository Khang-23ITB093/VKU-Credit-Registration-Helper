/* global chrome, VkuParser, VkuScheduleParser, VkuStorage */
(function () {
  'use strict';

  const VKU_TAB_PATTERNS = [
    'https://daotao.vku.udn.vn/*',
    'https://dk1.vku.udn.vn/*',
    'https://dk2.vku.udn.vn/*'
  ];

  const ui = {
    state: VkuStorage.createDefaultState(),
    selectedIds: new Set(),
    failedIds: new Set(),
    failedErrors: {},
    activeTab: 'classes',
    pickerQuery: '',
    vaultQuery: '',
    onlyOpen: false,
    hideConflict: false,
    forceRefresh: false,
    lecturerFilters: {},
    allAccordionsOpen: true,
    isFetching: false,
    liveTab: null,
    pendingCancel: null,
    pendingImportPayload: null
  };

  const el = {};

  function cacheDom() {
    el.originBadge = document.getElementById('originBadge');
    el.liveStatusBadge = document.getElementById('liveStatusBadge');
    el.creditSummaryBadge = document.getElementById('creditSummaryBadge');
    el.lastScanText = document.getElementById('lastScanText');
    el.timeoutSelect = document.getElementById('timeoutSelect');
    el.scanPortalBtn = document.getElementById('scanPortalBtn');
    el.exportJsonBtn = document.getElementById('exportJsonBtn');
    el.importJsonBtn = document.getElementById('importJsonBtn');
    el.importFileInput = document.getElementById('importFileInput');

    el.progressWrap = document.getElementById('progressWrap');
    el.progressBarFill = document.getElementById('progressBarFill');
    el.progressText = document.getElementById('progressText');
    el.aimdBadge = document.getElementById('aimdBadge');
    el.stopFetchBtn = document.getElementById('stopFetchBtn');
    el.retryFailedBtn = document.getElementById('retryFailedBtn');
    el.failedCountBadge = document.getElementById('failedCountBadge');
    el.dismissProgressBtn = document.getElementById('dismissProgressBtn');

    el.coursePickerRoot = document.getElementById('coursePickerRoot');
    el.pickerSearch = document.getElementById('pickerSearch');
    el.pickerDropdown = document.getElementById('pickerDropdown');
    el.pickerTags = document.getElementById('pickerTags');

    el.onlyOpenToggle = document.getElementById('onlyOpenToggle');
    el.hideConflictToggle = document.getElementById('hideConflictToggle');
    el.forceRefreshToggle = document.getElementById('forceRefreshToggle');
    el.fetchSelectedBtn = document.getElementById('fetchSelectedBtn');
    el.selectedCountBadge = document.getElementById('selectedCountBadge');
    el.fetchAllBtn = document.getElementById('fetchAllBtn');
    el.toggleAllAccordionsBtn = document.getElementById('toggleAllAccordionsBtn');
    el.clearPickerBtn = document.getElementById('clearPickerBtn');

    el.viewTabs = Array.from(document.querySelectorAll('.view-tab'));
    el.tabPanelClasses = document.getElementById('tabPanelClasses');
    el.tabPanelTimetable = document.getElementById('tabPanelTimetable');
    el.tabPanelVault = document.getElementById('tabPanelVault');
    el.tabClassesCount = document.getElementById('tabClassesCount');
    el.tabPlannedCount = document.getElementById('tabPlannedCount');
    el.tabRegCount = document.getElementById('tabRegCount');

    el.tocList = document.getElementById('tocList');
    el.courseList = document.getElementById('courseList');

    el.copyAllPlannedBtn = document.getElementById('copyAllPlannedBtn');
    el.openAllPlannedBtn = document.getElementById('openAllPlannedBtn');
    el.clearPlannedBtn = document.getElementById('clearPlannedBtn');
    el.conflictAlertsBox = document.getElementById('conflictAlertsBox');
    el.timetableGridWrap = document.getElementById('timetableGridWrap');

    el.manualOriginInput = document.getElementById('manualOriginInput');
    el.manualCourseIdInput = document.getElementById('manualCourseIdInput');
    el.manualCopyCancelBtn = document.getElementById('manualCopyCancelBtn');
    el.manualOpenCancelBtn = document.getElementById('manualOpenCancelBtn');
    el.manualCancelPreview = document.getElementById('manualCancelPreview');
    el.registeredSummaryBadge = document.getElementById('registeredSummaryBadge');
    el.registeredTableWrap = document.getElementById('registeredTableWrap');
    el.clearHistoryBtn = document.getElementById('clearHistoryBtn');
    el.historyTableWrap = document.getElementById('historyTableWrap');
    el.vaultSearchInput = document.getElementById('vaultSearchInput');
    el.idVaultTableWrap = document.getElementById('idVaultTableWrap');

    el.toastContainer = document.getElementById('toastContainer');
    el.confirmCancelDialog = document.getElementById('confirmCancelDialog');
    el.confirmCancelText = document.getElementById('confirmCancelText');
    el.confirmCancelUrl = document.getElementById('confirmCancelUrl');
    el.confirmCancelAbortBtn = document.getElementById('confirmCancelAbortBtn');
    el.confirmCancelProceedBtn = document.getElementById('confirmCancelProceedBtn');

    el.importModeDialog = document.getElementById('importModeDialog');
    el.importSummaryText = document.getElementById('importSummaryText');
    el.importCancelBtn = document.getElementById('importCancelBtn');
    el.importMergeBtn = document.getElementById('importMergeBtn');
    el.importReplaceBtn = document.getElementById('importReplaceBtn');
  }

  function showToast(msg, isError) {
    const div = document.createElement('div');
    div.className = isError ? 'toast error' : 'toast';
    div.textContent = msg;
    el.toastContainer.appendChild(div);
    setTimeout(() => div.remove(), 3200);
  }

  async function copyText(text, label) {
    if (!text) {
      showToast('Không có nội dung để copy.', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(label || 'Đã copy vào clipboard.');
    } catch (_) {
      showToast('Không thể copy tự động.', true);
    }
  }

  function formatTimeAgo(ts) {
    if (!ts) return '';
    const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (diffSec < 60) return `${diffSec}s trước`;
    const diffMin = Math.round(diffSec / 60);
    if (diffMin < 60) return `${diffMin}p trước`;
    return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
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

  async function findBestVkuTab() {
    const tabs = sortTabsByRecency(
      (await chrome.tabs.query({ url: VKU_TAB_PATTERNS })).filter((t) =>
        isLoggedInVkuUrl(t.url)
      )
    );
    if (tabs.length === 0) return null;
    const regTab = tabs.find((t) => /dang-ky-tin-chi/i.test(t.url || ''));
    if (regTab) return regTab;
    const lichHocTab = tabs.find((t) => /lich-hoc/i.test(t.url || ''));
    if (lichHocTab) return lichHocTab;
    if (ui.state.portalOrigin) {
      const sameOrigin = tabs.find((t) => (t.url || '').startsWith(ui.state.portalOrigin));
      if (sameOrigin) return sameOrigin;
    }
    return tabs[0];
  }

  async function ensureTabReady(tab) {
    if (!tab || !tab.id) throw new Error('Không tìm thấy tab VKU đang mở.');
    try {
      const ping = await sendTabMessage(tab.id, { action: 'ping' });
      if (ping && ping.ok) return tab;
    } catch (_) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['lib/vku-parser.js', 'lib/storage.js', 'content.js']
      });
    }
    return tab;
  }

  async function refreshLiveTabStatus() {
    try {
      const tab = await findBestVkuTab();
      ui.liveTab = tab;
      if (tab && tab.url) {
        el.liveStatusBadge.textContent = `Live: ${new URL(tab.url).host}`;
        el.liveStatusBadge.className = 'badge badge-green';
      } else {
        el.liveStatusBadge.textContent = 'Offline Cache';
        el.liveStatusBadge.className = 'badge badge-orange';
      }
    } catch (_) {
      ui.liveTab = null;
    }
  }

  function persistSelectedIds() {
    chrome.storage.local.set({ selectedCourses: Array.from(ui.selectedIds) });
  }

  function getSchedulePool() {
    const reg = (ui.state.registeredCourses || []).map((c) => ({ ...c, source: 'registered' }));
    const planned = Object.values(ui.state.plannedClasses || {}).map((c) => ({ ...c, source: 'planned' }));
    return [...reg, ...planned];
  }

  function renderHeader() {
    const origin = ui.state.portalOrigin;
    el.originBadge.textContent = origin ? origin.replace('https://', '') : 'Chưa quét cổng';
    el.originBadge.className = origin ? 'badge badge-green' : 'badge badge-gray';
    el.lastScanText.textContent = ui.state.lastScanAt ? `Quét ${formatTimeAgo(ui.state.lastScanAt)}` : '';

    const regCredits = ui.state.creditLimits.registeredCredits ||
      (ui.state.registeredCourses || []).reduce((s, c) => s + (Number(c.credits) || 0), 0);
    const plannedCredits = Object.values(ui.state.plannedClasses || {}).reduce(
      (s, c) => s + (Number(c.credits) || 0),
      0
    );
    const maxCredits = ui.state.creditLimits.maxCredits || '?';
    el.creditSummaryBadge.textContent = `${regCredits} + ${plannedCredits} / ${maxCredits} TC`;

    el.timeoutSelect.value = String(ui.state.settings.timeoutMs || 15000);
    el.selectedCountBadge.textContent = String(ui.selectedIds.size);
    el.fetchSelectedBtn.disabled = ui.isFetching || ui.selectedIds.size === 0;
    el.fetchAllBtn.disabled = ui.isFetching || Object.keys(ui.state.catalog || {}).length === 0;
    el.scanPortalBtn.disabled = ui.isFetching;

    const failedCount = ui.failedIds.size;
    el.failedCountBadge.textContent = String(failedCount);
    el.stopFetchBtn.classList.toggle('hidden', !ui.isFetching);
    el.retryFailedBtn.classList.toggle('hidden', failedCount === 0 || ui.isFetching);

    if (!el.manualOriginInput.value && origin) {
      el.manualOriginInput.value = origin;
    }
    updateManualCancelPreview();
  }

  function renderPickerDropdown() {
    const catalog = Object.values(ui.state.catalog || {});
    const matched = catalog
      .filter((c) => VkuParser.matchesSearchQuery(`${c.id} ${c.code} ${c.name}`, ui.pickerQuery))
      .slice(0, 40);

    if (matched.length === 0) {
      el.pickerDropdown.innerHTML = '<div class="picker-option" style="color:#888;cursor:default;">Không tìm thấy học phần phù hợp</div>';
      return;
    }

    el.pickerDropdown.innerHTML = matched.map((c) => {
      const isSelected = ui.selectedIds.has(c.id);
      const det = ui.state.courseDetails[c.id];
      const hasCache = det && Array.isArray(det.classes) && det.classes.length > 0;
      const rightBadge = isSelected
        ? '<span class="badge badge-green">Đã chọn</span>'
        : (hasCache ? '<span class="badge badge-gray">Cache</span>' : `<span class="meta-text">ID:${VkuParser.escapeHtml(c.id)}</span>`);

      return `
        <div class="picker-option ${isSelected ? 'selected' : ''}" data-course-id="${VkuParser.escapeHtml(c.id)}" role="option" aria-selected="${isSelected}">
          <span><strong>${VkuParser.escapeHtml(c.code)}</strong> - ${VkuParser.escapeHtml(c.name)} (${VkuParser.escapeHtml(String(c.credits))} TC)</span>
          ${rightBadge}
        </div>
      `;
    }).join('');
  }

  function renderPickerTags() {
    if (ui.selectedIds.size === 0) {
      el.pickerTags.innerHTML = '';
      return;
    }
    const tagsHtml = Array.from(ui.selectedIds).map((id) => {
      const c = ui.state.catalog[id];
      const label = c ? `${c.code} - ${c.name}` : `ID ${id}`;
      return `
        <span class="picker-tag">
          <span>${VkuParser.escapeHtml(label)}</span>
          <button type="button" class="picker-tag-remove" data-course-id="${VkuParser.escapeHtml(id)}" aria-label="Bỏ chọn">×</button>
        </span>
      `;
    }).join('');
    el.pickerTags.innerHTML = tagsHtml;
  }

  function getDisplayedCourseGroups() {
    const details = ui.state.courseDetails || {};
    const catalog = ui.state.catalog || {};
    const rawIds = ui.selectedIds.size > 0
      ? Array.from(ui.selectedIds)
      : [...Object.keys(details), ...Object.keys(catalog)];
    const ids = Array.from(new Set(rawIds.map(String)));

    const groups = [];
    for (let i = 0; i < ids.length; i += 1) {
      const id = String(ids[i]);
      const cat = catalog[id];
      const det = details[id];
      if (det) {
        groups.push({
          id,
          code: det.code || (cat && cat.code) || '',
          name: det.name || (cat && cat.name) || `Học phần #${id}`,
          credits: det.credits || (cat && cat.credits) || 0,
          portalOrigin: det.portalOrigin || (cat && cat.portalOrigin) || ui.state.portalOrigin,
          fetchedAt: det.fetchedAt,
          classes: Array.isArray(det.classes) ? det.classes : [],
          uncached: false
        });
      } else if (cat) {
        groups.push({
          id,
          code: cat.code,
          name: cat.name,
          credits: cat.credits,
          portalOrigin: cat.portalOrigin || ui.state.portalOrigin,
          fetchedAt: null,
          classes: [],
          uncached: true
        });
      }
    }
    return groups;
  }

  function getLecturerLabel(cls) {
    return (cls && cls.lecturer ? String(cls.lecturer).trim() : '') || 'Chưa phân công';
  }

  function isClassAvailable(cls) {
    if (!cls) return false;
    const isFull = cls.status === 'full' || (cls.maxSlots > 0 && cls.enrolled >= cls.maxSlots);
    if (isFull) return false;
    return Boolean(cls.registerHref || cls.status === 'open' || cls.status === 'needs_refresh');
  }

  function renderClassesTab() {
    const totalCachedClasses = Object.values(ui.state.courseDetails || {}).reduce(
      (sum, d) => sum + (Array.isArray(d.classes) ? d.classes.length : 0),
      0
    );
    el.tabClassesCount.textContent = String(totalCachedClasses);

    const groups = getDisplayedCourseGroups();
    if (groups.length === 0) {
      el.tocList.innerHTML = '<div class="toc-item" style="color:#888;">Chưa có môn</div>';
      el.courseList.innerHTML = `
        <div class="empty-msg">
          <p><strong>Chưa có lớp học phần để hiển thị.</strong></p>
          <p>Tìm &amp; chọn học phần ở ô phía trên (không cần gõ dấu) rồi bấm <strong>Tải lớp đã chọn</strong>, hoặc bấm <strong>Tải toàn bộ</strong>.</p>
        </div>
      `;
      return;
    }

    el.tocList.innerHTML = groups.map((g) => `
      <a class="toc-item" href="#course-${VkuParser.escapeHtml(g.id)}" data-target-id="${VkuParser.escapeHtml(g.id)}">
        ${VkuParser.escapeHtml(g.code ? `${g.code} - ${g.name}` : g.name)}
      </a>
    `).join('');

    const openStateMap = new Map();
    el.courseList.querySelectorAll('details.course-section').forEach((d) => {
      const cid = d.id.replace(/^course-/, '');
      if (cid) openStateMap.set(cid, d.open);
    });

    const pool = getSchedulePool();

    el.courseList.innerHTML = groups.map((group) => {
      const openCount = group.classes.filter(isClassAvailable).length;
      const missingLinkCount = group.classes.filter((c) => c && c.status === 'needs_refresh').length;
      const errMsg = ui.failedErrors[group.id];
      const isOpen = openStateMap.has(group.id) ? openStateMap.get(group.id) : ui.allAccordionsOpen;
      const openAttr = isOpen ? 'open' : '';

      if (group.uncached) {
        return `
          <details class="course-section" id="course-${VkuParser.escapeHtml(group.id)}" ${openAttr}>
            <summary class="accordion-header">
              <span class="accordion-icon">▶</span>
              <span class="course-title">${VkuParser.escapeHtml(group.code ? `${group.code} - ${group.name}` : group.name)}</span>
              <span class="badge badge-gray tabular-nums">ID:${VkuParser.escapeHtml(group.id)}</span>
              <span class="badge ${errMsg ? 'badge-red' : 'badge-orange'}">${VkuParser.escapeHtml(errMsg || 'Chưa tải cache')}</span>
              <div class="accordion-tools">
                <button type="button" class="btn-green btn-sm fetch-one-btn" data-course-id="${VkuParser.escapeHtml(group.id)}">Tải lớp</button>
              </div>
            </summary>
            <div class="accordion-body">
              <p class="meta-text" style="padding-top:10px;">Môn này chưa có dữ liệu chi tiết trong cache. Bấm <strong>Tải lớp</strong> để tải từ cổng VKU.</p>
            </div>
          </details>
        `;
      }

      const baseClasses = group.classes.filter((cls) => {
        if (ui.onlyOpen && !isClassAvailable(cls)) return false;
        const conflicts = VkuScheduleParser.findScheduleConflicts({ ...cls, source: 'candidate' }, pool);
        if (ui.hideConflict && conflicts.length > 0) return false;
        return true;
      });

      const lecturerSet = new Set(group.classes.map(getLecturerLabel));
      const lecturers = Array.from(lecturerSet).sort((a, b) => {
        if (a === 'Chưa phân công') return 1;
        if (b === 'Chưa phân công') return -1;
        return a.localeCompare(b, 'vi');
      });

      const rawActiveLecturer = ui.lecturerFilters[group.id] || '';
      const activeLecturer = lecturers.includes(rawActiveLecturer) ? rawActiveLecturer : '';
      const visibleClasses = activeLecturer
        ? baseClasses.filter((cls) => getLecturerLabel(cls) === activeLecturer)
        : baseClasses;

      const lecturerCounts = new Map();
      baseClasses.forEach((cls) => {
        const label = getLecturerLabel(cls);
        lecturerCounts.set(label, (lecturerCounts.get(label) || 0) + 1);
      });

      const lecturerBarHtml = group.classes.length > 0
        ? `<div class="lecturer-filter-bar" role="group" aria-label="Lọc theo giảng viên">
            <span class="lecturer-filter-label">Giảng viên:</span>
            <button type="button" class="lecturer-filter-btn ${!activeLecturer ? 'active' : ''}" data-course-id="${VkuParser.escapeHtml(group.id)}" data-lecturer="" aria-pressed="${!activeLecturer}">Tất cả (${baseClasses.length})</button>
            ${lecturers.map((lec) => {
              const isActive = activeLecturer === lec;
              const matchCount = lecturerCounts.get(lec) || 0;
              return `<button type="button" class="lecturer-filter-btn ${isActive ? 'active' : ''} ${matchCount === 0 ? 'empty-count' : ''}" data-course-id="${VkuParser.escapeHtml(group.id)}" data-lecturer="${VkuParser.escapeHtml(lec)}" aria-pressed="${isActive}">${VkuParser.escapeHtml(lec)} (${matchCount})</button>`;
            }).join('')}
          </div>`
        : '';

      const badgeHtml = openCount > 0
        ? `<span class="badge badge-green">${openCount}/${group.classes.length} còn chỗ</span>`
        : `<span class="badge badge-red">0/${group.classes.length} còn chỗ</span>`;
      const missingBadgeHtml = missingLinkCount > 0
        ? `<span class="badge badge-orange">Thiếu ${missingLinkCount} link ĐK</span>`
        : '';

      const cardsHtml = visibleClasses.length === 0
        ? '<div class="meta-text" style="grid-column:1/-1;">Không có lớp nào khớp bộ lọc hiện tại.</div>'
        : visibleClasses.map((cls) => {
            const isPinned = Boolean(ui.state.plannedClasses[cls.classKey]);
            const conflicts = VkuScheduleParser.findScheduleConflicts({ ...cls, source: 'candidate' }, pool);
            const hasConflict = conflicts.length > 0;
            const isFull = cls.status === 'full' || (cls.maxSlots > 0 && cls.enrolled >= cls.maxSlots);
            const ratio = cls.maxSlots > 0 ? Math.min(100, Math.round((cls.enrolled / cls.maxSlots) * 100)) : 0;
            const barClass = ratio >= 100 ? 'bar-full' : (ratio >= 75 ? 'bar-warning' : 'bar-ok');

            const cardClasses = [
              'class-card',
              isFull ? 'class-card-full' : '',
              hasConflict ? 'class-card-conflict' : '',
              isPinned ? 'class-card-pinned' : ''
            ].filter(Boolean).join(' ');

            const slotsHtml = (cls.sessions || []).map((s) => `
              <div class="slot">
                <div class="slot-schedule tabular-nums">
                  <strong>${VkuParser.escapeHtml(s.scheduleRaw || 'Chưa rõ TKB')}</strong>
                  ${s.weeksRaw ? ` • Tuần ${VkuParser.escapeHtml(s.weeksRaw)}` : ''}
                </div>
              </div>
            `).join('');

            const conflictHtml = hasConflict
              ? `<div class="status-conflict">${VkuParser.escapeHtml(conflicts.map((c) => c.reason).join(' | '))}</div>`
              : '';

            let actionHtml;
            if (cls.registerHref) {
              actionHtml = `<button type="button" class="register-btn open-register-btn" data-course-id="${VkuParser.escapeHtml(group.id)}" data-class-key="${VkuParser.escapeHtml(cls.classKey)}">Đăng ký</button>
                 <button type="button" class="btn-outline btn-sm copy-register-btn" data-href="${VkuParser.escapeHtml(cls.registerHref)}">Copy link</button>`;
            } else if (cls.status === 'needs_refresh') {
              actionHtml = `<button type="button" class="btn-blue btn-sm fetch-one-btn" data-course-id="${VkuParser.escapeHtml(group.id)}" title="${VkuParser.escapeHtml(cls.statusText || 'Tải lại môn này từ tài khoản của bạn để lấy link ĐK')}">Tải link ĐK</button>`;
            } else {
              actionHtml = `<span class="status-full">${VkuParser.escapeHtml(cls.statusText || 'Hết chỗ')}</span>`;
            }

            return `
              <div class="${cardClasses}">
                <div>
                  <div class="class-card-header">${VkuParser.escapeHtml(cls.className)}</div>
                  <div class="class-card-instructor">GV: ${VkuParser.escapeHtml(cls.lecturer || 'Chưa phân công')}</div>
                  ${slotsHtml}
                  <div class="capacity-bar"><div class="capacity-fill ${barClass}" style="width:${ratio}%"></div></div>
                  <div class="capacity-text tabular-nums">Sĩ số: ${cls.enrolled}/${cls.maxSlots}</div>
                  ${conflictHtml}
                </div>
                <div class="card-actions">
                  ${actionHtml}
                  <button type="button" class="${isPinned ? 'btn-green' : 'btn-outline'} btn-sm toggle-pin-btn" data-course-id="${VkuParser.escapeHtml(group.id)}" data-class-key="${VkuParser.escapeHtml(cls.classKey)}">
                    ${isPinned ? '✓ Đã ghim TKB' : '+ Lịch dự kiến'}
                  </button>
                </div>
              </div>
            `;
          }).join('');

      return `
        <details class="course-section" id="course-${VkuParser.escapeHtml(group.id)}" ${openAttr}>
          <summary class="accordion-header">
            <span class="accordion-icon">▶</span>
            <span class="course-title">${VkuParser.escapeHtml(group.code ? `${group.code} - ${group.name}` : group.name)} (${group.credits} TC)</span>
            <span class="badge badge-gray tabular-nums">ID:${VkuParser.escapeHtml(group.id)}</span>
            ${badgeHtml}
            ${missingBadgeHtml}
            <div class="accordion-tools">
              <button type="button" class="btn-outline btn-sm copy-cancel-id-btn" data-course-id="${VkuParser.escapeHtml(group.id)}">Copy Hủy</button>
              <button type="button" class="btn-blue btn-sm fetch-one-btn" data-course-id="${VkuParser.escapeHtml(group.id)}">Tải lại</button>
            </div>
          </summary>
          <div class="accordion-body">
            ${lecturerBarHtml}
            <div class="card-grid">${cardsHtml}</div>
          </div>
        </details>
      `;
    }).join('');
  }

  function renderTimetableTab() {
    const plannedList = Object.values(ui.state.plannedClasses || {});
    el.tabPlannedCount.textContent = String(plannedList.length);

    const pool = getSchedulePool();
    const conflictMsgs = [];
    const conflictKeys = new Set();

    for (let i = 0; i < pool.length; i += 1) {
      const item = pool[i];
      const conflicts = VkuScheduleParser.findScheduleConflicts(item, pool);
      if (conflicts.length > 0) {
        conflictKeys.add(item.classKey || `reg:${item.courseId}`);
        conflicts.forEach((c) => conflictMsgs.push(`${item.className || item.name}: ${c.reason}`));
      }
    }

    if (conflictMsgs.length > 0) {
      const uniq = Array.from(new Set(conflictMsgs));
      el.conflictAlertsBox.innerHTML = `<strong>Cảnh báo trùng lịch (${uniq.length}):</strong><ul>${uniq.map((m) => `<li>${VkuParser.escapeHtml(m)}</li>`).join('')}</ul>`;
      el.conflictAlertsBox.classList.remove('hidden');
    } else {
      el.conflictAlertsBox.classList.add('hidden');
    }

    const cellsMap = VkuScheduleParser.buildMergedTimetableCells(pool, conflictKeys);
    const headCols = VkuScheduleParser.DAYS.map((d) => `<th>${VkuParser.escapeHtml(d.fullLabel)}</th>`).join('');
    const rowsHtml = VkuScheduleParser.PERIODS.map((period) => {
      const periodTime = VkuScheduleParser.PERIOD_TIMES[period] || '';
      const cells = VkuScheduleParser.DAYS.map((dayObj) => {
        const cell = cellsMap.get(`${dayObj.day}:${period}`);
        if (!cell || cell.kind === 'covered') return '';

        if (cell.kind === 'merged') {
          const b = cell.entry;
          const cls = `${b.source === 'registered' ? 'reg' : 'planned'}${b.isConflict ? ' conflict' : ''}`;
          return `
            <td rowspan="${cell.rowspan}" class="tt-merged-td ${cls}">
              <div class="tt-block ${cls} merged">
                <div class="tt-block-header">
                  <span>${VkuParser.escapeHtml(b.title)}</span>
                  ${b.source === 'planned' ? `<button type="button" class="tt-unpin-btn" data-class-key="${VkuParser.escapeHtml(b.classKey)}" title="Bỏ ghim">×</button>` : ''}
                </div>
                ${b.lecturer ? `<div style="opacity:0.9">${VkuParser.escapeHtml(b.lecturer)}</div>` : ''}
                ${b.weeksRaw ? `<div class="tabular-nums" style="opacity:0.9">Tuần ${VkuParser.escapeHtml(b.weeksRaw)}</div>` : ''}
              </div>
            </td>
          `;
        }

        const blocksHtml = cell.entries.map((b) => `
          <div class="tt-block ${b.source === 'registered' ? 'reg' : 'planned'} ${b.isConflict ? 'conflict' : ''}">
            <div class="tt-block-header">
              <span>${VkuParser.escapeHtml(b.title)}</span>
              ${b.source === 'planned' ? `<button type="button" class="tt-unpin-btn" data-class-key="${VkuParser.escapeHtml(b.classKey)}" title="Bỏ ghim">×</button>` : ''}
            </div>
            ${b.weeksRaw ? `<div class="tabular-nums" style="opacity:0.9">Tuần ${VkuParser.escapeHtml(b.weeksRaw)}</div>` : ''}
          </div>
        `).join('');
        return `<td><div class="tt-slot-stack">${blocksHtml}</div></td>`;
      }).join('');
      return `<tr><td class="period-col tabular-nums">Tiết ${period}${periodTime ? `<div class="period-time">${periodTime}</div>` : ''}</td>${cells}</tr>`;
    }).join('');

    el.timetableGridWrap.innerHTML = `
      <table class="timetable-grid">
        <thead><tr><th style="width:64px;">Tiết</th>${headCols}</tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  function renderVaultTab() {
    const reg = ui.state.registeredCourses || [];
    el.tabRegCount.textContent = String(reg.length);
    el.registeredSummaryBadge.textContent = `${reg.length} môn`;

    if (reg.length === 0) {
      el.registeredTableWrap.innerHTML = '<div class="meta-text">Chưa có học phần đã đăng ký. Hãy bấm Quét lại trang VKU.</div>';
    } else {
      el.registeredTableWrap.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ID</th><th>Mã HP</th><th>Tên học phần</th><th>TC</th><th>Lịch học</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${reg.map((c) => {
              const origin = c.portalOrigin || ui.state.portalOrigin;
              const cancelUrl = c.cancelUrl || VkuParser.buildCancelUrl(c.courseId, origin);
              const sched = (c.sessions || []).map((s) => `${s.scheduleRaw} (T${s.weeksRaw})`).join('<br>');
              return `
                <tr>
                  <td class="tabular-nums"><strong>${VkuParser.escapeHtml(c.courseId || '—')}</strong></td>
                  <td>${VkuParser.escapeHtml(c.code)}</td>
                  <td><strong>${VkuParser.escapeHtml(c.name)}</strong><div class="meta-text">${VkuParser.escapeHtml(c.lecturer || '')}</div></td>
                  <td class="tabular-nums">${VkuParser.escapeHtml(String(c.credits))}</td>
                  <td class="tabular-nums">${sched || '—'}</td>
                  <td>
                    <div class="section-actions">
                      <button type="button" class="btn-outline btn-sm copy-url-btn" data-url="${VkuParser.escapeHtml(cancelUrl)}">Copy Hủy</button>
                      <button type="button" class="btn-danger btn-sm ask-cancel-btn" data-url="${VkuParser.escapeHtml(cancelUrl)}" data-name="${VkuParser.escapeHtml(c.name)}" data-course-id="${VkuParser.escapeHtml(c.courseId)}">Mở link Hủy</button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    }

    const history = ui.state.registrationHistory || [];
    if (history.length === 0) {
      el.historyTableWrap.innerHTML = '<div class="meta-text">Chưa có lịch sử bấm Đăng ký.</div>';
    } else {
      el.historyTableWrap.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ID</th><th>Lớp học phần</th><th>Hành động nhanh</th></tr></thead>
          <tbody>
            ${history.map((h) => {
              const origin = h.portalOrigin || ui.state.portalOrigin;
              const cancelUrl = h.cancelUrl || VkuParser.buildCancelUrl(h.courseId, origin);
              return `
                <tr>
                  <td class="tabular-nums"><strong>${VkuParser.escapeHtml(h.courseId || '—')}</strong></td>
                  <td>
                    <strong>${VkuParser.escapeHtml(h.className || h.code || 'Học phần')}</strong>
                    <div class="meta-text">${VkuParser.escapeHtml((origin || '').replace('https://', ''))} • ${VkuParser.escapeHtml(new Date(h.timestamp).toLocaleString('vi-VN'))}</div>
                  </td>
                  <td>
                    <div class="section-actions">
                      ${h.registerHref ? `<button type="button" class="btn-green btn-sm open-reregister-btn" data-href="${VkuParser.escapeHtml(h.registerHref)}">Đăng ký lại lớp cũ</button>
                      <button type="button" class="btn-outline btn-sm copy-url-btn" data-url="${VkuParser.escapeHtml(h.registerHref)}">Copy ĐK</button>` : ''}
                      ${cancelUrl ? `<button type="button" class="btn-outline btn-sm copy-url-btn" data-url="${VkuParser.escapeHtml(cancelUrl)}">Copy Hủy</button>
                      <button type="button" class="btn-danger btn-sm ask-cancel-btn" data-url="${VkuParser.escapeHtml(cancelUrl)}" data-name="${VkuParser.escapeHtml(h.className || h.courseId)}" data-course-id="${VkuParser.escapeHtml(h.courseId)}">Mở Hủy</button>` : ''}
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    }

    const vaultItems = Object.values(ui.state.catalog || {})
      .filter((c) => VkuParser.matchesSearchQuery(`${c.id} ${c.code} ${c.name}`, ui.vaultQuery));

    if (vaultItems.length === 0) {
      el.idVaultTableWrap.innerHTML = '<div class="meta-text">Không có dữ liệu ID phù hợp.</div>';
    } else {
      el.idVaultTableWrap.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ID</th><th>Mã HP</th><th>Tên học phần</th><th>TC</th><th>Link Hủy nhanh</th></tr></thead>
          <tbody>
            ${vaultItems.map((c) => {
              const cancelUrl = c.cancelUrl || VkuParser.buildCancelUrl(c.id, c.portalOrigin || ui.state.portalOrigin);
              return `
                <tr>
                  <td class="tabular-nums"><strong>${VkuParser.escapeHtml(c.id)}</strong></td>
                  <td>${VkuParser.escapeHtml(c.code)}</td>
                  <td>${VkuParser.escapeHtml(c.name)}</td>
                  <td class="tabular-nums">${VkuParser.escapeHtml(String(c.credits))}</td>
                  <td>
                    <div class="section-actions">
                      <button type="button" class="btn-outline btn-sm copy-url-btn" data-url="${VkuParser.escapeHtml(cancelUrl)}">Copy Hủy</button>
                      <button type="button" class="btn-danger btn-sm ask-cancel-btn" data-url="${VkuParser.escapeHtml(cancelUrl)}" data-name="${VkuParser.escapeHtml(c.name)}" data-course-id="${VkuParser.escapeHtml(c.id)}">Mở Hủy</button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    }
  }

  function renderAll() {
    renderHeader();
    renderPickerDropdown();
    renderPickerTags();
    renderClassesTab();
    renderTimetableTab();
    renderVaultTab();
  }

  function switchTab(tabName) {
    ui.activeTab = tabName;
    el.viewTabs.forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
    el.tabPanelClasses.classList.toggle('active', tabName === 'classes');
    el.tabPanelTimetable.classList.toggle('active', tabName === 'timetable');
    el.tabPanelVault.classList.toggle('active', tabName === 'vault');
  }

  function updateManualCancelPreview() {
    const origin = VkuParser.normalizeOrigin(el.manualOriginInput.value || ui.state.portalOrigin);
    const id = (el.manualCourseIdInput.value || '').trim();
    const url = origin && id ? VkuParser.buildCancelUrl(id, origin) : '';
    el.manualCancelPreview.textContent = url || 'Nhập cổng VKU và ID học phần để tạo link Hủy.';
    el.manualCopyCancelBtn.disabled = !url;
    el.manualOpenCancelBtn.disabled = !url;
    return url;
  }

  function openConfirmCancel(url, name, courseId) {
    if (!url) return;
    ui.pendingCancel = { url, name, courseId };
    el.confirmCancelText.textContent = `Bạn sắp mở link hủy học phần "${name || `ID ${courseId}`}" (ID: ${courseId || '?'}).`;
    el.confirmCancelUrl.textContent = url;
    el.confirmCancelDialog.showModal();
  }

  async function scanPortal() {
    await refreshLiveTabStatus();
    if (!ui.liveTab) {
      showToast('Không tìm thấy tab VKU nào đang mở.', true);
      return;
    }
    try {
      el.scanPortalBtn.disabled = true;
      const tab = await ensureTabReady(ui.liveTab);
      const res = await sendTabMessage(tab.id, { action: 'scanPortalPage' });
      if (!res || !res.ok) throw new Error((res && res.error) || 'Quét trang thất bại.');
      ui.state = await VkuStorage.loadState();
      renderAll();
      const srcNote = (res.data.scheduleSource === 'lich-hoc' || res.data.scheduleSource === 'lich-hoc-fallback')
        ? ' (đã đồng bộ lịch từ /sv/lich-hoc)'
        : '';
      showToast(`Đã quét ${res.data.catalog.length} học phần từ ${res.data.portalOrigin.replace('https://', '')}${srcNote}`);
    } catch (err) {
      showToast(err.message || 'Lỗi quét trang VKU.', true);
    } finally {
      el.scanPortalBtn.disabled = false;
      renderHeader();
    }
  }

  async function fetchCourses(courseIds, options = {}) {
    await refreshLiveTabStatus();
    if (!ui.liveTab) {
      showToast('Không có tab VKU đang mở — đang hiển thị dữ liệu Offline Cache.', true);
      return;
    }

    const force = Boolean(options.force || ui.forceRefresh);
    const candidates = (courseIds || [])
      .map((id) => ui.state.catalog[String(id)])
      .filter(Boolean)
      .filter((cat) => {
        if (force) return true;
        const det = ui.state.courseDetails[cat.id];
        if (!det || !Array.isArray(det.classes) || det.classes.length === 0) return true;
        return det.classes.some((c) => c && c.status === 'needs_refresh');
      });

    if (candidates.length === 0) {
      showToast('Các môn đã chọn đều đã có trong cache. Bật "Tải mới" nếu muốn tải lại.');
      renderClassesTab();
      return;
    }

    try {
      const tab = await ensureTabReady(ui.liveTab);
      ui.isFetching = true;
      ui.failedIds.clear();
      ui.failedErrors = {};
      el.progressWrap.classList.remove('hidden');
      el.progressBarFill.style.width = '0%';
      el.progressText.textContent = `Đang tải 0/${candidates.length}...`;
      renderHeader();

      const summary = await sendTabMessage(tab.id, {
        action: 'fetchCourseDetailsBatch',
        courses: candidates.map((c) => ({ id: c.id, code: c.code, name: c.name, credits: c.credits })),
        priorityIds: candidates.slice(0, 5).map((c) => c.id),
        timeoutMs: ui.state.settings.timeoutMs || 15000,
        forceRefresh: force
      });

      ui.isFetching = false;
      ui.state = await VkuStorage.loadState();

      if (summary && Array.isArray(summary.failedIds)) {
        ui.failedIds = new Set(summary.failedIds);
        ui.failedErrors = summary.errors || {};
      }

      if (summary && summary.sessionExpired) {
        const detailTxt = summary.sessionDetail ? ` (${summary.sessionDetail})` : '';
        el.progressText.textContent = `Hết phiên đăng nhập${detailTxt} — đã tạm dừng để bảo vệ cache.`;
        showToast(`Phiên VKU đã hết hạn${detailTxt}! Hãy F5/đăng nhập lại rồi bấm Thử lại lỗi.`, true);
      } else if (ui.failedIds.size > 0) {
        const sampleErr = Object.values(ui.failedErrors || {})[0] || '';
        el.progressText.textContent = `Xong ${summary ? summary.succeeded : 0}/${candidates.length} • ${ui.failedIds.size} môn lỗi${sampleErr ? ` (${sampleErr})` : ''}`;
      } else {
        el.progressText.textContent = `Hoàn tất ${summary ? summary.succeeded : candidates.length}/${candidates.length} môn!`;
      }

      renderAll();
    } catch (err) {
      ui.isFetching = false;
      showToast(err.message || 'Lỗi tải dữ liệu từ tab VKU.', true);
      renderHeader();
    }
  }

  async function handleOpenRegisterLink(courseId, classKey, explicitHref) {
    const det = courseId ? ui.state.courseDetails[courseId] : null;
    const cls = det && Array.isArray(det.classes)
      ? det.classes.find((c) => c.classKey === classKey)
      : null;

    const href = explicitHref || (cls && cls.registerHref);
    if (!href) return;

    const origin = (cls && cls.portalOrigin) || (det && det.portalOrigin) || ui.state.portalOrigin;
    const cid = courseId || VkuParser.extractCourseIdFromUrl(href);

    ui.state = VkuStorage.recordHistoryEntry(ui.state, {
      courseId: cid,
      code: (cls && cls.code) || (det && det.code) || '',
      className: (cls && cls.className) || (det && det.name) || 'Lớp học phần',
      registerHref: href,
      cancelUrl: cid && origin ? VkuParser.buildCancelUrl(cid, origin) : '',
      portalOrigin: origin,
      action: 'register_click'
    });
    await VkuStorage.saveState(ui.state);
    renderVaultTab();

    await chrome.tabs.create({ url: href });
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
    showToast(
      needsRefreshCount > 0
        ? `Đã xuất JSON dùng chung (đã xóa nhãn trùng TKB cá nhân; ${needsRefreshCount} lớp thiếu link sẽ hiện nút "Tải link ĐK").`
        : 'Đã xuất JSON dùng chung (chỉ gồm lớp học phần, link ĐK & hủy — không gồm lịch cá nhân).'
    );
  }

  function bindEvents() {
    el.viewTabs.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
    el.scanPortalBtn.addEventListener('click', scanPortal);

    el.timeoutSelect.addEventListener('change', async () => {
      ui.state.settings.timeoutMs = parseInt(el.timeoutSelect.value, 10) || 15000;
      await VkuStorage.saveState(ui.state);
      showToast(`Đã đặt timeout ${Math.round(ui.state.settings.timeoutMs / 1000)}s`);
    });

    // Course picker dropdown (accent-insensitive search)
    el.pickerSearch.addEventListener('focus', () => {
      el.pickerDropdown.classList.add('open');
      renderPickerDropdown();
    });
    el.pickerSearch.addEventListener('input', () => {
      ui.pickerQuery = el.pickerSearch.value;
      el.pickerDropdown.classList.add('open');
      renderPickerDropdown();
    });

    el.pickerDropdown.addEventListener('click', (e) => {
      const opt = e.target.closest('.picker-option[data-course-id]');
      if (!opt) return;
      const cid = opt.dataset.courseId;
      if (ui.selectedIds.has(cid)) ui.selectedIds.delete(cid);
      else ui.selectedIds.add(cid);
      persistSelectedIds();
      renderAll();
    });

    el.pickerTags.addEventListener('click', (e) => {
      const btn = e.target.closest('.picker-tag-remove[data-course-id]');
      if (!btn) return;
      ui.selectedIds.delete(btn.dataset.courseId);
      persistSelectedIds();
      renderAll();
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#coursePickerRoot')) {
        el.pickerDropdown.classList.remove('open');
      }
    });

    el.clearPickerBtn.addEventListener('click', () => {
      ui.selectedIds.clear();
      persistSelectedIds();
      renderAll();
    });

    el.onlyOpenToggle.addEventListener('change', () => {
      ui.onlyOpen = el.onlyOpenToggle.checked;
      renderClassesTab();
    });
    el.hideConflictToggle.addEventListener('change', () => {
      ui.hideConflict = el.hideConflictToggle.checked;
      renderClassesTab();
    });
    el.forceRefreshToggle.addEventListener('change', () => {
      ui.forceRefresh = el.forceRefreshToggle.checked;
    });

    el.fetchSelectedBtn.addEventListener('click', () => {
      fetchCourses(Array.from(ui.selectedIds), { force: ui.forceRefresh });
    });

    el.fetchAllBtn.addEventListener('click', () => {
      const allIds = Object.keys(ui.state.catalog || {});
      fetchCourses(allIds, { force: ui.forceRefresh });
    });

    el.toggleAllAccordionsBtn.addEventListener('click', () => {
      ui.allAccordionsOpen = !ui.allAccordionsOpen;
      el.courseList.querySelectorAll('details.course-section').forEach((d) => {
        d.open = ui.allAccordionsOpen;
      });
    });

    el.stopFetchBtn.addEventListener('click', async () => {
      if (ui.liveTab) {
        try {
          await sendTabMessage(ui.liveTab.id, { action: 'abortFetchBatch' });
        } catch (_) {}
      }
    });

    el.retryFailedBtn.addEventListener('click', () => {
      const retryIds = Array.from(ui.failedIds);
      if (retryIds.length > 0) fetchCourses(retryIds, { force: true });
    });
    el.dismissProgressBtn.addEventListener('click', () => el.progressWrap.classList.add('hidden'));

    // TOC smooth jump
    el.tocList.addEventListener('click', (e) => {
      const link = e.target.closest('.toc-item[data-target-id]');
      if (!link) return;
      e.preventDefault();
      const target = document.getElementById(`course-${link.dataset.targetId}`);
      if (target) {
        target.open = true;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.tocList.querySelectorAll('.toc-item').forEach((x) => x.classList.remove('active'));
        link.classList.add('active');
      }
    });

    // Course list actions
    el.courseList.addEventListener('click', async (e) => {
      const lecBtn = e.target.closest('.lecturer-filter-btn');
      if (lecBtn) {
        const cid = lecBtn.dataset.courseId;
        const lec = lecBtn.dataset.lecturer || '';
        if (!lec || ui.lecturerFilters[cid] === lec) {
          delete ui.lecturerFilters[cid];
        } else {
          ui.lecturerFilters[cid] = lec;
        }
        renderClassesTab();
        return;
      }

      const fetchOne = e.target.closest('.fetch-one-btn');
      if (fetchOne) {
        e.preventDefault();
        e.stopPropagation();
        fetchCourses([fetchOne.dataset.courseId], { force: true });
        return;
      }

      const copyCancel = e.target.closest('.copy-cancel-id-btn');
      if (copyCancel) {
        e.preventDefault();
        e.stopPropagation();
        const cid = copyCancel.dataset.courseId;
        const cat = ui.state.catalog[cid];
        const url = (cat && cat.cancelUrl) || VkuParser.buildCancelUrl(cid, ui.state.portalOrigin);
        copyText(url, `Đã copy link Hủy ID ${cid}`);
        return;
      }

      const copyReg = e.target.closest('.copy-register-btn');
      if (copyReg) {
        copyText(copyReg.dataset.href, 'Đã copy link Đăng ký!');
        return;
      }

      const openReg = e.target.closest('.open-register-btn');
      if (openReg) {
        await handleOpenRegisterLink(openReg.dataset.courseId, openReg.dataset.classKey);
        return;
      }

      const pinBtn = e.target.closest('.toggle-pin-btn');
      if (pinBtn) {
        const det = ui.state.courseDetails[pinBtn.dataset.courseId];
        const cls = det && det.classes ? det.classes.find((c) => c.classKey === pinBtn.dataset.classKey) : null;
        if (!cls) return;
        ui.state = VkuStorage.togglePlannedClass(ui.state, cls);
        await VkuStorage.saveState(ui.state);
        renderAll();
      }
    });

    // Timetable actions
    el.timetableGridWrap.addEventListener('click', async (e) => {
      const unpin = e.target.closest('.tt-unpin-btn');
      if (!unpin) return;
      if (ui.state.plannedClasses[unpin.dataset.classKey]) {
        delete ui.state.plannedClasses[unpin.dataset.classKey];
        await VkuStorage.saveState(ui.state);
        renderAll();
      }
    });

    el.copyAllPlannedBtn.addEventListener('click', () => {
      const links = Object.values(ui.state.plannedClasses || {}).map((p) => p.registerHref).filter(Boolean);
      if (links.length === 0) return showToast('Chưa có lớp dự kiến có link ĐK.', true);
      copyText(links.join('\n'), `Đã copy ${links.length} link đăng ký dự kiến.`);
    });

    el.openAllPlannedBtn.addEventListener('click', async () => {
      const items = Object.values(ui.state.plannedClasses || {}).filter((p) => p.registerHref);
      if (items.length === 0) return showToast('Chưa có lớp dự kiến có link ĐK.', true);
      for (let i = 0; i < items.length; i += 1) {
        await handleOpenRegisterLink(items[i].courseId, items[i].classKey, items[i].registerHref);
      }
    });

    el.clearPlannedBtn.addEventListener('click', async () => {
      ui.state.plannedClasses = {};
      await VkuStorage.saveState(ui.state);
      renderAll();
      showToast('Đã xóa hết lớp dự kiến.');
    });

    // Vault & History actions
    el.manualOriginInput.addEventListener('input', updateManualCancelPreview);
    el.manualCourseIdInput.addEventListener('input', updateManualCancelPreview);
    el.manualCopyCancelBtn.addEventListener('click', () => copyText(updateManualCancelPreview(), 'Đã copy link Hủy!'));
    el.manualOpenCancelBtn.addEventListener('click', () => {
      openConfirmCancel(updateManualCancelPreview(), '', el.manualCourseIdInput.value.trim());
    });
    el.vaultSearchInput.addEventListener('input', () => {
      ui.vaultQuery = el.vaultSearchInput.value;
      renderVaultTab();
    });

    const vaultHandler = (e) => {
      const copyBtn = e.target.closest('.copy-url-btn');
      if (copyBtn) return copyText(copyBtn.dataset.url, 'Đã copy đường dẫn.');
      const askCancel = e.target.closest('.ask-cancel-btn');
      if (askCancel) return openConfirmCancel(askCancel.dataset.url, askCancel.dataset.name, askCancel.dataset.courseId);
      const rereg = e.target.closest('.open-reregister-btn');
      if (rereg) chrome.tabs.create({ url: rereg.dataset.href });
    };
    el.registeredTableWrap.addEventListener('click', vaultHandler);
    el.historyTableWrap.addEventListener('click', vaultHandler);
    el.idVaultTableWrap.addEventListener('click', vaultHandler);

    el.clearHistoryBtn.addEventListener('click', async () => {
      ui.state.registrationHistory = [];
      await VkuStorage.saveState(ui.state);
      renderVaultTab();
    });

    // Dialogs
    el.confirmCancelAbortBtn.addEventListener('click', () => el.confirmCancelDialog.close());
    el.confirmCancelProceedBtn.addEventListener('click', async () => {
      if (ui.pendingCancel && ui.pendingCancel.url) {
        await chrome.tabs.create({ url: ui.pendingCancel.url });
      }
      ui.pendingCancel = null;
      el.confirmCancelDialog.close();
    });

    // Backup export / import
    el.exportJsonBtn.addEventListener('click', exportJsonBackup);
    el.importJsonBtn.addEventListener('click', () => el.importFileInput.click());
    el.importFileInput.addEventListener('change', async () => {
      const file = el.importFileInput.files && el.importFileInput.files[0];
      el.importFileInput.value = '';
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const mergedPreview = VkuStorage.validateAndMergeBackup(ui.state, parsed, 'merge');
        ui.pendingImportPayload = parsed;
        const raw = parsed.data || parsed;
        const catLen = raw.catalog ? Object.keys(raw.catalog).length : 0;
        const detLen = raw.courseDetails ? Object.keys(raw.courseDetails).length : 0;
        el.importSummaryText.textContent = `Backup chứa ${catLen} học phần và ${detLen} cache lớp (Cổng: ${mergedPreview.portalOrigin || 'Không rõ'}).`;
        el.importModeDialog.showModal();
      } catch (err) {
        showToast(err.message || 'File JSON không hợp lệ.', true);
      }
    });

    el.importCancelBtn.addEventListener('click', () => {
      ui.pendingImportPayload = null;
      el.importModeDialog.close();
    });
    el.importMergeBtn.addEventListener('click', async () => {
      if (!ui.pendingImportPayload) return;
      ui.state = VkuStorage.validateAndMergeBackup(ui.state, ui.pendingImportPayload, 'merge');
      await VkuStorage.saveState(ui.state);
      ui.pendingImportPayload = null;
      el.importModeDialog.close();
      renderAll();
      showToast('Đã gộp dữ liệu Backup!');
    });
    el.importReplaceBtn.addEventListener('click', async () => {
      if (!ui.pendingImportPayload) return;
      ui.state = VkuStorage.validateAndMergeBackup(ui.state, ui.pendingImportPayload, 'replace');
      await VkuStorage.saveState(ui.state);
      ui.pendingImportPayload = null;
      el.importModeDialog.close();
      renderAll();
      showToast('Đã thay thế dữ liệu từ Backup!');
    });

    // Live AIMD progress & storage sync
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || msg.action !== 'fetchBatchProgress') return;
      const pct = msg.total > 0 ? Math.round((msg.completed / msg.total) * 100) : 0;
      el.progressWrap.classList.remove('hidden');
      el.progressBarFill.style.width = `${pct}%`;
      el.progressText.textContent = `${msg.completed}/${msg.total} • ${msg.succeeded} OK • ${msg.failedCount} lỗi`;
      el.aimdBadge.textContent = `AIMD: ${msg.concurrency} luồng`;
      if (Array.isArray(msg.failedIds)) {
        ui.failedIds = new Set(msg.failedIds);
        ui.failedErrors = msg.errors || {};
      }
    });

    chrome.storage.onChanged.addListener(async (changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.selectedCourses && Array.isArray(changes.selectedCourses.newValue)) {
        ui.selectedIds = new Set(changes.selectedCourses.newValue.map(String));
        renderAll();
      }
      if (
        changes.courseDetails ||
        changes.catalog ||
        changes.registeredCourses ||
        changes.plannedClasses ||
        changes.creditLimits ||
        changes.lastScanAt
      ) {
        ui.state = await VkuStorage.loadState();
        renderAll();
      }
    });

    window.addEventListener('hashchange', async () => {
      const hash = decodeURIComponent((window.location.hash || '').replace('#', '').trim());
      const rawSel = await chrome.storage.local.get(['selectedCourses']);
      if (hash === 'all') {
        ui.selectedIds.clear();
        switchTab('classes');
        renderAll();
      } else if (hash === 'autofetch') {
        ui.selectedIds = new Set(
          Array.isArray(rawSel.selectedCourses) ? rawSel.selectedCourses.map(String) : []
        );
        switchTab('classes');
        renderAll();
        if (ui.selectedIds.size > 0 && ui.liveTab) {
          fetchCourses(Array.from(ui.selectedIds), { force: false });
        }
      } else if (['classes', 'timetable', 'vault'].includes(hash)) {
        switchTab(hash);
      }
    });

    window.addEventListener('focus', async () => {
      await refreshLiveTabStatus();
      if (ui.liveTab && !ui.isFetching) {
        try {
          const tab = await ensureTabReady(ui.liveTab);
          await sendTabMessage(tab.id, { action: 'scanPortalPage', auto: true });
        } catch (_) {}
      }
    });
  }

  async function init() {
    cacheDom();
    bindEvents();

    const [loadedState, rawSel] = await Promise.all([
      VkuStorage.loadState(),
      chrome.storage.local.get(['selectedCourses'])
    ]);
    ui.state = loadedState;

    const hash = decodeURIComponent((window.location.hash || '').replace('#', '').trim());
    if (hash === 'all') {
      ui.selectedIds.clear();
    } else if (Array.isArray(rawSel.selectedCourses)) {
      rawSel.selectedCourses.forEach((id) => ui.selectedIds.add(String(id)));
    }

    if (['classes', 'timetable', 'vault'].includes(hash)) {
      switchTab(hash);
    }

    await refreshLiveTabStatus();
    renderAll();

    if (hash === 'autofetch' && ui.selectedIds.size > 0 && ui.liveTab) {
      fetchCourses(Array.from(ui.selectedIds), { force: false });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
