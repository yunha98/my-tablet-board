/* =========================================================
 * 우리집 대시보드 - 동작 코드
 *
 * [레노버 태블릿 / Fully Kiosk 호환을 위한 원칙]
 * 1. 옛날 문법(ES5)만 사용합니다.
 *    - ?. ?? => const let `템플릿` async/await 등을 쓰지 않습니다.
 *    - 구형 WebView는 이런 문법을 하나만 만나도 "스크립트 전체"를 실행하지 않아서
 *      화면은 보이는데 버튼이 하나도 안 눌리는 현상이 생깁니다.
 * 2. 외부 라이브러리/CDN 없음. (로딩 실패 = 먹통 방지)
 * 3. 터치는 '이벤트 위임' 한 곳에서 처리합니다. (touchend + click 중복 방지)
 * 4. 기능별로 try/catch 로 감싸서 한 기능이 고장나도 나머지는 동작합니다.
 * 5. alert/prompt/confirm 을 쓰지 않습니다. (Fully Kiosk에서 막혀 있을 수 있음)
 * 6. 오류가 나면 화면 아래에 빨간 글씨로 표시됩니다. (태블릿에서 원인 확인용)
 * ========================================================= */
(function () {
  'use strict';

  var C = window.CONFIG || {};
  var Q = window.QUIZ_DATA || { quiz: [], nonsense: [], vocab: [] };
  var DAYS = ['일', '월', '화', '수', '목', '금', '토'];
  var NOTE_COLORS = ['c1', 'c2', 'c3', 'c4', 'c5'];

  /* =====================================================
   * 공통 도구
   * ===================================================== */
  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function now() { return new Date(); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) {
    var p = String(k).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  /* 날짜가 바뀔 때마다 1씩 늘어나는 숫자 (오늘의 문제 고르기용) */
  function dayNumber() {
    var d = now();
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  }
  function uid() { return new Date().getTime().toString(36) + Math.floor(Math.random() * 1e6).toString(36); }
  function memberColor(name) {
    var f = C.FAMILY || [];
    for (var i = 0; i < f.length; i++) { if (f[i].name === name) return f[i].color; }
    return '#90a4ae';
  }
  function fmtTime12(h, m) {
    var ap = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (hh === 0) hh = 12;
    return { ampm: ap, text: hh + ':' + pad(m) };
  }

  /* ---------- 저장소 (localStorage가 막혀 있어도 죽지 않게) ---------- */
  var memStore = {};
  var store = {
    get: function (key, def) {
      try {
        var v = window.localStorage.getItem('fdb_' + key);
        return v == null ? def : JSON.parse(v);
      } catch (e) {
        return memStore.hasOwnProperty(key) ? memStore[key] : def;
      }
    },
    set: function (key, val) {
      memStore[key] = val;
      try { window.localStorage.setItem('fdb_' + key, JSON.stringify(val)); } catch (e) { /* 무시 */ }
    }
  };

  /* ---------- 알림 / 오류 표시 ---------- */
  var toastTimer = null;
  function toast(msg, isErr) {
    var t = $('toast');
    t.textContent = msg;
    t.className = isErr ? 'err' : '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'hidden'; }, isErr ? 6000 : 2500);
  }
  var statusParts = {};
  function setStatus(key, text) {
    statusParts[key] = text;
    var arr = [];
    for (var k in statusParts) { if (statusParts.hasOwnProperty(k) && statusParts[k]) arr.push(statusParts[k]); }
    var s = $('status');
    s.textContent = arr.join('  ·  ');
    s.className = statusParts.error ? 'err' : '';
  }
  window.onerror = function (msg, src, line) {
    var file = src ? String(src).split('/').pop().split('?')[0] : '';
    setStatus('error', '⚠ 오류: ' + msg + (file ? ' (' + file + ':' + line + ')' : ''));
    return false;
  };
  /* 한 기능이 오류나도 다른 기능은 계속 돌도록 */
  function safe(name, fn) {
    try { fn(); } catch (e) {
      setStatus('error', '⚠ ' + name + ' 오류: ' + (e && e.message ? e.message : e));
      if (window.console) console.error(e);
    }
  }

  /* ---------- 네트워크: XHR (fetch보다 구형 WebView 호환이 좋음) ---------- */
  function getJSON(url, cb, timeoutMs) {
    var xhr = new XMLHttpRequest();
    var done = false;
    function finish(err, data) { if (done) return; done = true; cb(err, data); }
    try {
      xhr.open('GET', url, true);
      xhr.timeout = timeoutMs || 15000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status >= 200 && xhr.status < 300) {
          var data;
          try { data = JSON.parse(xhr.responseText); } catch (e) { return finish(new Error('응답 해석 실패')); }
          finish(null, data);
        } else {
          finish(new Error(xhr.status === 0 ? '인터넷 연결 확인' : 'HTTP ' + xhr.status));
        }
      };
      xhr.ontimeout = function () { finish(new Error('시간 초과')); };
      xhr.onerror = function () { finish(new Error('네트워크 오류')); };
      xhr.send();
    } catch (e) { finish(e); }
  }

  /* JSONP: 구글 Apps Script 응답을 CORS 문제 없이 받기 */
  var jsonpCount = 0;
  function jsonp(url, cb, timeoutMs) {
    jsonpCount += 1;
    var name = 'fdbJsonp' + jsonpCount + '_' + new Date().getTime();
    var script = document.createElement('script');
    var done = false;
    var timer = setTimeout(function () { finish(new Error('시간 초과')); }, timeoutMs || 25000);
    function finish(err, data) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window[name] = function () {}; // 늦게 도착한 응답이 오류를 내지 않게
      if (script.parentNode) script.parentNode.removeChild(script);
      cb(err, data);
    }
    window[name] = function (data) { finish(null, data); };
    script.onerror = function () { finish(new Error('불러오기 실패')); };
    script.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'callback=' + name + '&_=' + new Date().getTime();
    document.body.appendChild(script);
  }

  /* =====================================================
   * 터치 처리 (이 대시보드에서 가장 중요한 부분)
   *
   * data-action="이름" 이 붙은 요소를 누르면 ACTIONS[이름] 이 실행됩니다.
   * - 손가락: touchend 에서 바로 실행 (300ms 지연 없음)
   *   → 실행 후 preventDefault 로 뒤따라오는 가짜 click 을 막아 '두 번 눌림' 방지
   * - 손가락이 10px 넘게 움직였으면 스크롤로 보고 실행하지 않음
   * - 마우스: click 으로 실행 (PC 브라우저 테스트용)
   * - 터치 직후 600ms 안에 오는 click 은 무시 (일부 기기의 유령 클릭 방지)
   * ===================================================== */
  var ACTIONS = {};
  var touchInfo = null;
  var lastTouchEnd = 0;

  function findActionEl(node) {
    while (node && node !== document) {
      if (node.getAttribute && node.getAttribute('data-action')) return node;
      node = node.parentNode;
    }
    return null;
  }
  function runAction(el, ev) {
    var name = el.getAttribute('data-action');
    var fn = ACTIONS[name];
    if (!fn) return;
    safe('버튼(' + name + ')', function () { fn(el, ev); });
  }

  function setupTouch() {
    document.addEventListener('touchstart', function (e) {
      markActivity();
      var t = e.touches && e.touches[0];
      if (!t || e.touches.length > 1) { touchInfo = null; return; }
      touchInfo = { x: t.clientX, y: t.clientY, el: findActionEl(e.target), time: new Date().getTime() };
    }, false);

    document.addEventListener('touchmove', function (e) {
      if (!touchInfo) return;
      var t = e.touches && e.touches[0];
      if (!t) return;
      if (Math.abs(t.clientX - touchInfo.x) > 10 || Math.abs(t.clientY - touchInfo.y) > 10) {
        touchInfo.moved = true;
      }
    }, false);

    document.addEventListener('touchend', function (e) {
      var info = touchInfo;
      touchInfo = null;
      lastTouchEnd = new Date().getTime();
      if (!info || info.moved || !info.el) return;
      var endEl = findActionEl(e.target);
      if (endEl !== info.el) return;
      if (e.cancelable) e.preventDefault(); // 가짜 click 방지
      runAction(info.el, e);
    }, false);

    document.addEventListener('touchcancel', function () { touchInfo = null; }, false);

    document.addEventListener('click', function (e) {
      var el = findActionEl(e.target);
      if (!el) return;
      if (new Date().getTime() - lastTouchEnd < 600) { e.preventDefault(); return; }
      e.preventDefault();
      runAction(el, e);
    }, false);

    document.addEventListener('mousedown', markActivity, false);
    document.addEventListener('keydown', markActivity, false);

    /* 길게 눌렀을 때 뜨는 메뉴 막기 (입력칸 제외) */
    document.addEventListener('contextmenu', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') e.preventDefault();
    }, false);
  }

  /* =====================================================
   * 화면 크기에 맞춰 전체 글자 크기 조절
   * (기준: 가로 1280 x 세로 800. 레노버 Tab M10/P11 등은 대략 이 비율)
   * 키보드가 올라와 세로 길이만 줄어들 때는 다시 계산하지 않습니다.
   * ===================================================== */
  var lastW = 0;
  function rescale(force) {
    var w = window.innerWidth, h = window.innerHeight;
    if (!force && w === lastW) return;
    lastW = w;
    var s = w >= h ? Math.min(w / 1280, h / 800) : Math.min(w / 800, h / 1280);
    if (s < 0.5) s = 0.5;
    if (s > 2.2) s = 2.2;
    document.documentElement.style.fontSize = (16 * s).toFixed(2) + 'px';
  }

  /* =====================================================
   * 1. 시계
   * ===================================================== */
  var lastClockText = '';
  function updateClock() {
    var d = now();
    var t = fmtTime12(d.getHours(), d.getMinutes());
    var dateText = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + DAYS[d.getDay()] + '요일';
    var key = t.ampm + t.text + dateText;
    if (key === lastClockText) return;
    var dayChanged = lastClockText && lastClockText.slice(-dateText.length) !== dateText;
    lastClockText = key;
    $('ampm').textContent = t.ampm;
    $('clock').textContent = t.text;
    $('date').textContent = dateText;
    $('ssClock').textContent = t.ampm + ' ' + t.text;
    $('ssDate').textContent = dateText;
    if (dayChanged) {
      // 자정이 지나면 일정/퀴즈를 새 날짜로
      quizOffset = 0;
      safe('일정', renderCalendar);
      safe('퀴즈', renderQuiz);
    }
  }

  /* =====================================================
   * 2. 날씨 + 미세먼지 (Open-Meteo: 무료, API 키 필요 없음)
   * ===================================================== */
  var WMO = {
    0: ['맑음', '☀️', '🌙'], 1: ['대체로 맑음', '🌤️', '🌙'], 2: ['구름 조금', '⛅', '☁️'], 3: ['흐림', '☁️', '☁️'],
    45: ['안개', '🌫️'], 48: ['안개', '🌫️'],
    51: ['약한 이슬비', '🌦️'], 53: ['이슬비', '🌦️'], 55: ['강한 이슬비', '🌧️'],
    56: ['어는 이슬비', '🌧️'], 57: ['어는 이슬비', '🌧️'],
    61: ['약한 비', '🌧️'], 63: ['비', '🌧️'], 65: ['강한 비', '🌧️'],
    66: ['어는 비', '🌧️'], 67: ['어는 비', '🌧️'],
    71: ['약한 눈', '🌨️'], 73: ['눈', '🌨️'], 75: ['폭설', '❄️'], 77: ['싸락눈', '🌨️'],
    80: ['소나기', '🌦️'], 81: ['소나기', '🌧️'], 82: ['강한 소나기', '⛈️'],
    85: ['눈 소나기', '🌨️'], 86: ['강한 눈 소나기', '❄️'],
    95: ['뇌우', '⛈️'], 96: ['우박 동반 뇌우', '⛈️'], 99: ['우박 동반 뇌우', '⛈️']
  };
  function wmo(code, isDay) {
    var w = WMO[code] || ['-', '🌡️'];
    var icon = (isDay === 0 && w[2]) ? w[2] : w[1];
    return { text: w[0], icon: icon };
  }
  /* 환경부 기준 */
  function pmGrade(v, type) {
    if (v == null || isNaN(v)) return { label: '-', cls: '' };
    var lim = type === 'pm25' ? [15, 35, 75] : [30, 80, 150];
    if (v <= lim[0]) return { label: '좋음', cls: 'g1', lv: 1 };
    if (v <= lim[1]) return { label: '보통', cls: 'g2', lv: 2 };
    if (v <= lim[2]) return { label: '나쁨', cls: 'g3', lv: 3 };
    return { label: '매우나쁨', cls: 'g4', lv: 4 };
  }

  /* ---------- 날씨 지역 (태블릿에서 고른 지역 > config.js 기본값) ---------- */
  function getLoc() {
    var l = store.get('location', null);
    if (l && typeof l.lat === 'number' && typeof l.lon === 'number') return l;
    return { name: C.LOCATION_NAME || '우리동네', lat: C.LAT, lon: C.LON };
  }
  function renderLocName() {
    $('locName').textContent = getLoc().name || '지역 선택';
  }

  function loadWeather() {
    var loc = getLoc();
    var lat = loc.lat, lon = loc.lon;
    var wUrl = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m' +
      '&hourly=temperature_2m,weather_code,precipitation_probability,is_day' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Asia%2FSeoul&forecast_days=2&wind_speed_unit=ms';
    var aUrl = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + lat + '&longitude=' + lon +
      '&current=pm10,pm2_5&timezone=Asia%2FSeoul';

    function stale() { var c = getLoc(); return c.lat !== lat || c.lon !== lon; } // 그 사이 지역을 바꿨으면 버림

    getJSON(wUrl, function (err, data) {
      if (stale()) return;
      if (err || !data || !data.current) {
        setStatus('weather', '날씨 실패(' + (err ? err.message : '?') + ')');
        var cached = store.get('weather', null);
        if (cached) safe('날씨', function () { renderWeather(cached, true); });
        else $('wDesc').textContent = '날씨를 불러오지 못했어요';
        return;
      }
      data._savedAt = new Date().getTime();
      store.set('weather', data);
      setStatus('weather', '');
      safe('날씨', function () { renderWeather(data, false); });
    });

    getJSON(aUrl, function (err, data) {
      if (stale()) return;
      if (err || !data || !data.current) {
        var cached = store.get('air', null);
        if (cached) safe('미세먼지', function () { renderAir(cached); });
        return;
      }
      store.set('air', data);
      safe('미세먼지', function () { renderAir(data); });
    });
  }

  var lastWeather = null, lastAir = null;

  function renderWeather(data, isOld) {
    lastWeather = data;
    var cur = data.current;
    var w = wmo(cur.weather_code, cur.is_day);
    var temp = Math.round(cur.temperature_2m);
    $('wIcon').textContent = w.icon;
    $('wTemp').textContent = temp + '°';
    $('wDesc').textContent = w.text;

    var hi = '', lo = '';
    if (data.daily && data.daily.temperature_2m_max) {
      hi = Math.round(data.daily.temperature_2m_max[0]);
      lo = Math.round(data.daily.temperature_2m_min[0]);
    }
    var sub = '체감 ' + Math.round(cur.apparent_temperature) + '°';
    if (hi !== '') sub += '  ·  최고 ' + hi + '° / 최저 ' + lo + '°';
    sub += '  ·  습도 ' + cur.relative_humidity_2m + '%';
    if (isOld && data._savedAt) {
      sub += '  (' + Math.round((new Date().getTime() - data._savedAt) / 60000) + '분 전)';
    }
    $('wSub').textContent = sub;

    // 시간별 예보: 지금부터 2시간 간격 6칸
    var html = '';
    var maxRain = 0, hasSnow = false;
    var hr = data.hourly;
    if (hr && hr.time) {
      var d = now();
      var nowKey = dateKey(d) + 'T' + pad(d.getHours()) + ':00';
      var start = 0;
      for (var i = 0; i < hr.time.length; i++) { if (hr.time[i] === nowKey) { start = i; break; } }
      for (var j = 0; j < 12 && start + j < hr.time.length; j++) {
        var p = hr.precipitation_probability ? hr.precipitation_probability[start + j] : 0;
        if (p > maxRain) maxRain = p;
        var code = hr.weather_code[start + j];
        if ((code >= 71 && code <= 77) || code === 85 || code === 86) hasSnow = true;
      }
      for (var k = 2; k <= 12 && start + k < hr.time.length; k += 2) {
        var idx = start + k;
        var hh = +hr.time[idx].substr(11, 2);
        var hw = wmo(hr.weather_code[idx], hr.is_day ? hr.is_day[idx] : 1);
        var rp = hr.precipitation_probability ? hr.precipitation_probability[idx] : null;
        html += '<div class="hr"><div class="t">' + (hh === 0 ? '자정' : (hh < 12 ? '오전 ' : '오후 ') + (hh % 12 === 0 ? 12 : hh % 12) + '시') + '</div>' +
          '<div class="i">' + hw.icon + '</div>' +
          '<div class="c">' + Math.round(hr.temperature_2m[idx]) + '°</div>' +
          '<div class="p">' + (rp != null && rp >= 20 ? '💧' + rp + '%' : '') + '</div></div>';
      }
    }
    $('hourly').innerHTML = html;

    weatherHintInfo = { temp: temp, hi: hi, lo: lo, maxRain: maxRain, hasSnow: hasSnow };
    renderHint();
    $('ssWeather').textContent = w.icon + ' ' + temp + '° ' + w.text + (hi !== '' ? '  (' + lo + '° / ' + hi + '°)' : '');
  }

  function renderAir(data) {
    lastAir = data;
    var pm10 = data.current.pm10 == null ? null : Math.round(data.current.pm10);
    var pm25 = data.current.pm2_5 == null ? null : Math.round(data.current.pm2_5);
    var g10 = pmGrade(pm10, 'pm10'), g25 = pmGrade(pm25, 'pm25');
    var e10 = $('pm10'), e25 = $('pm25');
    e10.textContent = '미세 ' + g10.label + (pm10 != null ? ' ' + pm10 : '');
    e25.textContent = '초미세 ' + g25.label + (pm25 != null ? ' ' + pm25 : '');
    e10.className = 'dust ' + g10.cls;
    e25.className = 'dust ' + g25.cls;
    airLevel = Math.max(g10.lv || 0, g25.lv || 0);
    renderHint();
  }

  var weatherHintInfo = null, airLevel = 0;
  function renderHint() {
    var tips = [];
    var w = weatherHintInfo;
    if (w) {
      if (w.hasSnow) tips.push('⛄ 눈 소식이 있어요');
      else if (w.maxRain >= 50) tips.push('☂️ 우산 챙기세요 (최대 ' + w.maxRain + '%)');
      if (w.temp <= 0) tips.push('🧤 영하예요, 따뜻하게!');
      else if (w.temp >= 30) tips.push('🥵 더워요, 물 많이 마셔요');
      if (w.hi !== '' && w.hi - w.lo >= 10) tips.push('🧥 일교차가 커요');
    }
    if (airLevel >= 3) tips.push('😷 마스크 챙기세요');
    if (!tips.length) tips.push('😊 좋은 하루 보내세요');
    $('wHint').textContent = tips.slice(0, 2).join('   ');
  }

  /* =====================================================
   * 3. 가족 일정
   *  - 태블릿에서 직접 추가한 일정 (이 기기에 저장)
   *  - 구글 캘린더 (Apps Script 주소가 있을 때)
   * ===================================================== */
  var googleEvents = store.get('googleEvents', []);

  function scriptUrl() {
    return store.get('scriptUrl', '') || C.APPS_SCRIPT_URL || '';
  }

  function loadGoogleCalendar() {
    var url = scriptUrl();
    if (!url) return;
    jsonp(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'type=calendar&days=' + (C.CALENDAR_DAYS || 7), function (err, data) {
      if (err || !data || !data.ok) {
        setStatus('cal', '구글 일정 실패(' + (err ? err.message : (data && data.error) || '?') + ')');
        return;
      }
      setStatus('cal', '');
      googleEvents = data.events || [];
      store.set('googleEvents', googleEvents);
      safe('일정', renderCalendar);
    });
  }

  function pruneLocalEvents() {
    var list = store.get('events', []);
    var limit = dateKey(addDays(now(), -1));
    var kept = [];
    for (var i = 0; i < list.length; i++) {
      if ((list[i].endDate || list[i].date) >= limit) kept.push(list[i]);
    }
    if (kept.length !== list.length) store.set('events', kept);
    return kept;
  }

  function renderCalendar() {
    var local = pruneLocalEvents();
    var all = [];
    var i;
    for (i = 0; i < googleEvents.length; i++) {
      var g = googleEvents[i];
      all.push({ id: 'g' + i, title: g.title, date: g.date, endDate: g.endDate || g.date, time: g.time || '', who: g.who || '', src: 'google' });
    }
    for (i = 0; i < local.length; i++) {
      var l = local[i];
      all.push({ id: l.id, title: l.title, date: l.date, endDate: l.date, time: l.time || '', who: l.who || '', src: 'local' });
    }

    var days = C.CALENDAR_DAYS || 7;
    var today = now();
    var html = '';
    var total = 0;
    for (var d = 0; d < days; d++) {
      var day = addDays(today, d);
      var key = dateKey(day);
      var items = [];
      for (i = 0; i < all.length; i++) {
        if (all[i].date <= key && all[i].endDate >= key) items.push(all[i]);
      }
      if (!items.length && d !== 0) continue;
      items.sort(function (a, b) { return a.time < b.time ? -1 : (a.time > b.time ? 1 : 0); });
      var label = d === 0 ? '오늘' : (d === 1 ? '내일' : (d === 2 ? '모레' : ''));
      var title = (label ? label + ' · ' : '') + (day.getMonth() + 1) + '/' + day.getDate() + ' (' + DAYS[day.getDay()] + ')';
      html += '<div class="day"><div class="dayTitle' + (d === 0 ? ' today' : '') + '">' + esc(title) + '</div>';
      if (!items.length) html += '<div class="empty" style="padding:.4rem 0;text-align:left">일정 없음</div>';
      for (var j = 0; j < items.length; j++) {
        var ev = items[j];
        total += 1;
        var color = ev.who ? memberColor(ev.who) : '#90a4ae';
        html += '<div class="ev"><div class="evBar" style="background:' + esc(color) + '"></div>' +
          '<div class="evTime">' + (ev.time ? esc(ev.time) : '종일') + '</div>' +
          '<div class="evTitle">' + esc(ev.title) + '</div>' +
          (ev.who ? '<span class="evWho" style="background:' + esc(color) + '">' + esc(ev.who) + '</span>' : '') +
          (ev.src === 'local' ? '<button type="button" class="delBtn" data-action="delEvent" data-id="' + esc(ev.id) + '">✕</button>' : '') +
          '</div>';
      }
      html += '</div>';
    }
    if (total === 0 && !scriptUrl()) {
      html += '<div class="empty">"+ 일정" 버튼으로 가족 일정을 추가하세요.<br>구글 캘린더 연동은 README 참고</div>';
    }
    $('calList').innerHTML = html;
  }

  /* =====================================================
   * 4. 가족 메모판
   * ===================================================== */
  function renderMemos() {
    var list = store.get('memos', []);
    if (!list.length) {
      $('memoList').innerHTML = '<div class="empty" style="width:100%">아직 메모가 없어요.<br>"+ 메모"를 눌러 첫 메모를 남겨보세요 ✏️</div>';
      return;
    }
    var today = dateKey(now());
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var d = new Date(m.ts);
      var when = dateKey(d) === today ? fmtTime12(d.getHours(), d.getMinutes()) : null;
      var whenText = when ? when.ampm + ' ' + when.text : (d.getMonth() + 1) + '/' + d.getDate();
      html += '<div class="memo ' + esc(m.color || 'c1') + '">' +
        '<div class="memoText">' + esc(m.text) + '</div>' +
        '<div class="memoMeta">' + (m.who ? esc(m.who) + ' · ' : '') + esc(whenText) + '</div>' +
        '<button type="button" class="delBtn" data-action="delMemo" data-id="' + esc(m.id) + '">✕</button>' +
        '</div>';
    }
    $('memoList').innerHTML = html;
  }

  /* 삭제는 실수 방지를 위해 두 번 누르기: ✕ → "삭제?" → 삭제 */
  var pendingDel = { id: null, timer: null };
  function confirmDelete(el, onDelete) {
    var id = el.getAttribute('data-id');
    if (pendingDel.id === id) {
      clearTimeout(pendingDel.timer);
      pendingDel.id = null;
      onDelete(id);
      return;
    }
    // 다른 항목에 걸려 있던 확인 상태는 되돌리기
    var prev = document.querySelectorAll('.delBtn.confirm');
    for (var i = 0; i < prev.length; i++) { prev[i].className = 'delBtn'; prev[i].textContent = '✕'; }
    clearTimeout(pendingDel.timer);
    pendingDel.id = id;
    el.className = 'delBtn confirm';
    el.textContent = '삭제?';
    pendingDel.timer = setTimeout(function () {
      pendingDel.id = null;
      el.className = 'delBtn';
      el.textContent = '✕';
    }, 3000);
  }

  /* =====================================================
   * 입력창 (메모 / 일정)
   * ===================================================== */
  var modalState = null;

  function chipsHtml(group, includeNone) {
    var f = C.FAMILY || [];
    var h = '<div class="chips">';
    if (includeNone) h += '<button type="button" class="chip on" data-action="pick" data-group="' + group + '" data-value="">선택 안 함</button>';
    for (var i = 0; i < f.length; i++) {
      h += '<button type="button" class="chip" style="background:' + esc(f[i].color) + ';color:#222" data-action="pick" data-group="' + group + '" data-value="' + esc(f[i].name) + '">' + esc(f[i].name) + '</button>';
    }
    return h + '</div>';
  }

  function openModal(html, state) {
    modalState = state;
    $('modal').innerHTML = html;
    $('modalBg').className = '';
  }
  function closeModal() {
    var a = document.activeElement;
    if (a && a.blur) a.blur(); // 키보드 내리기
    $('modalBg').className = 'hidden';
    $('modal').innerHTML = '';
    modalState = null;
    markActivity();
  }

  ACTIONS.openMemoModal = function () {
    var colors = '<div class="chips">';
    for (var i = 0; i < NOTE_COLORS.length; i++) {
      colors += '<button type="button" class="chip colorChip ' + NOTE_COLORS[i] + (i === 0 ? ' on' : '') + '" data-action="pick" data-group="color" data-value="' + NOTE_COLORS[i] + '">&nbsp;</button>';
    }
    colors += '</div>';
    openModal(
      '<h3>📝 새 메모</h3>' +
      '<div class="field"><textarea id="memoText" class="inp" maxlength="120" placeholder="예) 오늘 늦어요 / 우유 사오기"></textarea></div>' +
      '<div class="field"><label>누가</label>' + chipsHtml('who', true) + '</div>' +
      '<div class="field"><label>색깔</label>' + colors + '</div>' +
      '<div class="mBtns"><button type="button" class="mBtn" data-action="closeModal">취소</button>' +
      '<button type="button" class="mBtn primary" data-action="saveMemo">붙이기</button></div>',
      { type: 'memo', who: '', color: 'c1' }
    );
    // 터치 이벤트 안에서 바로 focus 해야 안드로이드 키보드가 올라옵니다
    try { $('memoText').focus(); } catch (e) {}
  };

  ACTIONS.saveMemo = function () {
    var text = ($('memoText').value || '').replace(/^\s+|\s+$/g, '');
    if (!text) { toast('메모 내용을 적어주세요'); return; }
    var list = store.get('memos', []);
    list.unshift({ id: uid(), text: text, who: modalState.who, color: modalState.color, ts: new Date().getTime() });
    if (list.length > 40) list = list.slice(0, 40);
    store.set('memos', list);
    closeModal();
    renderMemos();
    $('memoList').scrollTop = 0;
    toast('메모를 붙였어요 📌');
  };

  ACTIONS.delMemo = function (el) {
    confirmDelete(el, function (id) {
      var list = store.get('memos', []), kept = [];
      for (var i = 0; i < list.length; i++) { if (list[i].id !== id) kept.push(list[i]); }
      store.set('memos', kept);
      renderMemos();
    });
  };

  ACTIONS.openEventModal = function () {
    openModal(
      '<h3>📅 새 일정</h3>' +
      '<div class="field"><label>무슨 일정?</label><input id="evTitle" class="inp" type="text" maxlength="40" placeholder="예) 치과 예약, 학원 상담"></div>' +
      '<div class="field"><label>날짜</label><input id="evDate" class="inp" type="date" value="' + dateKey(now()) + '"></div>' +
      '<div class="field"><label>시간 (비워두면 종일)</label><input id="evTime" class="inp" type="time" value=""></div>' +
      '<div class="field"><label>누구 일정?</label>' + chipsHtml('who', true) + '</div>' +
      '<div class="mBtns"><button type="button" class="mBtn" data-action="closeModal">취소</button>' +
      '<button type="button" class="mBtn primary" data-action="saveEvent">저장</button></div>',
      { type: 'event', who: '' }
    );
    try { $('evTitle').focus(); } catch (e) {}
  };

  ACTIONS.saveEvent = function () {
    var title = ($('evTitle').value || '').replace(/^\s+|\s+$/g, '');
    var date = $('evDate').value;
    var time = $('evTime').value || '';
    if (!title) { toast('일정 이름을 적어주세요'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('날짜를 골라주세요'); return; }
    if (time && !/^\d{2}:\d{2}/.test(time)) time = '';
    var list = store.get('events', []);
    list.push({ id: uid(), title: title, date: date, time: time.substr(0, 5), who: modalState.who });
    store.set('events', list);
    closeModal();
    renderCalendar();
    var diff = Math.round((parseKey(date).getTime() - parseKey(dateKey(now())).getTime()) / 86400000);
    if (diff >= (C.CALENDAR_DAYS || 7)) toast('저장했어요 (' + diff + '일 뒤라 나중에 보여요)');
    else toast('일정을 저장했어요 📅');
  };

  ACTIONS.delEvent = function (el) {
    confirmDelete(el, function (id) {
      var list = store.get('events', []), kept = [];
      for (var i = 0; i < list.length; i++) { if (list[i].id !== id) kept.push(list[i]); }
      store.set('events', kept);
      renderCalendar();
    });
  };

  ACTIONS.pick = function (el) {
    var group = el.getAttribute('data-group');
    var value = el.getAttribute('data-value');
    if (!modalState) return;
    modalState[group] = value;
    var sibs = el.parentNode.childNodes;
    for (var i = 0; i < sibs.length; i++) {
      if (sibs[i].className) sibs[i].className = sibs[i].className.replace(/\s?\bon\b/g, '');
    }
    el.className += ' on';
  };

  ACTIONS.closeModal = closeModal;

  /* =====================================================
   * 날씨 지역 바꾸기
   *  - 지역 이름 검색 (Open-Meteo 지명 검색: 무료, API 키 필요 없음)
   *  - 자주 쓰는 도시 바로 고르기
   *  - 현재 위치 (태블릿 위치 권한이 있을 때)
   * ===================================================== */
  var QUICK_CITIES = [
    ['서울', 37.5665, 126.9780], ['부산', 35.1796, 129.0756], ['대구', 35.8714, 128.6014],
    ['인천', 37.4563, 126.7052], ['광주', 35.1595, 126.8526], ['대전', 36.3504, 127.3845],
    ['울산', 35.5384, 129.3114], ['세종', 36.4800, 127.2890], ['수원', 37.2636, 127.0286],
    ['춘천', 37.8813, 127.7298], ['전주', 35.8242, 127.1480], ['제주', 33.4996, 126.5312]
  ];

  function locChip(name, sub, lat, lon) {
    return '<button type="button" class="chip" data-action="pickLocation" data-name="' + esc(name) +
      '" data-lat="' + lat + '" data-lon="' + lon + '">' + esc(name) +
      (sub ? '<span class="sub">' + esc(sub) + '</span>' : '') + '</button>';
  }

  ACTIONS.openLocationModal = function () {
    var quick = '<div class="chips">';
    for (var i = 0; i < QUICK_CITIES.length; i++) {
      quick += locChip(QUICK_CITIES[i][0], '', QUICK_CITIES[i][1], QUICK_CITIES[i][2]);
    }
    quick += '</div>';
    openModal(
      '<h3>📍 날씨 지역 바꾸기</h3>' +
      '<div class="field"><label>지역 이름으로 찾기</label>' +
      '<div class="locRow"><input id="locQuery" class="inp" type="text" maxlength="30" placeholder="예) 강남구, 분당, 해운대">' +
      '<button type="button" class="mBtn primary" data-action="searchLocation">찾기</button></div>' +
      '<div class="locHelp">시·구·군 이름으로 찾으면 잘 나와요. 동 이름은 안 나올 수 있어요.</div>' +
      '<div id="locResults"></div></div>' +
      '<div class="field"><label>바로 고르기</label>' + quick + '</div>' +
      '<div class="field"><button type="button" class="chip" data-action="useMyLocation">🎯 태블릿 현재 위치로</button></div>' +
      '<div class="mBtns"><button type="button" class="mBtn" data-action="closeModal">닫기</button></div>',
      { type: 'location' }
    );
  };

  ACTIONS.searchLocation = function () {
    var q = ($('locQuery').value || '').replace(/^\s+|\s+$/g, '');
    if (!q) { toast('지역 이름을 적어주세요'); return; }
    var box = $('locResults');
    box.innerHTML = '<div class="locHelp">찾는 중...</div>';
    var url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) +
      '&count=8&language=ko&format=json&countryCode=KR';
    getJSON(url, function (err, data) {
      if (!$('locResults')) return; // 그 사이 창을 닫았으면 무시
      if (err) { box.innerHTML = '<div class="locHelp">검색 실패 (' + esc(err.message) + ')</div>'; return; }
      var list = (data && data.results) || [];
      if (!list.length) {
        box.innerHTML = '<div class="locHelp">"' + esc(q) + '" 검색 결과가 없어요. 시·구 이름으로 다시 찾아보세요.</div>';
        return;
      }
      var html = '<div class="locHelp">눌러서 고르세요</div><div class="chips">';
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        var sub = [];
        if (r.admin1) sub.push(r.admin1);
        if (r.admin2 && r.admin2 !== r.name) sub.push(r.admin2);
        html += locChip(r.name, sub.join(' '), r.latitude, r.longitude);
      }
      box.innerHTML = html + '</div>';
    });
  };

  function setLocation(name, lat, lon) {
    if (isNaN(lat) || isNaN(lon)) { toast('위치 정보가 이상해요', true); return; }
    store.set('location', { name: name, lat: lat, lon: lon });
    // 이전 지역 날씨가 잠깐이라도 보이지 않게 지우기
    store.set('weather', null);
    store.set('air', null);
    $('wDesc').textContent = '날씨 불러오는 중';
    $('wTemp').textContent = '--';
    $('wIcon').textContent = '⏳';
    $('wSub').textContent = '';
    $('hourly').innerHTML = '';
    renderLocName();
    if (modalState && modalState.type === 'location') closeModal();
    loadWeather();
    toast('📍 ' + name + ' 날씨로 바꿨어요');
  }

  ACTIONS.pickLocation = function (el) {
    setLocation(el.getAttribute('data-name'), parseFloat(el.getAttribute('data-lat')), parseFloat(el.getAttribute('data-lon')));
  };

  ACTIONS.useMyLocation = function () {
    if (!navigator.geolocation) { toast('이 태블릿은 위치 기능을 쓸 수 없어요', true); return; }
    toast('현재 위치 찾는 중...');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = Math.round(pos.coords.latitude * 10000) / 10000;
      var lon = Math.round(pos.coords.longitude * 10000) / 10000;
      setLocation('현재 위치', lat, lon);
    }, function () {
      toast('위치를 못 찾았어요. 위치 권한을 켜거나 이름으로 찾아주세요', true);
    }, { timeout: 15000, maximumAge: 600000 });
  };

  /* =====================================================
   * 5. 오늘의 퀴즈 / 넌센스 / 영단어
   * ===================================================== */
  var quizTab = store.get('quizTab', 'quiz');
  var quizOffset = 0;      // "다른 문제" 누른 횟수
  var quizOpened = {};     // 정답을 연 항목

  /* 문제 순서를 고정된 씨앗(seed)으로 한 번 섞어 둡니다.
     → 등록된 순서(알파벳 순 등)와 상관없이 랜덤하게 나오고,
       목록을 한 바퀴 다 돌기 전까지는 같은 문제가 다시 나오지 않아요. */
  var orderCache = {};
  function shuffledOrder(name, len) {
    var key = name + ':' + len;
    if (orderCache[key]) return orderCache[key];
    var arr = [], i;
    for (i = 0; i < len; i++) arr.push(i);
    var seed = 20261206 + len * 31 + name.length * 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (i = 0; i < 10; i++) rnd();
    for (i = len - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    orderCache[key] = arr;
    return arr;
  }

  /* position 번째 문제 (날마다 position 이 바뀝니다) */
  function pickItem(name, position) {
    var list = Q[name];
    if (!list || !list.length) return null;
    var order = shuffledOrder(name, list.length);
    var n = position % list.length;
    if (n < 0) n += list.length;
    return list[order[n]];
  }

  function renderQuiz() {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].className = 'tab' + (tabs[i].getAttribute('data-tab') === quizTab ? ' on' : '');
    }
    var html = '';
    if (quizTab === 'vocab') {
      html += '<div class="qLabel">오늘의 고등 영단어 · 눌러서 뜻 확인</div>';
      var list = Q.vocab || [];
      for (var k = 0; k < 3 && k < list.length; k++) {
        var w = pickItem('vocab', (dayNumber() + quizOffset) * 3 + k);
        var key = 'v' + k;
        html += '<button type="button" class="word' + (quizOpened[key] ? ' open' : '') + '" data-action="openAnswer" data-key="' + key + '">' +
          '<div class="wEn">' + esc(w[0]) + '</div>' +
          '<div class="wKo">' + (quizOpened[key] ? esc(w[1]) : '뜻 보기 👆') + '</div>' +
          (w[2] ? '<div class="wEx">' + esc(w[2]) + '</div>' : '') +
          '</button>';
      }
      html += '<button type="button" class="nextBtn" data-action="nextQuiz">다른 단어 ▶</button>';
    } else {
      var item = pickItem(quizTab, dayNumber() + quizOffset);
      if (!item) { $('quizBody').innerHTML = '<div class="empty">문제가 없어요</div>'; return; }
      var opened = !!quizOpened.a;
      html += '<div class="qLabel">' + (quizTab === 'quiz' ? (quizOffset ? '상식 퀴즈' : '오늘의 상식 퀴즈') : (quizOffset ? '넌센스 퀴즈' : '오늘의 넌센스')) + '</div>' +
        '<div class="qText">Q. ' + esc(item[0]) + '</div>' +
        '<button type="button" class="answer' + (opened ? ' open' : '') + '" data-action="openAnswer" data-key="a">' +
        (opened ? esc(item[1]) : '👆 눌러서 정답 보기') + '</button>' +
        '<button type="button" class="nextBtn" data-action="nextQuiz">다른 문제 ▶</button>';
    }
    $('quizBody').innerHTML = html;
  }

  ACTIONS.quizTab = function (el) {
    quizTab = el.getAttribute('data-tab');
    store.set('quizTab', quizTab);
    quizOffset = 0;
    quizOpened = {};
    renderQuiz();
  };
  ACTIONS.openAnswer = function (el) {
    var key = el.getAttribute('data-key');
    quizOpened[key] = !quizOpened[key];
    renderQuiz();
  };
  ACTIONS.nextQuiz = function () {
    quizOffset += 1;
    quizOpened = {};
    renderQuiz();
  };

  /* =====================================================
   * 6. 쉬는 시간 사진 슬라이드쇼
   *  - IDLE_MINUTES 동안 화면을 안 만지면 자동 시작
   *  - 밤 시간에는 사진 대신 어두운 시계
   *  - 화면을 누르면 대시보드로 복귀
   * ===================================================== */
  var lastActivity = new Date().getTime();
  var photos = [];
  var ss = { on: false, idx: -1, timer: null, front: 'A', tries: 0 };

  function markActivity() { lastActivity = new Date().getTime(); }

  function isNight() {
    var h = now().getHours();
    var s = C.NIGHT_START_HOUR, e = C.NIGHT_END_HOUR;
    if (s == null || e == null || s === e) return false;
    return s > e ? (h >= s || h < e) : (h >= s && h < e);
  }

  function buildPhotoList(drivePhotos) {
    var list = [], i;
    var local = C.LOCAL_PHOTOS || [];
    for (i = 0; i < local.length; i++) list.push('photos/' + local[i]);
    for (i = 0; i < (drivePhotos || []).length; i++) list.push(drivePhotos[i]);
    // 섞기
    for (i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    photos = list;
  }

  function loadPhotos() {
    var url = scriptUrl();
    var cached = store.get('drivePhotos', []);
    buildPhotoList(cached);
    if (!url) return;
    jsonp(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'type=photos', function (err, data) {
      if (err || !data || !data.ok) {
        setStatus('photo', '사진 목록 실패(' + (err ? err.message : (data && data.error) || '?') + ')');
        return;
      }
      setStatus('photo', '');
      var urls = [];
      var list = data.photos || [];
      for (var i = 0; i < list.length; i++) {
        // 구글 드라이브 썸네일 주소 (화면 크기에 맞춰 적당한 해상도)
        urls.push('https://drive.google.com/thumbnail?id=' + encodeURIComponent(list[i]) + '&sz=w1920');
      }
      store.set('drivePhotos', urls);
      buildPhotoList(urls);
    }, 40000);
  }

  function startSlideshow() {
    if (ss.on) return;
    ss.on = true;
    var box = $('slideshow');
    box.className = '';
    applySlideMode();
    if (!isNight() && photos.length) nextSlide();
  }

  function applySlideMode() {
    var box = $('slideshow');
    if (isNight()) box.className = 'night';
    else if (!photos.length) box.className = 'noPhoto';
    else box.className = '';
  }

  function stopSlideshow() {
    ss.on = false;
    clearTimeout(ss.timer);
    $('slideshow').className = 'hidden'; // display:none → 아래 버튼 터치를 절대 가로막지 않음
    $('slideA').className = 'slide';
    $('slideB').className = 'slide';
    $('slideA').removeAttribute('src');
    $('slideB').removeAttribute('src');
    markActivity();
  }

  function nextSlide() {
    clearTimeout(ss.timer);
    if (!ss.on) return;
    applySlideMode();
    if (isNight() || !photos.length) {
      ss.timer = setTimeout(nextSlide, 60000);
      return;
    }
    ss.idx = (ss.idx + 1) % photos.length;
    var src = photos[ss.idx];
    var backId = ss.front === 'A' ? 'slideB' : 'slideA';
    var frontId = ss.front === 'A' ? 'slideA' : 'slideB';
    var back = $(backId), front = $(frontId);
    var loader = new Image();
    var settled = false;
    var loadTimer = setTimeout(function () { onFail(); }, 20000);
    function onFail() {
      if (settled) return;
      settled = true;
      ss.tries += 1;
      if (ss.tries > photos.length) { ss.tries = 0; ss.timer = setTimeout(nextSlide, 60000); return; }
      ss.timer = setTimeout(nextSlide, 300);
    }
    loader.onload = function () {
      if (settled || !ss.on) return;
      settled = true;
      clearTimeout(loadTimer);
      ss.tries = 0;
      back.src = src;
      back.className = 'slide show';
      front.className = 'slide';
      ss.front = ss.front === 'A' ? 'B' : 'A';
      ss.timer = setTimeout(nextSlide, (C.SLIDE_SECONDS || 12) * 1000);
    };
    loader.onerror = function () { clearTimeout(loadTimer); onFail(); };
    loader.src = src;
  }

  ACTIONS.startSlideshow = function () { startSlideshow(); };
  ACTIONS.closeSlideshow = function () { stopSlideshow(); };

  function checkIdle() {
    if (ss.on || modalState) return;
    var limit = (C.IDLE_MINUTES || 5) * 60000;
    if (new Date().getTime() - lastActivity >= limit) startSlideshow();
  }

  /* =====================================================
   * 기타: 새로고침, 매일 자동 새로고침, 설정값 저장
   * ===================================================== */
  ACTIONS.reload = function () {
    toast('새로고침 중...');
    setTimeout(function () { window.location.reload(); }, 200);
  };

  function checkDailyReload() {
    var d = now();
    var h = C.DAILY_RELOAD_HOUR;
    if (h == null || d.getHours() !== h) return;
    var today = dateKey(d);
    if (store.get('reloadedOn', '') === today) return;
    store.set('reloadedOn', today);
    window.location.reload();
  }

  /* 주소 뒤에 ?script=APPS_SCRIPT_주소 를 붙여 한 번 열면 이 태블릿에만 저장됩니다.
     ?script=clear 로 지울 수 있어요. */
  function readUrlParams() {
    var q = window.location.search.replace(/^\?/, '').split('&');
    var changed = false;
    for (var i = 0; i < q.length; i++) {
      var kv = q[i].split('=');
      if (kv[0] === 'script' && kv.length > 1) {
        var v = decodeURIComponent(kv.slice(1).join('='));
        if (v === 'clear') { store.set('scriptUrl', ''); toast('구글 연동 주소를 지웠어요'); }
        else if (/^https:\/\/script\.google(usercontent)?\.com\//.test(v)) { store.set('scriptUrl', v); toast('구글 연동 주소를 저장했어요 ✅'); }
        else toast('구글 연동 주소 형식이 이상해요', true);
        changed = true;
      }
    }
    if (changed && window.history && window.history.replaceState) {
      try { window.history.replaceState(null, '', window.location.pathname); } catch (e) {}
    }
  }

  /* 예전 이름(첫째/둘째)으로 저장된 메모·일정을 새 이름으로 바꾸기 (한 번만) */
  var RENAMES = { '첫째': '현성', '둘째': '현영' };
  function migrateNames() {
    if (store.get('renamedV2', false)) return;
    var keys = ['memos', 'events'];
    for (var k = 0; k < keys.length; k++) {
      var list = store.get(keys[k], []);
      for (var i = 0; i < list.length; i++) {
        if (list[i] && RENAMES.hasOwnProperty(list[i].who)) list[i].who = RENAMES[list[i].who];
      }
      store.set(keys[k], list);
    }
    store.set('renamedV2', true);
  }

  function webviewVersion() {
    var m = navigator.userAgent.match(/Chrome\/(\d+)/);
    return m ? 'WebView ' + m[1] : '';
  }

  /* =====================================================
   * 시작
   * ===================================================== */
  function init() {
    safe('화면크기', function () { rescale(true); });
    window.addEventListener('resize', function () { rescale(false); }, false);
    window.addEventListener('orientationchange', function () { setTimeout(function () { rescale(true); }, 300); }, false);

    safe('터치', setupTouch);
    safe('주소설정', readUrlParams);
    safe('이름변경', migrateNames);
    safe('지역', renderLocName);
    /* 지역 검색칸에서 키보드 '완료/엔터'를 누르면 바로 검색 */
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      if (t && t.id === 'locQuery' && (e.keyCode === 13 || e.key === 'Enter')) {
        if (e.preventDefault) e.preventDefault();
        safe('지역검색', ACTIONS.searchLocation);
      }
    }, false);
    safe('시계', updateClock);
    safe('메모', renderMemos);
    safe('일정', renderCalendar);
    safe('퀴즈', renderQuiz);

    // 저장해 둔 날씨를 먼저 보여주고, 새로 받아오기
    safe('날씨', function () {
      var w = store.get('weather', null), a = store.get('air', null);
      if (w) renderWeather(w, true);
      if (a) renderAir(a);
      loadWeather();
    });
    safe('구글일정', loadGoogleCalendar);
    safe('사진', loadPhotos);

    setInterval(function () { safe('시계', updateClock); }, 1000);
    setInterval(function () { safe('날씨', loadWeather); }, (C.WEATHER_REFRESH_MIN || 20) * 60000);
    setInterval(function () { safe('구글일정', loadGoogleCalendar); }, (C.CALENDAR_REFRESH_MIN || 15) * 60000);
    setInterval(function () { safe('사진', loadPhotos); }, 6 * 3600000);
    setInterval(function () { safe('대기', checkIdle); safe('새로고침', checkDailyReload); }, 15000);

    setStatus('ver', webviewVersion());
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, false);
  else init();
})();
