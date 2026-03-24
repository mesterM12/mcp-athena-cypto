# Crypto Market Monitor MCP (Athena)

Focused Athena app that compares crypto assets by:
- price movement (`24h`, `7d`, `30d`)
- trading volume
- market cap

Data source: public [CoinGecko API](https://www.coingecko.com/en/api/documentation).

## What this includes

- MCP server over Streamable HTTP (`/mcp`) using `@modelcontextprotocol/sdk`
- Public tool: `get_market_monitor`
- Skybridge widget resource (`text/html+skybridge`)
- Embedded interactive widget with:
  - timeframe switching (`24h`, `7d`, `30d`)
  - sort switching (`price_change`, `volume`, `market_cap`)
  - selected-asset detail panel
  - persisted UI state via `window.openai.setWidgetState`

## Project structure

- `src/http.ts` - server entrypoint
- `src/server.ts` - MCP transport wiring (Express + Streamable HTTP)
- `src/mcp/register.ts` - tool + widget resource registration
- `src/services/coingecko.ts` - CoinGecko retrieval, cache, transforms
- `web/src/widget.tsx` - Athena embedded widget
- `web/src/widget.css` - widget styling

## Run locally

```bash
pnpm install
pnpm run build
pnpm run dev
```

The server starts at:
- `http://localhost:8787/health`
- `http://localhost:8787/mcp`

## MCP tool contract

### `get_market_monitor`

Input:
```json
{
  "quoteCurrency": "usd",
  "timeframe": "24h",
  "sortBy": "market_cap",
  "limit": 15
}
```

Returns:
- `structuredContent` with query, assets, summary
- `content` short narration text
- `_meta` with widget-only details (e.g. `fetchedAt`, `assetsById`)

## Athena widget wiring notes

- MCP tool descriptor sets:
  - `_meta["openai/outputTemplate"] = "ui://widget/crypto-market-monitor.html"`
- Widget resource returns:
  - `mimeType: "text/html+skybridge"`
  - root `<div>` + bundled JS/CSS inline
  - widget metadata (`openai/widgetAccessible`, `openai/widgetCSP`, etc.)

## Expose publicly with ngrok (demo)

1. Start server:
   ```bash
   pnpm run dev
   ```
2. In another terminal, run:
   ```bash
   ngrok http 8787
   ```
3. Use the generated HTTPS URL and append `/mcp`, for example:
   - `https://<your-ngrok-subdomain>.ngrok.app/mcp`

This is the MCP URL to provide in the submission.

## Quick test checklist

- `GET /health` returns `{ ok: true }`
- MCP initialize succeeds against `/mcp`
- `get_market_monitor` returns live CoinGecko data
- In Athena:
  - widget renders with table + summary cards
  - timeframe change triggers tool refetch
  - sort change triggers tool refetch
  - selected asset persists in widget state

## Final submission order

1. Video demo (`.mp4` or `.MOV`, <= 1 minute)
2. MCP URL
3. Athena agent link
4. Repository link
