/**
 * The site's backend: the Cloudflare Worker in /site-worker. It stores what visitors send (contact messages,
 * product requests, referrals and device registrations) for the admin inbox at /admin/inbox.html, and
 * announces each one in Telegram.
 *
 * Every form carries the site's own security check, the same as on sbc.om: the Worker hands out a
 * challenge (GET /captcha) and the browser finds a number that, hashed with it, starts with enough zero
 * bits. A fraction of a second for one visitor, real cost for a script sending thousands.
 */
export const SITE_API: string =
	import.meta.env.PUBLIC_SITE_API ||
	"https://tadawi-site.miladsoft.workers.dev";

export type SiteRoute = "messages" | "orders" | "referrals" | "registrations";

/** How a submission went, so the form can say the right thing. */
export type SendOutcome = "ok" | "invalid" | "captcha" | "limit" | "error";

export async function sendToSite(
	route: SiteRoute,
	body: Record<string, unknown>,
): Promise<SendOutcome> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 15000);
	try {
		const response = await fetch(`${SITE_API}/${route}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			signal: controller.signal,
		});
		if (response.ok) return "ok";
		if (response.status === 400) return "invalid";
		if (response.status === 403) return "captcha";
		if (response.status === 429) return "limit";
		return "error";
	} catch {
		return "error";
	} finally {
		clearTimeout(timer);
	}
}

/* ---------- The security check ---------- */

/* SHA-256, for the work. Returns the first two 32-bit words of the hash, enough to count its zero bits.
 * Written out by hand because crypto.subtle is asynchronous and far slower for tens of thousands of tries. */
const K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
	0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
	0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
	0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
	0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
	0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
	0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
	0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
	0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const W = new Uint32Array(64);

function hashHead(text: string): [number, number] {
	const length = text.length; // The text is plain ASCII, one byte a character
	const total = ((length + 72) >> 6) << 6;
	const bytes = new Uint8Array(total);
	for (let i = 0; i < length; i++) bytes[i] = text.charCodeAt(i);
	bytes[length] = 0x80;
	const bits = length * 8;
	bytes[total - 4] = bits >>> 24;
	bytes[total - 3] = bits >>> 16;
	bytes[total - 2] = bits >>> 8;
	bytes[total - 1] = bits;
	let h0 = 0x6a09e667,
		h1 = 0xbb67ae85,
		h2 = 0x3c6ef372,
		h3 = 0xa54ff53a,
		h4 = 0x510e527f,
		h5 = 0x9b05688c,
		h6 = 0x1f83d9ab,
		h7 = 0x5be0cd19;
	for (let o = 0; o < total; o += 64) {
		for (let i = 0; i < 16; i++)
			W[i] =
				(bytes[o + 4 * i] << 24) |
				(bytes[o + 4 * i + 1] << 16) |
				(bytes[o + 4 * i + 2] << 8) |
				bytes[o + 4 * i + 3];
		for (let i = 16; i < 64; i++) {
			const x = W[i - 15],
				y = W[i - 2];
			W[i] =
				(W[i - 16] +
					(((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) +
					W[i - 7] +
					(((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) |
				0;
		}
		let a = h0,
			b = h1,
			c = h2,
			d = h3,
			e = h4,
			f = h5,
			g = h6,
			h = h7;
		for (let i = 0; i < 64; i++) {
			const t1 =
				(h +
					(((e >>> 6) | (e << 26)) ^
						((e >>> 11) | (e << 21)) ^
						((e >>> 25) | (e << 7))) +
					((e & f) ^ (~e & g)) +
					K[i] +
					W[i]) |
				0;
			const t2 =
				((((a >>> 2) | (a << 30)) ^
					((a >>> 13) | (a << 19)) ^
					((a >>> 22) | (a << 10))) +
					((a & b) ^ (a & c) ^ (b & c))) |
				0;
			h = g;
			g = f;
			f = e;
			e = (d + t1) | 0;
			d = c;
			c = b;
			b = a;
			a = (t1 + t2) | 0;
		}
		h0 = (h0 + a) | 0;
		h1 = (h1 + b) | 0;
		h2 = (h2 + c) | 0;
		h3 = (h3 + d) | 0;
		h4 = (h4 + e) | 0;
		h5 = (h5 + f) | 0;
		h6 = (h6 + g) | 0;
		h7 = (h7 + h) | 0;
	}
	return [h0 >>> 0, h1 >>> 0];
}

/** Find the number that solves `challenge`. Works in short slices, so the page stays smooth meanwhile. */
function solve(challenge: string): Promise<string> {
	return new Promise((resolve) => {
		const bits = Number(challenge.split(".")[2]);
		let n = 0;
		const slice = () => {
			const until = performance.now() + 10;
			do {
				for (let i = 0; i < 256; i++, n++) {
					const [first, second] = hashHead(`${challenge}:${n}`);
					if ((first ? Math.clz32(first) : 32 + Math.clz32(second)) >= bits)
						return resolve(`${challenge}.${n}`);
				}
			} while (performance.now() < until);
			setTimeout(slice, 0);
		};
		slice();
	});
}

/** A fresh answer for the security check: asks the Worker for a challenge and solves it. */
export async function prepareCaptcha(): Promise<string> {
	const response = await fetch(`${SITE_API}/captcha`);
	if (!response.ok) throw new Error("captcha");
	const { challenge } = (await response.json()) as { challenge: string };
	return solve(challenge);
}

/** When an answer was issued, in milliseconds since 1970 (its second part). */
export const captchaIssued = (token: string): number =>
	Number(token.split(".")[1]);
