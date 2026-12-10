// TOKEN RADAR dashboard — offline, no framework, data from ../data.js.
(function () {
  'use strict';
  var D = window.RADAR_DATA;
  var rows = D.rows;
  var maxRank = rows.length;

  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + n;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    var cls = v >= 0 ? 'pos' : 'neg';
    return '<span class="' + cls + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }

  // Masthead stats and formula.
  document.getElementById('stats').innerHTML =
    '<div><dt>Candidates</dt><dd>' + D.meta.board_rows + '</dd></div>' +
    '<div><dt>Watchlist</dt><dd>' + D.meta.watchlist + '/40</dd></div>' +
    '<div><dt>Snapshot</dt><dd>' + esc(D.meta.snapshot_as_of) + '</dd></div>';
  document.getElementById('formula').textContent =
    'expected value = TVL × category multiple × growth × maturity × P(launch)' +
    '   ·   multiples measured on the snapshot’s tokened peers, shrunk to the global median ' +
    D.meta.global_median_multiple.toFixed(3);

  // Category filter options.
  var cats = [];
  rows.forEach(function (r) {
    var c = r.category || 'Other';
    if (cats.indexOf(c) < 0) cats.push(c);
  });
  cats.sort();
  var catSel = document.getElementById('category');
  catSel.innerHTML = '<option value="">All categories</option>' +
    cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  var searchEl = document.getElementById('search');
  var wlEl = document.getElementById('watchlist-only');
  var sortEl = document.getElementById('sort');
  var bodyEl = document.getElementById('board-body');
  var countEl = document.getElementById('count');
  var detailEl = document.getElementById('detail');
  var selected = null;

  function intervalBar(r) {
    // Square-root scale: a linear 1..134 axis crushes top-rank intervals.
    var scale = function (x) { return Math.sqrt(x / maxRank) * 100; };
    var lo = scale(r.rank_lo - 1);
    var hi = scale(r.rank_hi);
    var at = scale(r.rank - 0.5);
    return '<span class="interval-bar" title="90% rank interval [' + r.rank_lo +
      '–' + r.rank_hi + '] (bootstrap, seed 42)"><i style="left:' + lo.toFixed(1) +
      '%;width:' + Math.max(1.5, hi - lo).toFixed(1) + '%"></i>' +
      '<b style="left:' + at.toFixed(1) + '%"></b></span>';
  }

  function chainText(r) {
    if (r.chains.length <= 3) return r.chains.join(', ');
    return r.chains.slice(0, 3).join(', ') + ' +' + (r.chains.length - 3) + ' more';
  }

  function rowHtml(r) {
    return '<tr data-slug="' + esc(r.slug) + '"' +
      (selected === r.slug ? ' class="selected"' : '') + '>' +
      '<td class="num"><span class="rank">' + r.rank + '</span>' +
      '<span class="interval">[' + r.rank_lo + '–' + r.rank_hi + ']</span>' +
      intervalBar(r) + '</td>' +
      '<td><span class="proto-name">' + esc(r.name) + '</span> ' +
      (r.watchlist ? '<span class="wl-badge">WL</span> ' : '') +
      (r.caveat ? '<span class="caveat-mark" title="Caveat — click for detail">⚠</span>' : '') +
      '<br><span class="proto-meta">' + esc(r.slug) + ' · ' + esc(r.category || 'Other') +
      ' · ' + esc(chainText(r)) + '</span></td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num">' + pct(r.change_7d) + '</td>' +
      '<td class="num">' + r.multiple.toFixed(3) + '</td>' +
      '<td class="num"><span class="pbar"><i style="width:' +
      Math.round(r.p_launch * 100) + '%"></i></span>' + r.p_launch.toFixed(4) + '</td>' +
      '<td class="num">' + money(r.implied_value_usd) + '</td>' +
      '<td class="num expected">' + money(r.expected_value_usd) + '</td></tr>';
  }

  function visibleRows() {
    var q = searchEl.value.trim().toLowerCase();
    var cat = catSel.value;
    var out = rows.filter(function (r) {
      if (wlEl.checked && !r.watchlist) return false;
      if (cat && (r.category || 'Other') !== cat) return false;
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = sortEl.value;
    out.sort(function (a, b) {
      if (key === 'implied') return b.implied_value_usd - a.implied_value_usd;
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'p') return b.p_launch - a.p_launch;
      if (key === 'growth') return (b.change_7d || -999) - (a.change_7d || -999);
      return a.rank - b.rank;
    });
    return out;
  }

  function renderBoard() {
    var chip = document.getElementById('filter-chip');
    var active = [];
    if (wlEl.checked) active.push('Watchlist only');
    if (catSel.value) active.push('Category: ' + catSel.value);
    if (searchEl.value.trim()) active.push('Search: ' + searchEl.value.trim());
    chip.hidden = active.length === 0;
    chip.textContent = active.length ? 'Active filters: ' + active.join(' · ') : '';
    var vis = visibleRows();
    bodyEl.innerHTML = vis.map(rowHtml).join('');
    countEl.textContent = vis.length + ' of ' + rows.length + ' protocols';
    Array.prototype.forEach.call(bodyEl.querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () { select(tr.getAttribute('data-slug')); });
    });
  }

  function select(slug) {
    selected = slug;
    var r = rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    var age = r.age_days === null ? 'unknown (treated as 365d)' : r.age_days + ' days';
    var farm = r.farm_plan.map(function (s) {
      return '<li>' + esc(s.text) +
        '<span class="cost-time">cost: ' + esc(s.cost) + ' · time: ' + esc(s.time) + '</span></li>';
    }).join('');
    detailEl.innerHTML =
      '<h2>#' + r.rank + ' ' + esc(r.name) + '</h2>' +
      '<div class="slug">' + esc(r.slug) + ' · ' + esc(r.category || 'Other') +
      ' · ' + esc(r.chains.join(', ')) + (r.watchlist ? ' · watchlist' : ' · below floor') + '</div>' +
      (r.caveat ? '<p class="caveat">⚠ ' + esc(r.caveat) + '</p>' : '') +
      '<table class="factors">' +
      '<tr><td>Rank (90% interval)</td><td>' + r.rank + ' [' + r.rank_lo + '–' + r.rank_hi + ']</td></tr>' +
      '<tr><td>TVL</td><td>' + money(r.tvl_usd) + '</td></tr>' +
      '<tr><td>7-day TVL change</td><td>' + (r.change_7d === null ? 'not recorded' : r.change_7d.toFixed(1) + '%') + '</td></tr>' +
      '<tr><td>Listed / age</td><td>' + esc(r.listed_at || 'not recorded') + ' / ' + age + '</td></tr>' +
      '<tr><td>Category multiple</td><td>' + r.multiple.toFixed(3) + '</td></tr>' +
      '<tr><td>Growth factor</td><td>' + r.growth_factor.toFixed(3) + '</td></tr>' +
      '<tr><td>Maturity factor</td><td>' + r.maturity_factor.toFixed(3) + '</td></tr>' +
      '<tr><td>P(launch)</td><td>' + r.p_launch.toFixed(3) + '</td></tr>' +
      '<tr><td>Implied if launched</td><td>' + money(r.implied_value_usd) + '</td></tr>' +
      '<tr><td>Expected value (rank key)</td><td>' + money(r.expected_value_usd) + '</td></tr>' +
      '</table>' +
      '<p class="recompute">Check: $' + r.tvl_usd.toLocaleString('en-US') + ' × ' +
      r.multiple.toFixed(4) + ' × ' + r.growth_factor.toFixed(4) + ' × ' +
      r.maturity_factor.toFixed(4) + ' = ' + money(r.implied_value_usd) +
      ' implied; × P(launch) ' + r.p_launch.toFixed(4) + ' = ' +
      money(r.expected_value_usd) + ' expected.</p>' +
      '<h3>Farm plan</h3><ol class="farm">' + farm + '</ol>' +
      '<p class="cost-time">Total cost of the test plan: small test capital plus the ' +
      'per-step fees above; the risk step states the worst case.</p>';
    renderBoard();
  }

  // Calibration table (board categories first, by peer count).
  var boardCats = {};
  rows.forEach(function (r) { boardCats[r.category || 'Other'] = true; });
  var cal = D.calibration.filter(function (c) { return boardCats[c.category]; });
  cal.sort(function (a, b) { return b.peers - a.peers; });
  var fitted = cal.filter(function (c) { return !c.merged; });
  var mergedCats = cal.filter(function (c) { return c.merged; });
  document.getElementById('calibration-body').innerHTML = fitted.map(function (c) {
    return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.peers +
      '</td><td class="num">' + c.median.toFixed(3) +
      '</td><td class="num">' + c.multiple.toFixed(3) +
      '</td><td class="num">' + c.q1.toFixed(3) + '–' + c.q3.toFixed(3) +
      '</td><td></td></tr>';
  }).join('') +
    '<tr><td colspan="6" class="proto-meta">' + mergedCats.length +
    ' further board categories have fewer than 3 tokened peers and merge into the ' +
    'global peer set (multiple ' + D.meta.global_median_multiple.toFixed(3) + '): ' +
    esc(mergedCats.map(function (c) { return c.category; }).join(', ')) + '.</td></tr>';

  // Disclosure, with the baseline failure stated verbatim.
  var b = D.baseline;
  var worst = b.worst.map(function (w) {
    return esc(w.slug) + ' (actual ' + money(w.actual) + ', predicted ' +
      money(w.predicted) + ')';
  }).join('; ');
  document.getElementById('disclosure-body').innerHTML =
    '<p><strong>This model does not beat the house starter.</strong> On the snapshot’s ' +
    b.n + ' tokened protocols, predicting market cap leave-one-out, our median absolute ' +
    'log error is ' + b.model_median_abs_log_error.toFixed(3) + ' against the starter’s ' +
    'flat 0.25 × TVL at ' + b.flat_median_abs_log_error.toFixed(3) + '; we land closer on ' +
    (b.model_closer_share * 100).toFixed(1) + '% of protocols. A six-configuration tuning ' +
    'grid (shrinkage 3/10/30 × growth divisor 200/100) was run before freezing: no ' +
    'configuration beat the starter either. We chose interpretability plus stated ' +
    'uncertainty over a thinner, less honest win.</p>' +
    '<p><strong>Measured accuracy, stated plainly:</strong> on the same leave-one-out ' +
    'check, predicted vs actual market cap rank correlation (Spearman) is ' +
    b.spearman.toFixed(2) + ' and ' + (b.within_5x_share * 100).toFixed(0) +
    '% of predictions land within 5× of actual (n=' + b.n + '). That is an ' +
    'in-snapshot validation, not a historical backtest: the sealed snapshot has no ' +
    'past TVL to backtest against, and we do not claim one. Spearman ρ is a rank ' +
    'correlation, not a classification AUC; the two measure different things and ' +
    'neither substitutes for the other.</p>' +
    '<ul>' +
    '<li><strong>Multiples are descriptive, not causal.</strong> They say what the market ' +
    'currently pays per dollar of TVL in a category, not what a future token must be worth.</li>' +
    '<li><strong>Two of the top three are vault/curator protocols</strong> (veda, ' +
    'steakhouse-financial) and the remaining one is stablecoin-adjacent (usdd). ' +
    'Veda ranks aggregate vault TVL; underlying protocol exposure is shared with ' +
    'the protocols its vaults deposit into. Their rows carry ' +
    'caveats; rank is P(launch)-weighted expected value, so steakhouse-financial’s ' +
    '$564.9M implied-if-launched does not buy it rank 1 at P(launch) 0.106.</li>' +
    '<li><strong>Worst misses on tokened protocols:</strong> ' + worst + '. ' +
    'Market-cap per dollar of TVL is dispersed by orders of magnitude; no multiple fixes that.</li>' +
    '<li><strong>The snapshot is stale by construction:</strong> sealed ' +
    esc(D.meta.snapshot_as_of) + '. TVL and growth have moved since; this board is a claim ' +
    'about that snapshot, not about today.</li>' +
    '<li><strong>99 pre-token protocols were excluded</strong> because DefiLlama records a ' +
    'parent protocol for them; a child of a tokened parent is not pre-token. 63 of those ' +
    'slugs are baked into the source as a denylist (checked 2026-12-10).</li>' +
    '<li><strong>P(launch) is a descriptive proxy</strong> (category base rate × age factor), ' +
    'not a measured launch probability. Rank intervals price multiple uncertainty only, ' +
    'so they understate total uncertainty.</li>' +
    '<li><strong>Clamps do not drive this board:</strong> 0 of 134 rows sit on a multiple ' +
    'clamp boundary or the value cap; 4 rows (3%) hit the growth clamp.</li>' +
    '</ul>';

  document.getElementById('footer-note').textContent =
    'Snapshot: ' + D.meta.snapshot_source + ' · ' + D.meta.protocols +
    ' protocols, ' + D.meta.watchlist + ' on the house watchlist, ' +
    D.meta.board_rows + ' candidates ranked. “Records no token” means the snapshot ' +
    'records no CoinGecko id and no symbol — not proof that no token exists. ' +
    'Implied value is this entry’s claim, never make.fun’s, and does not predict ' +
    'whether or when a token will issue.';

  [searchEl, catSel, wlEl, sortEl].forEach(function (el) {
    el.addEventListener('input', renderBoard);
    el.addEventListener('change', renderBoard);
  });

  renderBoard();
  select(rows[0].slug);

  // Deep links for screenshots and sharing: #detail=<slug>, #view=disclosure.
  var hash = window.location.hash || '';
  var m = hash.match(/detail=([a-z0-9._-]+)/i);
  if (m) select(m[1]);
  if (hash.indexOf('view=disclosure') >= 0) {
    // Calibration + disclosure as their own view (screenshot story 3).
    document.querySelector('.layout').style.display = 'none';
    document.querySelector('.controls').style.display = 'none';
    window.scrollTo(0, 0);
  }
  if (hash.indexOf('view=board') >= 0) {
    window.scrollTo(0, 0);
  }
  if (hash.indexOf('view=filtered') >= 0) {
    wlEl.checked = true;
    catSel.value = 'Risk Curators';
    renderBoard();
    select('steakhouse-financial');
    window.scrollTo(0, 0);
  }
})();
