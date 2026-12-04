import { buildWhatsAppUrl } from "@utils/contact";
import { type SendOutcome, sendToSite } from "@utils/site-api";
import { type FormEvent, useState } from "react";
import { FaWhatsapp } from "react-icons/fa6";
import { MdCheckCircle, MdSend } from "react-icons/md";
import { failText, formText } from "./form-text";
import HumanCheck from "./HumanCheck";

/** The contact form. It goes to the site's Cloudflare Worker (POST /messages) and on to the admin inbox. */

const TEXT = {
	en: {
		title: "Send us a message",
		lead: "We usually reply within one working day.",
		name: "Full name",
		namePh: "Your name",
		phone: "Phone",
		email: "Email",
		either: "Give a phone number or an email so we can reply.",
		subject: "Subject",
		subjectPh: "How can we help?",
		message: "Message",
		messagePh: "Write your message…",
		send: "Send message",
		doneTitle: "Message sent",
		doneText: "Thank you. Our team will get back to you shortly.",
		again: "Send another message",
	},
	ar: {
		title: "أرسل لنا رسالة",
		lead: "نرد عادةً خلال يوم عمل واحد.",
		name: "الاسم الكامل",
		namePh: "اسمك",
		phone: "الهاتف",
		email: "البريد الإلكتروني",
		either: "أدخل رقم هاتف أو بريداً إلكترونياً لنتمكن من الرد.",
		subject: "الموضوع",
		subjectPh: "كيف يمكننا مساعدتك؟",
		message: "الرسالة",
		messagePh: "اكتب رسالتك…",
		send: "إرسال الرسالة",
		doneTitle: "تم إرسال رسالتك",
		doneText: "شكراً لك. سيتواصل معك فريقنا قريباً.",
		again: "إرسال رسالة أخرى",
	},
	fa: {
		title: "برای ما پیام بفرستید",
		lead: "معمولاً ظرف یک روز کاری پاسخ می‌دهیم.",
		name: "نام کامل",
		namePh: "نام شما",
		phone: "تلفن",
		email: "ایمیل",
		either: "برای پاسخ، شماره تلفن یا ایمیل خود را وارد کنید.",
		subject: "موضوع",
		subjectPh: "چطور می‌توانیم کمک کنیم؟",
		message: "پیام",
		messagePh: "پیام خود را بنویسید…",
		send: "ارسال پیام",
		doneTitle: "پیام شما ارسال شد",
		doneText: "سپاسگزاریم. تیم ما به‌زودی با شما تماس می‌گیرد.",
		again: "ارسال پیام دیگر",
	},
} as const;

type Field = "name" | "phone" | "email" | "subject" | "message";
const EMPTY: Record<Field, string> = {
	name: "",
	phone: "",
	email: "",
	subject: "",
	message: "",
};

export default function ContactForm({ locale = "en" }: { locale?: string }) {
	const t = TEXT[(locale in TEXT ? locale : "en") as keyof typeof TEXT];
	const common = formText(locale);
	const [values, setValues] = useState(EMPTY);
	const [trap, setTrap] = useState("");
	const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
	const [captcha, setCaptcha] = useState<string | null>(null);
	const [captchaRound, setCaptchaRound] = useState(0);
	const [sending, setSending] = useState(false);
	const [fail, setFail] = useState<Exclude<SendOutcome, "ok"> | null>(null);
	const [sent, setSent] = useState(false);

	const set = (field: Field) => (value: string) => {
		setValues((v) => ({ ...v, [field]: value }));
		setErrors((e) => ({
			...e,
			[field]: undefined,
			...(field === "phone" || field === "email"
				? { phone: undefined, email: undefined }
				: {}),
		}));
	};

	async function onSubmit(event: FormEvent) {
		event.preventDefault();
		const v = Object.fromEntries(
			Object.entries(values).map(([k, x]) => [k, x.trim()]),
		) as Record<Field, string>;
		const problems: Partial<Record<Field, string>> = {};
		if (!v.name) problems.name = common.required;
		if (!v.message) problems.message = common.required;
		if (!v.phone && !v.email) problems.phone = problems.email = t.either;
		if (v.email && !/^\S+@\S+\.\S+$/.test(v.email))
			problems.email = common.fail.invalid;
		setErrors(problems);
		if (Object.keys(problems).length) {
			document
				.querySelector<HTMLElement>(`#contact-${Object.keys(problems)[0]}`)
				?.focus();
			return;
		}
		if (!captcha) return setFail("captcha");

		setSending(true);
		setFail(null);
		const outcome = await sendToSite("messages", {
			...v,
			lang: locale,
			captcha,
			hp_leave_empty: trap,
		});
		setSending(false);
		setCaptchaRound((n) => n + 1); // An answer works once
		if (outcome === "ok") {
			setSent(true);
			setValues(EMPTY);
		} else setFail(outcome);
	}

	if (sent) {
		return (
			<div className="flex flex-col items-start gap-3 py-2" role="status">
				<span className="grid place-items-center w-12 h-12 rounded-full bg-[#0a7f5a]/10 text-[#0a7f5a] text-3xl">
					<MdCheckCircle aria-hidden="true" />
				</span>
				<h2 className="text-xl font-extrabold text-90">{t.doneTitle}</h2>
				<p className="text-75 leading-relaxed">{t.doneText}</p>
				<button
					type="button"
					className="btn-soft mt-2"
					onClick={() => setSent(false)}
				>
					{t.again}
				</button>
			</div>
		);
	}

	const input = (
		field: Field,
		label: string,
		type: string,
		extra: {
			placeholder?: string;
			required?: boolean;
			ltr?: boolean;
			auto?: string;
		} = {},
	) => (
		<label className="block min-w-0" htmlFor={`contact-${field}`}>
			<span className="field-label">
				{label}
				{extra.required && <span className="text-[var(--accent-red)]"> *</span>}
			</span>
			<input
				id={`contact-${field}`}
				name={field}
				type={type}
				className="field-input"
				value={values[field]}
				onChange={(e) => set(field)(e.target.value)}
				placeholder={extra.placeholder}
				autoComplete={extra.auto}
				dir={extra.ltr ? "ltr" : undefined}
				maxLength={field === "email" ? 200 : field === "phone" ? 40 : 200}
				aria-invalid={Boolean(errors[field])}
			/>
			{errors[field] && (
				<span className="field-error block">{errors[field]}</span>
			)}
		</label>
	);

	return (
		<form
			onSubmit={onSubmit}
			noValidate
			className="grid grid-cols-1 sm:grid-cols-2 gap-4"
		>
			<div className="sm:col-span-2 mb-1">
				<h2 className="text-xl font-extrabold text-90">{t.title}</h2>
				<p className="text-sm text-50 mt-1">{t.lead}</p>
			</div>
			<div className="form-trap" aria-hidden="true">
				<label>
					Leave this empty
					<input
						type="text"
						name="hp_leave_empty"
						tabIndex={-1}
						autoComplete="off"
						value={trap}
						onChange={(e) => setTrap(e.target.value)}
					/>
				</label>
			</div>
			{input("name", t.name, "text", {
				placeholder: t.namePh,
				required: true,
				auto: "name",
			})}
			{input("phone", t.phone, "tel", {
				placeholder: "+968",
				ltr: true,
				auto: "tel",
			})}
			{input("email", t.email, "email", {
				placeholder: "name@example.com",
				ltr: true,
				auto: "email",
			})}
			{input("subject", t.subject, "text", { placeholder: t.subjectPh })}
			<label className="block sm:col-span-2" htmlFor="contact-message">
				<span className="field-label">
					{t.message}
					<span className="text-[var(--accent-red)]"> *</span>
				</span>
				<textarea
					id="contact-message"
					name="message"
					rows={5}
					maxLength={5000}
					className="field-input"
					value={values.message}
					onChange={(e) => set("message")(e.target.value)}
					placeholder={t.messagePh}
					aria-invalid={Boolean(errors.message)}
				/>
				{errors.message && (
					<span className="field-error block">{errors.message}</span>
				)}
			</label>
			<div className="sm:col-span-2">
				<HumanCheck
					locale={locale}
					onChange={setCaptcha}
					resetKey={captchaRound}
				/>
			</div>
			{fail && (
				<p className="form-fail sm:col-span-2" role="alert">
					{failText(locale, fail)}
				</p>
			)}
			<div className="sm:col-span-2 flex flex-wrap items-center gap-x-5 gap-y-3 mt-1">
				<button type="submit" className="btn-grad" disabled={sending}>
					<MdSend className="rtl:rotate-180" aria-hidden="true" />{" "}
					{sending ? common.sending : t.send}
				</button>
				<span className="text-sm text-50">
					{common.orWhatsapp}{" "}
					<a
						href={buildWhatsAppUrl("")}
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex items-center gap-1 font-bold text-[#0d8a4b] dark:text-[#4ade80] hover:underline"
					>
						<FaWhatsapp aria-hidden="true" /> {common.whatsapp}
					</a>
				</span>
			</div>
		</form>
	);
}
