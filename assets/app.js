(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  /* =========================================================
     可選：Scamalytics 代理端點（建議用 Cloudflare Worker 等）
     ---------------------------------------------------------
     Scamalytics 官方 API v3 需要用戶名＋API key，且禁止把 key 放進
     公開的前端程式碼。若日後自行架了代理（由代理保管 key），把網址填在
     下面即可自動啟用：
       - 前端會請求： `${SCAMALYTICS_PROXY_URL}?ip=<訪客 IP>`
       - 代理請回傳 JSON，例如：
         { "fraud_score": 12, "risk": "low" }
         （fraud_score 為 0–100 風險分數 → purity = 100 - fraud_score；
           risk 可為 "low" / "medium" / "high"，省略時依分數推算）
       - 留空字串 = 尚未接入：純淨度圓環維持「待接入 Scamalytics」，
         並提供按鈕讓訪客到 Scamalytics 網頁查看即時報告。
     ========================================================= */
  const SCAMALYTICS_PROXY_URL = '';

  /* ---------- 年份 ---------- */
  var yearEl = $('y');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------- 香港時間 ---------- */
  var clockEl = $('hkt');
  if (clockEl) {
    var timeFmt = new Intl.DateTimeFormat('zh-HK', {
      timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    });
    var dateFmt = new Intl.DateTimeFormat('zh-HK', {
      timeZone: 'Asia/Hong_Kong', year: 'numeric', month: 'long', day: 'numeric'
    });
    var weekFmt = new Intl.DateTimeFormat('zh-HK', {
      timeZone: 'Asia/Hong_Kong', weekday: 'long'
    });
    var tickClock = function () {
      var now = new Date();
      clockEl.textContent = timeFmt.format(now);
      if ($('hkt-date')) $('hkt-date').textContent = dateFmt.format(now);
      if ($('hkt-week')) $('hkt-week').textContent = weekFmt.format(now);
    };
    tickClock();
    setInterval(tickClock, 1000);
  }

  /* ---------- 分類篩選標籤（子頁面） ---------- */
  var chips = document.querySelectorAll('.chip[data-filter]');
  if (chips.length) {
    var emptySub = $('empty-sub');
    var applyChip = function (chip) {
      var key = chip.getAttribute('data-filter');
      var label = chip.textContent.replace(/\s+/g, ' ').trim();
      for (var i = 0; i < chips.length; i++) {
        var on = chips[i] === chip;
        chips[i].classList.toggle('is-active', on);
        chips[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      if (emptySub) {
        var allText = emptySub.getAttribute('data-all') || '';
        var noneText = emptySub.getAttribute('data-none') || '';
        emptySub.textContent = key === 'all' ? allText : noneText.replace('{label}', label);
      }
    };
    for (var c = 0; c < chips.length; c++) {
      chips[c].addEventListener('click', function () { applyChip(this); });
    }
  }

  /* ---------- 訪客 IP 與純淨度（ipapi.is + 可選 Scamalytics 代理） ---------- */
  var ipEl = $('ip');
  if (!ipEl) return;

  var FLAG_KEYS = ['is_datacenter', 'is_vpn', 'is_proxy', 'is_tor', 'is_abuser', 'is_crawler', 'is_mobile'];
  var SIGNALS = [
    { key: 'is_tor', label: 'Tor', tone: 'bad' },
    { key: 'is_proxy', label: '代理', tone: 'bad' },
    { key: 'is_vpn', label: 'VPN', tone: 'warn' },
    { key: 'is_datacenter', label: '機房 IP', tone: 'warn' },
    { key: 'is_abuser', label: '有濫用紀錄', tone: 'bad' },
    { key: 'is_crawler', label: '爬蟲', tone: 'warn' },
    { key: 'is_mobile', label: '行動網絡', tone: 'acc' }
  ];

  var RING_R = 48;
  var RING_C = 2 * Math.PI * RING_R;
  var PENDING_MSG = '免費版 ipapi.is 已不提供風險旗標；可點下方直接開啟 Scamalytics 查詢此 IP 的即時風險分數。';

  var ring = $('ring-progress');
  if (ring) {
    ring.setAttribute('stroke-dasharray', RING_C.toFixed(2));
    ring.style.strokeDashoffset = RING_C.toFixed(2);
  }

  var updatedFmt = new Intl.DateTimeFormat('zh-HK', {
    timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });

  var currentIp = '';
  var lastData = null;
  var loading = false;
  var hasScore = false;
  var scoreRaf = 0;
  var copyTimer = 0;

  function pill(text, tone) {
    return '<span class="pill pill-' + tone + '">' + text + '</span>';
  }

  function setMsg(text, isError) {
    var el = $('dash-msg');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('is-error', !!isError);
  }

  function setScamLinks(ip) {
    var href = ip ? 'https://scamalytics.com/ip/' + encodeURIComponent(ip) : 'https://scamalytics.com/ip';
    var ids = ['scam-link', 'note-scam-link'];
    for (var i = 0; i < ids.length; i++) {
      var a = $(ids[i]);
      if (a) a.setAttribute('href', href);
    }
  }

  function setUpdated() {
    var u = $('updated');
    if (u) u.textContent = '更新於 ' + updatedFmt.format(new Date()) + ' · HKT';
  }

  /* 同時支援 ipapi.is 免費版扁平格式與完整嵌套格式 */
  function parseInfo(d) {
    var loc = (d && d.location) || {};
    var ip = typeof d.ip === 'string' ? d.ip : '';
    var city = loc.city || d.city || '';
    var region = loc.region || d.region || '';
    var country = loc.country || (typeof d.country === 'string' ? d.country : '');
    var cc = loc.country_code || d.country_code || '';
    var tz = loc.timezone || d.timezone || '';
    var hostname = d.hostname || '';

    var companyName = '';
    if (d.company && typeof d.company === 'object') companyName = d.company.name || '';
    else if (typeof d.company === 'string') companyName = d.company;

    var asnName = '';
    var asnNum = '';
    var asn = d.asn;
    if (asn && typeof asn === 'object') {
      asnName = asn.org || asn.descr || asn.name || '';
      if (asn.asn !== undefined && asn.asn !== null) asnNum = String(asn.asn);
    } else if (typeof asn === 'string') {
      var m = asn.match(/^(AS\d+)\s*(.*)$/i);
      if (m) { asnNum = m[1]; asnName = m[2] || ''; }
      else asnName = asn;
    }
    if (asnNum && !/^AS/i.test(asnNum)) asnNum = 'AS' + asnNum;
    asnNum = asnNum.toUpperCase();

    var net = asnName || companyName || '';
    var netSub = '';
    // 有些 ISP 的 company 欄位只是代號（例如 "NET 94 118 202 0 23"），太短或像編號就略過
    var companyReal = companyName.replace(/[^A-Za-z\u4e00-\u9fff]/g, '').length >= 4;
    if (asnNum && companyName && companyReal && companyName !== asnName) netSub = asnNum + ' · ' + companyName;
    else if (asnNum) netSub = asnNum;
    else if (companyName && companyReal && companyName !== asnName) netSub = companyName;

    var placeParts = [];
    [city, region, country].forEach(function (t) {
      if (t && placeParts.indexOf(t) === -1) placeParts.push(t);
    });
    var place = placeParts.join(' · ');

    return {
      ip: ip, city: city, region: region, country: country, cc: cc, tz: tz, hostname: hostname,
      companyName: companyName, asnName: asnName, asnNum: asnNum,
      net: net, netSub: netSub, place: place,
      bogon: d.is_bogon === true
    };
  }

  function renderInfo(info) {
    currentIp = info.ip;
    ipEl.textContent = info.ip || '未知';
    ipEl.classList.remove('is-error');
    if ($('ip-family')) $('ip-family').textContent = info.ip ? (info.ip.indexOf(':') > -1 ? 'IPv6' : 'IPv4') : '—';
    if ($('copy-ip')) $('copy-ip').disabled = !info.ip;

    var hostLine = $('host-line');
    if (hostLine) {
      var hostVal = $('host');
      if (info.hostname && hostVal) { hostVal.textContent = info.hostname; hostLine.hidden = false; }
      else { hostLine.hidden = true; }
    }

    if ($('place')) $('place').textContent = info.place || '—';
    var code = $('place-code');
    if (code) { code.textContent = info.cc || ''; code.hidden = !info.cc; }
    var tzLine = $('place-tz');
    if (tzLine) {
      var tzVal = $('place-tz-val');
      if (info.tz && tzVal) { tzVal.textContent = info.tz; tzLine.hidden = false; }
      else { tzLine.hidden = true; }
    }

    if ($('net')) $('net').textContent = info.net || '—';
    var asnEl = $('net-asn');
    if (asnEl) { asnEl.textContent = info.netSub || ''; asnEl.hidden = !info.netSub; }

    setScamLinks(info.ip);
  }

  /* 原版純淨度公式（僅在 ipapi.is 回傳布林風險旗標時可用） */
  function scoreFromFlags(d) {
    var hasFlags = FLAG_KEYS.some(function (k) { return typeof d[k] === 'boolean'; });
    if (!hasFlags) return null;

    var score = 100;
    var tags = [];
    if (d.is_tor) { score -= 60; tags.push(pill('Tor', 'bad')); }
    if (d.is_proxy) { score -= 40; tags.push(pill('代理', 'bad')); }
    if (d.is_vpn) { score -= 30; tags.push(pill('VPN', 'warn')); }
    if (d.is_datacenter) { score -= 25; tags.push(pill('機房 IP', 'warn')); }
    if (d.is_abuser) { score -= 25; tags.push(pill('有濫用紀錄', 'bad')); }
    if (d.is_crawler) { score -= 10; tags.push(pill('爬蟲', 'warn')); }
    var abuse = d.company && typeof d.company === 'object' ? parseFloat(d.company.abuser_score) : NaN;
    if (!isNaN(abuse)) score -= Math.min(20, Math.round(abuse * 100));
    if (d.is_mobile) tags.push(pill('行動網絡', 'acc'));
    score = Math.max(0, Math.min(100, score));
    if (!tags.length || (tags.length === 1 && d.is_mobile)) tags.unshift(pill('住宅 / 原生', 'ok'));

    var tone = score >= 80 ? 'ok' : score >= 50 ? 'warn' : 'bad';
    var label = tone === 'ok' ? '純淨' : tone === 'warn' ? '一般' : '高風險';

    var sigHtml = SIGNALS.map(function (s) {
      var on = d[s.key] === true;
      return '<span class="sig' + (on ? ' is-on tone-' + s.tone : '') + '" title="' +
        (on ? '偵測到此訊號' : '未偵測到此訊號') + '"><i></i>' + s.label + '</span>';
    }).join('');

    return { score: score, tone: tone, label: label, tags: tags, signals: sigHtml };
  }

  function animateScore(num, to) {
    if (!num) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !window.requestAnimationFrame) { num.textContent = String(to); return; }
    if (scoreRaf) cancelAnimationFrame(scoreRaf);
    var start = null;
    var dur = 900;
    var step = function (ts) {
      if (start === null) start = ts;
      var p = Math.min(1, (ts - start) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      num.textContent = String(Math.round(to * e));
      if (p < 1) { scoreRaf = requestAnimationFrame(step); }
      else { num.textContent = String(to); scoreRaf = 0; }
    };
    scoreRaf = requestAnimationFrame(step);
  }

  function setGauge(score, tone, label) {
    var gauge = $('gauge');
    if (gauge) {
      gauge.classList.remove('is-loading');
      gauge.setAttribute('data-tone', tone);
    }
    var verdict = $('verdict');
    if (verdict) verdict.textContent = label;
    var num = $('score-num');
    var unit = $('score-unit');
    if (typeof score === 'number') {
      hasScore = true;
      if (unit) unit.hidden = false;
      if (ring) ring.style.strokeDashoffset = (RING_C * (1 - score / 100)).toFixed(2);
      animateScore(num, score);
    } else {
      hasScore = false;
      if (num) num.textContent = '—';
      if (unit) unit.hidden = true;
      if (ring) ring.style.strokeDashoffset = RING_C.toFixed(2);
    }
  }

  function fetchJson(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 10000);
    return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }

  function fetchScamalytics(ip) {
    if (!SCAMALYTICS_PROXY_URL || !ip) return Promise.resolve(null);
    var sep = SCAMALYTICS_PROXY_URL.indexOf('?') > -1 ? '&' : '?';
    return fetchJson(SCAMALYTICS_PROXY_URL + sep + 'ip=' + encodeURIComponent(ip), 10000)
      .then(function (j) { return j; }, function () { return null; });
  }

  function parseScamalytics(j) {
    if (!j || typeof j !== 'object') return null;
    var raw = j.fraud_score !== undefined ? j.fraud_score
      : (j.score !== undefined ? j.score : j.risk_score);
    var riskScore = parseFloat(raw);
    if (isNaN(riskScore)) return null;
    riskScore = Math.max(0, Math.min(100, riskScore));

    var purity = Math.round(100 - riskScore);
    var riskRaw = String(j.risk || j.status || j.level || '').toLowerCase();
    var level;
    if (riskRaw === 'low' || riskRaw === '低' || riskRaw === '低風險') level = 'low';
    else if (riskRaw === 'medium' || riskRaw === 'med' || riskRaw === '中' || riskRaw === '中風險') level = 'medium';
    else if (riskRaw === 'high' || riskRaw === '高' || riskRaw === '高風險') level = 'high';
    else level = riskScore < 20 ? 'low' : riskScore < 60 ? 'medium' : 'high';

    var label = level === 'low' ? '低風險' : level === 'medium' ? '中風險' : '高風險';
    var tone = level === 'low' ? 'ok' : level === 'medium' ? 'warn' : 'bad';
    return { purity: purity, riskScore: Math.round(riskScore), level: level, label: label, tone: tone };
  }

  function renderRisk(info, flags, scam) {
    var statusEl = $('status');
    var signalsEl = $('signals');
    var sourceEl = $('status-source');
    var meta = $('risk-meta');
    var noteLink = $('note-scam-link');
    var tags = [];
    var pending = false;

    if (flags) tags = flags.tags.slice();

    if (scam) {
      tags.unshift(pill('Scamalytics · ' + scam.label, scam.tone));
      if (signalsEl) {
        signalsEl.innerHTML = flags ? flags.signals : '';
        signalsEl.hidden = !flags;
      }
      if (sourceEl) sourceEl.textContent = flags ? 'ipapi.is + Scamalytics' : 'Scamalytics';
      setGauge(scam.purity, scam.tone, scam.label);
      if (meta) { meta.textContent = 'Scamalytics 風險分數 ' + scam.riskScore + ' / 100'; meta.hidden = false; }
      setMsg('', false);
    } else if (flags) {
      if (signalsEl) { signalsEl.innerHTML = flags.signals; signalsEl.hidden = false; }
      if (sourceEl) sourceEl.textContent = 'ipapi.is';
      setGauge(flags.score, flags.tone, flags.label);
      if (meta) meta.hidden = true;
      setMsg('', false);
    } else {
      pending = true;
      if (info.bogon) tags.push(pill('Bogon · 非公開位址', 'bad'));
      tags.push(pill('待接入 Scamalytics', 'acc'));
      if (signalsEl) { signalsEl.innerHTML = ''; signalsEl.hidden = true; }
      if (sourceEl) sourceEl.textContent = '等待接入';
      setGauge(null, 'accent', '待接入 Scamalytics');
      if (meta) meta.hidden = true;
      setMsg(PENDING_MSG, false);
    }

    if (statusEl) statusEl.innerHTML = tags.length ? tags.join('') : pill('未知', 'mut');
    if (noteLink) noteLink.hidden = !pending;
  }

  function renderErrorState() {
    currentIp = '';
    ipEl.textContent = '查詢失敗';
    ipEl.classList.add('is-error');
    if ($('ip-family')) $('ip-family').textContent = '—';
    if ($('copy-ip')) $('copy-ip').disabled = true;
    if ($('host-line')) $('host-line').hidden = true;
    if ($('place')) $('place').textContent = '—';
    if ($('place-code')) $('place-code').hidden = true;
    if ($('place-tz')) $('place-tz').hidden = true;
    if ($('net')) $('net').textContent = '—';
    if ($('net-asn')) $('net-asn').hidden = true;
    if ($('status-source')) $('status-source').textContent = '—';
    if ($('status')) $('status').innerHTML = pill('無法連線檢測服務', 'mut');
    if ($('signals')) { $('signals').innerHTML = ''; $('signals').hidden = true; }
    setGauge(null, 'mut', '無法判斷');
    if ($('risk-meta')) $('risk-meta').hidden = true;
    setMsg('無法連線檢測服務，請稍後再試，或直接在 Scamalytics 查詢。', true);
    if ($('note-scam-link')) $('note-scam-link').hidden = false;
    setScamLinks('');
  }

  function setLoadingUI(on) {
    loading = on;
    var gauge = $('gauge');
    if (gauge) gauge.classList.toggle('is-loading', on && !hasScore);
    var btn = $('refresh');
    if (btn) { btn.classList.toggle('is-loading', on); btn.disabled = on; }
  }

  function check() {
    if (loading) return;
    setLoadingUI(true);
    if (!lastData) setMsg('', false);

    fetchJson('https://api.ipapi.is/', 10000)
      .then(function (d) {
        lastData = d;
        var info = parseInfo(d);
        renderInfo(info);
        var flags = scoreFromFlags(d);
        return fetchScamalytics(info.ip).then(function (sj) {
          renderRisk(info, flags, parseScamalytics(sj));
        });
      })
      .then(function () { setUpdated(); })
      .catch(function () {
        if (lastData) {
          setMsg('重新檢測失敗，畫面顯示的是上一次的結果。', true);
        } else {
          renderErrorState();
        }
      })
      .then(function () { setLoadingUI(false); });
  }

  /* ---------- 複製 IP ---------- */
  var copyBtn = $('copy-ip');
  var copyLabel = $('copy-label');

  function setCopyState(text, copied) {
    if (!copyBtn) return;
    if (copyLabel) copyLabel.textContent = text;
    copyBtn.classList.toggle('is-copied', !!copied);
  }

  function copyIp() {
    if (!currentIp) return;
    var done = function () {
      setCopyState('已複製', true);
      clearTimeout(copyTimer);
      copyTimer = setTimeout(function () { setCopyState('複製', false); }, 1800);
    };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = currentIp;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) done(); else setCopyState('複製失敗', false);
      } catch (e) {
        setCopyState('複製失敗', false);
      }
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(currentIp).then(done, fallback);
    } else {
      fallback();
    }
  }

  if (copyBtn) copyBtn.addEventListener('click', copyIp);
  var refreshBtn = $('refresh');
  if (refreshBtn) refreshBtn.addEventListener('click', check);

  check();
})();
