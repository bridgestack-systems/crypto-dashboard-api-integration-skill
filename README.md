# CryptoView — Live Cryptocurrency Dashboard

A professional, single-page cryptocurrency dashboard built with **vanilla JavaScript** and the free **CoinGecko API** (no API key required).

---

## Features

| Feature | Details |
|---|---|
| **Live prices** | Top 10 cryptos by market cap — price, 24h %, market cap, volume |
| **Interactive chart** | Price history for any coin — 1D / 7D / 30D / 90D ranges |
| **Search** | Find any cryptocurrency via CoinGecko's full search index |
| **Auto-refresh** | Data updates every 30 seconds; SVG countdown ring in header |
| **Currency toggle** | Switch between USD, EUR, and BTC denominations |
| **Coin stats panel** | ATH, market cap rank, circulating supply, 24h volume |
| **Flash animation** | Price cells flash green/red when they change on refresh |
| **Offline detection** | Banner + graceful fallback when network is unavailable |
| **Preferences** | Last-viewed coin and currency are persisted in `localStorage` |
| **Responsive** | Optimised for desktop, tablet, and mobile |

---

## Screenshot Description

```
┌─────────────────────────────────────────────────────────────────────┐
│ ◈ CryptoView  │  Mkt Cap $2.8T  │  BTC Dom 52.3%  │ • Updated 5s  │
├──────────────────────────┬──────────────────────────────────────────┤
│ ⌕ Search...             │  Bitcoin                    BTC          │
├─────────────────────────┤  $67,432.00  +2.41% (7-day change)      │
│ # │ Coin   │ Price │24h%│  ┌────────────────────────────────────┐   │
│ 1 │ BTC    │$67.4K │+2.4│  │  📈 Interactive Chart.js line chart│   │
│ 2 │ ETH    │$ 3.8K │-0.8│  │     with gradient fill, hover tips │   │
│ 3 │ BNB    │$  580 │+1.2│  └────────────────────────────────────┘   │
│ 4 │ SOL    │$  185 │+5.1│  ┌──────────┬──────────────────────────┐  │
│ 5 │ USDC   │$    1 │+0.0│  │ ATH      │ Market Cap Rank          │  │
│ ...10 rows total        │  │ $73,835  │ #1                       │  │
│                         │  ├──────────┼──────────────────────────┤  │
│                         │  │ Supply   │ 24h Volume               │  │
│                         │  │ 19.7M    │ $29.8B                   │  │
│                         │  └──────────┴──────────────────────────┘  │
└─────────────────────────┴────────────────────────────────────────────┘
```

*Dark navy theme with purple accent, green/red price signals, monospace price fonts.*

---

## Setup

### Option 1 — Open directly in browser (simplest)

```bash
# Clone or download this directory, then:
open index.html
# or double-click index.html in your file manager
```

> **Note:** Some browsers block `fetch()` from `file://` URLs due to CORS policy.
> If you see a blank table, use Option 2 below.

### Option 2 — Local HTTP server (recommended)

```bash
# Python 3
python3 -m http.server 8080

# Node.js (npx, no install needed)
npx serve .

# Then open:
http://localhost:8080
```

---

## API Reference

All data comes from the [CoinGecko v3 public API](https://www.coingecko.com/en/api/documentation) — **free, no authentication required**.

| Endpoint | Used for | Cache TTL |
|---|---|---|
| `GET /coins/markets` | Top-10 table | 30 s |
| `GET /global` | Market cap / BTC dominance | 30 s |
| `GET /coins/{id}/market_chart` | Price history chart | 90 s |
| `GET /search` | Coin search dropdown | 120 s |
| `GET /coins/{id}` | ATH, supply, rank stats | 120 s |

**Rate limit:** CoinGecko's free tier allows ~10–50 requests/minute. The dashboard's caching strategy ensures normal usage stays well within this limit.

---

## Tech Stack

- **Vanilla JavaScript** (ES2022, `async/await`, `Map`, no framework)
- **Chart.js 4.4** via CDN — line chart with gradient fill and tooltip
- **CSS Grid + Flexbox** — fully responsive layout
- **CoinGecko API v3** — free public REST API
- **Web APIs** — `fetch`, `localStorage`, `navigator.onLine`, `IntersectionObserver`

---

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `R` | Force refresh all data |
| `Esc` | Close search dropdown |

---

## Project Structure

```
crypto-dashboard/
├── index.html   — Semantic HTML shell, accessibility attributes
├── styles.css   — CSS custom properties, dark theme, responsive breakpoints
├── script.js    — API client, caching, Chart.js integration, state management
└── README.md    — This file
```

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| API returns 429 (rate limit) | Toast: "Rate limit reached — please wait…" |
| Network offline | Orange banner + cached data shown |
| First load fails | Inline error with Retry button in table |
| Subsequent refresh fails | Dismissible toast; stale data stays visible |
| Image load error | Coin symbol abbreviation shown as fallback |

---

## Performance Notes

- Chart data is **thinned to ≤ 200 points** before rendering for smooth animation
- Search is **debounced** (480 ms) to avoid excessive API calls while typing
- All API responses are **cached client-side** with per-endpoint TTLs
- Price cells use **CSS animations** (no JS layout thrashing) for flash effects
- Images use `loading="lazy"` to defer off-screen coin icons
