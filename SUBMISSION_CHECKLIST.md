# Final Submission Checklist

Submit in this exact order:

1. Video demo file (`.mp4` or `.MOV`, <= 1 minute)
2. MCP URL
3. Athena agent link
4. Repository link

## 1) Record video demo

Suggested script (45-60s):
- Show Athena tool call to `get_market_monitor`
- Show widget renders live market table and summary
- Interaction 1: switch timeframe (`24h` -> `7d` -> `30d`)
- Interaction 2: switch sort (`market_cap` -> `volume` -> `price_change`)
- Click an asset row and show detail panel update

## 2) Start server and expose MCP URL

```bash
pnpm install
pnpm run build
node dist/http.js
```

In a second terminal:

```bash
ngrok config add-authtoken <YOUR_NGROK_AUTHTOKEN>
ngrok http 8787
```

Use:
- `https://<your-ngrok-domain>.ngrok.app/mcp`

## 3) Athena agent link

- Add this MCP URL in Athena.
- Ensure the tool `get_market_monitor` appears.
- Save/share the Athena agent link.

## 4) Repository link

- Push this project to your public repository.
- Share repo URL in final submission.
