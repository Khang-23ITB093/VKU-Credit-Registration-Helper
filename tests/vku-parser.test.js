const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const VkuParser = require('../lib/vku-parser.js');
const VkuScheduleParser = require('../lib/schedule-parser.js');

const PORTAL_FIXTURE_HTML = `
  <div class="alert alert-info">
    Tối thiểu: 14 TC, Tối đa: 25 TC | Đã đăng ký: 3 TC
  </div>
  <table class="hientai">
    <thead>
      <tr>
        <th>STT</th>
        <th>Mã học phần</th>
        <th>Tên học phần</th>
        <th>Số TC</th>
        <th>Thời gian ĐK</th>
        <th>Giảng viên</th>
        <th>Thời khóa biểu</th>
        <th>Tuần học</th>
        <th>Hủy</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td>
        <td>SS1001</td>
        <td>Triết học Mác - Lênin (4)</td>
        <td>3</td>
        <td>2026-01-01</td>
        <td>ThS Trần Văn Thái</td>
        <td>T.Ba 6->9</td>
        <td>48->53</td>
        <td><a href="/sv/xoa-dang-ky-tung-lophp?id=81">Hủy</a></td>
      </tr>
      <tr>
        <td></td>
        <td>SS1001</td>
        <td>Triết học Mác - Lênin (4)</td>
        <td></td>
        <td>2026-01-01</td>
        <td>ThS Trần Văn Thái</td>
        <td>T.Năm 6->9</td>
        <td>47->52</td>
        <td><a href="/sv/xoa-dang-ky-tung-lophp?id=81">Hủy</a></td>
      </tr>
    </tbody>
  </table>
  <table class="table">
    <tbody>
      <!-- <button class="xem" data-id="9999"></button> -->
      <tr class="success">
        <td>1</td>
        <td>SS1001</td>
        <td>Triết học Mác - Lênin</td>
        <td>3</td>
        <td><button class="xem" data-id="81">Xem</button></td>
        <td>X</td>
      </tr>
      <tr class="success">
        <td>2</td>
        <td>NS1013</td>
        <td>Xác suất thống kê</td>
        <td>2</td>
        <td><button class="xem" data-id="55">Xem</button></td>
        <td>X</td>
      </tr>
      <tr>
        <td>3</td>
        <td>BA1002</td>
        <td>Kinh tế chính trị Mác - Lênin</td>
        <td>2</td>
        <td><button class="xem" data-id="105">Xem</button></td>
        <td></td>
      </tr>
    </tbody>
  </table>
  <table class="dkbs">
    <tbody>
      <tr>
        <td>1</td>
        <td>Xác suất thống kê (1)</td>
        <td>70</td>
        <td>70</td>
        <td>TS Nguyễn Văn A</td>
        <td>T.Ba 1->3</td>
        <td>48->52</td>
        <td>Đã đầy</td>
      </tr>
      <tr>
        <td></td>
        <td>Xác suất thống kê (1)</td>
        <td>70</td>
        <td>70</td>
        <td>TS Nguyễn Văn A</td>
        <td>T.Năm 1->3</td>
        <td>48->52</td>
        <td>Đã đầy</td>
      </tr>
      <tr>
        <td>2</td>
        <td>Xác suất thống kê (2)</td>
        <td>70</td>
        <td>40</td>
        <td>ThS Lê Thị B</td>
        <td>T.Sáu 1->3</td>
        <td>48->52</td>
        <td><a href="/sv/dang-ky?id=55&lop=2">Đăng ký</a></td>
      </tr>
    </tbody>
  </table>
`;

describe('VkuParser with portal HTML fixtures', () => {
  const html = PORTAL_FIXTURE_HTML;
  const origin = 'https://daotao.vku.udn.vn';

  it('extracts credit limits accurately', () => {
    const limits = VkuParser.parseCreditLimitsFromDocument(html);
    assert.deepEqual(limits, {
      minCredits: 14,
      maxCredits: 25,
      registeredCredits: 3
    });
  });

  it('merges multi-row registered courses in table.hientai', () => {
    const registered = VkuParser.parseRegisteredFromDocument(html, origin);
    assert.equal(registered.length, 1);
    assert.equal(registered[0].courseId, '81');
    assert.equal(registered[0].code, 'SS1001');
    assert.equal(registered[0].name, 'Triết học Mác - Lênin (4)');
    assert.equal(registered[0].credits, 3);
    assert.equal(registered[0].lecturer, 'ThS Trần Văn Thái');
    assert.equal(registered[0].cancelUrl, 'https://daotao.vku.udn.vn/sv/xoa-dang-ky-tung-lophp?id=81');
    assert.deepEqual(registered[0].sessions, [
      { scheduleRaw: 'T.Ba 6->9', weeksRaw: '48->53' },
      { scheduleRaw: 'T.Năm 6->9', weeksRaw: '47->52' }
    ]);
  });

  it('extracts catalog courses and data-id vault without reading HTML comments', () => {
    const catalog = VkuParser.parseCatalogFromDocument(html, origin);
    assert.equal(catalog.length, 3);
    const triet = catalog.find((c) => c.id === '81');
    assert.ok(triet);
    assert.equal(triet.code, 'SS1001');
    assert.equal(triet.isRegistered, true);
    assert.equal(triet.cancelUrl, 'https://daotao.vku.udn.vn/sv/xoa-dang-ky-tung-lophp?id=81');

    const xstk = catalog.find((c) => c.id === '55');
    assert.ok(xstk);
    assert.equal(xstk.code, 'NS1013');
    assert.equal(xstk.isRegistered, true);

    const ktct = catalog.find((c) => c.id === '105');
    assert.ok(ktct);
    assert.equal(ktct.isRegistered, false);
  });

  it('parses table.dkbs classes and merges multi-row sessions', () => {
    const detail = VkuParser.parseCourseDetailHtml(html, origin, {
      courseId: '55',
      code: 'BS1002',
      name: 'Xác suất thống kê',
      credits: 2
    });
    assert.equal(detail.classes.length, 2);
    assert.equal(detail.classes[0].className, 'Xác suất thống kê (1)');
    assert.equal(detail.classes[0].maxSlots, 70);
    assert.equal(detail.classes[0].enrolled, 70);
    assert.equal(detail.classes[0].status, 'full');
    assert.deepEqual(detail.classes[0].sessions, [
      { scheduleRaw: 'T.Ba 1->3', weeksRaw: '48->52' },
      { scheduleRaw: 'T.Năm 1->3', weeksRaw: '48->52' }
    ]);
  });

  it('preserves exact portalOrigin for open registration links and cancel URLs', () => {
    const dk1Html = `
      <table class="dkbs table">
        <tbody>
          <tr>
            <td>1</td>
            <td>Lập trình Web (3)</td>
            <td>60</td>
            <td>42</td>
            <td>TS Nguyễn Văn A</td>
            <td>T.Sáu 1->3</td>
            <td>48->55</td>
            <td><a href="/sv/dang-ky-tin-chi-th?id=999&lop=3" class="btn btn-primary">Đăng ký</a></td>
          </tr>
        </tbody>
      </table>
    `;
    const parsed = VkuParser.parseCourseDetailHtml(dk1Html, 'https://dk1.vku.udn.vn', {
      courseId: '999',
      code: 'IT3001',
      name: 'Lập trình Web',
      credits: 3
    });
    assert.equal(parsed.classes.length, 1);
    assert.equal(parsed.classes[0].status, 'open');
    assert.equal(
      parsed.classes[0].registerHref,
      'https://dk1.vku.udn.vn/sv/dang-ky-tin-chi-th?id=999&lop=3'
    );
    assert.equal(
      VkuParser.buildCancelUrl(999, 'https://dk2.vku.udn.vn'),
      'https://dk2.vku.udn.vn/sv/xoa-dang-ky-tung-lophp?id=999'
    );
  });

  it('validates course detail responses against session expiry and HTTP overload errors', () => {
    const loginResp = VkuParser.validateCourseDetailResponse({
      ok: true,
      status: 200,
      redirected: true,
      url: 'https://dk1.vku.udn.vn/login',
      html: '<form><input type="password" name="password"></form>'
    });
    assert.equal(loginResp.valid, false);
    assert.equal(loginResp.reason, 'session_expired');

    const forbidden403 = VkuParser.validateCourseDetailResponse({
      ok: false,
      status: 403,
      redirected: false,
      url: 'https://daotao.vku.udn.vn/sv/tin-chi-xem-chi-tiet?id=55',
      html: '<html><body>403 Forbidden</body></html>'
    });
    assert.equal(forbidden403.valid, false);
    assert.equal(forbidden403.reason, 'http_error');

    const err503 = VkuParser.validateCourseDetailResponse({
      ok: false,
      status: 503,
      redirected: false,
      url: 'https://daotao.vku.udn.vn/sv/tin-chi-xem-chi-tiet?id=55',
      html: 'Service Unavailable'
    });
    assert.equal(err503.valid, false);
    assert.equal(err503.reason, 'http_error');

    const emptyMsg = VkuParser.validateCourseDetailResponse({
      ok: true,
      status: 200,
      redirected: false,
      url: 'https://daotao.vku.udn.vn/sv/tin-chi-xem-chi-tiet?id=55',
      html: '<div>Chưa có lớp học phần được mở</div>'
    });
    assert.equal(emptyMsg.valid, true);
    assert.equal(emptyMsg.reason, 'ok_empty');

    const okTable = VkuParser.validateCourseDetailResponse({
      ok: true,
      status: 200,
      redirected: false,
      url: 'https://daotao.vku.udn.vn/sv/tin-chi-xem-chi-tiet?id=55',
      html: '<table class="dkbs"><tbody><tr><td>1</td></tr></tbody></table>'
    });
    assert.equal(okTable.valid, true);
    assert.equal(okTable.reason, 'ok');
  });

  it('supports dynamic header columns and short rowspan continuation rows in table.hientai', () => {
    const htmlWithShortContinuation = `
      <table class="hientai">
        <thead>
          <tr>
            <th>STT</th>
            <th>Mã học phần</th>
            <th>Tên học phần</th>
            <th>Số TC</th>
            <th>Thời gian ĐK</th>
            <th>Giảng viên</th>
            <th>Thời khóa biểu</th>
            <th>Tuần học</th>
            <th>Hủy</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td rowspan="2">1</td>
            <td rowspan="2">IT1001</td>
            <td rowspan="2">Lập trình C (1)</td>
            <td rowspan="2">3</td>
            <td rowspan="2">2026-01-01</td>
            <td rowspan="2">TS Lê A</td>
            <td>T.Hai 1->3</td>
            <td>1->15</td>
            <td rowspan="2"><a href="/sv/xoa-dang-ky-tung-lophp?id=12">Hủy</a></td>
          </tr>
          <tr>
            <td>T.Tư 1->3</td>
            <td>1->15</td>
          </tr>
        </tbody>
      </table>
    `;
    const parsed = VkuParser.parseRegisteredFromDocument(htmlWithShortContinuation, 'https://dk2.vku.udn.vn');
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].courseId, '12');
    assert.deepEqual(parsed[0].sessions, [
      { scheduleRaw: 'T.Hai 1->3', weeksRaw: '1->15' },
      { scheduleRaw: 'T.Tư 1->3', weeksRaw: '1->15' }
    ]);
  });

  it('matches Vietnamese queries without diacritics, multi-tokens, and initials', () => {
    assert.equal(VkuParser.normalizeSearchText('Đồ án cơ sở 2_CE'), 'do an co so 2 ce');
    assert.equal(VkuParser.matchesSearchQuery('SS1001 - Triết học Mác - Lênin', 'triet mac'), true);
    assert.equal(VkuParser.matchesSearchQuery('CE2009 - Đồ án cơ sở 2', 'do an'), true);
    assert.equal(VkuParser.matchesSearchQuery('CE2009 - Đồ án cơ sở 2', 'Đồ án'), true);
    assert.equal(VkuParser.matchesSearchQuery('NS1013 - Xác suất thống kê', 'xstk'), true);
    assert.equal(VkuParser.matchesSearchQuery('81 SS1001 Triết học Mác - Lênin', '81'), true);
    assert.equal(VkuParser.matchesSearchQuery('NS1013 - Xác suất thống kê', 'lịch sử'), false);
  });

  it('parses /sv/lich-hoc schedule table including rowspan and unscheduled rows', () => {
    const lichHocHtml = `
      <table class="table table-striped jambo_table bulk_action">
        <thead>
          <tr class="headings">
            <th>#</th>
            <th>Tên lớp học phần</th>
            <th>Giảng viên</th>
            <th>Tuần</th>
            <th>Phòng</th>
            <th>Thứ</th>
            <th>Tiết</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>Chuyên đề 3 (IT) (5)_AI Coding</td>
            <td>. Matsuda Tomoya</td>
            <td><b>22->25,29->39</b></td>
            <td><b>K.A207</b></td>
            <td><b>Tư</b></td>
            <td><b>1->2</b></td>
          </tr>
          <tr>
            <td>2</td>
            <td>Thực tập thực tế (IT) (1)</td>
            <td>Khoa. KH MT</td>
            <td><b>22->25,29->45</b></td>
            <td><b>(Chọn)</b></td>
            <td><b>_</b></td>
            <td><b>_</b></td>
          </tr>
          <tr>
            <td>3</td>
            <td rowspan="3">Tiếng Nhật nâng cao 1 (1)</td>
            <td>ThS. Nguyễn Thị Mai Phương</td>
            <td><b>22->25,29->39</b></td>
            <td><b>K.A201</b></td>
            <td><b>Ba</b></td>
            <td><b>6->8</b></td>
          </tr>
          <tr>
            <td>4</td>
            <td style="display: none;">Tiếng Nhật nâng cao 1 (1)</td>
            <td>ThS. Nguyễn Thị Mai Phương</td>
            <td><b>22->25,29->39</b></td>
            <td><b>K.A201</b></td>
            <td><b>Năm</b></td>
            <td><b>1->3</b></td>
          </tr>
          <tr>
            <td>5</td>
            <td style="display: none;">Tiếng Nhật nâng cao 1 (1)</td>
            <td>ThS. Nguyễn Thị Mai Phương</td>
            <td><b>22->25,29->35,37,39,40</b></td>
            <td><b>K.A201</b></td>
            <td><b>Sáu</b></td>
            <td><b>6->8</b></td>
          </tr>
        </tbody>
      </table>
    `;

    assert.ok(VkuParser.findLichHocTable(lichHocHtml));
    const parsed = VkuParser.parseLichHocFromDocument(lichHocHtml, 'https://dk1.vku.udn.vn');
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].portalOrigin, 'https://dk1.vku.udn.vn');
    assert.equal(parsed[0].fromLichHoc, true);
    assert.deepEqual(parsed[0].sessions, [
      { scheduleRaw: 'T.Tư 1->2', weeksRaw: '22->25,29->39', room: 'K.A207' }
    ]);
    assert.deepEqual(parsed[1].sessions, [
      { scheduleRaw: '', weeksRaw: '22->25,29->45' }
    ]);
    assert.equal(parsed[2].sessions.length, 3);
    assert.deepEqual(
      parsed[2].sessions.map((s) => VkuScheduleParser.parseScheduleString(s.scheduleRaw)[0].day),
      [3, 5, 6]
    );
  });
});
