(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.VkuParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decodeHtmlEntities(str) {
    if (!str) return '';
    return String(str)
      .replace(/&nbsp;/gi, ' ')
      .replace(/&gt;/gi, '>')
      .replace(/&lt;/gi, '<')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&amp;/gi, '&')
      .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)))
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }

  function normalizeText(str) {
    if (str === null || str === undefined) return '';
    return decodeHtmlEntities(String(str))
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeSearchText(str) {
    if (str === null || str === undefined) return '';
    return decodeHtmlEntities(String(str))
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function matchesSearchQuery(haystack, query) {
    const normQ = normalizeSearchText(query);
    if (!normQ) return true;
    const normH = normalizeSearchText(haystack);
    if (!normH) return false;
    if (normH.includes(normQ)) return true;

    const queryTokens = normQ.split(' ').filter(Boolean);
    if (queryTokens.every((t) => normH.includes(t))) {
      return true;
    }

    const compactQ = queryTokens.join('');
    if (compactQ.length >= 2) {
      const words = normH.split(' ').filter(Boolean);
      const initials = words.map((w) => w[0]).join('');
      if (initials.includes(compactQ)) return true;
    }
    return false;
  }

  function normalizeOrigin(portalOrigin) {
    if (!portalOrigin || typeof portalOrigin !== 'string') return '';
    const trimmed = portalOrigin.trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(trimmed);
      return parsed.origin;
    } catch (_) {
      return trimmed;
    }
  }

  function resolvePortalUrl(href, portalOrigin) {
    if (!href || typeof href !== 'string') return '';
    const trimmed = decodeHtmlEntities(href).trim();
    if (!trimmed || /^javascript:/i.test(trimmed)) return '';
    const baseOrigin = normalizeOrigin(portalOrigin);
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    if (!baseOrigin) return trimmed;
    try {
      return new URL(trimmed, baseOrigin + '/').toString();
    } catch (_) {
      return trimmed;
    }
  }

  function buildCancelUrl(courseId, portalOrigin) {
    const cleanId = courseId === null || courseId === undefined ? '' : String(courseId).trim();
    const baseOrigin = normalizeOrigin(portalOrigin);
    if (!cleanId || !baseOrigin) return '';
    return `${baseOrigin}/sv/xoa-dang-ky-tung-lophp?id=${encodeURIComponent(cleanId)}`;
  }

  function extractCourseIdFromUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const decoded = decodeHtmlEntities(url);
    const match = decoded.match(/[?&]id=([^&#]+)/i);
    return match ? decodeURIComponent(match[1]).trim() : '';
  }

  // Lightweight HTML-to-DOM parser for Node.js environments lacking DOMParser
  const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr'
  ]);

  function parseAttributes(attrText) {
    const attrs = {};
    if (!attrText) return attrs;
    const attrRegex = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let m;
    while ((m = attrRegex.exec(attrText)) !== null) {
      const key = m[1].toLowerCase();
      const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
      attrs[key] = decodeHtmlEntities(val);
    }
    return attrs;
  }

  function createLiteNode(tagName, attrs) {
    const node = {
      tagName: tagName.toLowerCase(),
      attrs: attrs || {},
      children: [],
      textParts: [],
      parent: null,
      getAttribute(name) {
        const key = String(name).toLowerCase();
        return Object.prototype.hasOwnProperty.call(this.attrs, key) ? this.attrs[key] : null;
      },
      hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attrs, String(name).toLowerCase());
      },
      get textContent() {
        return collectText(this);
      },
      get innerHTML() {
        return serializeChildren(this);
      },
      querySelectorAll(selector) {
        return querySelectorAllLite(this, selector);
      },
      querySelector(selector) {
        const all = querySelectorAllLite(this, selector);
        return all.length > 0 ? all[0] : null;
      }
    };
    return node;
  }

  function collectText(node) {
    if (typeof node === 'string') return decodeHtmlEntities(node);
    let out = '';
    for (let i = 0; i < node.children.length; i += 1) {
      out += collectText(node.children[i]);
    }
    return out;
  }

  function serializeNode(node) {
    if (typeof node === 'string') return node;
    const attrStr = Object.keys(node.attrs)
      .map((k) => ` ${k}="${escapeHtml(node.attrs[k])}"`)
      .join('');
    if (VOID_TAGS.has(node.tagName)) {
      return `<${node.tagName}${attrStr}>`;
    }
    return `<${node.tagName}${attrStr}>${serializeChildren(node)}</${node.tagName}>`;
  }

  function serializeChildren(node) {
    let out = '';
    for (let i = 0; i < node.children.length; i += 1) {
      out += serializeNode(node.children[i]);
    }
    return out;
  }

  function matchSimpleSelector(node, simple) {
    if (!node || typeof node === 'string') return false;
    let remaining = simple.trim();
    if (!remaining) return false;

    const attrMatches = [];
    remaining = remaining.replace(/\[([^\]=]+)(?:(\*?=)"?([^"\]]*)"?)?\]/g, (_, name, op, val) => {
      attrMatches.push({ name: name.trim().toLowerCase(), op: op || '', val: val || '' });
      return '';
    });

    const classMatches = [];
    remaining = remaining.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
      classMatches.push(cls);
      return '';
    });

    let idMatch = '';
    remaining = remaining.replace(/#([a-zA-Z0-9_-]+)/g, (_, id) => {
      idMatch = id;
      return '';
    });

    const tagMatch = remaining.trim().toLowerCase();
    if (tagMatch && tagMatch !== '*' && node.tagName !== tagMatch) {
      return false;
    }
    if (idMatch && node.getAttribute('id') !== idMatch) {
      return false;
    }
    if (classMatches.length > 0) {
      const clsAttr = (node.getAttribute('class') || '').split(/\s+/).filter(Boolean);
      for (let i = 0; i < classMatches.length; i += 1) {
        if (!clsAttr.includes(classMatches[i])) return false;
      }
    }
    for (let i = 0; i < attrMatches.length; i += 1) {
      const { name, op, val } = attrMatches[i];
      if (!node.hasAttribute(name)) return false;
      const actual = node.getAttribute(name) || '';
      if (op === '=' && actual !== val) return false;
      if (op === '*=' && !actual.includes(val)) return false;
    }
    return true;
  }

  function matchDescendantChain(node, parts) {
    if (!matchSimpleSelector(node, parts[parts.length - 1])) return false;
    let cursor = node.parent;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (cursor && !matchSimpleSelector(cursor, parts[i])) {
        cursor = cursor.parent;
      }
      if (!cursor) return false;
      cursor = cursor.parent;
    }
    return true;
  }

  function querySelectorAllLite(rootNode, selector) {
    const groups = String(selector)
      .split(',')
      .map((s) => s.trim().split(/\s+/).filter(Boolean))
      .filter((g) => g.length > 0);
    const results = [];
    const seen = new Set();

    function walk(node) {
      if (!node || typeof node === 'string') return;
      for (let g = 0; g < groups.length; g += 1) {
        if (matchDescendantChain(node, groups[g])) {
          if (!seen.has(node)) {
            seen.add(node);
            results.push(node);
          }
          break;
        }
      }
      for (let i = 0; i < node.children.length; i += 1) {
        walk(node.children[i]);
      }
    }

    for (let i = 0; i < rootNode.children.length; i += 1) {
      walk(rootNode.children[i]);
    }
    return results;
  }

  function parseHtmlToLiteDoc(html) {
    const root = createLiteNode('#document', {});
    const stack = [root];
    const source = String(html || '');
    const tokenRegex = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*?)?)\s*(\/?)>/gi;

    let lastIndex = 0;
    let m;
    while ((m = tokenRegex.exec(source)) !== null) {
      if (m.index > lastIndex) {
        const text = source.slice(lastIndex, m.index);
        stack[stack.length - 1].children.push(text);
      }
      lastIndex = tokenRegex.lastIndex;

      if (m[1]) {
        const closeTag = m[1].toLowerCase();
        for (let i = stack.length - 1; i >= 1; i -= 1) {
          if (stack[i].tagName === closeTag) {
            stack.length = i;
            break;
          }
        }
      } else if (m[2]) {
        const openTag = m[2].toLowerCase();
        const attrs = parseAttributes(m[3] || '');
        const selfClose = m[4] === '/' || VOID_TAGS.has(openTag);
        // Auto-close implicit HTML table cells/rows if unclosed
        if (openTag === 'tr') {
          for (let i = stack.length - 1; i >= 1; i -= 1) {
            if (stack[i].tagName === 'tr') {
              stack.length = i;
              break;
            }
            if (stack[i].tagName === 'tbody' || stack[i].tagName === 'table') break;
          }
        } else if (openTag === 'td' || openTag === 'th') {
          for (let i = stack.length - 1; i >= 1; i -= 1) {
            if (stack[i].tagName === 'td' || stack[i].tagName === 'th') {
              stack.length = i;
              break;
            }
            if (stack[i].tagName === 'tr' || stack[i].tagName === 'table') break;
          }
        }
        const el = createLiteNode(openTag, attrs);
        const parent = stack[stack.length - 1];
        el.parent = parent;
        parent.children.push(el);
        if (!selfClose) {
          stack.push(el);
        }
      }
    }

    if (lastIndex < source.length) {
      stack[stack.length - 1].children.push(source.slice(lastIndex));
    }

    return root;
  }

  function ensureDocument(htmlOrDoc) {
    if (!htmlOrDoc) return parseHtmlToLiteDoc('');
    if (typeof htmlOrDoc !== 'string') return htmlOrDoc;
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      return parser.parseFromString(htmlOrDoc, 'text/html');
    }
    return parseHtmlToLiteDoc(htmlOrDoc);
  }

  function parseCreditLimitsFromText(text) {
    const clean = normalizeText(text);
    const minMatch = clean.match(/tối thiểu[:\s]*(\d+)\s*TC/i);
    const maxMatch = clean.match(/tối đa[:\s]*(\d+)\s*TC/i);
    const regMatch = clean.match(/đã đăng ký[:\s]*(\d+)\s*TC/i);
    return {
      minCredits: minMatch ? parseInt(minMatch[1], 10) : 0,
      maxCredits: maxMatch ? parseInt(maxMatch[1], 10) : 0,
      registeredCredits: regMatch ? parseInt(regMatch[1], 10) : 0
    };
  }

  function parseCreditLimitsFromDocument(docOrHtml) {
    const doc = ensureDocument(docOrHtml);
    const body = doc.body || doc;
    return parseCreditLimitsFromText(body ? body.textContent : '');
  }

  function findAncestorTr(node) {
    let cur = node.parentElement || node.parent;
    while (cur) {
      const tag = (cur.tagName || '').toLowerCase();
      if (tag === 'tr') return cur;
      cur = cur.parentElement || cur.parent;
    }
    return null;
  }

  function parseCatalogFromDocument(docOrHtml, portalOrigin) {
    const doc = ensureDocument(docOrHtml);
    const origin = normalizeOrigin(portalOrigin);
    const buttons = Array.from(doc.querySelectorAll('button.xem[data-id]'));
    const byId = new Map();

    for (let i = 0; i < buttons.length; i += 1) {
      const btn = buttons[i];
      const id = String(btn.getAttribute('data-id') || '').trim();
      if (!id) continue;
      const tr = findAncestorTr(btn);
      if (!tr) continue;
      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length < 4) continue;

      const code = normalizeText(cells[1] ? cells[1].textContent : '');
      const name = normalizeText(cells[2] ? cells[2].textContent : '');
      const creditsText = normalizeText(cells[3] ? cells[3].textContent : '0');
      const credits = parseInt(creditsText, 10) || 0;
      const regText = normalizeText(cells[5] ? cells[5].textContent : '');
      const isRegistered = /^x$/i.test(regText);

      if (!byId.has(id)) {
        byId.set(id, {
          id,
          code,
          name,
          credits,
          isRegistered,
          cancelUrl: buildCancelUrl(id, origin)
        });
      }
    }

    return Array.from(byId.values());
  }

  function detectRegisteredColumnMap(table) {
    const fallback = {
      code: 1,
      name: 2,
      credits: 3,
      registeredAt: 4,
      lecturer: 5,
      schedule: 6,
      weeks: 7,
      cancel: 8
    };
    if (!table) return fallback;
    const ths = Array.from(table.querySelectorAll('thead th'));
    if (ths.length === 0) return fallback;

    const map = {};
    for (let i = 0; i < ths.length; i += 1) {
      const text = normalizeSearchText(ths[i].textContent || '');
      if (text.includes('ma hoc phan') || text.includes('ma hp')) map.code = i;
      else if (text.includes('ten hoc phan') || text.includes('ten hp')) map.name = i;
      else if (text.includes('so tc') || text.includes('tin chi')) map.credits = i;
      else if (text.includes('thoi gian')) map.registeredAt = i;
      else if (text.includes('giang vien')) map.lecturer = i;
      else if (text.includes('thoi khoa bieu') || text.includes('lich hoc')) map.schedule = i;
      else if (text.includes('tuan hoc')) map.weeks = i;
      else if (text.includes('huy') || text === '') map.cancel = i;
    }

    return {
      code: map.code !== undefined ? map.code : fallback.code,
      name: map.name !== undefined ? map.name : fallback.name,
      credits: map.credits !== undefined ? map.credits : fallback.credits,
      registeredAt: map.registeredAt !== undefined ? map.registeredAt : fallback.registeredAt,
      lecturer: map.lecturer !== undefined ? map.lecturer : fallback.lecturer,
      schedule: map.schedule !== undefined ? map.schedule : fallback.schedule,
      weeks: map.weeks !== undefined ? map.weeks : fallback.weeks,
      cancel: map.cancel !== undefined ? map.cancel : fallback.cancel
    };
  }

  function looksLikeScheduleCell(text) {
    const norm = normalizeSearchText(text);
    return /(?:^|\s)(?:t\s*(?:hai|ba|tu|nam|sau|bay|[2-8])|thu\s*(?:hai|ba|tu|nam|sau|bay|[2-8])|cn)\s+\d/.test(norm);
  }

  function looksLikeWeeksCell(text) {
    return /^\d{1,2}\s*(?:->|–|-)\s*\d{1,2}/.test((text || '').trim());
  }

  function parseRegisteredFromDocument(docOrHtml, portalOrigin) {
    const doc = ensureDocument(docOrHtml);
    const origin = normalizeOrigin(portalOrigin);
    const table = doc.querySelector('table.hientai');
    if (!table) return [];

    const colMap = detectRegisteredColumnMap(table);
    let rows = Array.from(table.querySelectorAll('tbody tr'));
    if (rows.length === 0) {
      rows = Array.from(table.querySelectorAll('tr'));
    }

    const byKey = new Map();
    const ordered = [];
    let currentCourse = null;

    for (let i = 0; i < rows.length; i += 1) {
      const tr = rows[i];
      const ths = tr.querySelectorAll('th');
      if (ths && ths.length > 0) continue;

      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length === 0) continue;

      const firstColspan = cells[0].getAttribute('colspan');
      if (firstColspan) {
        continue;
      }

      const sttText = normalizeText(cells[0].textContent);
      if (/^tổng\s*tc/i.test(sttText)) continue;

      // Support short continuation rows where rowspan omitted leading cells
      if (cells.length < 6) {
        if (!currentCourse) continue;
        let sched = '';
        let wks = '';
        for (let cIdx = 0; cIdx < cells.length; cIdx += 1) {
          const cellTxt = normalizeText(cells[cIdx].textContent);
          if (!sched && looksLikeScheduleCell(cellTxt)) {
            sched = cellTxt;
          } else if (!wks && looksLikeWeeksCell(cellTxt)) {
            wks = cellTxt;
          }
        }
        if (sched || wks) {
          const exists = currentCourse.sessions.some(
            (s) => s.scheduleRaw === sched && s.weeksRaw === wks
          );
          if (!exists) currentCourse.sessions.push({ scheduleRaw: sched, weeksRaw: wks });
        }
        continue;
      }

      const code = normalizeText(cells[colMap.code] ? cells[colMap.code].textContent : '');
      const name = normalizeText(cells[colMap.name] ? cells[colMap.name].textContent : '');
      const creditsText = normalizeText(cells[colMap.credits] ? cells[colMap.credits].textContent : '');
      const credits = parseInt(creditsText, 10) || 0;
      const registeredAt = normalizeText(cells[colMap.registeredAt] ? cells[colMap.registeredAt].textContent : '');
      const lecturer = normalizeText(cells[colMap.lecturer] ? cells[colMap.lecturer].textContent : '');
      const scheduleRaw = normalizeText(cells[colMap.schedule] ? cells[colMap.schedule].textContent : '');
      const weeksRaw = normalizeText(cells[colMap.weeks] ? cells[colMap.weeks].textContent : '');

      const cancelCell = cells[colMap.cancel] || cells[cells.length - 1];
      const cancelAnchor = cancelCell
        ? (cancelCell.querySelector('a[href*="xoa-dang-ky-tung-lophp"]') || cancelCell.querySelector('a[href]'))
        : null;
      const rawCancelHref = cancelAnchor ? cancelAnchor.getAttribute('href') : '';
      const cancelUrl = rawCancelHref ? resolvePortalUrl(rawCancelHref, origin) : '';
      const courseId = extractCourseIdFromUrl(cancelUrl || rawCancelHref);

      const sessionObj = scheduleRaw || weeksRaw
        ? { scheduleRaw, weeksRaw }
        : null;

      // Check whether this row is a continuation row of currentCourse
      const isContinuation = Boolean(
        currentCourse &&
        !creditsText &&
        ((courseId && currentCourse.courseId === courseId) ||
          (!courseId && currentCourse.code === code && currentCourse.name === name))
      );

      if (isContinuation) {
        if (sessionObj) {
          const exists = currentCourse.sessions.some(
            (s) => s.scheduleRaw === sessionObj.scheduleRaw && s.weeksRaw === sessionObj.weeksRaw
          );
          if (!exists) currentCourse.sessions.push(sessionObj);
        }
        continue;
      }

      const mapKey = courseId
        ? `id:${courseId}`
        : `name:${code}::${name}::${sttText}`;

      if (byKey.has(mapKey)) {
        const existing = byKey.get(mapKey);
        if (sessionObj) {
          const exists = existing.sessions.some(
            (s) => s.scheduleRaw === sessionObj.scheduleRaw && s.weeksRaw === sessionObj.weeksRaw
          );
          if (!exists) existing.sessions.push(sessionObj);
        }
        currentCourse = existing;
      } else {
        const item = {
          courseId,
          code,
          name,
          credits,
          registeredAt,
          lecturer,
          sessions: sessionObj ? [sessionObj] : [],
          cancelUrl: cancelUrl || (courseId ? buildCancelUrl(courseId, origin) : ''),
          portalOrigin: origin,
          source: 'registered'
        };
        byKey.set(mapKey, item);
        ordered.push(item);
        currentCourse = item;
      }
    }

    return ordered;
  }

  function formatLichHocSchedule(dayText, periodsText) {
    const d = normalizeText(dayText);
    const p = normalizeText(periodsText);
    if (!d || !p || /^[-_—–]+$/.test(d) || /^[-_—–]+$/.test(p)) {
      return '';
    }
    let dayPrefix = '';
    if (/^(?:ch[uủ]\s*nh[aậ]t|cn)$/i.test(d)) {
      dayPrefix = 'CN';
    } else if (/^(?:t\.|t\s+|th[uứ]\b)/i.test(d)) {
      dayPrefix = d;
    } else {
      dayPrefix = `T.${d}`;
    }
    return `${dayPrefix} ${p}`;
  }

  function findLichHocTable(docOrHtml) {
    const doc = ensureDocument(docOrHtml);
    const tables = Array.from(doc.querySelectorAll('table'));
    for (let i = 0; i < tables.length; i += 1) {
      const ths = Array.from(tables[i].querySelectorAll('thead th'));
      if (ths.length === 0) continue;
      const headers = ths.map((th) => normalizeSearchText(th.textContent || ''));
      const hasName = headers.some((h) => h.includes('ten lop hoc phan') || h.includes('ten hoc phan'));
      const hasDay = headers.some((h) => h === 'thu' || h.includes('thu'));
      const hasPeriods = headers.some((h) => h === 'tiet' || h.includes('tiet'));
      if (hasName && hasDay && hasPeriods) {
        return tables[i];
      }
    }
    return null;
  }

  function detectLichHocColumnMap(table) {
    const fallback = { name: 1, lecturer: 2, weeks: 3, room: 4, day: 5, periods: 6 };
    if (!table) return fallback;
    const ths = Array.from(table.querySelectorAll('thead th'));
    if (ths.length === 0) return fallback;

    const map = {};
    for (let i = 0; i < ths.length; i += 1) {
      const text = normalizeSearchText(ths[i].textContent || '');
      if (text.includes('ten lop hoc phan') || text.includes('ten hoc phan')) map.name = i;
      else if (text.includes('giang vien')) map.lecturer = i;
      else if (text.includes('tuan')) map.weeks = i;
      else if (text.includes('phong')) map.room = i;
      else if (text === 'thu') map.day = i;
      else if (text === 'tiet') map.periods = i;
    }

    return {
      name: map.name !== undefined ? map.name : fallback.name,
      lecturer: map.lecturer !== undefined ? map.lecturer : fallback.lecturer,
      weeks: map.weeks !== undefined ? map.weeks : fallback.weeks,
      room: map.room !== undefined ? map.room : fallback.room,
      day: map.day !== undefined ? map.day : fallback.day,
      periods: map.periods !== undefined ? map.periods : fallback.periods
    };
  }

  function parseLichHocFromDocument(docOrHtml, portalOrigin) {
    const doc = ensureDocument(docOrHtml);
    const origin = normalizeOrigin(portalOrigin);
    const table = findLichHocTable(doc);
    if (!table) return [];

    const colMap = detectLichHocColumnMap(table);
    let rows = Array.from(table.querySelectorAll('tbody tr'));
    if (rows.length === 0) {
      rows = Array.from(table.querySelectorAll('tr'));
    }

    const byNameKey = new Map();
    const ordered = [];
    let currentCourse = null;

    for (let i = 0; i < rows.length; i += 1) {
      const tr = rows[i];
      if (tr.querySelectorAll('th').length > 0) continue;
      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length < 4) continue;

      let name = normalizeText(cells[colMap.name] ? cells[colMap.name].textContent : '');
      if (!name && currentCourse) {
        name = currentCourse.name;
      }
      if (!name) continue;

      const lecturer = normalizeText(cells[colMap.lecturer] ? cells[colMap.lecturer].textContent : '');
      const weeksRaw = normalizeText(cells[colMap.weeks] ? cells[colMap.weeks].textContent : '');
      const roomRaw = normalizeText(cells[colMap.room] ? cells[colMap.room].textContent : '');
      const room = (!roomRaw || /^\(?ch[oọ]n\)?$/i.test(roomRaw) || /^[-_—–]+$/.test(roomRaw)) ? '' : roomRaw;
      const dayText = normalizeText(cells[colMap.day] ? cells[colMap.day].textContent : '');
      const periodsText = normalizeText(cells[colMap.periods] ? cells[colMap.periods].textContent : '');

      const scheduleRaw = formatLichHocSchedule(dayText, periodsText);
      const sessionObj = (scheduleRaw || weeksRaw)
        ? {
            scheduleRaw,
            weeksRaw,
            ...(room ? { room } : {})
          }
        : null;

      const nameKey = normalizeSearchText(name);
      if (byNameKey.has(nameKey)) {
        const existing = byNameKey.get(nameKey);
        if (!existing.lecturer && lecturer) {
          existing.lecturer = lecturer;
        }
        if (sessionObj) {
          const exists = existing.sessions.some(
            (s) =>
              s.scheduleRaw === sessionObj.scheduleRaw &&
              s.weeksRaw === sessionObj.weeksRaw &&
              (s.room || '') === (sessionObj.room || '')
          );
          if (!exists) existing.sessions.push(sessionObj);
        }
        currentCourse = existing;
      } else {
        const item = {
          courseId: '',
          code: '',
          name,
          credits: 0,
          registeredAt: '',
          lecturer,
          sessions: sessionObj ? [sessionObj] : [],
          cancelUrl: '',
          portalOrigin: origin,
          source: 'registered',
          fromLichHoc: true
        };
        byNameKey.set(nameKey, item);
        ordered.push(item);
        currentCourse = item;
      }
    }

    return ordered;
  }

  function parseSlotStatus(cellElOrHtml, portalOrigin) {
    const origin = normalizeOrigin(portalOrigin);
    let container = null;
    if (typeof cellElOrHtml === 'string') {
      container = ensureDocument(cellElOrHtml);
    } else if (cellElOrHtml) {
      container = cellElOrHtml;
    }

    if (!container) {
      return { status: 'closed', registerHref: '', statusText: '' };
    }

    const anchors = Array.from(container.querySelectorAll('a[href]'));
    for (let i = 0; i < anchors.length; i += 1) {
      const a = anchors[i];
      const href = a.getAttribute('href') || '';
      const text = normalizeText(a.textContent);
      if (!href || /^javascript:/i.test(href) || /xoa-dang-ky/i.test(href)) continue;
      if (/dang-ky|dk|chon/i.test(href) || /đăng ký|chọn/i.test(text)) {
        return {
          status: 'open',
          registerHref: resolvePortalUrl(href, origin),
          statusText: text || 'Đăng ký'
        };
      }
    }

    const statusText = normalizeText(container.textContent || '');
    if (/đầy|full|hết chỗ|đủ sỉ số|đủ sĩ số/i.test(statusText)) {
      return { status: 'full', registerHref: '', statusText };
    }
    if (/trùng|conflict/i.test(statusText)) {
      return { status: 'conflict', registerHref: '', statusText };
    }
    return { status: 'closed', registerHref: '', statusText };
  }

  function validateCourseDetailResponse(resp) {
    if (!resp || typeof resp !== 'object') {
      return { valid: false, reason: 'empty_or_invalid', detail: 'Phản hồi rỗng' };
    }
    const status = typeof resp.status === 'number' ? resp.status : 200;
    const ok = resp.ok !== undefined ? Boolean(resp.ok) : (status >= 200 && status < 300);
    const url = resp.url || '';
    const html = typeof resp.html === 'string' ? resp.html : '';

    const looksLikeLoginForm =
      /<input[^>]+name=["']?(?:password|matkhau)["']?/i.test(html) ||
      /action=["'][^"']*(?:login|dang-nhap)/i.test(html) ||
      /đăng nhập hệ thống/i.test(html);

    if (status === 401) {
      return { valid: false, reason: 'session_expired', detail: `HTTP 401 (${url})` };
    }
    if (resp.redirected && /login|dang-nhap|accounts\.google/i.test(url)) {
      return { valid: false, reason: 'session_expired', detail: `Redirect tới ${url}` };
    }
    if (looksLikeLoginForm && !/class="[^"]*dkbs[^"]*"/i.test(html)) {
      return { valid: false, reason: 'session_expired', detail: `Trang đăng nhập (${url || status})` };
    }
    if (!ok || status >= 400) {
      return { valid: false, reason: 'http_error', detail: `HTTP ${status}${url ? ` (${url})` : ''}` };
    }
    if (html.trim().length < 15) {
      return { valid: false, reason: 'empty_or_invalid', detail: 'HTML quá ngắn/rỗng' };
    }

    const hasDetailTable = /table[^>]*class="[^"]*(?:dkbs|jambo_table)[^"]*"/i.test(html) ||
      /<tbody[\s>]/i.test(html) ||
      /<tr[\s>]/i.test(html);

    if (hasDetailTable) {
      return { valid: true, reason: 'ok', detail: 'OK' };
    }

    if (/chưa có lớp|không có lớp|chưa mở lớp|danh sách trống/i.test(html)) {
      return { valid: true, reason: 'ok_empty', detail: 'Không có lớp mở' };
    }

    return { valid: false, reason: 'empty_or_invalid', detail: 'Không thấy bảng lớp học phần' };
  }

  function parseCourseDetailHtml(html, portalOrigin, meta = {}) {
    const doc = ensureDocument(html);
    const origin = normalizeOrigin(portalOrigin || meta.portalOrigin || '');
    const courseId = meta.courseId ? String(meta.courseId).trim() : '';

    const table =
      doc.querySelector('table.dkbs') ||
      doc.querySelector('table.jambo_table') ||
      doc.querySelector('table');

    if (!table) {
      return {
        courseId,
        code: meta.code || '',
        name: meta.name || '',
        credits: meta.credits || 0,
        portalOrigin: origin,
        fetchedAt: meta.fetchedAt || Date.now(),
        classes: []
      };
    }

    let rows = Array.from(table.querySelectorAll('tbody tr'));
    if (rows.length === 0) {
      rows = Array.from(table.querySelectorAll('tr'));
    }

    const classes = [];
    const seenClassKeys = new Set();
    let currentClass = null;

    for (let i = 0; i < rows.length; i += 1) {
      const tr = rows[i];
      if (tr.querySelectorAll('th').length > 0) continue;

      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length === 0) continue;

      if (cells[0].getAttribute('colspan') && cells.length <= 2) {
        currentClass = null;
        continue;
      }
      if (cells.length < 7) continue;

      const stt = normalizeText(cells[0].textContent);
      const className = normalizeText(cells[1].textContent);
      const maxSlots = parseInt(normalizeText(cells[2].textContent), 10) || 0;
      const enrolled = parseInt(normalizeText(cells[3].textContent), 10) || 0;
      const lecturer = normalizeText(cells[4].textContent);
      const scheduleRaw = normalizeText(cells[5].textContent);
      const weeksRaw = normalizeText(cells[6].textContent);
      const optionCell = cells[7] || cells[cells.length - 1];
      const slotInfo = parseSlotStatus(optionCell, origin);

      const sessionObj = scheduleRaw || weeksRaw
        ? { scheduleRaw, weeksRaw }
        : null;

      const isContinuation = Boolean(
        currentClass &&
        !stt &&
        (!className || className === currentClass.className)
      );

      if (isContinuation) {
        if (sessionObj) {
          const dup = currentClass.sessions.some(
            (s) => s.scheduleRaw === sessionObj.scheduleRaw && s.weeksRaw === sessionObj.weeksRaw
          );
          if (!dup) currentClass.sessions.push(sessionObj);
        }
        if (slotInfo.status === 'open' && !currentClass.registerHref && slotInfo.registerHref) {
          currentClass.status = 'open';
          currentClass.registerHref = slotInfo.registerHref;
          currentClass.statusText = slotInfo.statusText;
        }
        continue;
      }

      const classKey = `${courseId || meta.code || 'hp'}::${stt || classes.length + 1}::${className}`;
      if (seenClassKeys.has(classKey)) {
        currentClass = classes.find((c) => c.classKey === classKey) || currentClass;
        continue;
      }
      seenClassKeys.add(classKey);

      const clsObj = {
        classKey,
        courseId,
        code: meta.code || '',
        courseName: meta.name || '',
        credits: meta.credits || 0,
        stt,
        className,
        maxSlots,
        enrolled,
        lecturer,
        sessions: sessionObj ? [sessionObj] : [],
        status: slotInfo.status,
        statusText: slotInfo.statusText,
        registerHref: slotInfo.registerHref,
        portalOrigin: origin
      };

      classes.push(clsObj);
      currentClass = clsObj;
    }

    return {
      courseId,
      code: meta.code || '',
      name: meta.name || '',
      credits: meta.credits || 0,
      portalOrigin: origin,
      fetchedAt: meta.fetchedAt || Date.now(),
      classes
    };
  }

  return {
    escapeHtml,
    decodeHtmlEntities,
    normalizeText,
    normalizeSearchText,
    matchesSearchQuery,
    normalizeOrigin,
    resolvePortalUrl,
    buildCancelUrl,
    extractCourseIdFromUrl,
    parseHtmlToLiteDoc,
    parseCreditLimitsFromText,
    parseCreditLimitsFromDocument,
    parseCatalogFromDocument,
    parseRegisteredFromDocument,
    findLichHocTable,
    parseLichHocFromDocument,
    parseSlotStatus,
    validateCourseDetailResponse,
    parseCourseDetailHtml
  };
});
