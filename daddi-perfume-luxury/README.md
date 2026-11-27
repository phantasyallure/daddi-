# Daddi Perfume Luxury (Vercel)

Online perfume shop with admin panel. Runs on Vercel + a free Neon Postgres database.
Product images are stored in the same database, so there is only ONE service to connect.

## Deploy (about 5 minutes)

1. Put this folder in a GitHub repository (or use `npx vercel` from this folder).
2. On vercel.com: **Add New > Project**, import the repository. Leave every build setting as it is, then **Deploy**.
3. In the Vercel project: **Storage > Create Database > Neon (Postgres)** and connect it to the project.
   Vercel adds `DATABASE_URL` for you. Tables are created automatically on the first visit.
4. **Settings > Environment Variables**, add:
   - `ADMIN_PASSWORD`  your admin password (required)
   - `WHATSAPP`        e.g. `213784371031`, no + sign (optional, can also be set in the admin)
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (optional, order alerts, see below)
5. **Deployments > Redeploy** so the variables apply.

Shop: `https://<your-project>.vercel.app`   Admin: `https://<your-project>.vercel.app/admin`
WhatsApp, contact info, social links, delivery prices and pixels are edited in the admin (Settings / Marketing).

## Telegram order alerts
1. In Telegram open @BotFather, send /newbot and copy the bot token.
2. Open your new bot and press Start.
3. Send any message to @userinfobot to get your chat ID (groups: add the bot, ID starts with `-`).
4. Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (several IDs: `111,222`) in Vercel, then redeploy.
5. Admin > Settings > "Send test message".

## Product pages
Every product has its own page at `/p/<name>-<id>` (open a product in the admin and tap "Voir la page du produit"). Share that link in ads and posts.

## Notes
- Logo / favicon: `public/logo.png`, `public/favicon.png`, `public/apple-touch-icon.png`. Replace `logo.png` with a higher resolution version (same name) for sharper results.
- Image uploads are limited to 4 MB (Vercel's request limit); the admin already shrinks images to 1200x1200 WebP.
