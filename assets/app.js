(function () {
  var $ = function (id) { return document.getElementById(id); };
  $('y').textContent = new Date().getFullYear();

  // 香港時間
  var fmt = new Intl.DateTimeFormat('zh-HK', {
    timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  function tick() { $('hkt').textContent = fmt.format(new Date()); }
  tick(); setInterval(tick, 1000);

  function pill(text, color) {
    return '<span class="pill" style="color:' + color + ';border-color:' + color + '">' + text + '</span>';
  }

  // IP 與純淨度（ipapi.is）
  fetch('https://api.ipapi.is/', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      $('ip').textContent = d.ip || '未知';
      var loc = d.location || {};
      var place = [loc.country || d.country, loc.city || d.city].filter(Boolean).join(' · ');
      var net = (d.asn && (d.asn.org || d.asn.descr)) || (d.company && d.company.name) || d.company || '';
      $('loc').textContent = [place, net].filter(Boolean).join(' / ') || '—';

      var hasFlags = typeof d.is_datacenter === 'boolean';
      if (!hasFlags) {
        $('status').innerHTML = pill('無法判斷', 'var(--mut)');
        $('score').textContent = '—';
        $('note').textContent = '檢測服務暫時未回傳風險資料，請稍後重新整理。';
        return;
      }
      var score = 100, tags = [];
      if (d.is_tor) { score -= 60; tags.push(pill('Tor', 'var(--bad)')); }
      if (d.is_proxy) { score -= 40; tags.push(pill('代理', 'var(--bad)')); }
      if (d.is_vpn) { score -= 30; tags.push(pill('VPN', 'var(--warn)')); }
      if (d.is_datacenter) { score -= 25; tags.push(pill('機房 IP', 'var(--warn)')); }
      if (d.is_abuser) { score -= 25; tags.push(pill('有濫用紀錄', 'var(--bad)')); }
      if (d.is_crawler) { score -= 10; tags.push(pill('爬蟲', 'var(--warn)')); }
      var abuse = d.company && parseFloat(d.company.abuser_score);
      if (!isNaN(abuse)) score -= Math.min(20, Math.round(abuse * 100));
      if (d.is_mobile) tags.push(pill('行動網絡', 'var(--acc)'));
      score = Math.max(0, Math.min(100, score));
      if (!tags.length || (tags.length === 1 && d.is_mobile)) tags.unshift(pill('住宅 / 原生', 'var(--ok)'));
      $('status').innerHTML = tags.join('');
      $('score').textContent = score + '%';
      var bar = $('bar');
      bar.style.width = score + '%';
      bar.style.background = score >= 80 ? 'var(--ok)' : score >= 50 ? 'var(--warn)' : 'var(--bad)';
    })
    .catch(function () {
      $('ip').textContent = '查詢失敗';
      $('status').innerHTML = pill('無法連線檢測服務', 'var(--mut)');
    });
})();
