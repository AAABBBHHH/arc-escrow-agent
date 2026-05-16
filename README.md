# Arc Escrow Agent

Arc Escrow Agent is a small deployment and operations toolkit for an Arc testnet escrow workflow. It captures the engineering path we used in production testing: deploy a self-hosted web app, keep Circle transaction state synchronized, and document the exact operator steps without publishing private keys or API secrets.

This repository is not a mirror of a vendor demo app. It contains the original operational code and handoff notes for running the workflow safely on your own server.

## What This Repo Contains

- `scripts/deploy-site.sh` - one-command Ubuntu deployment wrapper for a Next.js escrow site.
- `scripts/sync-circle-transactions.mjs` - Circle transaction reconciliation worker for delayed or missing webhooks.
- `scripts/check-env.mjs` - environment sanity checker before deploy.
- `.env.example` - placeholder-only environment template.
- `docs/ARCHITECTURE.md` - the workflow design and state machine.
- `docs/DEPLOYMENT.md` - fresh-server deployment steps.
- `docs/SECURITY.md` - GitHub and server secret hygiene.
- `templates/` - copyable operator notes for future deployments.

## Workflow Summary

The tested flow uses one developer-controlled Agent Wallet on Arc testnet:

1. A registered user uploads an agreement with a clear USDC amount.
2. The backend deploys an escrow contract.
3. The sync worker polls Circle transaction status.
4. Contract deployment completion opens the agreement.
5. Deposit approval completion triggers the escrow funding call.
6. Deposit completion locks funds in the escrow contract.
7. Work validation can release funds or keep the agreement pending for review.

## Quick Start

```bash
cp .env.example .env.local
npm install
npm run check-env
npm run sync:circle
```

For a server deploy, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Security Boundary

Never commit:

- `.env.local`
- Circle API keys or entity secrets
- Supabase service role keys
- private keys, wallet seeds, recovery files, or `.dat` files
- real production wallet inventory sheets

The `.gitignore` in this repo blocks common secret filenames, but it is still the operator's responsibility to review every commit before pushing.

