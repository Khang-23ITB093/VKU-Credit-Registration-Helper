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

  it('exports shared-only JSON without personal data and preserves user state on import', () => {
    let state = Storage.createDefaultState();
    state.portalOrigin = 'https://dk1.vku.udn.vn';
    state = Storage.upsertCatalog(state, [
      { id: '300', code: 'BA1001', name: 'Khởi sự kinh doanh', credits: 2, isRegistered: true }
    ], 'https://dk1.vku.udn.vn', 1000);
    state = Storage.upsertCourseDetail(state, '300', {
      courseId: '300',
      code: 'BA1001',
      name: 'Khởi sự kinh doanh',
      portalOrigin: 'https://dk1.vku.udn.vn',
      classes: [{ classKey: '300::2::Khởi sự kinh doanh (2)', className: 'Khởi sự kinh doanh (2)', registerHref: 'https://dk1.vku.udn.vn/sv/dang-ky?id=300&lop=2', sessions: [] }]
    });
    state = Storage.syncRegisteredCourses(
      state,
      [{ courseId: '300', code: 'BA1001', name: 'Khởi sự kinh doanh (2)', credits: 2 }],
      { minCredits: 14, maxCredits: 25, registeredCredits: 2 },
      1500
    );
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
    assert.equal(payload.scope, 'shared_courses');
    assert.equal(payload.data.catalog['300'].isRegistered, false);
    assert.ok(payload.data.courseDetails['300']);
    assert.equal(payload.data.registeredCourses, undefined);
    assert.equal(payload.data.plannedClasses, undefined);
    assert.equal(payload.data.registrationHistory, undefined);
    assert.equal(payload.data.creditLimits, undefined);

    // Other user importing shared JSON keeps their own personal schedule & history
    let otherUser = Storage.createDefaultState();
    otherUser = Storage.syncRegisteredCourses(
      otherUser,
      [{ courseId: '81', code: 'SS1001', name: 'Triết học', credits: 3 }],
      { minCredits: 14, maxCredits: 25, registeredCredits: 3 },
      2000
    );
    const merged = Storage.validateAndMergeBackup(otherUser, payload, 'merge');
    assert.equal(merged.registeredCourses.length, 1);
    assert.equal(merged.registeredCourses[0].courseId, '81');
    assert.ok(merged.courseDetails['300']);
    assert.equal(merged.catalog['300'].isRegistered, false);

    const replaced = Storage.validateAndMergeBackup(otherUser, payload, 'replace');
    assert.equal(replaced.registeredCourses.length, 1);
    assert.equal(replaced.registeredCourses[0].courseId, '81');
    assert.equal(replaced.creditLimits.registeredCredits, 3);
    assert.ok(replaced.courseDetails['300']);

    assert.throws(() => Storage.validateAndMergeBackup(otherUser, { bad: true }, 'merge'));
  });

  it('enriches /sv/lich-hoc items from catalog and auto-unpins matching planned classes', () => {
    let state = Storage.createDefaultState();
    state = Storage.upsertCatalog(state, [
      { id: '105', code: 'BA1002', name: 'Kinh tế chính trị Mác - Lênin', credits: 2, isRegistered: false }
    ], 'https://dk1.vku.udn.vn', 1000);
    state = Storage.togglePlannedClass(state, {
      classKey: '105::11::Kinh tế chính trị Mác - Lênin (11)',
      courseId: '105',
      code: 'BA1002',
      className: 'Kinh tế chính trị Mác - Lênin (11)',
      credits: 2
    });

    state = Storage.syncRegisteredCourses(
      state,
      [{
        courseId: '',
        code: '',
        name: 'Kinh tế chính trị Mác - Lênin (11)',
        credits: 0,
        lecturer: 'ThS. Lương Xuân Thành',
        sessions: [{ scheduleRaw: 'T.Năm 6->7', weeksRaw: '22->25,29->39', room: 'V.A209' }],
        fromLichHoc: true
      }],
      null,
      2000
    );

    assert.equal(state.registeredCourses[0].courseId, '105');
    assert.equal(state.registeredCourses[0].code, 'BA1002');
    assert.equal(state.registeredCourses[0].credits, 2);
    assert.equal(state.catalog['105'].isRegistered, true);
    assert.equal(Object.keys(state.plannedClasses).length, 0);
  });

  it('strips personal conflict status on export and distinguishes needs_refresh vs full', () => {
    let state = Storage.createDefaultState();
    state.portalOrigin = 'https://dk1.vku.udn.vn';
    state = Storage.upsertCatalog(state, [
      { id: '18', code: 'IT1001', name: 'Lập trình hướng đối tượng', credits: 3 }
    ], 'https://dk1.vku.udn.vn', 1000);
    state = Storage.upsertCourseDetail(state, '18', {
      courseId: '18',
      code: 'IT1001',
      name: 'Lập trình hướng đối tượng',
      credits: 3,
      portalOrigin: 'https://dk1.vku.udn.vn',
      fetchedAt: 1000,
      classes: [
        {
          classKey: '18::1::OOP (1)',
          className: 'OOP (1)',
          enrolled: 20,
          maxSlots: 40,
          status: 'open',
          statusText: 'Chọn',
          registerHref: 'https://dk1.vku.udn.vn/sv/dang-ky-tung-lophp?hocphan_id=18&idlop=22754&m=40'
        },
        {
          classKey: '18::2::OOP (2)',
          className: 'OOP (2)',
          enrolled: 25,
          maxSlots: 40,
          status: 'conflict',
          statusText: 'Lớp HP trùng TKB (T.Tư 1->2)',
          registerHref: ''
        },
        {
          classKey: '18::3::OOP (3)',
          className: 'OOP (3)',
          enrolled: 40,
          maxSlots: 40,
          status: 'conflict',
          statusText: 'Lớp HP trùng TKB (T.Năm 1->2)',
          registerHref: ''
        }
      ]
    });

    const payload = Storage.exportBackupPayload(state);
    const exportedClasses = payload.data.courseDetails['18'].classes;
    assert.equal(exportedClasses.length, 3);
    assert.equal(exportedClasses[0].status, 'open');
    assert.match(exportedClasses[0].registerHref, /idlop=22754/);

    assert.equal(exportedClasses[1].status, 'needs_refresh');
    assert.equal(exportedClasses[1].registerHref, '');
    assert.ok(!/trùng\s*tkb/i.test(exportedClasses[1].statusText));

    assert.equal(exportedClasses[2].status, 'full');
    assert.equal(exportedClasses[2].statusText, 'Hết chỗ');
    assert.equal(exportedClasses[2].registerHref, '');
  });

  it('strips legacy conflict status on import and merges registerHref links across JSONs', () => {
    const legacyPayload = {
      app: 'VKU-Credit-Registration-Helper',
      schemaVersion: 2,
      scope: 'shared_courses',
      data: {
        portalOrigin: 'https://dk1.vku.udn.vn',
        lastScanAt: 1000,
        catalog: {
          '18': { id: '18', code: 'IT1001', name: 'OOP', credits: 3, isRegistered: false }
        },
        courseDetails: {
          '18': {
            courseId: '18',
            code: 'IT1001',
            name: 'OOP',
            credits: 3,
            fetchedAt: 1000,
            classes: [
              {
                classKey: '18::1::OOP (1)',
                className: 'OOP (1)',
                enrolled: 30,
                maxSlots: 40,
                status: 'open',
                statusText: 'Chọn',
                registerHref: 'https://dk1.vku.udn.vn/sv/dang-ky-tung-lophp?hocphan_id=18&idlop=22754&m=40'
              },
              {
                classKey: '18::2::OOP (2)',
                className: 'OOP (2)',
                enrolled: 28,
                maxSlots: 40,
                status: 'conflict',
                statusText: 'Lớp HP trùng TKB (T.Tư 1->2)',
                registerHref: ''
              }
            ]
          }
        }
      }
    };

    const importedReplace = Storage.validateAndMergeBackup(Storage.createDefaultState(), legacyPayload, 'replace');
    assert.equal(importedReplace.courseDetails['18'].classes[1].status, 'needs_refresh');
    assert.ok(!/trùng\s*tkb/i.test(importedReplace.courseDetails['18'].classes[1].statusText));

    const secondAccountPayload = {
      app: 'VKU-Credit-Registration-Helper',
      schemaVersion: 2,
      scope: 'shared_courses',
      data: {
        portalOrigin: 'https://dk1.vku.udn.vn',
        lastScanAt: 2000,
        catalog: {
          '18': { id: '18', code: 'IT1001', name: 'OOP', credits: 3, isRegistered: false }
        },
        courseDetails: {
          '18': {
            courseId: '18',
            code: 'IT1001',
            name: 'OOP',
            credits: 3,
            fetchedAt: 2000,
            classes: [
              {
                classKey: '18::1::OOP (1)',
                className: 'OOP (1)',
                enrolled: 32,
                maxSlots: 40,
                status: 'conflict',
                statusText: 'Lớp HP trùng TKB (T.Hai 1->2)',
                registerHref: ''
              },
              {
                classKey: '18::2::OOP (2)',
                className: 'OOP (2)',
                enrolled: 29,
                maxSlots: 40,
                status: 'open',
                statusText: 'Chọn',
                registerHref: 'https://dk1.vku.udn.vn/sv/dang-ky-tung-lophp?hocphan_id=18&idlop=22755&m=40'
              }
            ]
          }
        }
      }
    };

    const merged = Storage.validateAndMergeBackup(importedReplace, secondAccountPayload, 'merge');
    const mergedClasses = merged.courseDetails['18'].classes;
    assert.equal(mergedClasses[0].status, 'open');
    assert.equal(mergedClasses[0].enrolled, 32);
    assert.match(mergedClasses[0].registerHref, /idlop=22754/);
    assert.equal(mergedClasses[1].status, 'open');
    assert.equal(mergedClasses[1].enrolled, 29);
    assert.match(mergedClasses[1].registerHref, /idlop=22755/);

    // Also test merging when existing state has newer fetchedAt than incoming backup
    const reverseMerged = Storage.validateAndMergeBackup(
      Storage.validateAndMergeBackup(Storage.createDefaultState(), secondAccountPayload, 'replace'),
      legacyPayload,
      'merge'
    );
    assert.equal(reverseMerged.courseDetails['18'].classes[0].status, 'open');
    assert.match(reverseMerged.courseDetails['18'].classes[0].registerHref, /idlop=22754/);
    assert.equal(reverseMerged.courseDetails['18'].classes[1].status, 'open');
    assert.match(reverseMerged.courseDetails['18'].classes[1].registerHref, /idlop=22755/);
  });
});
