# tadawilifetech.com

## Decap CMS

This project now includes a Decap CMS panel for managing blog content and the About page.

### Included routes and files

- Admin route: `/admin/`
- CMS page: `src/pages/admin.astro`
- CMS config: `public/admin/config.yml`

### Managed content

- Posts: `src/content/posts/**`
- About page: `src/content/spec/about.md`

### Local usage

Run the Astro dev server in one terminal:

```bash
pnpm dev
```

Run the Decap local proxy in another terminal:

```bash
pnpm cms-proxy
```

Then open `/admin/` on your local site.

### Production authentication

This repository is currently a static Astro site. Decap CMS can render the admin panel immediately, but production login still requires an authentication backend.

If you deploy on Netlify:

- Use Netlify Identity or Git Gateway.

If you keep deploying on GitHub Pages, Vercel, or another non-Netlify host:

- Create or deploy an external OAuth client for Decap.
- Add `base_url` and `auth_endpoint` under `backend` in `public/admin/config.yml`.

This repository is configured to use the Cloudflare Worker at `https://decap-cms-oauth.miladsoft.workers.dev` for production Decap OAuth.
You still need to set the Worker secrets `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, and configure the GitHub OAuth App callback URL to `https://decap-cms-oauth.miladsoft.workers.dev/callback`.

Without that OAuth step, `/admin/` will load but production login and saving to GitHub will not complete.
## Messages, product requests and Telegram

Everything visitors send from the site goes to the Cloudflare Worker in `site-worker/` (`tadawi-site`, with a D1 database of the same name):

| Form | Page | Route |
| --- | --- | --- |
| Contact message | `/contact/` | `POST /messages` |
| Product request (the cart) | navbar cart → "Request these products" | `POST /orders` |
| Physician referral | `/healthcare-professionals/` | `POST /referrals` |
| Device registration | `/device-registration/` | `POST /registrations` |

Each form has the site's own security check ("Verify you are human": a short proof of work the Worker signs, each answer usable once), a hidden honeypot field, and a limit of 5 submissions an hour per network (`MAX_PER_HOUR`).

### The inbox

Open `/admin/inbox.html` (or the **Inbox** button in `/admin/`). It uses the same GitHub sign-in as the CMS; only accounts that can push to this repository can read it. From there you can read, search, filter unread, reply on WhatsApp or by email, mark as read and delete.

### Telegram notifications

In the inbox, open **Settings** and follow the steps:

1. In Telegram, create a bot with @BotFather and paste its token, then **Save**.
2. Tap **Open the bot in Telegram** and press **Start** in the chat.
3. Back in the inbox, tap **Connect**. That chat now gets a message for every new submission, with a button that opens it in the inbox.
4. Choose which kinds of submissions to announce, and send a test message if you like.

To stop, use **Turn off and remove**. A message that fails to reach Telegram is still kept in the inbox.

### Deploying the Worker

```sh
cd site-worker
npx wrangler d1 create tadawi-site          # once; put the database_id in wrangler.toml
npx wrangler d1 execute tadawi-site --remote --file schema.sql
npx wrangler deploy
```

For local work: `npx wrangler d1 execute tadawi-site --local --file schema.sql`, `npx wrangler dev`, and run the site with `PUBLIC_SITE_API=http://localhost:8787`. Open the inbox on localhost with `?api=http://localhost:8787`.
