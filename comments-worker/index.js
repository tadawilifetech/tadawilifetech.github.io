/**
 * Cloudflare Worker – Comments & Ratings API backed by Turso (libSQL HTTP API)
 *
 * Environment variables (set via `wrangler secret put`):
 *   TURSO_URL        – e.g. libsql://your-db.turso.io
 *   TURSO_AUTH_TOKEN  – auth token from Turso
 *   ADMIN_SECRET      – secret token for admin endpoints
 *
 * Public endpoints:
 *   POST /comments/get     { postSlug, postType }         – returns approved comments only
 *   POST /comments/add     { postSlug, postType, author, body }
 *   POST /ratings/get      { postSlug, postType }
 *   POST /ratings/add      { postSlug, postType, value }
 *
 * Admin endpoints, for the admin inbox (/admin/inbox.html, "Comments" and "Ratings"). They need
 * Authorization: Bearer <token>, where the token is either ADMIN_SECRET or the GitHub token of someone who
 * can push to GITHUB_REPO (the same sign-in as the content admin and the rest of the inbox).
 *   POST /admin/overview                                  - how many comments wait for approval
 *   POST /admin/comments/pending                          - list all unapproved comments
 *   POST /admin/comments/all                              - list every comment, newest first
 *   POST /admin/comments/approve   { id }                 - show a comment on the site
 *   POST /admin/comments/unapprove { id }                 - take a comment off the site again
 *   POST /admin/comments/reject    { id }                 - delete a comment
 *   POST /admin/ratings                                   - each page's ratings: count, average, stars
 *
 * A new comment is announced in Telegram by the tadawi-site Worker (site-worker in the repository), reached
 * through the SITE service binding in wrangler.toml, with the same bot and settings as the rest of the inbox.
 */

const ALLOWED_ORIGINS = [
  "https://tadawilifetech.com",
  "https://www.tadawilifetech.com",
  "http://localhost:4321",
  "http://localhost:4322",
  "http://localhost:4323",
];

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

/** Verify admin authorization: ADMIN_SECRET, or a GitHub token of someone who can push to GITHUB_REPO */
async function isAdmin(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (token.length === 0) return false;
  if (env.ADMIN_SECRET && token === env.ADMIN_SECRET) return true;
  return isEditor(token, env);
}

// The same check as the tadawi-site Worker: GitHub says whether this token may push to the repository. A
// yes is remembered for a few minutes, so opening the inbox does not ask GitHub on every request.
const VERIFY_TTL = 5 * 60 * 1000;
const verified = new Map();

async function isEditor(token, env) {
  if (!env.GITHUB_REPO) return false;
  const key = await sha256(token);
  if ((verified.get(key) ?? 0) > Date.now()) return true;

  const response = await fetch(`${env.GITHUB_API || "https://api.github.com"}/repos/${env.GITHUB_REPO}`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "tadawi-comments-api",
    },
  });
  if (!response.ok) return false;
  const repo = await response.json();
  if (!repo?.permissions?.push) return false;

  verified.set(key, Date.now() + VERIFY_TTL);
  return true;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The page a comment or rating belongs to. postSlug is "<name>" (English), "<name>/indexar" or "<name>/indexfa". */
function pageUrl(postType, postSlug) {
  const [name, file = ""] = postSlug.split("/");
  const lang = file === "indexar" ? "ar" : file === "indexfa" ? "fa" : "en";
  return `https://tadawilifetech.com/${lang}/${postType === "product" ? "products" : "posts"}/${name}/`;
}

/** Execute SQL statements against Turso HTTP API */
async function tursoExecute(env, statements) {
  const url = env.TURSO_URL.replace("libsql://", "https://");
  const results = [];

  for (const stmt of statements) {
    const resp = await fetch(`${url}/v2/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.TURSO_AUTH_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requests: [
          { type: "execute", stmt: { sql: stmt.sql, args: stmt.args || [] } },
          { type: "close" },
        ],
      }),
    });

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`Turso error ${resp.status}: ${text}`);
    }

    const body = await resp.json();
    const result = body.results?.[0]?.response?.result;
    results.push(result);
  }

  return results;
}

/** Validate and sanitize input */
function validateString(val, name, maxLen = 2000) {
  if (typeof val !== "string" || val.trim().length === 0) {
    throw new Error(`${name} is required`);
  }
  if (val.length > maxLen) {
    throw new Error(`${name} must be ${maxLen} characters or less`);
  }
  return val.trim();
}

function validatePostType(val) {
  if (val !== "post" && val !== "product") {
    throw new Error("postType must be 'post' or 'product'");
  }
  return val;
}

function parseRows(result) {
  if (!result?.rows || !result?.cols) return [];
  const colNames = result.cols.map((c) => c.name);
  return result.rows.map((row) => {
    const obj = {};
    row.forEach((cell, i) => {
      obj[colNames[i]] = cell.type === "integer" ? Number(cell.value) : cell.value;
    });
    return obj;
  });
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405, origin);
    }

    const url = new URL(request.url);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON" }, 400, origin);
    }

    try {
      if (url.pathname.startsWith("/admin/") && !(await isAdmin(request, env))) {
        return json({ error: "Sign in with a GitHub account that can edit the site." }, 401, origin);
      }

      // --- GET COMMENTS (approved only) ---
      if (url.pathname === "/comments/get") {
        const postSlug = validateString(body.postSlug, "postSlug", 200);
        const postType = validatePostType(body.postType);

        const [result] = await tursoExecute(env, [
          {
            sql: "SELECT id, postSlug, postType, author, body, createdAt FROM Comment WHERE postSlug = ? AND postType = ? AND approved = 1 ORDER BY createdAt ASC",
            args: [
              { type: "text", value: postSlug },
              { type: "text", value: postType },
            ],
          },
        ]);

        return json({ data: parseRows(result) }, 200, origin);
      }

      // --- ADD COMMENT (pending by default) ---
      if (url.pathname === "/comments/add") {
        const postSlug = validateString(body.postSlug, "postSlug", 200);
        const postType = validatePostType(body.postType);
        const author = validateString(body.author, "author", 100);
        const commentBody = validateString(body.body, "body", 2000);
        const createdAt = new Date().toISOString();

        const [result] = await tursoExecute(env, [
          {
            sql: "INSERT INTO Comment (postSlug, postType, author, body, approved, createdAt) VALUES (?, ?, ?, ?, 0, ?) RETURNING *",
            args: [
              { type: "text", value: postSlug },
              { type: "text", value: postType },
              { type: "text", value: author },
              { type: "text", value: commentBody },
              { type: "text", value: createdAt },
            ],
          },
        ]);

        const rows = parseRows(result);
        // Tell the editor in Telegram; a failure there never fails the visitor's comment
        if (env.SITE) {
          const notice = {
            section: "comments",
            row: { author, body: commentBody, page: pageUrl(postType, postSlug), kind: postType === "product" ? "Product" : "Blog post" },
          };
          ctx.waitUntil(
            env.SITE.fetch("https://tadawi-site/notices", { method: "POST", body: JSON.stringify(notice) }).catch((error) => console.error(error)),
          );
        }
        return json({ data: rows[0] || null, pending: true }, 201, origin);
      }

      // --- GET RATING ---
      if (url.pathname === "/ratings/get") {
        const postSlug = validateString(body.postSlug, "postSlug", 200);
        const postType = validatePostType(body.postType);

        const [avgResult] = await tursoExecute(env, [
          {
            sql: "SELECT AVG(value) as avgRating, COUNT(*) as cnt FROM Rating WHERE postSlug = ? AND postType = ?",
            args: [
              { type: "text", value: postSlug },
              { type: "text", value: postType },
            ],
          },
        ]);

        const rows = parseRows(avgResult);
        const row = rows[0] || {};
        return json(
          {
            data: {
              average: row.avgRating ? Math.round(Number(row.avgRating) * 10) / 10 : 0,
              count: row.cnt || 0,
            },
          },
          200,
          origin,
        );
      }

      // --- ADD RATING ---
      if (url.pathname === "/ratings/add") {
        const postSlug = validateString(body.postSlug, "postSlug", 200);
        const postType = validatePostType(body.postType);
        const value = Number(body.value);
        if (!Number.isInteger(value) || value < 1 || value > 5) {
          return json({ error: "value must be integer 1-5" }, 400, origin);
        }
        const createdAt = new Date().toISOString();

        await tursoExecute(env, [
          {
            sql: "INSERT INTO Rating (postSlug, postType, value, createdAt) VALUES (?, ?, ?, ?)",
            args: [
              { type: "text", value: postSlug },
              { type: "text", value: postType },
              { type: "integer", value: String(value) },
              { type: "text", value: createdAt },
            ],
          },
        ]);

        // Return updated average
        const [avgResult] = await tursoExecute(env, [
          {
            sql: "SELECT AVG(value) as avgRating, COUNT(*) as cnt FROM Rating WHERE postSlug = ? AND postType = ?",
            args: [
              { type: "text", value: postSlug },
              { type: "text", value: postType },
            ],
          },
        ]);

        const rows = parseRows(avgResult);
        const row = rows[0] || {};
        return json(
          {
            data: {
              average: row.avgRating ? Math.round(Number(row.avgRating) * 10) / 10 : 0,
              count: row.cnt || 0,
            },
          },
          201,
          origin,
        );
      }

      // ========== ADMIN ENDPOINTS ==========

      // --- LIST PENDING COMMENTS ---
      if (url.pathname === "/admin/comments/pending") {
        const [result] = await tursoExecute(env, [
          {
            sql: "SELECT id, postSlug, postType, author, body, approved, createdAt FROM Comment WHERE approved = 0 ORDER BY createdAt DESC",
          },
        ]);

        return json({ data: parseRows(result) }, 200, origin);
      }

      // --- LIST ALL COMMENTS (admin) ---
      if (url.pathname === "/admin/comments/all") {
        const [result] = await tursoExecute(env, [
          {
            sql: "SELECT id, postSlug, postType, author, body, approved, createdAt FROM Comment ORDER BY createdAt DESC",
          },
        ]);

        return json({ data: parseRows(result) }, 200, origin);
      }

      // --- APPROVE COMMENT ---
      if (url.pathname === "/admin/comments/approve") {
        const id = Number(body.id);
        if (!Number.isInteger(id) || id < 1) {
          return json({ error: "Valid comment id is required" }, 400, origin);
        }

        await tursoExecute(env, [
          {
            sql: "UPDATE Comment SET approved = 1 WHERE id = ?",
            args: [{ type: "integer", value: String(id) }],
          },
        ]);

        return json({ success: true }, 200, origin);
      }

      // --- REJECT / DELETE COMMENT ---
      if (url.pathname === "/admin/comments/reject") {
        const id = Number(body.id);
        if (!Number.isInteger(id) || id < 1) {
          return json({ error: "Valid comment id is required" }, 400, origin);
        }

        await tursoExecute(env, [
          {
            sql: "DELETE FROM Comment WHERE id = ?",
            args: [{ type: "integer", value: String(id) }],
          },
        ]);

        return json({ success: true }, 200, origin);
      }

      // --- HOW MANY COMMENTS WAIT FOR APPROVAL (the inbox tab and the admin sidebar) ---
      if (url.pathname === "/admin/overview") {
        const [result] = await tursoExecute(env, [{ sql: "SELECT COUNT(*) AS n FROM Comment WHERE approved = 0" }]);
        const n = parseRows(result)[0]?.n ?? 0;
        return json({ waiting: { comments: n }, total: n }, 200, origin);
      }

      // --- TAKE A COMMENT OFF THE SITE AGAIN ---
      if (url.pathname === "/admin/comments/unapprove") {
        const id = Number(body.id);
        if (!Number.isInteger(id) || id < 1) {
          return json({ error: "Valid comment id is required" }, 400, origin);
        }
        await tursoExecute(env, [
          { sql: "UPDATE Comment SET approved = 0 WHERE id = ?", args: [{ type: "integer", value: String(id) }] },
        ]);
        return json({ success: true }, 200, origin);
      }

      // --- RATINGS OF EVERY PAGE: count, average and how many of each star, latest first ---
      if (url.pathname === "/admin/ratings") {
        const [result] = await tursoExecute(env, [
          {
            sql: `SELECT postType, postSlug, COUNT(*) AS count, AVG(value) AS average,
                    SUM(value = 5) AS s5, SUM(value = 4) AS s4, SUM(value = 3) AS s3, SUM(value = 2) AS s2, SUM(value = 1) AS s1,
                    MAX(createdAt) AS lastAt
                  FROM Rating GROUP BY postType, postSlug ORDER BY lastAt DESC`,
          },
        ]);
        const data = parseRows(result).map((r) => ({
          postType: r.postType,
          postSlug: r.postSlug,
          count: Number(r.count),
          average: Math.round(Number(r.average) * 10) / 10,
          stars: { 5: Number(r.s5), 4: Number(r.s4), 3: Number(r.s3), 2: Number(r.s2), 1: Number(r.s1) },
          lastAt: r.lastAt,
        }));
        return json({ data }, 200, origin);
      }

      return json({ error: "Not found" }, 404, origin);
    } catch (err) {
      return json({ error: err.message || "Internal error" }, 500, origin);
    }
  },
};
