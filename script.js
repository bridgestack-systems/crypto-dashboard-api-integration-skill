/**
 * CryptoView Dashboard — script.js
 * Integrates with the CoinGecko public API (v3, no API key required).
 *
 * API endpoints used:
 *   GET /coins/markets        — top-10 list with prices, changes, market caps
 *   GET /coins/{id}/market_chart — OHLCV time-series for chart
 *   GET /search               — coin search
 *   GET /global               — global market statistics
 *   GET /coins/{id}           — detailed coin metadata (ATH, supply, etc.)
 */

'use strict';

/* ─────────────────────────────────────────────────────────
   CONSTANTS
───────────────────────────────────────────────────────── */
const API       = 'https://api.coingecko.com/api/v3';
const REFRESH   = 30_000;          // 30 s auto-refresh
const DEBOUNCE  = 480;             // search debounce delay
const TTL_MKT   = 30_000;         // markets cache TTL
const TTL_CHART = 90_000;         // chart cache TTL
const TTL_SRCH  = 120_000;        // search cache TTL
const TTL_DTLS  = 120_000;        // coin details TTL

const CIRCUMFERENCE = 2 * Math.PI * 13;   // SVG ring (r=13)

/* ─────────────────────────────────────────────────────────
   STATE
───────────────────────────────────────────────────────── */
const state = {
  currency:     'usd',
  currentCoin:  null,    // { id, name, symbol, image, price, change24h }
  currentDays:  7,
  chart:        null,
  refreshTimer: null,
  ringTimer:    null,
  cache:        new Map(),
  prevPrices:   new Map(),  // for flash animation
  isBooting:    true,
};

/* ─────────────────────────────────────────────────────────
   CACHE
───────────────────────────────────────────────────────── */
function cacheSet(key, data, ttl) {
  state.cache.set(key, { data, exp: Date.now() + ttl });
}

function cacheGet(key) {
  const entry = state.cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.exp) { state.cache.delete(key); return null; }
  return entry.data;
}

function cacheDelete(key) { state.cache.delete(key); }

/* ─────────────────────────────────────────────────────────
   API FETCH (with cache + error handling)
───────────────────────────────────────────────────────── */
async function apiFetch(url, cacheKey, ttl) {
  const cached = cacheGet(cacheKey);
  if (cached !== null) return cached;

  const res = await fetch(url);

  if (res.status === 429) {
    throw new Error('Rate limit reached — please wait a moment and retry.');
  }
  if (!res.ok) {
    throw new Error(`API error ${res.status}: ${res.statusText}`);
  }

  const json = await res.json();
  cacheSet(cacheKey, json, ttl);
  return json;
}

/* ─────────────────────────────────────────────────────────
   API WRAPPERS
───────────────────────────────────────────────────────── */
function fetchMarkets(currency = 'usd') {
  const url = `${API}/coins/markets?vs_currency=${currency}`
    + `&order=market_cap_desc&per_page=10&page=1`
    + `&sparkline=false&price_change_percentage=24h`;
  return apiFetch(url, `markets|${currency}`, TTL_MKT);
}

function fetchGlobal() {
  return apiFetch(`${API}/global`, 'global', TTL_MKT);
}

function fetchChart(coinId, days, currency = 'usd') {
  const url = `${API}/coins/${coinId}/market_chart`
    + `?vs_currency=${currency}&days=${days}`;
  return apiFetch(url, `chart|${coinId}|${days}|${currency}`, TTL_CHART);
}

function fetchSearch(query) {
  const q = query.trim().toLowerCase();
  return apiFetch(
    `${API}/search?query=${encodeURIComponent(q)}`,
    `search|${q}`,
    TTL_SRCH
  );
}

function fetchDetails(coinId) {
  const url = `${API}/coins/${coinId}`
    + `?localization=false&tickers=false`
    + `&market_data=true&community_data=false&developer_data=false`;
  return apiFetch(url, `details|${coinId}`, TTL_DTLS);
}

/* ─────────────────────────────────────────────────────────
   FORMATTING HELPERS
───────────────────────────────────────────────────────── */
const SYM = { usd: '$', eur: '€', btc: '₿' };

function fmtPrice(val, currency = state.currency, compact = false) {
  if (val == null) return '—';
  const s = SYM[currency] ?? '$';
  if (currency === 'btc') {
    if (val < 0.000001) return `${s}${val.toFixed(10)}`;
    return `${s}${val.toFixed(8)}`;
  }
  if (compact) {
    if (val >= 1e12) return `${s}${(val / 1e12).toFixed(2)}T`;
    if (val >= 1e9)  return `${s}${(val / 1e9).toFixed(2)}B`;
    if (val >= 1e6)  return `${s}${(val / 1e6).toFixed(2)}M`;
    if (val >= 1e3)  return `${s}${(val / 1e3).toFixed(1)}K`;
    return `${s}${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (val >= 1)     return `${s}${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (val >= 0.001) return `${s}${val.toFixed(4)}`;
  if (val >= 0.0001)return `${s}${val.toFixed(6)}`;
  return `${s}${val.toFixed(8)}`;
}

function fmtPct(val) {
  if (val == null) return '—';
  const sign = val >= 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

function fmtCompact(val) {
  if (val == null) return '—';
  if (val >= 1e12) return `${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9)  return `${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6)  return `${(val / 1e6).toFixed(2)}M`;
  if (val >= 1e3)  return `${(val / 1e3).toFixed(1)}K`;
  return val.toLocaleString('en-US');
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
  });
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 5)   return 'just now';
  if (s < 60)  return `${s}s ago`;
  if (s < 3600)return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

/* ─────────────────────────────────────────────────────────
   TIMER RING (SVG countdown)
───────────────────────────────────────────────────────── */
let _ringStart = Date.now();

function startRing() {
  _ringStart = Date.now();
  clearInterval(state.ringTimer);
  state.ringTimer = setInterval(() => {
    const elapsed  = Date.now() - _ringStart;
    const progress = Math.min(elapsed / REFRESH, 1);
    const offset   = CIRCUMFERENCE * (1 - progress);
    const arc = document.getElementById('timerArc');
    if (arc) arc.style.strokeDashoffset = offset;
  }, 500);
}

/* ─────────────────────────────────────────────────────────
   GLOBAL MARKET STATS
───────────────────────────────────────────────────────── */
function renderGlobalStats(data) {
  const d = data?.data ?? {};
  setText('totalMarketCap', fmtPrice(d.total_market_cap?.usd ?? 0, 'usd', true));
  setText('btcDominance',   `${(d.market_cap_percentage?.btc ?? 0).toFixed(1)}%`);
  setText('totalVolume',    fmtPrice(d.total_volume?.usd ?? 0, 'usd', true));
  setText('activeCoins',    fmtCompact(d.active_cryptocurrencies ?? 0));
}

/* ─────────────────────────────────────────────────────────
   COINS TABLE
───────────────────────────────────────────────────────── */
function renderSkeletons() {
  const tbody = document.getElementById('coinsTableBody');
  tbody.innerHTML = Array.from({ length: 10 }, (_, i) => `
    <tr>
      <td class="td-rank">${i + 1}</td>
      <td>
        <div class="coin-cell">
          <span class="skel" style="width:30px;height:30px;border-radius:50%;flex-shrink:0"></span>
          <div>
            <div class="skel" style="width:90px;height:13px;margin-bottom:5px"></div>
            <div class="skel" style="width:42px;height:10px"></div>
          </div>
        </div>
      </td>
      <td style="text-align:right"><div class="skel" style="width:80px;height:13px;display:inline-block"></div></td>
      <td style="text-align:right"><div class="skel" style="width:55px;height:13px;display:inline-block"></div></td>
      <td class="hide-mobile" style="text-align:right"><div class="skel" style="width:90px;height:13px;display:inline-block"></div></td>
      <td class="hide-mobile" style="text-align:right"><div class="skel" style="width:80px;height:13px;display:inline-block"></div></td>
    </tr>
  `).join('');
}

function renderCoinsTable(coins) {
  const tbody = document.getElementById('coinsTableBody');
  tbody.innerHTML = coins.map(coin => {
    const change = coin.price_change_percentage_24h ?? 0;
    const changeClass = change >= 0 ? 'positive' : 'negative';
    const arrow = change >= 0 ? '▲' : '▼';
    const isActive = state.currentCoin?.id === coin.id ? 'row-active' : '';
    const iconEl = coin.image
      ? `<img class="coin-icon" src="${coin.image}" alt="${escHtml(coin.name)}" loading="lazy"
             onerror="this.replaceWith(makeFallbackIcon('${escHtml(coin.symbol)}'))">`
      : `<div class="coin-icon-placeholder">${coin.symbol.slice(0, 3).toUpperCase()}</div>`;

    return `
      <tr data-id="${coin.id}" class="${isActive}"
          tabindex="0" role="row" aria-label="${escHtml(coin.name)} row"
          onclick="handleRowClick('${coin.id}', this)"
          onkeydown="if(event.key==='Enter')handleRowClick('${coin.id}',this)">
        <td class="td-rank">${coin.market_cap_rank}</td>
        <td>
          <div class="coin-cell">
            ${iconEl}
            <div class="coin-name-wrap">
              <div class="coin-name">${escHtml(coin.name)}</div>
              <div class="coin-symbol">${coin.symbol.toUpperCase()}</div>
            </div>
          </div>
        </td>
        <td class="td-price" data-coin-price="${coin.id}">${fmtPrice(coin.current_price)}</td>
        <td class="td-change ${changeClass}">${arrow} ${Math.abs(change).toFixed(2)}%</td>
        <td class="td-mcap hide-mobile">${fmtPrice(coin.market_cap, state.currency, true)}</td>
        <td class="td-vol  hide-mobile">${fmtPrice(coin.total_volume, state.currency, true)}</td>
      </tr>
    `;
  }).join('');
}

/** Called on refresh — updates only price cells and flashes on change */
function updatePricesInTable(coins) {
  coins.forEach(coin => {
    const cell = document.querySelector(`[data-coin-price="${coin.id}"]`);
    if (!cell) return;
    const prev = state.prevPrices.get(coin.id);
    const curr = coin.current_price;
    if (prev != null && prev !== curr) {
      cell.classList.remove('flash-up', 'flash-down');
      // Trigger reflow for re-animation
      void cell.offsetWidth;
      cell.classList.add(curr > prev ? 'flash-up' : 'flash-down');
    }
    cell.textContent = fmtPrice(curr);
    state.prevPrices.set(coin.id, curr);
  });
}

/* ─────────────────────────────────────────────────────────
   COIN SELECTION
───────────────────────────────────────────────────────── */
function handleRowClick(coinId, row) {
  // Highlight row
  document.querySelectorAll('#coinsTableBody tr').forEach(r => r.classList.remove('row-active'));
  row.classList.add('row-active');

  // Grab coin data from cache
  const coins  = cacheGet(`markets|${state.currency}`) ?? [];
  const coin   = coins.find(c => c.id === coinId);
  if (!coin) return;

  state.currentCoin = {
    id:      coin.id,
    name:    coin.name,
    symbol:  coin.symbol,
    image:   coin.image,
    price:   coin.current_price,
    change24h: coin.price_change_percentage_24h,
  };

  savePrefs({ lastCoin: coinId });
  renderChartHeader(state.currentCoin);
  loadChart(coinId, state.currentDays);
  loadStats(coinId);
}

/* ─────────────────────────────────────────────────────────
   CHART
───────────────────────────────────────────────────────── */
function renderChartHeader(coin) {
  const meta = document.getElementById('chartCoinMeta');
  const iconEl = coin.image
    ? `<img class="chart-coin-icon" src="${coin.image}" alt="${escHtml(coin.name)}"
           onerror="this.style.display='none'">`
    : '';
  meta.innerHTML = `
    ${iconEl}
    <div>
      <span class="chart-coin-name">${escHtml(coin.name)}</span>
      <span class="chart-coin-sym">${coin.symbol.toUpperCase()}</span>
    </div>
  `;

  const priceRow  = document.getElementById('chartPriceRow');
  const bigPrice  = document.getElementById('chartBigPrice');
  const delta     = document.getElementById('chartDelta');
  const rangeLabel= document.getElementById('chartRangeLabel');

  bigPrice.textContent  = fmtPrice(coin.price);
  delta.textContent     = fmtPct(coin.change24h);
  delta.className       = `chart-delta ${coin.change24h >= 0 ? 'positive' : 'negative'}`;
  rangeLabel.textContent= `24h change`;
  priceRow.hidden       = false;
}

async function loadChart(coinId, days) {
  const spinner  = document.getElementById('chartSpinner');
  const placeholder = document.getElementById('chartPlaceholder');
  const canvas   = document.getElementById('priceChart');

  placeholder.style.display = 'none';
  canvas.style.display      = 'block';
  spinner.hidden             = false;

  try {
    const data = await fetchChart(coinId, days, state.currency);
    buildChart(data, state.currentCoin?.name ?? coinId, days);
  } catch (err) {
    showToast(err.message);
    placeholder.style.display = 'flex';
    canvas.style.display      = 'none';
  } finally {
    spinner.hidden = true;
  }
}

function buildChart(data, coinName, days) {
  const prices = data.prices ?? [];
  if (!prices.length) return;

  // Thin data for rendering performance (max ~200 pts)
  const step    = Math.max(1, Math.floor(prices.length / 200));
  const pts     = prices.filter((_, i) => i % step === 0 || i === prices.length - 1);

  const labels = pts.map(([ts]) => {
    const d = new Date(ts);
    if (days === 1)  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    if (days <= 7)   return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  });
  const values = pts.map(([, v]) => v);

  const isUp    = values[values.length - 1] >= values[0];
  const color   = isUp ? '#00d084' : '#ff4560';
  const colorBg = isUp ? 'rgba(0,208,132,0.08)' : 'rgba(255,69,96,0.08)';

  if (state.chart) {
    state.chart.destroy();
    state.chart = null;
  }

  const canvas = document.getElementById('priceChart');
  state.chart  = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: coinName,
        data:  values,
        borderColor: color,
        backgroundColor: colorBg,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: color,
        fill: true,
        tension: 0.3,
      }],
    },
    options: {
      responsive: false,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1f2240',
          borderColor: '#2a2e52',
          borderWidth: 1,
          titleColor: '#9399c4',
          bodyColor: '#eef0ff',
          padding: 10,
          callbacks: {
            title: ctx => ctx[0].label,
            label: ctx => ` ${fmtPrice(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          grid:   { color: 'rgba(42,46,82,0.6)' },
          ticks:  { color: '#5c6191', maxTicksLimit: 6, font: { size: 11 } },
          border: { color: '#2a2e52' },
        },
        y: {
          position: 'right',
          grid:   { color: 'rgba(42,46,82,0.6)' },
          ticks:  {
            color: '#5c6191',
            font:  { size: 11 },
            maxTicksLimit: 6,
            callback: v => fmtPrice(v, state.currency, v >= 10000),
          },
          border: { color: '#2a2e52' },
        },
      },
    },
  });
}

/* ─────────────────────────────────────────────────────────
   COIN STATS
───────────────────────────────────────────────────────── */
async function loadStats(coinId) {
  const grid = document.getElementById('statsGrid');
  grid.hidden = true;

  try {
    const details = await fetchDetails(coinId);
    const md = details.market_data ?? {};

    setText('statATH',     fmtPrice(md.ath?.[state.currency]));
    setText('statATHDate', fmtDate(md.ath_date?.[state.currency]));
    setText('statRank',    details.market_cap_rank ? `#${details.market_cap_rank}` : '—');
    setText('statSupply',  md.circulating_supply ? fmtCompact(md.circulating_supply) : '—');
    setText('statVolume',  fmtPrice(md.total_volume?.[state.currency], state.currency, true));

    grid.hidden = false;
  } catch {
    grid.hidden = true;
  }
}

/* ─────────────────────────────────────────────────────────
   SEARCH
───────────────────────────────────────────────────────── */
const debouncedSearch = debounce(runSearch, DEBOUNCE);

async function runSearch(query) {
  const dropdown = document.getElementById('searchResults');
  const clearBtn = document.getElementById('searchClear');

  clearBtn.hidden = !query;

  if (!query.trim()) {
    dropdown.hidden = true;
    return;
  }

  dropdown.hidden = false;
  dropdown.innerHTML = `
    <div class="search-empty">
      <div class="spinner" style="width:20px;height:20px;border-width:2px;margin:0 auto"></div>
    </div>`;

  try {
    const { coins = [] } = await fetchSearch(query);
    const top = coins.slice(0, 8);

    if (!top.length) {
      dropdown.innerHTML = '<div class="search-empty">No results found</div>';
      return;
    }

    dropdown.innerHTML = top.map(c => `
      <div class="search-item" role="option" tabindex="0"
           onclick="pickSearchResult('${c.id}')"
           onkeydown="if(event.key==='Enter')pickSearchResult('${c.id}')">
        <img class="search-thumb" src="${c.thumb}" alt="${escHtml(c.name)}"
             onerror="this.style.display='none'" loading="lazy">
        <span class="search-name">${escHtml(c.name)}</span>
        ${c.market_cap_rank ? `<span class="search-rank">#${c.market_cap_rank}</span>` : ''}
        <span class="search-sym">${c.symbol?.toUpperCase() ?? ''}</span>
      </div>
    `).join('');
  } catch (err) {
    dropdown.innerHTML = `<div class="search-empty">Search failed: ${escHtml(err.message)}</div>`;
  }
}

async function pickSearchResult(coinId) {
  closeSearch();

  // If coin is in the table, click that row
  const row = document.querySelector(`tr[data-id="${coinId}"]`);
  if (row) {
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    handleRowClick(coinId, row);
    return;
  }

  // Otherwise fetch minimal info and show chart only
  try {
    const details = await fetchDetails(coinId);
    const md = details.market_data ?? {};
    state.currentCoin = {
      id:      coinId,
      name:    details.name,
      symbol:  details.symbol,
      image:   details.image?.small,
      price:   md.current_price?.[state.currency] ?? null,
      change24h: md.price_change_percentage_24h ?? 0,
    };
    renderChartHeader(state.currentCoin);
    loadChart(coinId, state.currentDays);
    loadStats(coinId);
  } catch (err) {
    showToast(err.message);
  }
}

function closeSearch() {
  document.getElementById('searchInput').value = '';
  document.getElementById('searchResults').hidden = true;
  document.getElementById('searchClear').hidden = true;
}

/* ─────────────────────────────────────────────────────────
   MAIN DATA LOAD
───────────────────────────────────────────────────────── */
async function loadMarkets({ silent = false } = {}) {
  const overlay = document.getElementById('tableLoading');

  if (!silent) overlay.hidden = false;

  try {
    const [coins, global] = await Promise.all([
      fetchMarkets(state.currency),
      fetchGlobal(),
    ]);

    if (state.isBooting) {
      renderCoinsTable(coins);
      state.isBooting = false;
    } else {
      // Re-render if currency changed, else just update prices
      renderCoinsTable(coins);
      updatePricesInTable(coins);
    }

    // Store current prices for flash comparison next round
    coins.forEach(c => state.prevPrices.set(c.id, c.current_price));

    renderGlobalStats(global);
    setText('lastUpdated', `Updated ${timeAgo(Date.now())}`);
    startRing();

    // Re-apply active row highlight
    if (state.currentCoin) {
      const r = document.querySelector(`tr[data-id="${state.currentCoin.id}"]`);
      if (r) r.classList.add('row-active');
    }
  } catch (err) {
    if (state.isBooting) {
      const tbody = document.getElementById('coinsTableBody');
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="table-message">
            <p>⚠ Failed to load cryptocurrency data</p>
            <small>${escHtml(err.message)}</small><br>
            <button class="retry-btn" onclick="retryLoad()">Retry</button>
          </td>
        </tr>
      `;
    } else {
      showToast(err.message);
    }
  } finally {
    overlay.hidden = true;
  }
}

function retryLoad() {
  cacheDelete(`markets|${state.currency}`);
  cacheDelete('global');
  loadMarkets();
}

/* ─────────────────────────────────────────────────────────
   AUTO-REFRESH
───────────────────────────────────────────────────────── */
function startRefresh() {
  clearInterval(state.refreshTimer);
  state.refreshTimer = setInterval(() => {
    if (!navigator.onLine) return;

    // Bust stale caches
    cacheDelete(`markets|${state.currency}`);
    cacheDelete('global');

    loadMarkets({ silent: true });

    if (state.currentCoin) {
      cacheDelete(`chart|${state.currentCoin.id}|${state.currentDays}|${state.currency}`);
      loadChart(state.currentCoin.id, state.currentDays);
    }
  }, REFRESH);
}

/* ─────────────────────────────────────────────────────────
   PREFERENCES (localStorage)
───────────────────────────────────────────────────────── */
function loadPrefs() {
  try { return JSON.parse(localStorage.getItem('cvPrefs') ?? '{}'); }
  catch { return {}; }
}

function savePrefs(patch) {
  try {
    const prefs = { ...loadPrefs(), ...patch };
    localStorage.setItem('cvPrefs', JSON.stringify(prefs));
  } catch { /* storage unavailable */ }
}

/* ─────────────────────────────────────────────────────────
   TOAST NOTIFICATION
───────────────────────────────────────────────────────── */
let _toastTimer = null;

function showToast(msg) {
  const toast = document.getElementById('errorToast');
  setText('toastMsg', msg);
  toast.hidden = false;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
}

/* ─────────────────────────────────────────────────────────
   EVENT LISTENERS
───────────────────────────────────────────────────────── */
function bindEvents() {
  // Search input
  document.getElementById('searchInput').addEventListener('input', e => {
    debouncedSearch(e.target.value);
  });

  // Search clear
  document.getElementById('searchClear').addEventListener('click', closeSearch);

  // Click outside search
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-container')) {
      document.getElementById('searchResults').hidden = true;
    }
  });

  // Time range buttons
  document.querySelectorAll('.time-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.time-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.currentDays = Number(btn.dataset.days);

      // Update range label
      const labels = { 1:'24h change', 7:'7-day change', 30:'30-day change', 90:'90-day change' };
      setText('chartRangeLabel', labels[state.currentDays] ?? '');

      if (state.currentCoin) {
        cacheDelete(`chart|${state.currentCoin.id}|${state.currentDays}|${state.currency}`);
        loadChart(state.currentCoin.id, state.currentDays);
      }
      savePrefs({ days: state.currentDays });
    });
  });

  // Currency toggle
  document.querySelectorAll('.toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.currency === state.currency) return;
      document.querySelectorAll('.toggle-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      state.currency = btn.dataset.currency;
      savePrefs({ currency: state.currency });

      state.cache.clear();    // full bust on currency switch
      state.isBooting = true;
      renderSkeletons();
      loadMarkets();
      if (state.currentCoin) loadChart(state.currentCoin.id, state.currentDays);
    });
  });

  // Toast close
  document.getElementById('toastClose').addEventListener('click', () => {
    document.getElementById('errorToast').hidden = true;
  });

  // Online / offline
  window.addEventListener('offline', () => {
    document.getElementById('offlineBanner').hidden = false;
    setText('lastUpdated', 'Offline');
  });
  window.addEventListener('online', () => {
    document.getElementById('offlineBanner').hidden = true;
    cacheDelete(`markets|${state.currency}`);
    cacheDelete('global');
    loadMarkets();
  });

  // Keyboard: R = refresh, Esc = close search
  document.addEventListener('keydown', e => {
    const tag = e.target.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if (e.key === 'r' || e.key === 'R') {
      state.cache.clear();
      state.isBooting = true;
      renderSkeletons();
      loadMarkets();
    }
    if (e.key === 'Escape') {
      document.getElementById('searchResults').hidden = true;
    }
  });
}

/* ─────────────────────────────────────────────────────────
   UTILITIES
───────────────────────────────────────────────────────── */
function debounce(fn, delay) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), delay); };
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val ?? '—';
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#39;');
}

// Global helper used inline in table HTML
window.makeFallbackIcon = function(symbol) {
  const el = document.createElement('div');
  el.className = 'coin-icon-placeholder';
  el.textContent = symbol.slice(0, 3).toUpperCase();
  return el;
};

/* ─────────────────────────────────────────────────────────
   BOOT
───────────────────────────────────────────────────────── */
async function init() {
  const prefs = loadPrefs();

  // Restore currency
  if (prefs.currency && ['usd', 'eur', 'btc'].includes(prefs.currency)) {
    state.currency = prefs.currency;
    document.querySelectorAll('.toggle-btn').forEach(btn => {
      const active = btn.dataset.currency === prefs.currency;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  // Restore time range
  if (prefs.days) {
    state.currentDays = Number(prefs.days);
    document.querySelectorAll('.time-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.days) === state.currentDays);
    });
  }

  if (!navigator.onLine) {
    document.getElementById('offlineBanner').hidden = false;
  }

  bindEvents();
  renderSkeletons();
  await loadMarkets();
  startRefresh();

  // Restore last viewed coin
  if (prefs.lastCoin) {
    const row = document.querySelector(`tr[data-id="${prefs.lastCoin}"]`);
    if (row) handleRowClick(prefs.lastCoin, row);
  }
}

document.addEventListener('DOMContentLoaded', init);
