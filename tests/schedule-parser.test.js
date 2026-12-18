const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const ScheduleParser = require('../lib/schedule-parser.js');

describe('VkuScheduleParser', () => {
  it('parses VKU day/period strings accurately', () => {
    assert.deepEqual(
      ScheduleParser.parseScheduleString('T.Ba 6->9 '),
      [{ day: 3, dayLabel: 'T3', startPeriod: 6, endPeriod: 9, raw: 'T.Ba 6->9' }]
    );

    assert.deepEqual(
      ScheduleParser.parseScheduleString('T.Năm  1->3'),
      [{ day: 5, dayLabel: 'T5', startPeriod: 1, endPeriod: 3, raw: 'T.Năm 1->3' }]
    );

    assert.deepEqual(
      ScheduleParser.parseScheduleString('Thứ Ba 6->9'),
      [{ day: 3, dayLabel: 'T3', startPeriod: 6, endPeriod: 9, raw: 'Thứ Ba 6->9' }]
    );

    assert.deepEqual(
      ScheduleParser.parseScheduleString('T.4 (1-3)'),
      [{ day: 4, dayLabel: 'T4', startPeriod: 1, endPeriod: 3, raw: 'T.4 (1-3)' }]
    );

    const multi = ScheduleParser.parseScheduleString('Thứ 2: 1-3, CN 7->9');
    assert.equal(multi.length, 2);
    assert.equal(multi[0].day, 2);
    assert.equal(multi[0].startPeriod, 1);
    assert.equal(multi[0].endPeriod, 3);
    assert.equal(multi[1].day, 8);
    assert.equal(multi[1].dayLabel, 'CN');
    assert.equal(multi[1].startPeriod, 7);
    assert.equal(multi[1].endPeriod, 9);
  });

  it('parses week ranges and single weeks', () => {
    assert.deepEqual(ScheduleParser.parseWeeksString('48->53'), [{ start: 48, end: 53 }]);
    assert.deepEqual(
      ScheduleParser.parseWeeksString('1-5, 8, 12->15'),
      [{ start: 1, end: 5 }, { start: 8, end: 8 }, { start: 12, end: 15 }]
    );
    assert.deepEqual(ScheduleParser.parseWeeksString(''), []);
  });

  it('detects period and week overlaps correctly', () => {
    assert.equal(ScheduleParser.rangesOverlap(1, 3, 3, 5), true);
    assert.equal(ScheduleParser.rangesOverlap(1, 3, 4, 6), false);

    // Same day & periods, overlapping weeks -> conflict
    assert.equal(
      ScheduleParser.hasSlotConflict(
        { day: 3, startPeriod: 6, endPeriod: 9, weeks: [{ start: 48, end: 53 }] },
        { day: 3, startPeriod: 7, endPeriod: 8, weeks: [{ start: 50, end: 52 }] }
      ),
      true
    );

    // Same day & periods, DISJOINT weeks -> NO conflict
    assert.equal(
      ScheduleParser.hasSlotConflict(
        { day: 3, startPeriod: 6, endPeriod: 9, weeks: [{ start: 1, end: 6 }] },
        { day: 3, startPeriod: 6, endPeriod: 9, weeks: [{ start: 7, end: 12 }] }
      ),
      false
    );
  });

  it('finds conflicts across multi-session courses', () => {
    const registered = {
      courseId: '81',
      code: 'SS1001',
      name: 'Triết học Mác - Lênin (4)',
      source: 'registered',
      sessions: [
        { scheduleRaw: 'T.Ba 6->9', weeksRaw: '48->53' },
        { scheduleRaw: 'T.Năm 6->9', weeksRaw: '47->52' }
      ]
    };

    const conflictingCandidate = {
      classKey: '105::2::KTCT (2)',
      courseId: '105',
      code: 'SS1002',
      className: 'KTCT (2)',
      sessions: [{ scheduleRaw: 'T.Năm 8->10', weeksRaw: '48->52' }]
    };

    const nonConflictingCandidate = {
      classKey: '55::1::XSTK (1)',
      courseId: '55',
      code: 'BS1001',
      className: 'XSTK (1)',
      sessions: [
        { scheduleRaw: 'T.Ba 1->3', weeksRaw: '48->52' },
        { scheduleRaw: 'T.Năm 1->3', weeksRaw: '48->52' }
      ]
    };

    const conflicts = ScheduleParser.findScheduleConflicts(conflictingCandidate, [registered]);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].day, 5);
    assert.equal(conflicts[0].overlapPeriods, '8->9');

    assert.equal(ScheduleParser.findScheduleConflicts(nonConflictingCandidate, [registered]).length, 0);
  });

  it('builds merged rowspan timetable cells without breaking overlaps', () => {
    const cells = ScheduleParser.buildMergedTimetableCells([
      {
        courseId: '81',
        name: 'Triết học',
        source: 'registered',
        sessions: [{ scheduleRaw: 'T.Ba 6->9', weeksRaw: '48->53' }]
      }
    ]);
    assert.equal(cells.get('3:6').kind, 'merged');
    assert.equal(cells.get('3:6').rowspan, 4);
    assert.equal(cells.get('3:7').kind, 'covered');
    assert.equal(cells.get('3:9').kind, 'covered');
  });
});
