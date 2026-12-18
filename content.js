/* global chrome, VkuParser, VkuStorage */
(function () {
  'use strict';

  if (window.__VKU_CREDIT_HELPER_CONTENT_V2__) {
    return;
  }
  window.__VKU_CREDIT_HELPER_CONTENT_V2__ = true;

  const DEFAULT_TIMEOUT_MS = 15000;
  const MIN_TIMEOUT_MS = 10000;
  const MAX_TIMEOUT_MS = 30000;
  const MAX_ATTEMPTS = 3;

  let storageQueue = Promise.resolve();
  let currentBatch = null;
  let lastDomUpdateAt = Date.now();

  function enqueueStorageWrite(mutator) {
    storageQueue = storageQueue
      .then(async () => {
        const state = await VkuStorage.loadState();
        const next = mutator(state);
        await VkuStorage.saveState(next);
        return next;
      })
      .catch((err) => {
        console.error('[VKU Helper] Storage write failed:', err);
      });
    return storageQueue;
  }

  function clampTimeout(ms) {
    const val = Number(ms);
    if (Number.isNaN(val)) return DEFAULT_TIMEOUT_MS;
    return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, val));
  }

  function sleepWithAbort(ms, batch) {
    return new Promise((resolve) => {
      if (batch.aborted || batch.sessionExpired) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        batch.timers.delete(timer);
        resolve();
      }, ms);
      batch.timers.add(timer);
    });
  }

  function computeJitterBackoffMs(attemptIndex) {
    // attemptIndex: 1 -> ~1500ms, 2 -> ~3000ms, with +-30% jitter
    const base = 1500 * Math.pow(2, attemptIndex - 1);
    const jitterFactor = 0.7 + Math.random() * 0.6;
    return Math.round(base * jitterFactor);
  }

  function emitProgress(payload) {
    try {
      const maybePromise = chrome.runtime.sendMessage({
        action: 'fetchBatchProgress',
        ...payload
      });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch (_) {
      // No active receiver is completely fine; progress also persists in storage
    }
  }

  async function fetchLichHocFallback(origin, timeoutMs = 10000) {
    if (!origin) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${origin}/sv/lich-hoc`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok || /\/(login|dang-nhap)\b/i.test(response.url || '')) {
        return null;
      }
      const html = await response.text();
      if (!VkuParser.findLichHocTable(html)) {
        return null;
      }
      return VkuParser.parseLichHocFromDocument(html, origin);
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function scanLivePortalPage(options = {}) {
    const isAuto = Boolean(options && options.auto);
    const origin = window.location.origin;
    const hasCatalogDom = document.querySelectorAll('button.xem[data-id]').length > 0;
    const hasRegisteredTable = Boolean(document.querySelector('table.hientai'));
    const hasLichHocTable = Boolean(VkuParser.findLichHocTable(document));

    const catalog = hasCatalogDom ? VkuParser.parseCatalogFromDocument(document, origin) : [];
    let registeredCourses = [];
    let scheduleSource = '';

    if (hasRegisteredTable) {
      registeredCourses = VkuParser.parseRegisteredFromDocument(document, origin);
      scheduleSource = 'dang-ky-tin-chi';
    } else if (hasLichHocTable) {
      registeredCourses = VkuParser.parseLichHocFromDocument(document, origin);
      scheduleSource = 'lich-hoc';
    }

    if ((!hasRegisteredTable || registeredCourses.length === 0) && !hasLichHocTable && !isAuto && options.fallbackLichHoc !== false) {
      const fallbackList = await fetchLichHocFallback(origin, 10000);
      if (Array.isArray(fallbackList) && fallbackList.length > 0) {
        registeredCourses = fallbackList;
        scheduleSource = 'lich-hoc-fallback';
      }
    }

    const hasRegisteredSource = hasRegisteredTable || hasLichHocTable || scheduleSource === 'lich-hoc-fallback';
    const creditLimits = VkuParser.parseCreditLimitsFromDocument(document);
    const hasCreditText = creditLimits.minCredits > 0 || creditLimits.maxCredits > 0 || creditLimits.registeredCredits > 0;
    const scannedAt = Date.now();
    let skippedStale = false;

    const savedState = await enqueueStorageWrite((state) => {
      if (isAuto && state.lastScanAt && state.lastScanAt > lastDomUpdateAt) {
        skippedStale = true;
        return state;
      }
      let next = state;
      if (hasCatalogDom) {
        next = VkuStorage.upsertCatalog(next, catalog, origin, scannedAt);
      } else if (origin && !next.portalOrigin) {
        next.portalOrigin = origin;
      }
      if (hasRegisteredSource) {
        next = VkuStorage.syncRegisteredCourses(
          next,
          registeredCourses,
          hasCreditText ? creditLimits : next.creditLimits,
          scannedAt
        );
      } else if (hasCreditText) {
        next.creditLimits = creditLimits;
      }
      return next;
    });

    const useSaved = skippedStale || !savedState;
    return {
      portalOrigin: (useSaved && savedState && savedState.portalOrigin) || origin,
      scannedAt: (useSaved && savedState && savedState.lastScanAt) || scannedAt,
      hasCatalogDom,
      hasRegisteredTable: hasRegisteredSource,
      scheduleSource,
      catalog: (!skippedStale && hasCatalogDom)
        ? catalog
        : Object.values((savedState && savedState.catalog) || {}),
      registeredCourses: (!skippedStale && hasRegisteredSource)
        ? registeredCourses
        : ((savedState && savedState.registeredCourses) || []),
      creditLimits: (!skippedStale && hasCreditText)
        ? creditLimits
        : ((savedState && savedState.creditLimits) || creditLimits)
    };
  }

  function abortActiveBatch(reason) {
    if (!currentBatch) return;
    currentBatch.aborted = true;
    currentBatch.abortReason = reason || 'user_aborted';
    currentBatch.controllers.forEach((ctrl) => {
      try {
        ctrl.abort();
      } catch (_) {}
    });
    currentBatch.controllers.clear();
    currentBatch.timers.forEach((t) => clearTimeout(t));
    currentBatch.timers.clear();
  }

  async function fetchSingleCourseWithRetry(course, origin, batch) {
    const url = `${origin}/sv/tin-chi-xem-chi-tiet?id=${encodeURIComponent(String(course.id))}`;
    let lastError = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (batch.aborted || batch.sessionExpired) {
        return { ok: false, skipped: true, reason: batch.sessionExpired ? 'session_expired' : 'aborted' };
      }

      const controller = new AbortController();
      batch.controllers.add(controller);
      const timeoutHandle = setTimeout(() => {
        controller.abort();
      }, batch.timeoutMs);

      const startedAt = Date.now();
      try {
        const response = await fetch(url, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {
            'X-Requested-With': 'XMLHttpRequest'
          },
          signal: controller.signal
        });

        const html = await response.text();
        const durationMs = Date.now() - startedAt;
        const validation = VkuParser.validateCourseDetailResponse({
          ok: response.ok,
          status: response.status,
          redirected: response.redirected,
          url: response.url,
          html
        });

        if (!validation.valid) {
          if (validation.reason === 'session_expired') {
            batch.sessionExpired = true;
            batch.sessionDetail = validation.detail || '';
            batch.controllers.forEach((c) => {
              if (c !== controller) {
                try { c.abort(); } catch (_) {}
              }
            });
            return {
              ok: false,
              sessionExpired: true,
              reason: 'session_expired',
              error: `Phiên đăng nhập VKU đã hết hạn (${validation.detail || 'redirect/login'}).`
            };
          }

          const overloaded = response.status === 429 || response.status >= 500 || response.status === 403;
          lastError = {
            reason: validation.reason,
            status: response.status,
            overloaded,
            error: validation.detail || `HTTP ${response.status} (${validation.reason})`
          };

          if (attempt < MAX_ATTEMPTS) {
            batch.onOverload();
            await sleepWithAbort(computeJitterBackoffMs(attempt), batch);
            continue;
          }
          return { ok: false, ...lastError };
        }

        const parsed = validation.reason === 'ok_empty'
          ? {
              courseId: course.id,
              code: course.code || '',
              name: course.name || '',
              credits: course.credits || 0,
              portalOrigin: origin,
              fetchedAt: Date.now(),
              classes: []
            }
          : VkuParser.parseCourseDetailHtml(html, origin, {
              courseId: course.id,
              code: course.code || '',
              name: course.name || '',
              credits: course.credits || 0,
              fetchedAt: Date.now()
            });

        // Streaming save per completed course
        await enqueueStorageWrite((state) => VkuStorage.upsertCourseDetail(state, course.id, parsed));

        batch.onSuccess(durationMs);
        return {
          ok: true,
          durationMs,
          detail: parsed
        };
      } catch (err) {
        const isTimeout = err && err.name === 'AbortError';
        lastError = {
          reason: isTimeout ? 'timeout' : 'network_error',
          overloaded: true,
          error: isTimeout
            ? `Quá thời gian (${Math.round(batch.timeoutMs / 1000)}s)`
            : (err && err.message) || 'Lỗi kết nối'
        };

        if (batch.aborted || batch.sessionExpired) {
          return { ok: false, skipped: true, reason: batch.sessionExpired ? 'session_expired' : 'aborted' };
        }

        if (attempt < MAX_ATTEMPTS) {
          batch.onOverload();
          await sleepWithAbort(computeJitterBackoffMs(attempt), batch);
          continue;
        }
        return { ok: false, ...lastError };
      } finally {
        clearTimeout(timeoutHandle);
        batch.controllers.delete(controller);
      }
    }

    return { ok: false, ...(lastError || { reason: 'unknown', error: 'Lỗi không xác định' }) };
  }

  async function runResilientFetchBatch(options) {
    abortActiveBatch('replaced_by_new_batch');

    const origin = window.location.origin;
    const rawCourses = Array.isArray(options.courses) ? options.courses : [];
    const prioritySet = new Set((options.priorityIds || []).map((id) => String(id)));

    // Priority ordering: selected/pinned courses first, preserving original order inside groups
    const queue = [
      ...rawCourses.filter((c) => c && c.id && prioritySet.has(String(c.id))),
      ...rawCourses.filter((c) => c && c.id && !prioritySet.has(String(c.id)))
    ];

    const total = queue.length;
    if (total === 0) {
      return { ok: true, total: 0, succeeded: 0, failedIds: [], errors: {}, sessionExpired: false, aborted: false };
    }

    const batch = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timeoutMs: clampTimeout(options.timeoutMs),
      concurrency: 2,
      minConcurrency: 1,
      maxConcurrency: 3,
      fastStreak: 0,
      cooldownUntil: 0,
      aborted: false,
      sessionExpired: false,
      sessionDetail: '',
      controllers: new Set(),
      timers: new Set(),
      onSuccess(durationMs) {
        if (durationMs < 2000 && Date.now() >= this.cooldownUntil) {
          this.fastStreak += 1;
          if (this.fastStreak >= 3 && this.concurrency < this.maxConcurrency) {
            this.concurrency += 1;
            this.fastStreak = 0;
          }
        } else {
          this.fastStreak = 0;
        }
      },
      onOverload() {
        this.concurrency = this.minConcurrency;
        this.fastStreak = 0;
        this.cooldownUntil = Date.now() + 8000;
      }
    };
    currentBatch = batch;

    let nextIndex = 0;
    let completed = 0;
    let succeeded = 0;
    const failedIds = [];
    const errors = {};
    let activeWorkers = 0;

    emitProgress({
      batchId: batch.id,
      status: 'running',
      total,
      completed: 0,
      succeeded: 0,
      failedCount: 0,
      concurrency: batch.concurrency,
      sessionExpired: false,
      lastCourseId: null
    });

    await new Promise((resolveAll) => {
      function pump() {
        if ((batch.aborted || batch.sessionExpired || nextIndex >= queue.length) && activeWorkers === 0) {
          resolveAll();
          return;
        }

        while (
          !batch.aborted &&
          !batch.sessionExpired &&
          nextIndex < queue.length &&
          activeWorkers < batch.concurrency
        ) {
          const course = queue[nextIndex];
          nextIndex += 1;
          activeWorkers += 1;

          fetchSingleCourseWithRetry(course, origin, batch)
            .then((result) => {
              completed += 1;
              if (result.ok) {
                succeeded += 1;
              } else if (!result.skipped) {
                const cid = String(course.id);
                failedIds.push(cid);
                errors[cid] = result.error || result.reason || 'Lỗi tải học phần';
              }

              emitProgress({
                batchId: batch.id,
                status: batch.sessionExpired
                  ? 'session_expired'
                  : (batch.aborted ? 'aborted' : 'running'),
                total,
                completed,
                succeeded,
                failedCount: failedIds.length,
                failedIds: failedIds.slice(),
                errors,
                concurrency: batch.concurrency,
                sessionExpired: batch.sessionExpired,
                lastCourseId: String(course.id),
                lastCourseOk: Boolean(result.ok)
              });
            })
            .finally(() => {
              activeWorkers -= 1;
              pump();
            });
        }
      }

      pump();
    });

    if (currentBatch === batch) {
      currentBatch = null;
    }

    const finalStatus = batch.sessionExpired
      ? 'session_expired'
      : (batch.aborted ? 'aborted' : 'done');

    emitProgress({
      batchId: batch.id,
      status: finalStatus,
      total,
      completed,
      succeeded,
      failedCount: failedIds.length,
      failedIds,
      errors,
      concurrency: batch.concurrency,
      sessionExpired: batch.sessionExpired,
      sessionDetail: batch.sessionDetail
    });

    return {
      ok: !batch.sessionExpired,
      status: finalStatus,
      total,
      completed,
      succeeded,
      failedIds,
      errors,
      sessionExpired: batch.sessionExpired,
      sessionDetail: batch.sessionDetail,
      aborted: batch.aborted
    };
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || !request.action) return false;

    if (request.action === 'ping') {
      sendResponse({
        ok: true,
        origin: window.location.origin,
        url: window.location.href
      });
      return false;
    }

    if (request.action === 'scanPortalPage') {
      scanLivePortalPage({ auto: Boolean(request.auto) })
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err) => sendResponse({ ok: false, error: err ? err.message : 'Scan failed' }));
      return true;
    }

    if (request.action === 'getCourseList') {
      const origin = window.location.origin;
      const catalog = VkuParser.parseCatalogFromDocument(document, origin);
      sendResponse({
        courseList: catalog.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          credits: String(c.credits)
        }))
      });
      return false;
    }

    if (request.action === 'fetchCourseDetailsBatch') {
      runResilientFetchBatch(request)
        .then((summary) => sendResponse(summary))
        .catch((err) => sendResponse({ ok: false, error: err ? err.message : 'Batch error' }));
      return true;
    }

    if (request.action === 'abortFetchBatch') {
      abortActiveBatch('user_aborted');
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  function initAutoScan() {
    const regTable = document.querySelector('table.hientai');
    const lichHocTable = VkuParser.findLichHocTable(document);
    const hasCatalog = Boolean(document.querySelector('button.xem[data-id]'));
    if (!regTable && !lichHocTable && !hasCatalog) return;

    lastDomUpdateAt = Date.now();
    scanLivePortalPage({ auto: false }).catch(() => {});

    const observeTarget = regTable || lichHocTable;
    if (observeTarget && typeof MutationObserver !== 'undefined') {
      let debounceTimer = null;
      const observer = new MutationObserver(() => {
        lastDomUpdateAt = Date.now();
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          scanLivePortalPage({ auto: false }).catch(() => {});
        }, 400);
      });
      observer.observe(observeTarget, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAutoScan, { once: true });
  } else {
    initAutoScan();
  }
})();
