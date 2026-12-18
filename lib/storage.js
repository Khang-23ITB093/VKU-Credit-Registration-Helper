(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.VkuStorage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 2;
  const MAX_HISTORY_ENTRIES = 200;

  function createDefaultState() {
    return {
      schemaVersion: SCHEMA_VERSION,
      portalOrigin: '',
      lastScanAt: null,
      creditLimits: {
        minCredits: 0,
        maxCredits: 0,
        registeredCredits: 0
      },
      catalog: {},
      registeredCourses: [],
      courseDetails: {},
      plannedClasses: {},
      registrationHistory: [],
      settings: {
        timeoutMs: 15000,
        theme: 'light',
        defaultConcurrency: 2
      }
    };
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function migrateLegacyState(raw) {
    const base = createDefaultState();
    if (!raw || typeof raw !== 'object') {
      return base;
    }

    if (raw.portalOrigin && typeof raw.portalOrigin === 'string') {
      base.portalOrigin = raw.portalOrigin;
    }
    if (typeof raw.lastScanAt === 'number') {
      base.lastScanAt = raw.lastScanAt;
    }
    if (raw.creditLimits && typeof raw.creditLimits === 'object') {
      base.creditLimits = {
        minCredits: Number(raw.creditLimits.minCredits) || 0,
        maxCredits: Number(raw.creditLimits.maxCredits) || 0,
        registeredCredits: Number(raw.creditLimits.registeredCredits) || 0
      };
    }

    if (raw.catalog && typeof raw.catalog === 'object' && !Array.isArray(raw.catalog)) {
      base.catalog = clone(raw.catalog);
    }

    if (Array.isArray(raw.registeredCourses)) {
      base.registeredCourses = clone(raw.registeredCourses);
    }

    if (raw.courseDetails && typeof raw.courseDetails === 'object' && !Array.isArray(raw.courseDetails)) {
      base.courseDetails = clone(raw.courseDetails);
    }

    if (raw.plannedClasses && typeof raw.plannedClasses === 'object' && !Array.isArray(raw.plannedClasses)) {
      base.plannedClasses = clone(raw.plannedClasses);
    }

    if (Array.isArray(raw.registrationHistory)) {
      base.registrationHistory = clone(raw.registrationHistory).slice(0, MAX_HISTORY_ENTRIES);
    }

    if (raw.settings && typeof raw.settings === 'object') {
      const timeoutMs = Number(raw.settings.timeoutMs);
      base.settings = {
        timeoutMs: timeoutMs >= 5000 && timeoutMs <= 60000 ? timeoutMs : 15000,
        theme: raw.settings.theme === 'dark' ? 'dark' : 'light',
        defaultConcurrency: Number(raw.settings.defaultConcurrency) === 3 ? 3 : 2
      };
    }

    return base;
  }

  function getChromeStorageArea(storageArea) {
    if (storageArea) return storageArea;
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local;
    }
    throw new Error('No chrome.storage.local area available');
  }

  async function loadState(storageArea) {
    const area = getChromeStorageArea(storageArea);
    const raw = await area.get(null);
    return migrateLegacyState(raw);
  }

  async function saveState(state, storageArea) {
    const area = getChromeStorageArea(storageArea);
    const normalized = migrateLegacyState(state);
    await area.set(normalized);
    return normalized;
  }

  function upsertCatalog(state, items, portalOrigin, now) {
    const next = migrateLegacyState(state);
    const ts = typeof now === 'number' ? now : Date.now();
    if (portalOrigin) {
      next.portalOrigin = portalOrigin;
    }
    next.lastScanAt = ts;

    if (!Array.isArray(items)) return next;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || !item.id) continue;
      const id = String(item.id).trim();
      const prev = next.catalog[id] || {};
      next.catalog[id] = {
        id,
        code: item.code || prev.code || '',
        name: item.name || prev.name || '',
        credits: Number(item.credits) || prev.credits || 0,
        isRegistered: Boolean(item.isRegistered),
        cancelUrl: item.cancelUrl || prev.cancelUrl || '',
        portalOrigin: portalOrigin || prev.portalOrigin || next.portalOrigin || '',
        updatedAt: ts
      };
    }
    return next;
  }

  function upsertCourseDetail(state, courseId, detail) {
    const next = migrateLegacyState(state);
    if (!courseId || !detail || typeof detail !== 'object') {
      return next;
    }
    const id = String(courseId).trim();
    const classes = Array.isArray(detail.classes) ? detail.classes : [];
    const existing = next.courseDetails[id];

    // Never overwrite valid non-empty cached course details with empty/invalid data
    if (classes.length === 0 && existing && Array.isArray(existing.classes) && existing.classes.length > 0) {
      return next;
    }

    next.courseDetails[id] = {
      courseId: id,
      code: detail.code || (existing && existing.code) || (next.catalog[id] && next.catalog[id].code) || '',
      name: detail.name || (existing && existing.name) || (next.catalog[id] && next.catalog[id].name) || '',
      credits: Number(detail.credits) || (existing && existing.credits) || (next.catalog[id] && next.catalog[id].credits) || 0,
      portalOrigin: detail.portalOrigin || (existing && existing.portalOrigin) || next.portalOrigin || '',
      fetchedAt: Number(detail.fetchedAt) || Date.now(),
      classes: clone(classes)
    };
    return next;
  }

  function normalizeNameForMatch(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripClassSuffixForMatch(str) {
    return normalizeNameForMatch(String(str || '').replace(/\s*\(\d+\).*$/, ''));
  }

  function syncRegisteredCourses(state, registeredList, creditLimits, now) {
    const next = migrateLegacyState(state);
    const list = Array.isArray(registeredList) ? clone(registeredList) : [];
    const ts = typeof now === 'number' ? now : Date.now();

    const prevByNormName = new Map();
    (next.registeredCourses || []).forEach((prevReg) => {
      if (prevReg && prevReg.name) {
        const key = normalizeNameForMatch(prevReg.name);
        if (key && !prevByNormName.has(key)) prevByNormName.set(key, prevReg);
      }
    });

    const catByNormName = new Map();
    Object.values(next.catalog || {}).forEach((cat) => {
      if (cat && cat.name) {
        const key = normalizeNameForMatch(cat.name);
        if (key && !catByNormName.has(key)) catByNormName.set(key, cat);
        const baseKey = stripClassSuffixForMatch(cat.name);
        if (baseKey && !catByNormName.has(baseKey)) catByNormName.set(baseKey, cat);
      }
    });

    for (let i = 0; i < list.length; i += 1) {
      const reg = list[i];
      if (!reg || reg.courseId) continue;
      const normName = normalizeNameForMatch(reg.name);
      const baseName = stripClassSuffixForMatch(reg.name);
      const prevMatch = prevByNormName.get(normName) || prevByNormName.get(baseName);
      const catMatch = catByNormName.get(normName) || catByNormName.get(baseName);
      if (prevMatch) {
        if (!reg.courseId && prevMatch.courseId) reg.courseId = prevMatch.courseId;
        if (!reg.code && prevMatch.code) reg.code = prevMatch.code;
        if (!reg.credits && prevMatch.credits) reg.credits = Number(prevMatch.credits) || 0;
        if (!reg.cancelUrl && prevMatch.cancelUrl) reg.cancelUrl = prevMatch.cancelUrl;
      }
      if (catMatch) {
        if (!reg.courseId && catMatch.id) reg.courseId = catMatch.id;
        if (!reg.code && catMatch.code) reg.code = catMatch.code;
        if (!reg.credits && catMatch.credits) reg.credits = Number(catMatch.credits) || 0;
        if (!reg.cancelUrl && catMatch.cancelUrl) reg.cancelUrl = catMatch.cancelUrl;
      }
    }

    next.registeredCourses = list;
    next.lastScanAt = ts;

    if (creditLimits && typeof creditLimits === 'object') {
      next.creditLimits = {
        minCredits: Number(creditLimits.minCredits) || 0,
        maxCredits: Number(creditLimits.maxCredits) || 0,
        registeredCredits: Number(creditLimits.registeredCredits) || 0
      };
    }

    const regIds = new Set();
    const regNames = new Set();
    for (let i = 0; i < list.length; i += 1) {
      const reg = list[i];
      if (!reg) continue;
      if (reg.name) {
        const normName = normalizeNameForMatch(reg.name);
        if (normName) regNames.add(normName);
      }
      if (!reg.courseId) continue;
      const id = String(reg.courseId).trim();
      regIds.add(id);
      if (!next.catalog[id]) {
        next.catalog[id] = {
          id,
          code: reg.code || '',
          name: reg.name || '',
          credits: Number(reg.credits) || 0,
          isRegistered: true,
          cancelUrl: reg.cancelUrl || '',
          portalOrigin: reg.portalOrigin || next.portalOrigin || '',
          updatedAt: ts
        };
      } else {
        next.catalog[id].isRegistered = true;
        if (reg.cancelUrl) next.catalog[id].cancelUrl = reg.cancelUrl;
      }
    }

    // Auto-unpin planned classes belonging to a course or class name that is now officially registered
    const plannedKeys = Object.keys(next.plannedClasses);
    for (let k = 0; k < plannedKeys.length; k += 1) {
      const key = plannedKeys[k];
      const planned = next.plannedClasses[key];
      const pid = planned && planned.courseId ? String(planned.courseId) : '';
      const pName = planned && planned.className ? normalizeNameForMatch(planned.className) : '';
      if ((pid && regIds.has(pid)) || (pName && regNames.has(pName))) {
        delete next.plannedClasses[key];
      }
    }

    const allFromLichHoc = list.length > 0 && list.every((x) => x && x.fromLichHoc);
    if (!allFromLichHoc || regIds.size > 0) {
      Object.keys(next.catalog).forEach((catId) => {
        if (next.catalog[catId]) {
          next.catalog[catId].isRegistered = regIds.has(catId);
        }
      });
    }

    return next;
  }

  function togglePlannedClass(state, classObj) {
    const next = migrateLegacyState(state);
    if (!classObj || !classObj.classKey) return next;
    const key = String(classObj.classKey);
    if (next.plannedClasses[key]) {
      delete next.plannedClasses[key];
    } else {
      next.plannedClasses[key] = {
        classKey: key,
        courseId: classObj.courseId ? String(classObj.courseId) : '',
        code: classObj.code || '',
        courseName: classObj.courseName || '',
        className: classObj.className || '',
        credits: Number(classObj.credits) || 0,
        lecturer: classObj.lecturer || '',
        sessions: Array.isArray(classObj.sessions) ? clone(classObj.sessions) : [],
        registerHref: classObj.registerHref || '',
        portalOrigin: classObj.portalOrigin || next.portalOrigin || '',
        source: 'planned',
        pinnedAt: Date.now()
      };
    }
    return next;
  }

  function recordHistoryEntry(state, entry) {
    const next = migrateLegacyState(state);
    if (!entry || typeof entry !== 'object') return next;
    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      courseId: entry.courseId ? String(entry.courseId).trim() : '',
      code: entry.code || '',
      className: entry.className || entry.name || '',
      registerHref: entry.registerHref || '',
      cancelUrl: entry.cancelUrl || '',
      portalOrigin: entry.portalOrigin || next.portalOrigin || '',
      action: entry.action || 'register_click',
      timestamp: Number(entry.timestamp) || Date.now()
    };

    const filtered = next.registrationHistory.filter((h) => {
      if (item.registerHref && h.registerHref === item.registerHref && h.action === item.action) {
        return false;
      }
      if (!item.registerHref && item.courseId && h.courseId === item.courseId && h.action === item.action && h.className === item.className) {
        return false;
      }
      return true;
    });

    filtered.unshift(item);
    next.registrationHistory = filtered.slice(0, MAX_HISTORY_ENTRIES);
    return next;
  }

  function isPersonalConflictStatus(cls) {
    if (!cls || typeof cls !== 'object') return false;
    if (cls.registerHref) return false;
    if (cls.status === 'conflict') return true;
    return /trùng\s*tkb|trùng\s*lịch|đã\s*đk|đã\s*đăng\s*ký/i.test(String(cls.statusText || ''));
  }

  function sanitizeClassForShared(cls) {
    if (!cls || typeof cls !== 'object') return cls;
    const next = clone(cls);
    if (isPersonalConflictStatus(next)) {
      const maxSlots = Number(next.maxSlots) || 0;
      const enrolled = Number(next.enrolled) || 0;
      if (maxSlots > 0 && enrolled >= maxSlots) {
        next.status = 'full';
        next.statusText = 'Hết chỗ';
      } else {
        next.status = 'needs_refresh';
        next.statusText = 'Cần tải lại từ TK của bạn để lấy link ĐK';
      }
      next.registerHref = '';
    }
    return next;
  }

  function sanitizeCourseDetailsMap(details) {
    const result = {};
    Object.keys(details || {}).forEach((id) => {
      const det = details[id];
      if (!det || typeof det !== 'object') return;
      const cloned = clone(det);
      cloned.classes = Array.isArray(cloned.classes)
        ? cloned.classes.map(sanitizeClassForShared)
        : [];
      result[id] = cloned;
    });
    return result;
  }

  function mergeCourseDetailClasses(existingClasses, incomingClasses) {
    const existingList = Array.isArray(existingClasses) ? existingClasses : [];
    const incomingList = Array.isArray(incomingClasses) ? incomingClasses : [];
    if (existingList.length === 0) return clone(incomingList);
    if (incomingList.length === 0) return clone(existingList);

    const existingMap = new Map();
    existingList.forEach((cls) => {
      if (!cls || typeof cls !== 'object') return;
      const key = cls.classKey || cls.className;
      if (key) existingMap.set(key, cls);
    });

    return incomingList.map((incCls) => {
      if (!incCls || typeof incCls !== 'object') return incCls;
      const mergedCls = clone(incCls);
      const key = mergedCls.classKey || mergedCls.className;
      const prevCls = key ? existingMap.get(key) : null;
      if (prevCls && !mergedCls.registerHref && prevCls.registerHref) {
        mergedCls.registerHref = prevCls.registerHref;
        if (prevCls.registerUrl && !mergedCls.registerUrl) {
          mergedCls.registerUrl = prevCls.registerUrl;
        }
        const maxSlots = Number(mergedCls.maxSlots) || 0;
        const enrolled = Number(mergedCls.enrolled) || 0;
        const isFull = maxSlots > 0 && enrolled >= maxSlots;
        if (!isFull && (mergedCls.status === 'needs_refresh' || mergedCls.status === 'conflict')) {
          mergedCls.status = 'open';
          mergedCls.statusText = 'Chọn';
        }
      }
      return mergedCls;
    });
  }

  function exportBackupPayload(state) {
    const normalized = migrateLegacyState(state);
    const sanitizedCatalog = {};
    Object.keys(normalized.catalog).forEach((id) => {
      const item = normalized.catalog[id];
      if (!item) return;
      sanitizedCatalog[id] = {
        id: item.id,
        code: item.code || '',
        name: item.name || '',
        credits: Number(item.credits) || 0,
        isRegistered: false,
        cancelUrl: item.cancelUrl || '',
        portalOrigin: item.portalOrigin || normalized.portalOrigin || '',
        updatedAt: item.updatedAt || null
      };
    });

    return {
      app: 'VKU-Credit-Registration-Helper',
      schemaVersion: SCHEMA_VERSION,
      scope: 'shared_courses',
      exportedAt: new Date().toISOString(),
      data: {
        portalOrigin: normalized.portalOrigin,
        lastScanAt: normalized.lastScanAt,
        catalog: sanitizedCatalog,
        courseDetails: sanitizeCourseDetailsMap(normalized.courseDetails)
      }
    };
  }

  function validateAndMergeBackup(currentState, payload, mode) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('File backup không hợp lệ (không phải JSON object).');
    }
    const rawData = payload.app === 'VKU-Credit-Registration-Helper' && payload.data
      ? payload.data
      : payload;

    if (!rawData || typeof rawData !== 'object' || (!rawData.catalog && !rawData.courseDetails && !rawData.registeredCourses && !rawData.plannedClasses)) {
      throw new Error('Dữ liệu backup thiếu cấu trúc học phần VKU.');
    }

    const isSharedOnly = payload.scope === 'shared_courses' ||
      (!rawData.registeredCourses && !rawData.plannedClasses && !rawData.registrationHistory && !rawData.creditLimits);

    const incoming = migrateLegacyState(rawData);
    incoming.courseDetails = sanitizeCourseDetailsMap(incoming.courseDetails);
    const merged = migrateLegacyState(currentState);

    if (mode === 'replace') {
      if (isSharedOnly) {
        const regIds = new Set(
          (merged.registeredCourses || []).map((r) => r && r.courseId && String(r.courseId).trim()).filter(Boolean)
        );
        const replacedCatalog = clone(incoming.catalog);
        Object.keys(replacedCatalog).forEach((id) => {
          if (replacedCatalog[id]) {
            replacedCatalog[id].isRegistered = regIds.has(id);
          }
        });
        merged.portalOrigin = incoming.portalOrigin || merged.portalOrigin;
        merged.lastScanAt = incoming.lastScanAt || merged.lastScanAt;
        merged.catalog = replacedCatalog;
        merged.courseDetails = clone(incoming.courseDetails);
        return merged;
      }
      return incoming;
    }

    if (!merged.portalOrigin && incoming.portalOrigin) {
      merged.portalOrigin = incoming.portalOrigin;
    }
    if (incoming.lastScanAt && (!merged.lastScanAt || incoming.lastScanAt > merged.lastScanAt)) {
      merged.lastScanAt = incoming.lastScanAt;
    }
    if (!isSharedOnly && incoming.creditLimits.maxCredits > 0 && merged.creditLimits.maxCredits === 0) {
      merged.creditLimits = clone(incoming.creditLimits);
    }

    Object.keys(incoming.catalog).forEach((id) => {
      const incItem = incoming.catalog[id];
      const curItem = merged.catalog[id];
      if (!curItem || (incItem.updatedAt || 0) >= (curItem.updatedAt || 0)) {
        const cloned = clone(incItem);
        if (isSharedOnly) {
          cloned.isRegistered = Boolean(curItem && curItem.isRegistered);
        }
        merged.catalog[id] = cloned;
      }
    });

    Object.keys(incoming.courseDetails).forEach((id) => {
      const incDetail = incoming.courseDetails[id];
      const curDetail = merged.courseDetails[id];
      const incCount = Array.isArray(incDetail.classes) ? incDetail.classes.length : 0;
      const curCount = curDetail && Array.isArray(curDetail.classes) ? curDetail.classes.length : 0;
      if (!curDetail || (incCount > 0 && curCount === 0)) {
        merged.courseDetails[id] = clone(incDetail);
      } else if (incCount > 0 && curCount > 0) {
        if ((incDetail.fetchedAt || 0) >= (curDetail.fetchedAt || 0)) {
          const nextDetail = clone(incDetail);
          nextDetail.classes = mergeCourseDetailClasses(curDetail.classes, incDetail.classes);
          merged.courseDetails[id] = nextDetail;
        } else {
          curDetail.classes = mergeCourseDetailClasses(incDetail.classes, curDetail.classes);
        }
      }
    });

    if (!isSharedOnly) {
      Object.keys(incoming.plannedClasses).forEach((key) => {
        if (!merged.plannedClasses[key]) {
          merged.plannedClasses[key] = clone(incoming.plannedClasses[key]);
        }
      });

      if (merged.registeredCourses.length === 0 && incoming.registeredCourses.length > 0) {
        merged.registeredCourses = clone(incoming.registeredCourses);
      }

      const seenHistory = new Set(
        merged.registrationHistory.map((h) => `${h.action}::${h.courseId}::${h.registerHref}::${h.timestamp}`)
      );
      incoming.registrationHistory.forEach((h) => {
        const key = `${h.action}::${h.courseId}::${h.registerHref}::${h.timestamp}`;
        if (!seenHistory.has(key)) {
          seenHistory.add(key);
          merged.registrationHistory.push(clone(h));
        }
      });
      merged.registrationHistory.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      merged.registrationHistory = merged.registrationHistory.slice(0, MAX_HISTORY_ENTRIES);
    }

    return merged;
  }

  return {
    SCHEMA_VERSION,
    MAX_HISTORY_ENTRIES,
    createDefaultState,
    migrateLegacyState,
    loadState,
    saveState,
    upsertCatalog,
    upsertCourseDetail,
    syncRegisteredCourses,
    togglePlannedClass,
    recordHistoryEntry,
    exportBackupPayload,
    validateAndMergeBackup,
    sanitizeClassForShared,
    mergeCourseDetailClasses
  };
});
