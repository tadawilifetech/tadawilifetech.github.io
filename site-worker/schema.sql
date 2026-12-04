-- Everything visitors send to tadawilifetech.com, kept in the D1 database "tadawi-site".
-- Apply with: npx wrangler d1 execute tadawi-site --remote --file schema.sql
-- Every statement is "IF NOT EXISTS", so applying it again changes nothing.

-- Messages from the contact form.
CREATE TABLE IF NOT EXISTS messages (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	created_at TEXT NOT NULL,          -- ISO 8601, UTC
	lang TEXT NOT NULL DEFAULT 'en',   -- the language of the page it was sent from: en, ar or fa
	name TEXT NOT NULL,
	email TEXT NOT NULL DEFAULT '',
	phone TEXT NOT NULL DEFAULT '',
	subject TEXT NOT NULL DEFAULT '',
	message TEXT NOT NULL,
	read INTEGER NOT NULL DEFAULT 0,   -- 0 = unread, 1 = read
	ip_hash TEXT NOT NULL DEFAULT ''   -- salted hash of the visitor's IP, for rate limiting only
);
CREATE INDEX IF NOT EXISTS messages_created_at ON messages (created_at);
CREATE INDEX IF NOT EXISTS messages_ip_hash ON messages (ip_hash, created_at);

-- Product requests: the cart, sent with the visitor's contact details.
CREATE TABLE IF NOT EXISTS orders (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	created_at TEXT NOT NULL,
	lang TEXT NOT NULL DEFAULT 'en',
	name TEXT NOT NULL,
	phone TEXT NOT NULL,
	email TEXT NOT NULL DEFAULT '',
	city TEXT NOT NULL DEFAULT '',
	note TEXT NOT NULL DEFAULT '',
	items TEXT NOT NULL,               -- JSON: [{ title, url, quantity, price }], as the cart showed them
	total TEXT NOT NULL DEFAULT '',    -- the estimated total from those prices, such as "315.00 OMR"
	read INTEGER NOT NULL DEFAULT 0,
	ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS orders_created_at ON orders (created_at);
CREATE INDEX IF NOT EXISTS orders_ip_hash ON orders (ip_hash, created_at);

-- Patient referrals from the Healthcare Professionals page.
CREATE TABLE IF NOT EXISTS referrals (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	created_at TEXT NOT NULL,
	lang TEXT NOT NULL DEFAULT 'en',
	doctor TEXT NOT NULL DEFAULT '',
	clinic TEXT NOT NULL DEFAULT '',
	patient_name TEXT NOT NULL,
	patient_mobile TEXT NOT NULL,
	services TEXT NOT NULL,            -- the products and services asked for, comma-separated
	notes TEXT NOT NULL DEFAULT '',
	read INTEGER NOT NULL DEFAULT 0,
	ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS referrals_created_at ON referrals (created_at);
CREATE INDEX IF NOT EXISTS referrals_ip_hash ON referrals (ip_hash, created_at);

-- Device registrations. A row exists only if the patient agreed to the consent statement on the form.
CREATE TABLE IF NOT EXISTS registrations (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	created_at TEXT NOT NULL,
	lang TEXT NOT NULL DEFAULT 'en',
	full_name TEXT NOT NULL,
	mobile TEXT NOT NULL,
	email TEXT NOT NULL DEFAULT '',
	dob TEXT NOT NULL DEFAULT '',
	gender TEXT NOT NULL DEFAULT '',
	height TEXT NOT NULL DEFAULT '',
	weight TEXT NOT NULL DEFAULT '',
	country TEXT NOT NULL DEFAULT '',
	city TEXT NOT NULL DEFAULT '',
	brand TEXT NOT NULL DEFAULT '',
	device_type TEXT NOT NULL,
	model TEXT NOT NULL,
	serial TEXT NOT NULL DEFAULT '',
	purchase_date TEXT NOT NULL DEFAULT '',
	read INTEGER NOT NULL DEFAULT 0,
	ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS registrations_created_at ON registrations (created_at);
CREATE INDEX IF NOT EXISTS registrations_ip_hash ON registrations (ip_hash, created_at);

-- Settings chosen in the admin inbox, such as the Telegram bot that announces new items.
CREATE TABLE IF NOT EXISTS settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL
);

-- Answers of the site's security check that were already used, so each works once.
CREATE TABLE IF NOT EXISTS captcha_used (
	nonce TEXT PRIMARY KEY,
	expires INTEGER NOT NULL           -- milliseconds since 1970; rows older than this are deleted
);
