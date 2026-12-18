(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.VkuScheduleParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DAYS = Object.freeze([
    { day: 2, label: 'T2', fullLabel: 'Thứ 2' },
    { day: 3, label: 'T3', fullLabel: 'Thứ 3' },
    { day: 4, label: 'T4', fullLabel: 'Thứ 4' },
    { day: 5, label: 'T5', fullLabel: 'Thứ 5' },
    { day: 6, label: 'T6', fullLabel: 'Thứ 6' },
    { day: 7, label: 'T7', fullLabel: 'Thứ 7' },
    { day: 8, label: 'CN', fullLabel: 'Chủ nhật' }
  ]);

  const PERIODS = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const PERIOD_TIMES = Object.freeze({
    1: '07:30',
    2: '08:30',
    3: '09:30',
    4: '10:30',
    5: '11:30',
    6: '13:00',
    7: '14:00',
    8: '15:00',
    9: '16:00',
    10: '17:00'
  });

  const DAY_LABEL_MAP = {
    2: 'T2',
    3: 'T3',
    4: 'T4',
    5: 'T5',
    6: 'T6',
    7: 'T7',
    8: 'CN'
  };

  function resolveDayNumber(token) {
    if (!token) return null;
    const norm = String(token)
      .toLowerCase()
      .normalize('NFC')
      .replace(/[.:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (/^(?:t\s*hai|th[uứ]\s*hai|th[uứ]\s*2|t\s*2)$/.test(norm)) return 2;
    if (/^(?:t\s*ba|th[uứ]\s*ba|th[uứ]\s*3|t\s*3)$/.test(norm)) return 3;
    if (/^(?:t\s*t[uư]|th[uứ]\s*t[uư]|th[uứ]\s*4|t\s*4)$/.test(norm)) return 4;
    if (/^(?:t\s*n[aă]m|th[uứ]\s*n[aă]m|th[uứ]\s*5|t\s*5)$/.test(norm)) return 5;
    if (/^(?:t\s*s[aá]u|th[uứ]\s*s[aá]u|th[uứ]\s*6|t\s*6)$/.test(norm)) return 6;
    if (/^(?:t\s*b[aả]y|th[uứ]\s*b[aả]y|th[uứ]\s*7|t\s*7)$/.test(norm)) return 7;
    if (/^(?:ch[uủ]\s*nh[aậ]t|cn|th[uứ]\s*8|t\s*8)$/.test(norm)) return 8;
    return null;
  }

  function parseScheduleString(raw) {
    if (!raw || typeof raw !== 'string') return [];
    const cleaned = raw.replace(/\u00a0/g, ' ').trim();
    if (!cleaned) return [];

    const results = [];
    const slotRegex =
      /(T\.?\s*(?:Hai|Ba|Tư|Năm|Sáu|Bảy|[2-8])|Th[uứ]\s*(?:Hai|Ba|Tư|Năm|Sáu|Bảy|[2-8])|Ch[uủ]\s*nh[aậ]t|CN)\s*[,:(\s]*(\d{1,2})(?:\s*(?:->|–|-|đến)\s*(\d{1,2}))?\)?/gi;

    let match;
    while ((match = slotRegex.exec(cleaned)) !== null) {
      const day = resolveDayNumber(match[1]);
      if (!day) continue;
      let startPeriod = parseInt(match[2], 10);
      let endPeriod = match[3] ? parseInt(match[3], 10) : startPeriod;
      if (Number.isNaN(startPeriod) || Number.isNaN(endPeriod)) continue;
      if (startPeriod > endPeriod) {
        const tmp = startPeriod;
        startPeriod = endPeriod;
        endPeriod = tmp;
      }
      if (startPeriod < 1 || endPeriod > 15) continue;

      results.push({
        day,
        dayLabel: DAY_LABEL_MAP[day] || `T${day}`,
        startPeriod,
        endPeriod,
        raw: match[0].replace(/\s+/g, ' ').trim()
      });
    }

    return results;
  }

  function parseWeeksString(raw) {
    if (!raw || typeof raw !== 'string') return [];
    const cleaned = raw.replace(/\u00a0/g, ' ').trim();
    if (!cleaned) return [];

    const parts = cleaned.split(/[,;]+/);
    const ranges = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i].trim();
      if (!part) continue;
      const rangeMatch = part.match(/(\d{1,2})\s*(?:->|–|-|đến)\s*(\d{1,2})/);
      if (rangeMatch) {
        let start = parseInt(rangeMatch[1], 10);
        let end = parseInt(rangeMatch[2], 10);
        if (start > end) {
          const tmp = start;
          start = end;
          end = tmp;
        }
        ranges.push({ start, end });
        continue;
      }
      const singleMatch = part.match(/\b(\d{1,2})\b/);
      if (singleMatch) {
        const week = parseInt(singleMatch[1], 10);
        ranges.push({ start: week, end: week });
      }
    }

    return ranges;
  }

  function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    return aStart <= bEnd && bStart <= aEnd;
  }

  function weeksOverlap(weeksA, weeksB) {
    if (!Array.isArray(weeksA) || weeksA.length === 0) return true;
    if (!Array.isArray(weeksB) || weeksB.length === 0) return true;
    for (let i = 0; i < weeksA.length; i += 1) {
      for (let j = 0; j < weeksB.length; j += 1) {
        if (rangesOverlap(weeksA[i].start, weeksA[i].end, weeksB[j].start, weeksB[j].end)) {
          return true;
        }
      }
    }
    return false;
  }

  function hasSlotConflict(slotA, slotB) {
    if (!slotA || !slotB) return false;
    if (slotA.day !== slotB.day) return false;
    if (!rangesOverlap(slotA.startPeriod, slotA.endPeriod, slotB.startPeriod, slotB.endPeriod)) {
      return false;
    }
    return weeksOverlap(slotA.weeks, slotB.weeks);
  }

  function expandItemSlots(item) {
    if (!item) return [];
    const sessions = Array.isArray(item.sessions) && item.sessions.length > 0
      ? item.sessions
      : [{
          scheduleRaw: item.scheduleRaw || item.schedule || '',
          weeksRaw: item.weeksRaw || item.weeks || ''
        }];

    const slots = [];
    for (let i = 0; i < sessions.length; i += 1) {
      const sess = sessions[i];
      if (!sess) continue;
      const parsedDays = parseScheduleString(sess.scheduleRaw || sess.schedule || '');
      const parsedWeeks = parseWeeksString(sess.weeksRaw || sess.weeks || '');
      for (let j = 0; j < parsedDays.length; j += 1) {
        slots.push({
          day: parsedDays[j].day,
          dayLabel: parsedDays[j].dayLabel,
          startPeriod: parsedDays[j].startPeriod,
          endPeriod: parsedDays[j].endPeriod,
          weeks: parsedWeeks,
          scheduleRaw: sess.scheduleRaw || parsedDays[j].raw,
          weeksRaw: sess.weeksRaw || ''
        });
      }
    }
    return slots;
  }

  function findScheduleConflicts(candidateItem, existingItems) {
    if (!candidateItem || !Array.isArray(existingItems) || existingItems.length === 0) {
      return [];
    }
    const candidateSlots = expandItemSlots(candidateItem);
    if (candidateSlots.length === 0) return [];

    const conflicts = [];
    const seenKeys = new Set();

    for (let i = 0; i < existingItems.length; i += 1) {
      const existing = existingItems[i];
      if (!existing) continue;
      if (candidateItem.classKey && existing.classKey && candidateItem.classKey === existing.classKey) {
        continue;
      }
      if (
        candidateItem.courseId &&
        existing.courseId &&
        String(candidateItem.courseId) === String(existing.courseId) &&
        candidateItem.source &&
        existing.source &&
        candidateItem.source === existing.source
      ) {
        continue;
      }

      const existingSlots = expandItemSlots(existing);
      for (let a = 0; a < candidateSlots.length; a += 1) {
        for (let b = 0; b < existingSlots.length; b += 1) {
          const sa = candidateSlots[a];
          const sb = existingSlots[b];
          if (hasSlotConflict(sa, sb)) {
            const overlapStart = Math.max(sa.startPeriod, sb.startPeriod);
            const overlapEnd = Math.min(sa.endPeriod, sb.endPeriod);
            const overlapPeriods = overlapStart === overlapEnd
              ? `${overlapStart}`
              : `${overlapStart}->${overlapEnd}`;
            const dedupeKey = `${existing.classKey || existing.courseId || existing.name}::${sa.day}::${overlapPeriods}`;
            if (seenKeys.has(dedupeKey)) continue;
            seenKeys.add(dedupeKey);
            conflicts.push({
              withId: existing.courseId ? String(existing.courseId) : '',
              withClassKey: existing.classKey || '',
              withName: existing.className || existing.name || '',
              withCode: existing.code || '',
              source: existing.source || 'registered',
              day: sa.day,
              dayLabel: sa.dayLabel,
              overlapPeriods,
              reason: `Trùng ${sa.dayLabel} tiết ${overlapPeriods} với ${existing.className || existing.name || existing.code}`
            });
          }
        }
      }
    }

    return conflicts;
  }

  function buildMergedTimetableCells(items, conflictingKeys) {
    const rawGrid = new Map();
    const conflictSet = conflictingKeys instanceof Set ? conflictingKeys : new Set();

    for (let i = 0; i < (items || []).length; i += 1) {
      const item = items[i];
      if (!item) continue;
      const itemKey = item.classKey || `reg:${item.courseId || item.code || i}`;
      const isConflict = conflictSet.has(itemKey);
      const slots = expandItemSlots(item);

      for (let s = 0; s < slots.length; s += 1) {
        const slot = slots[s];
        const startP = Math.max(1, slot.startPeriod);
        const endP = Math.min(10, slot.endPeriod);
        const slotUid = `${itemKey}::${slot.day}::${startP}-${endP}::${s}`;

        for (let p = startP; p <= endP; p += 1) {
          const mapKey = `${slot.day}:${p}`;
          if (!rawGrid.has(mapKey)) rawGrid.set(mapKey, []);
          rawGrid.get(mapKey).push({
            slotUid,
            itemKey,
            source: item.source || 'registered',
            classKey: item.classKey || '',
            title: item.className || item.name || item.code || 'Học phần',
            lecturer: item.lecturer || '',
            weeksRaw: slot.weeksRaw || '',
            startPeriod: startP,
            endPeriod: endP,
            isConflict
          });
        }
      }
    }

    const cells = new Map();
    for (let d = 0; d < DAYS.length; d += 1) {
      const day = DAYS[d].day;
      for (let p = 1; p <= 10; p += 1) {
        const mapKey = `${day}:${p}`;
        if (cells.has(mapKey)) continue;

        const entries = rawGrid.get(mapKey) || [];
        if (entries.length === 1 && entries[0].startPeriod === p && entries[0].endPeriod > p) {
          const single = entries[0];
          let canMerge = true;
          for (let q = p + 1; q <= single.endPeriod; q += 1) {
            const nextEntries = rawGrid.get(`${day}:${q}`) || [];
            if (nextEntries.length !== 1 || nextEntries[0].slotUid !== single.slotUid) {
              canMerge = false;
              break;
            }
          }
          if (canMerge) {
            const rowspan = single.endPeriod - p + 1;
            cells.set(mapKey, { kind: 'merged', rowspan, entry: single });
            for (let q = p + 1; q <= single.endPeriod; q += 1) {
              cells.set(`${day}:${q}`, { kind: 'covered' });
            }
            continue;
          }
        }

        cells.set(mapKey, { kind: 'stack', entries });
      }
    }

    return cells;
  }

  return {
    DAYS,
    PERIODS,
    PERIOD_TIMES,
    DAY_LABEL_MAP,
    resolveDayNumber,
    parseScheduleString,
    parseWeeksString,
    rangesOverlap,
    weeksOverlap,
    hasSlotConflict,
    expandItemSlots,
    findScheduleConflicts,
    buildMergedTimetableCells
  };
});
