# Architecture

## Goal

The goal is to make an Arc testnet escrow workflow reliable when the public demo path is not enough for a self-hosted server. The important engineering idea is not the UI. The important part is the backend state machine that keeps Circle transaction state, Supabase records, and escrow agreement status aligned.

## Main Components

- Web app: any Next.js escrow frontend that writes users, wallets, agreements, and transactions into Supabase.
- Supabase: stores user profiles, wallets, agreements, and transaction records.
- Circle Developer Controlled Wallets: creates and controls the Agent Wallet and sends Arc transactions.
- Circle transaction sync worker: polls Circle for pending transaction status and advances the local state machine.
- Nginx/systemd: keeps the app and sync worker running on a Linux server.

## State Machine

```text
PENDING_DEPLOY
  -> Circle deploy transaction COMPLETE
OPEN
  -> approval transaction COMPLETE
PENDING_DEPOSIT
  -> deposit payment transaction COMPLETE
LOCKED
  -> release transaction COMPLETE
CLOSED
```

Refund and manual review paths can be layered on top of the same transaction sync pattern.

## Why Polling Is Included

Circle webhooks can be delayed, blocked by DNS, or missed during early server testing. The sync worker is deliberately simple:

1. Read pending transaction rows from Supabase.
2. Fetch each transaction from Circle.
3. Persist the latest Circle state.
4. Run the next state transition only after Circle reports `COMPLETE`.

This gives the operator a recovery path even when a webhook does not arrive.

