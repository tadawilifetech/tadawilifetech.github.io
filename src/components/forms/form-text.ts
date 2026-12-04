import { WHATSAPP_PHONE_DISPLAY } from "@utils/contact";
import type { SendOutcome } from "@utils/site-api";

type Locale = "en" | "ar" | "fa";

/** The words every form on the site shares: the security check, sending, and what went wrong. */
const TEXT = {
	en: {
		required: "Required",
		optional: "optional",
		sending: "Sending…",
		check: {
			idle: "Verify you are human",
			working: "Checking…",
			done: "Verified",
			failed: "Could not verify. Tap to try again.",
		},
		fail: {
			invalid:
				"Please check the required fields and the email address, then send again.",
			captcha: "Please tick the security check, then send again.",
			limit: `You have sent several requests in the last hour. Please try again later, or reach us on WhatsApp at ${WHATSAPP_PHONE_DISPLAY}.`,
			error: `We could not send this. Please try again, or reach us on WhatsApp at ${WHATSAPP_PHONE_DISPLAY}.`,
		},
		orWhatsapp: "Prefer WhatsApp?",
		whatsapp: "Chat with us",
	},
	ar: {
		required: "مطلوب",
		optional: "اختياري",
		sending: "جارٍ الإرسال…",
		check: {
			idle: "تحقّق من أنك إنسان",
			working: "جارٍ التحقق…",
			done: "تم التحقق",
			failed: "تعذّر التحقق. اضغط للمحاولة مرة أخرى.",
		},
		fail: {
			invalid: "تحقّق من الحقول المطلوبة ومن البريد الإلكتروني، ثم أعد الإرسال.",
			captcha: "ضع علامة على التحقق الأمني، ثم أعد الإرسال.",
			limit: `أرسلت عدة طلبات خلال الساعة الماضية. حاول لاحقاً، أو تواصل معنا عبر واتساب على ${WHATSAPP_PHONE_DISPLAY}.`,
			error: `تعذّر الإرسال. حاول مرة أخرى، أو تواصل معنا عبر واتساب على ${WHATSAPP_PHONE_DISPLAY}.`,
		},
		orWhatsapp: "تفضّل واتساب؟",
		whatsapp: "تحدّث معنا",
	},
	fa: {
		required: "الزامی",
		optional: "اختیاری",
		sending: "در حال ارسال…",
		check: {
			idle: "تأیید کنید که ربات نیستید",
			working: "در حال بررسی…",
			done: "تأیید شد",
			failed: "تأیید نشد. برای تلاش دوباره بزنید.",
		},
		fail: {
			invalid: "لطفاً فیلدهای الزامی و ایمیل را بررسی کنید و دوباره ارسال کنید.",
			captcha: "لطفاً ابتدا تأیید امنیتی را بزنید و دوباره ارسال کنید.",
			limit: `در یک ساعت گذشته چند درخواست فرستاده‌اید. لطفاً کمی بعد دوباره تلاش کنید یا در واتساپ با ${WHATSAPP_PHONE_DISPLAY} در تماس باشید.`,
			error: `ارسال انجام نشد. لطفاً دوباره تلاش کنید یا در واتساپ با ${WHATSAPP_PHONE_DISPLAY} در تماس باشید.`,
		},
		orWhatsapp: "واتساپ را ترجیح می‌دهید؟",
		whatsapp: "گفتگو با ما",
	},
} as const;

export type FormText = (typeof TEXT)[Locale];

export const formText = (locale: string): FormText =>
	TEXT[(locale in TEXT ? locale : "en") as Locale];

/** The sentence for a failed submission. */
export const failText = (
	locale: string,
	outcome: Exclude<SendOutcome, "ok">,
): string => formText(locale).fail[outcome];
