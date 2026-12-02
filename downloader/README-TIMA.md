# TIMA integration

This integration is optional and additive. It does not alter Clipora's existing
Neon Auth sign-in, Link Studio UI, user profiles, business workspaces or billing.

## Before enabling

1. Apply \`migrations/008_clipora_tima_oauth.sql\` to the Clipora Neon database.
2. Generate one random client secret of at least 32 characters. Put the same value
   in both Render services:
   - TIMA: \`TIMA_CLIPORA_CLIENT_SECRET\`
   - Clipora: \`CLIPORA_TIMA_CLIENT_SECRET\`
3. Set TIMA:
   - \`TIMA_CLIPORA_CLIENT_ID=tima\`
   - \`TIMA_CLIPORA_TOKEN_ENCRYPTION_KEY\` to a Fernet key generated with
     \`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"\`
   - \`PUBLIC_URL\` (or Render's \`RENDER_EXTERNAL_URL\`) to TIMA's HTTPS service URL
   - \`CLIPORA_BASE_URL\` to Clipora's HTTPS service URL
   - \`TIMA_PLUGIN_CLIPORA_ENABLED=1\`
4. Set Clipora:
   - \`CLIPORA_TIMA_CLIENT_ID=tima\`
   - \`CLIPORA_TIMA_REDIRECT_URI=https://YOUR-TIMA-HOST/plugins/clipora/callback\`
5. Deploy Clipora, then TIMA. Keep the Fernet encryption key stable; changing it
   makes previously stored TIMA tokens unreadable and requires each user to reconnect.

## Use

In Telegram, WhatsApp or TIMA web chat, send \`/clipora connect\`. Sign in to the
Clipora account you want to connect, approve the permissions, then return to TIMA.

Supported commands include:

- \`/clipora status\`
- \`/clipora profile\`
- \`/clipora links\`
- \`/clipora analytics\`
- \`/clipora disconnect\`
- \`/clipora confirm\` or \`/clipora cancel\` after requesting a link or section deletion

Link and section deletion require a separate confirmation and expire after two minutes.

Natural-language requests can also update the profile bio, display name, username
or theme, add/delete links, and create/delete sections.

Each TIMA person is stored against their own Clipora connection. Clipora stores
only hashes of access/refresh tokens and TIMA stores encrypted tokens. Authorization
codes expire in two minutes and can be exchanged once; access tokens expire in
one hour and refresh tokens rotate within a fixed 90-day connection lifetime. Disconnect revokes
the server token and deletes TIMA's local encrypted credentials.

The integration uses these Clipora scopes: profile read/write, links read/write,
sections read/write and analytics read. It does not grant Clipora admin or managed
business-workspace access.
