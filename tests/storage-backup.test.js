const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Storage = require('../lib/storage.js');

describe('VkuStorage & Backup', () => {
  it('migrates legacy state safely without losing arrays', () => {
    const legacy = {
      registeredCourses: [{ courseId: '81', name: 'Triết học' }]
    };
    const migrated = Storage.migrateLegacyState(legacy);
    assert.equal(migrated.schemaVersion, 2);
    assert.equal(migrated.registeredCourses.length, 1);
    assert.deepEqual(migrated.catalog, {});
    assert.equal(migrated.settings.timeoutMs, 15000);
  });

  it('never overwrites valid cached courseDetails with empty results', () => {
    let state = Storage.createDefaultState();
    state = Storage.upsertCourseDetail(state, '55', {
      courseId: '55',
      code: 'BS1002',
      name: 'XSTK',
      portalOrigin: 'https://daotao.vku.udn.vn',
      classes: [{ classKey: '55::1::XSTK (1)', className: 'XSTK (1)', sessions: [] }]
    });

    state = Storage.upsertCourseDetail(state, '55', {
      courseId: '55',
      classes: []
    });

    assert.equal(state.courseDetails['55'].classes.length, 1);
  });

  it('toggles planned classes and auto-unpins when officially registered', () => {
    let state = Storage.createDefaultState();
    const cls = {
      classKey: '55::1::XSTK (1)',
      courseId: '55',
      code: 'BS1002',
      courseName: 'XSTK',
      className: 'XSTK (1)',
      credits: 2,
      registerHref: 'https://daotao.vku.udn.vn/sv/dang-ky?id=55',
      portalOrigin: 'https://daotao.vku.udn.vn'
    };

    state = Storage.togglePlannedClass(state, cls);
    assert.ok(state.plannedClasses[cls.classKey]);

    state = Storage.syncRegisteredCourses(
      state,
      [{ courseId: '55', code: 'BS1002', name: 'XSTK (1)', credits: 2 }],
      { minCredits: 14, maxCredits: 25, registeredCredits: 2 }
    );
    assert.equal(state.plannedClasses[cls.classKey], undefined);
    assert.equal(state.creditLimits.registeredCredits, 2);
  });

  it('updates lastScanAt and resets catalog isRegistered when course is cancelled', () => {
    let state = Storage.createDefaultState();
    state = Storage.upsertCatalog(state, [
      { id: '55', code: 'BS1002', name: 'XSTK', credits: 2, isRegistered: false },
      { id: '81', code: 'ML1001', name: 'Triết học', credits: 3, isRegistered: false }
    ], 'https://daotao.vku.udn.vn', 1000);

    state = Storage.syncRegisteredCourses(
      state,
      [{ courseId: '55', code: 'BS1002', name: 'XSTK (1)', credits: 2 }],
      { minCredits: 14, maxCredits: 25, registeredCredits: 2 },
      2000
    );
    assert.equal(state.lastScanAt, 2000);
    assert.equal(state.catalog['55'].isRegistered, true);
    assert.equal(state.catalog['81'].isRegistered, false);

    state = Storage.syncRegisteredCourses(
      state,
      [],
      { minCredits: 14, maxCredits: 25, registeredCredits: 0 },
      3000
    );
    assert.equal(state.lastScanAt, 3000);
    assert.equal(state.registeredCourses.length, 0);
    assert.equal(state.catalog['55'].isRegistered, false);
  });

  it('records registration history and exports/imports backup safely', () => {
    let state = Storage.createDefaultState();
    state.portalOrigin = 'https://dk1.vku.udn.vn';
    state = Storage.recordHistoryEntry(state, {
      courseId: '300',
      code: 'BA1001',
      className: 'Khởi sự kinh doanh (2)',
      registerHref: 'https://dk1.vku.udn.vn/sv/dang-ky?id=300&lop=2',
      cancelUrl: 'https://dk1.vku.udn.vn/sv/xoa-dang-ky-tung-lophp?id=300',
      portalOrigin: 'https://dk1.vku.udn.vn'
    });

    const payload = Storage.exportBackupPayload(state);
    assert.equal(payload.app, 'VKU-Credit-Registration-Helper');
    assert.equal(payload.data.registrationHistory.length, 1);

    const freshState = Storage.createDefaultState();
    const merged = Storage.validateAndMergeBackup(freshState, payload, 'merge');
    assert.equal(merged.portalOrigin, 'https://dk1.vku.udn.vn');
    assert.equal(merged.registrationHistory[0].registerHref, 'https://dk1.vku.udn.vn/sv/dang-ky?id=300&lop=2');

    assert.throws(() => Storage.validateAndMergeBackup(freshState, { bad: true }, 'merge'));
  });
});
