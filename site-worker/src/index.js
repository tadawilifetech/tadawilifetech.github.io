// Backend for tadawilifetech.com, a static site: it stores what visitors send and serves it to the admin inbox.
// Built the same way as the sbc.om Worker (sbc-apps/sbc-website, /worker).
//
// Public
//   GET    /captcha                     a challenge for the site's own security check (see passedCaptcha)
//   POST   /messages                    the contact form
//   POST   /orders                      a product request: the cart with the visitor's contact details
//   POST   /referrals                   a patient referral from the Healthcare Professionals page
//   POST   /registrations               a device registration
//
// Editors (the admin inbox, /admin/inbox.html)
//   GET    /admin/overview              how many items are waiting in each section
//   GET    /admin/:section              list a section, newest first
//   PATCH  /admin/:section/:id          { read }
//   DELETE /admin/:section/:id
//   GET    /admin/settings              the notification settings (never the bot token itself)
//   POST   /admin/settings/telegram     { token } to set the Telegram bot, { events } to choose what is announced
//   DELETE /admin/settings/telegram     switch Telegram notifications off and forget the bot
//   POST   /admin/settings/telegram/connect   find the editor's chat with the bot (see adminSettings)
//   POST   /admin/settings/telegram/test      send a test notification
//
// Whenever a visitor sends something, the editor is told in Telegram (see notify), if a bot is set up.
//
// "Editors" are people who can push to GITHUB_REPO. They sign in with GitHub on the admin pages, which
// send their GitHub token here as a Bearer token.
//
// Comments and ratings are kept by another Worker, tadawi-comments-api (comments-worker in the repository).
// It announces new comments through the Notices entrypoint below, so they reach the same Telegram bot.

import { WorkerEntrypoint } from "cloudflare:workers";

const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LANGS = ["en", "ar", "fa"];

/** The forms: the longest each field may be, which must be filled in, and which need one of them at least. */
const FORMS = {
	messages: {
		limits: { name: 100, email: 200, phone: 40, subject: 200, message: 5000 },
		required: ["name", "message"],
		oneOf: ["email", "phone"],
	},
	orders: {
		limits: { name: 100, phone: 40, email: 200, city: 100, note: 2000 },
		required: ["name", "phone"],
	},
	referrals: {
		limits: {
			doctor: 100,
			clinic: 150,
			patient_name: 100,
			patient_mobile: 40,
			services: 1000,
			notes: 3000,
		},
		required: ["patient_name", "patient_mobile", "services"],
	},
	registrations: {
		limits: {
			full_name: 100,
			mobile: 40,
			email: 200,
			dob: 20,
			gender: 40,
			height: 10,
			weight: 10,
			country: 80,
			city: 80,
			brand: 40,
			device_type: 80,
			model: 80,
			serial: 80,
			purchase_date: 20,
		},
		required: ["full_name", "mobile", "device_type", "model"],
	},
};

/** A product request holds at most this many lines, each with a quantity of 1 to 99. */
const ORDER_MAX_ITEMS = 50;
const ITEM_LIMITS = { title: 200, url: 300, price: 40 };

/** What the admin inbox may list, and the columns it gets. */
const SECTIONS = {
	messages: "id, created_at, lang, name, email, phone, subject, message, read",
	orders:
		"id, created_at, lang, name, phone, email, city, note, items, total, read",
	referrals:
		"id, created_at, lang, doctor, clinic, patient_name, patient_mobile, services, notes, read",
	registrations:
		"id, created_at, lang, full_name, mobile, email, dob, gender, height, weight, country, city, brand, device_type, model, serial, purchase_date, read",
};

/** Tokens already checked against GitHub, so each request doesn't re-check. */
const verified = new Map();
const VERIFY_TTL = 5 * 60 * 1000;

export default {
	async fetch(request, env, ctx) {
		const cors = corsHeaders(request, env);
		const reply = (data, status = 200) =>
			new Response(JSON.stringify(data), {
				status,
				headers: {
					"content-type": "application/json; charset=utf-8",
					"cache-control": "no-store",
					...cors,
				},
			});

		try {
			if (request.method === "OPTIONS")
				return new Response(null, { status: 204, headers: cors });

			const url = new URL(request.url);
			const parts = url.pathname.split("/").filter(Boolean);
			const method = request.method;

			if (parts[0] === "captcha" && parts.length === 1 && method === "GET")
				return reply({ challenge: await newChallenge(env) });

			if (parts.length === 1 && FORMS[parts[0]] && method === "POST")
				return await submit(request, env, ctx, reply, parts[0]);

			if (parts[0] === "admin") {
				if (!(await isEditor(request, env)))
					return reply(
						{ error: "Sign in with a GitHub account that can edit the site." },
						401,
					);
				return await admin(request, env, reply, parts.slice(1));
			}

			return reply({ error: "Not found" }, 404);
		} catch (error) {
			console.error(error);
			return reply({ error: "Something went wrong. Please try again." }, 500);
		}
	},
};

function corsHeaders(request, env) {
	const origin = request.headers.get("Origin") ?? "";
	const allowed = String(env.ALLOWED_ORIGINS ?? "")
		.split(",")
		.map((o) => o.trim())
		.filter(Boolean);
	// Localhost is allowed so the forms and the admin inbox can be tested with `astro dev`.
	if (!allowed.includes(origin) && !LOCALHOST.test(origin))
		return { vary: "Origin" };
	return {
		"access-control-allow-origin": origin,
		"access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
		"access-control-allow-headers": "authorization, content-type",
		"access-control-max-age": "86400",
		vary: "Origin",
	};
}

/* ---------- Forms: contact, product request, referral, device registration ---------- */

async function submit(request, env, ctx, reply, table) {
	const { limits, required, oneOf } = FORMS[table];
	const body = await request.json().catch(() => null);
	if (!body || typeof body !== "object" || Array.isArray(body))
		return reply({ error: "Invalid request." }, 400);
	const field = (key) =>
		typeof body[key] === "string" ? body[key].trim() : "";

	// A hidden field people never see. Bots fill it in; pretend it worked.
	if (field("hp_leave_empty")) return reply({ ok: true }, 201);

	const values = Object.fromEntries(
		Object.keys(limits).map((key) => [key, field(key)]),
	);
	if (required.some((key) => !values[key]))
		return reply({ error: "Please fill in the required fields." }, 400);
	if (oneOf && !oneOf.some((key) => values[key]))
		return reply(
			{ error: "Please give an email address or a phone number." },
			400,
		);
	const problem = tooLong(values, limits) ?? badEmail(values.email);
	if (problem) return reply({ error: problem }, 400);

	// The patient agrees to be contacted and to have the details kept; without that nothing is stored.
	if (table === "registrations" && body.consent !== true)
		return reply({ error: "Please accept the consent statement." }, 400);

	let order = null;
	if (table === "orders") {
		order = readItems(body.items);
		if (typeof order === "string") return reply({ error: order }, 400);
	}

	// 403 (not 400) so that the page can tell the visitor to tick the security check again.
	if (!(await passedCaptcha(field("captcha"), env)))
		return reply(
			{ error: "The security check did not pass. Please try it again." },
			403,
		);

	const ipHash = await hashIp(request, env);
	if (await tooMany(env, table, ipHash, Number(env.MAX_PER_HOUR || 5))) {
		return reply(
			{
				error:
					"You have sent several requests already. Please try again later.",
			},
			429,
		);
	}

	const lang = LANGS.includes(field("lang")) ? field("lang") : "en";
	const row = {
		created_at: new Date().toISOString(),
		lang,
		...values,
		ip_hash: ipHash,
	};
	if (order)
		Object.assign(row, {
			items: JSON.stringify(order.items),
			total: order.total,
		});
	const columns = Object.keys(row);
	await env.DB.prepare(
		`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
	)
		.bind(...Object.values(row))
		.run();

	ctx.waitUntil(notify(env, table, row));
	return reply({ ok: true }, 201);
}

function tooLong(values, limits) {
	const key = Object.keys(limits).find(
		(k) => (values[k] ?? "").length > limits[k],
	);
	return key ? `The ${key.replaceAll("_", " ")} is too long.` : undefined;
}
const badEmail = (email) =>
	email && !EMAIL.test(email) ? "Please check the email address." : undefined;

/** The cart lines of a product request, checked; or what is wrong with them, as a string. */
function readItems(raw) {
	if (!Array.isArray(raw) || !raw.length) return "The request has no products.";
	if (raw.length > ORDER_MAX_ITEMS) return "The request has too many products.";
	const items = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") return "Invalid request.";
		const text = (key) =>
			typeof item[key] === "string" ? item[key].trim() : "";
		const line = {
			title: text("title"),
			url: text("url"),
			quantity: Number(item.quantity),
			price: text("price"),
		};
		if (
			!line.title ||
			!Number.isInteger(line.quantity) ||
			line.quantity < 1 ||
			line.quantity > 99
		)
			return "Invalid request.";
		// Only a path on this site: the inbox turns it into a link
		if (line.url && !/^\/[^\s]*$/.test(line.url)) line.url = "";
		if (tooLong(line, ITEM_LIMITS)) return "Invalid request.";
		items.push(line);
	}
	return { items, total: estimateTotal(items) };
}

/** "315.00 OMR" when every line has a price in the same currency; empty otherwise. */
function estimateTotal(items) {
	let sum = 0;
	const currencies = new Set();
	for (const item of items) {
		const number = item.price.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
		if (!number) return "";
		sum += Number(number[0]) * item.quantity;
		currencies.add(item.price.replace(/[\d\s,.-]/g, ""));
	}
	if (currencies.size > 1) return "";
	const [currency] = currencies;
	return `${sum.toFixed(2)}${currency ? ` ${currency}` : ""}`;
}

/** True when this network has already sent `max` rows to `table` in the last hour. */
async function tooMany(env, table, ipHash, max) {
	const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
	const recent = await env.DB.prepare(
		`SELECT COUNT(*) AS n FROM ${table} WHERE ip_hash = ? AND created_at > ?`,
	)
		.bind(ipHash, hourAgo)
		.first("n");
	return recent >= max;
}

/* ---------- Admin inbox ---------- */

async function admin(request, env, reply, [section, id, extra]) {
	const method = request.method;

	if (section === "overview" && !id && method === "GET") {
		const names = Object.keys(SECTIONS);
		const counts = await env.DB.batch(
			names.map((name) =>
				env.DB.prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE read = 0`),
			),
		);
		const waiting = Object.fromEntries(
			names.map((name, i) => [name, counts[i].results[0].n]),
		);
		return reply({
			waiting,
			total: Object.values(waiting).reduce((a, b) => a + b, 0),
		});
	}

	if (section === "settings")
		return await adminSettings(request, env, reply, id, extra);

	const columns = SECTIONS[section];
	if (!columns) return reply({ error: "Not found" }, 404);

	if (!id && method === "GET") {
		const { results } = await env.DB.prepare(
			`SELECT ${columns} FROM ${section} ORDER BY created_at DESC LIMIT 500`,
		).all();
		return reply({ items: results });
	}
	if (!/^\d+$/.test(id ?? "") || extra)
		return reply({ error: "Not found" }, 404);
	const rowId = Number(id);

	if (method === "PATCH") {
		const body = await request.json().catch(() => ({}));
		await env.DB.prepare(`UPDATE ${section} SET read = ? WHERE id = ?`)
			.bind(body?.read ? 1 : 0, rowId)
			.run();
		return reply({ ok: true });
	}
	if (method === "DELETE") {
		await env.DB.prepare(`DELETE FROM ${section} WHERE id = ?`)
			.bind(rowId)
			.run();
		return reply({ ok: true });
	}
	return reply({ error: "Not found" }, 404);
}

/* ---------- Notifications: Telegram ---------- */

/** What a notification says about a new item: its heading, the fields it lists, and the field with the text. */
const NOTICES = {
	messages: {
		title: "New message on tadawilifetech.com",
		fields: [
			["Name", "name"],
			["Email", "email"],
			["Phone", "phone"],
			["Subject", "subject"],
		],
		body: "message",
	},
	orders: {
		title: "New product request on tadawilifetech.com",
		fields: [
			["Name", "name"],
			["Phone", "phone"],
			["Email", "email"],
			["City", "city"],
			["Estimated total", "total"],
		],
		body: "note",
		list: (row) =>
			JSON.parse(row.items).map(
				(item) =>
					`• ${item.quantity} × ${item.title}${item.price ? ` (${item.price})` : ""}`,
			),
	},
	referrals: {
		title: "New patient referral on tadawilifetech.com",
		fields: [
			["Patient", "patient_name"],
			["Mobile", "patient_mobile"],
			["Doctor", "doctor"],
			["Clinic", "clinic"],
			["Needs", "services"],
		],
		body: "notes",
	},
	registrations: {
		title: "New device registration on tadawilifetech.com",
		fields: [
			["Name", "full_name"],
			["Mobile", "mobile"],
			["Email", "email"],
			["Device", "model"],
			["Type", "device_type"],
			["Serial", "serial"],
			["City", "city"],
		],
	},
	// Sent by tadawi-comments-api through the Notices entrypoint
	comments: {
		title: "New comment on tadawilifetech.com, waiting for approval",
		fields: [
			["Name", "author"],
			["On", "kind"],
			["Page", "page"],
		],
		body: "body",
	},
};

/**
 * For the tadawi-comments-api Worker, through its SITE service binding: it announces a new comment here,
 * with the same bot and the same choice of what is announced. A named entrypoint, so the internet cannot
 * reach it; only Workers bound to it can.
 */
export class Notices extends WorkerEntrypoint {
	async fetch(request) {
		const notice = await request.json().catch(() => null);
		if (
			notice?.section === "comments" &&
			notice.row &&
			typeof notice.row === "object"
		) {
			const { author, body, page, kind } = notice.row;
			await notify(this.env, "comments", {
				author: String(author ?? "").slice(0, 100),
				body: String(body ?? "").slice(0, 2000),
				page: String(page ?? "").slice(0, 300),
				kind: String(kind ?? "").slice(0, 40),
			});
		}
		return new Response(null, { status: 204 });
	}
}
const BOT_TOKEN = /^\d+:[\w-]{30,}$/;

/** The settings table as an object. */
async function readSettings(env) {
	const { results } = await env.DB.prepare(
		"SELECT key, value FROM settings",
	).all();
	return Object.fromEntries(results.map((row) => [row.key, row.value]));
}

/** Store the given settings; a value of null removes the setting. */
async function writeSettings(env, values) {
	await env.DB.batch(
		Object.entries(values).map(([key, value]) =>
			value === null
				? env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(key)
				: env.DB.prepare(
						"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
					).bind(key, String(value)),
		),
	);
}

/** The sections that are announced: all of them until the editor chooses. */
function announced(settings) {
	try {
		const chosen = JSON.parse(settings.telegram_events ?? "null");
		if (Array.isArray(chosen)) return chosen.filter((key) => NOTICES[key]);
	} catch {}
	return Object.keys(NOTICES);
}

/** Call the Telegram Bot API. Always answers an object with `ok`. */
async function telegram(env, token, method, body = {}) {
	try {
		const response = await fetch(
			`${env.TELEGRAM_API || "https://api.telegram.org"}/bot${token}/${method}`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body),
			},
		);
		return await response.json();
	} catch {
		return { ok: false, description: "Telegram could not be reached." };
	}
}

/** The first allowed origin is the site itself; the notification links to its inbox. */
const inboxUrl = (env, section = "") =>
	`${String(env.ALLOWED_ORIGINS ?? "")
		.split(",")[0]
		.trim()}/admin/inbox.html${section ? `#${section}` : ""}`;

const sendNotice = (env, settings, text, section) =>
	telegram(env, settings.telegram_token, "sendMessage", {
		chat_id: settings.telegram_chat_id,
		text,
		link_preview_options: { is_disabled: true },
		reply_markup: {
			inline_keyboard: [
				[{ text: "Open the inbox", url: inboxUrl(env, section) }],
			],
		},
	});

/** Tell the editor in Telegram about a new item. A failure here never fails the visitor's form. */
async function notify(env, section, row) {
	try {
		const settings = await readSettings(env);
		if (
			!settings.telegram_token ||
			!settings.telegram_chat_id ||
			!announced(settings).includes(section)
		)
			return;
		const notice = NOTICES[section];
		const lines = [
			notice.title,
			"",
			...notice.fields
				.filter(([, key]) => row[key])
				.map(([label, key]) => `${label}: ${row[key]}`),
		];
		if (notice.list) lines.push("", ...notice.list(row));
		const body = notice.body && row[notice.body];
		if (body)
			lines.push("", body.length > 1500 ? `${body.slice(0, 1500)}…` : body);
		const sent = await sendNotice(env, settings, lines.join("\n"), section);
		if (!sent.ok)
			console.error("Telegram notification failed:", sent.description);
	} catch (error) {
		console.error(error);
	}
}

/** What the admin page may know about the Telegram setup. The bot token never leaves the Worker. */
function telegramView(settings) {
	const { telegram_bot: bot, telegram_code: code } = settings;
	return {
		bot: settings.telegram_token ? bot : null,
		chat: settings.telegram_chat_id
			? settings.telegram_chat_name || "Connected"
			: null,
		// Opening this link and pressing Start sends the bot "/start <code>", which is how the chat is found.
		link:
			settings.telegram_token && bot && code
				? `https://t.me/${bot}?start=${code}`
				: null,
		events: announced(settings),
	};
}

const settingsView = (settings) => ({ telegram: telegramView(settings) });

async function adminSettings(request, env, reply, area, action) {
	const method = request.method;
	const settings = await readSettings(env);
	const view = async () => reply(settingsView(await readSettings(env)));

	if (!area && method === "GET") return reply(settingsView(settings));
	if (area !== "telegram") return reply({ error: "Not found" }, 404);

	if (!action && method === "DELETE") {
		await writeSettings(env, {
			telegram_token: null,
			telegram_bot: null,
			telegram_code: null,
			telegram_chat_id: null,
			telegram_chat_name: null,
		});
		return view();
	}

	if (!action && method === "POST") {
		const body = await request.json().catch(() => ({}));
		const changes = {};
		if (Array.isArray(body?.events))
			changes.telegram_events = JSON.stringify(
				body.events.filter((key) => NOTICES[key]),
			);
		if (typeof body?.token === "string") {
			const token = body.token.trim();
			if (!BOT_TOKEN.test(token))
				return reply(
					{
						error:
							"This does not look like a bot token. Copy the whole token that BotFather gave you.",
					},
					400,
				);
			const me = await telegram(env, token, "getMe");
			if (!me.ok)
				return reply(
					{
						error:
							"Telegram did not accept this token. Check it with BotFather and try again.",
					},
					400,
				);
			// A new bot has not met the editor yet, so the chat is asked for again.
			Object.assign(changes, {
				telegram_token: token,
				telegram_bot: me.result.username,
				telegram_code: randomId(),
				telegram_chat_id: null,
				telegram_chat_name: null,
			});
		}
		if (Object.keys(changes).length) await writeSettings(env, changes);
		return view();
	}

	if (method !== "POST" || !settings.telegram_token)
		return reply({ error: "Save the bot token first." }, 400);

	if (action === "connect") {
		// The editor opened the bot through the link with the code and pressed Start; find that message.
		const updates = await telegram(env, settings.telegram_token, "getUpdates", {
			limit: 100,
			allowed_updates: ["message"],
		});
		if (!updates.ok)
			return reply(
				{
					error: `Telegram answered: ${updates.description ?? "unknown error"}`,
				},
				502,
			);
		const start = updates.result.findLast(
			(update) =>
				update.message?.text?.trim() === `/start ${settings.telegram_code}`,
		);
		if (!start)
			return reply(
				{
					error:
						"The bot has not heard from you yet. Open it with the button, press Start in Telegram, then press Connect again.",
				},
				409,
			);
		const chat = start.message.chat;
		const name =
			[chat.first_name, chat.last_name].filter(Boolean).join(" ") ||
			chat.title ||
			(chat.username ? `@${chat.username}` : "Connected");
		const connected = { ...settings, telegram_chat_id: String(chat.id) };
		const hello = await sendNotice(
			env,
			connected,
			"Connected. New messages, product requests, patient referrals, device registrations and comments on tadawilifetech.com will be announced here.",
		);
		if (!hello.ok)
			return reply(
				{ error: `Telegram answered: ${hello.description ?? "unknown error"}` },
				502,
			);
		await writeSettings(env, {
			telegram_chat_id: chat.id,
			telegram_chat_name: name,
		});
		return view();
	}

	if (action === "test") {
		if (!settings.telegram_chat_id)
			return reply({ error: "Connect your Telegram first." }, 400);
		const sent = await sendNotice(
			env,
			settings,
			"Test from the Tadawi Life Tech inbox. Notifications are working.",
		);
		if (!sent.ok)
			return reply(
				{ error: `Telegram answered: ${sent.description ?? "unknown error"}` },
				502,
			);
		return reply({ ok: true });
	}
	return reply({ error: "Not found" }, 404);
}

/* ---------- Shared ---------- */

const randomId = () => crypto.randomUUID().replaceAll("-", "");

/* The site's own security check ("Verify you are human"), the same as on sbc.om.
 *
 * The Worker hands out a challenge: a random value, the time, and a difficulty, signed so that it cannot be
 * made up. The visitor's browser has to find a number that, hashed together with the challenge, gives a
 * hash starting with that many zero bits: a fraction of a second of work for one visitor, real cost for a
 * script sending thousands. The answer is accepted once, for half an hour after the challenge was issued.
 * It keeps simple bots and scripts out, together with the hidden field and the hourly limits. It does not
 * try to tell a person from a full browser driven by a program. */
const CAPTCHA_BITS = 16;
const CAPTCHA_LIFE = 30 * 60 * 1000;
/** An answer: challenge id, time, difficulty, signature, the number found. */
const CAPTCHA = /^[a-f0-9]{32}\.\d{1,15}\.\d{1,3}\.[a-f0-9]{64}\.\d{1,12}$/;
const hex = (buffer) =>
	[...new Uint8Array(buffer)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");

/** The key that signs challenges: made once, kept in the settings table. */
let captchaKey;
async function signChallenge(env, text) {
	if (!captchaKey) {
		await env.DB.prepare(
			"INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
		)
			.bind("captcha_key", randomId() + randomId())
			.run();
		const secret = await env.DB.prepare(
			"SELECT value FROM settings WHERE key = ?",
		)
			.bind("captcha_key")
			.first("value");
		captchaKey = await crypto.subtle.importKey(
			"raw",
			new TextEncoder().encode(secret),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["sign"],
		);
	}
	return hex(
		await crypto.subtle.sign(
			"HMAC",
			captchaKey,
			new TextEncoder().encode(text),
		),
	);
}

async function newChallenge(env) {
	const body = `${randomId()}.${Date.now()}.${CAPTCHA_BITS}`;
	return `${body}.${await signChallenge(env, body)}`;
}

/** True when `token` is a challenge of ours, still valid, solved, and not used before. */
async function passedCaptcha(token, env) {
	if (!CAPTCHA.test(token)) return false;
	const [nonce, issued, bits, signature, answer] = token.split(".");
	const age = Date.now() - Number(issued);
	if (!(age >= 0 && age < CAPTCHA_LIFE) || Number(bits) < CAPTCHA_BITS)
		return false;
	const body = `${nonce}.${issued}.${bits}`;
	if (signature !== (await signChallenge(env, body))) return false;

	// The work: the hash of the challenge and the answer starts with enough zero bits
	const hash = new DataView(
		await crypto.subtle.digest(
			"SHA-256",
			new TextEncoder().encode(`${body}.${signature}:${answer}`),
		),
	);
	const zeros = hash.getUint32(0)
		? Math.clz32(hash.getUint32(0))
		: 32 + Math.clz32(hash.getUint32(4));
	if (zeros < Number(bits)) return false;

	// One answer, one use. Old rows are cleared on the way.
	const [, used] = await env.DB.batch([
		env.DB.prepare("DELETE FROM captcha_used WHERE expires < ?").bind(
			Date.now(),
		),
		env.DB.prepare(
			"INSERT OR IGNORE INTO captcha_used (nonce, expires) VALUES (?, ?)",
		).bind(nonce, Number(issued) + CAPTCHA_LIFE),
	]);
	return used.meta.changes === 1;
}

/** True when the request carries a GitHub token whose owner can push to GITHUB_REPO. */
async function isEditor(request, env) {
	const token = (request.headers.get("Authorization") ?? "").match(
		/^Bearer\s+(\S+)$/i,
	)?.[1];
	if (!token) return false;

	const key = await sha256(token);
	const hit = verified.get(key);
	if (hit && hit > Date.now()) return true;

	const response = await fetch(
		`${env.GITHUB_API || "https://api.github.com"}/repos/${env.GITHUB_REPO}`,
		{
			headers: {
				authorization: `Bearer ${token}`,
				accept: "application/vnd.github+json",
				"user-agent": "tadawi-site-worker",
			},
		},
	);
	if (!response.ok) return false;
	const repo = await response.json();
	if (!repo?.permissions?.push) return false;

	verified.set(key, Date.now() + VERIFY_TTL);
	return true;
}

const hashIp = (request, env) =>
	sha256(`${request.headers.get("CF-Connecting-IP") ?? ""}|${env.GITHUB_REPO}`);

async function sha256(text) {
	return hex(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
	);
}
