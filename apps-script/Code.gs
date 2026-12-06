/**
 * 우리집 대시보드 - 구글 연동용 Apps Script
 *
 * 하는 일
 *  1) 구글 캘린더 일정을 대시보드로 보내줍니다.
 *  2) 구글 드라이브 폴더의 사진 목록을 대시보드로 보내줍니다.
 *
 * 설치 방법은 README.md 의 "구글 연동하기"를 보세요.
 * 아래 설정 부분만 고치면 됩니다.
 */

// ===== 설정 =====

// 보여줄 캘린더 목록. who 는 대시보드 config.js 의 FAMILY 이름과 같게 쓰면 색깔이 맞춰집니다.
// id: 'primary' 는 이 스크립트를 만든 계정의 기본 캘린더입니다.
// 다른 캘린더는 구글 캘린더 → 설정 → 해당 캘린더 → "캘린더 ID" 를 복사해서 넣으세요.
var CALENDARS = [
  { id: 'primary', who: '가족' }
  // , { id: 'xxxxxxxx@group.calendar.google.com', who: '엄마' }
];

// 사진 폴더 ID. 드라이브 폴더 주소 https://drive.google.com/drive/folders/여기부분 을 복사해 넣으세요.
// 비워두면 사진 기능은 쓰지 않습니다.
var PHOTO_FOLDER_ID = '';

// 사진 최대 개수
var MAX_PHOTOS = 300;

// ===== 설정 끝 =====


function doGet(e) {
  var p = (e && e.parameter) || {};
  var type = p.type || 'all';
  var out = { ok: true };
  try {
    if (type === 'calendar' || type === 'all') {
      var days = Math.min(Math.max(parseInt(p.days, 10) || 7, 1), 31);
      out.events = getEvents_(days);
    }
    if (type === 'photos' || type === 'all') {
      out.photos = getPhotos_();
    }
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }

  var json = JSON.stringify(out);
  var cb = p.callback;
  if (cb && /^[A-Za-z0-9_.]+$/.test(cb)) {
    // JSONP (태블릿 대시보드가 이 방식으로 읽어갑니다)
    return ContentService.createTextOutput(cb + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function getEvents_(days) {
  var tz = Session.getScriptTimeZone();
  var start = new Date();
  start.setHours(0, 0, 0, 0);
  var end = new Date(start.getTime());
  end.setDate(end.getDate() + days);

  var result = [];
  for (var i = 0; i < CALENDARS.length; i++) {
    var c = CALENDARS[i];
    var cal = c.id === 'primary' ? CalendarApp.getDefaultCalendar() : CalendarApp.getCalendarById(c.id);
    if (!cal) continue;
    var events = cal.getEvents(start, end);
    for (var j = 0; j < events.length; j++) {
      var ev = events[j];
      var item = { title: ev.getTitle() || '(제목 없음)', who: c.who || '' };
      if (ev.isAllDayEvent()) {
        var s = ev.getAllDayStartDate();
        var en = new Date(ev.getAllDayEndDate().getTime() - 1); // 종료일은 '다음날 0시'라서 하루 빼기
        item.date = Utilities.formatDate(s, tz, 'yyyy-MM-dd');
        item.endDate = Utilities.formatDate(en, tz, 'yyyy-MM-dd');
        item.time = '';
      } else {
        var st = ev.getStartTime(), et = ev.getEndTime();
        item.date = Utilities.formatDate(st, tz, 'yyyy-MM-dd');
        item.endDate = Utilities.formatDate(new Date(et.getTime() - 1), tz, 'yyyy-MM-dd');
        if (item.endDate < item.date) item.endDate = item.date;
        item.time = Utilities.formatDate(st, tz, 'HH:mm');
      }
      result.push(item);
    }
  }
  return result;
}

function getPhotos_() {
  if (!PHOTO_FOLDER_ID) return [];
  var folder = DriveApp.getFolderById(PHOTO_FOLDER_ID);
  var files = folder.getFiles();
  var ids = [];
  while (files.hasNext() && ids.length < MAX_PHOTOS) {
    var f = files.next();
    var mime = f.getMimeType() || '';
    if (mime.indexOf('image/') === 0) ids.push(f.getId());
  }
  return ids;
}

/** 편집기에서 이 함수를 한 번 실행하면 권한 허용 창이 뜹니다. 결과는 '실행 로그'에서 확인하세요. */
function test() {
  Logger.log(JSON.stringify(getEvents_(7)));
  Logger.log('사진 ' + getPhotos_().length + '장');
}
