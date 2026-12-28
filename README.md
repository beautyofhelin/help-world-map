# Help Somebody · First Portfolio World Map ($HELP)

An interactive world map and compounding explorer inspired by [@iqramband](https://x.com/iqramband)'s **Help Somebody** campaign ([jellyjelly.com/helpsomebody](https://jellyjelly.com/helpsomebody)) — *"Give kids across the world their first stock portfolios"* — paired with a live Solana on-chain tracker for **$HELP** (`2is7HzXNGndkc2zRVC4GbUJRqtnUGPiVCSSdv1BJjzgG`, Token-2022).

## What It Does

- **Interactive World Map (168 Countries):** Real Natural Earth 110m country geometry rendered in Natural Earth I projection, shaded by how much a child's compounded portfolio means relative to local per-capita GDP.
- **Compounding Portfolio Explorer:** Adjust gift amount ($10–$1,000), child's age today (0–15), target age (18 or 25), and historical market benchmark (S&P 500 nominal ~10%, inflation-adjusted ~7%, or conservative ~5%). Includes an interactive year-by-year growth curve.
- **Same Gift, Different Worlds:** Side-by-side comparison showing why the exact same small gift carries far more economic weight in emerging economies.
- **Live $HELP On-Chain Telemetry:** Pulls real-time price, market cap, 24h volume, liquidity, buys/sells, and active DEX pools from DexScreener, plus live Token-2022 supply, authority status, and recent transactions from Solana PublicNode RPC.
- **1-Click Shareable X Card:** Generates a 1200×675 PNG card with the selected country's impact stats and live $HELP telemetry.

## Data Sources & Honesty Notes

- **GDP per capita:** World Bank Open Data, indicator `NY.GDP.PCAP.CD` (GDP per capita, current US$, latest available year per country).
- **World Map Geometry:** Natural Earth 110m via `world-atlas`.
- **Live Market & On-Chain Data:** DexScreener API & Solana PublicNode RPC (`getAccountInfo`, `getSignaturesForAddress`).
- **Independent Project:** Direct gifts for kids happen on [jellyjelly.com/helpsomebody](https://jellyjelly.com/helpsomebody). This page is an independent open-source visual explorer and live tracker. Historical benchmarks are illustrative only and not guaranteed returns or financial advice.

## Run Locally

Serve the folder with any static HTTP server:

```bash
python3 -m http.server 8080
```
