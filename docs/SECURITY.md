# Security

## GitHub Rules

- Commit only source code, placeholder config, and documentation.
- Do not commit `.env.local`, API keys, private keys, wallet seeds, recovery files, or exported wallet spreadsheets.
- Use a GitHub noreply email for commits if you do not want your private email visible.
- Use fine-grained GitHub tokens with the minimum required repository permissions.
- Revoke temporary tokens immediately after deployment or push work is complete.

## Server Rules

- Store runtime secrets only in `.env.local`.
- Keep `.env.local` mode `600`.
- Do not print tokens in shell history or logs.
- Rotate Circle and Supabase keys if they were ever copied into chat, screenshots, or public repositories.

## Wallet Rules

- The Agent Wallet is controlled through Circle APIs.
- The Circle entity secret and recovery material are required operational backups.
- Keep recovery material offline and separate from GitHub.

