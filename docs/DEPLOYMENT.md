# Deployment

These notes assume an Ubuntu server and a Next.js escrow site in `PROJECT_DIR`.

## Required Values

Create `.env.local` on the server from `.env.example` and fill the real values:

```bash
cp .env.example .env.local
chmod 600 .env.local
```

Required values:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `CIRCLE_API_KEY`
- `CIRCLE_ENTITY_SECRET`
- `CIRCLE_BLOCKCHAIN`
- `NEXT_PUBLIC_AGENT_WALLET_ID`
- `NEXT_PUBLIC_AGENT_WALLET_ADDRESS`
- `NEXT_PUBLIC_USDC_CONTRACT_ADDRESS`
- `OPENAI_API_KEY`

## One-command Deploy

```bash
chmod +x scripts/deploy-site.sh
DOMAIN=your-domain.example CERTBOT_EMAIL=you@example.com ./scripts/deploy-site.sh
```

If DNS is not ready:

```bash
DOMAIN=your-domain.example ENABLE_SSL=false ./scripts/deploy-site.sh
```

Then rerun with `ENABLE_SSL=true` after the domain points to the server.

## Useful Commands

```bash
systemctl status arc-escrow.service --no-pager
journalctl -u arc-escrow.service -n 100 --no-pager
systemctl status arc-escrow-sync.timer --no-pager
journalctl -u arc-escrow-sync.service -n 100 --no-pager
nginx -t
curl -I https://your-domain.example
```

## Sync Worker

The deploy script can install a systemd timer:

```text
arc-escrow-sync.timer -> runs scripts/sync-circle-transactions.mjs
```

Default cadence is 20 seconds. Change it by setting:

```bash
SYNC_INTERVAL=20s
```

