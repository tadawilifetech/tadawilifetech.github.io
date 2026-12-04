# tadawilifetech.com

## Content admin (Sveltia CMS)

The site's content is edited at `/admin/` with [Sveltia CMS](https://sveltiacms.app/en/docs/start), the same setup as the sbc.om admin.

- Admin page: `public/admin/index.html` (loads Sveltia CMS, pinned to one version, and adds **Inbox** and **Settings** to the sidebar)
- Admin config: `public/admin/config.yml` (its header explains signing in and publishing)
- Sidebar: Products (English, Arabic, Persian), Blog (English, Arabic, Persian), Pages (About, Medical Evidence), then Inbox and Settings

### Managed content

- Products: `src/content/products/<name>/index.md`, `index.ar.md`, `index.fa.md`
- Blog posts: `src/content/posts/<name>/index.md`, `index.ar.md`, `index.fa.md`
- Pages: `src/content/spec/about*.md`, `src/content/spec/medical-evidence*.md`

Every save is a commit to `main`, which rebuilds the site through GitHub Pages.

### Signing in

**Sign In with GitHub** goes through the OAuth Worker in `oauth-worker/` (`https://decap-cms-oauth.miladsoft.workers.dev`, with the secrets `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` and the GitHub OAuth App callback `https://decap-cms-oauth.miladsoft.workers.dev/callback`). Anyone who can push to this repository can sign in. **Sign In Using Access Token** works too, with a fine-grained token for this repository ("Contents: Read and write").

### Local usage

Run `pnpm dev` and open `http://localhost:4321/admin/`. Sign in with GitHub, or, in Chrome or Edge, choose **Work with Local Repository** and pick this project's folder to edit the files on disk without committing.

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

Open `/admin/inbox.html` (or **Inbox** in the sidebar of `/admin/`; **Settings** there opens its Telegram settings). It uses the same GitHub sign-in as the CMS; only accounts that can push to this repository can read it. From there you can read, search, filter unread, reply on WhatsApp or by email, mark as read and delete.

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
