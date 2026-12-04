import { type SendOutcome, sendToSite } from "@utils/site-api";
import { type FormEvent, useState } from "react";
import { MdCheckCircle, MdSend } from "react-icons/md";
import { failText, formText } from "./form-text";
import HumanCheck from "./HumanCheck";

/**
 * The long forms: physician referrals (POST /referrals) and device registrations (POST /registrations).
 * They go to the site's Cloudflare Worker, which keeps them for the admin inbox and announces them in
 * Telegram. Field names are the Worker's column names (patient_name, device_type, …).
 */

export type FormField = {
	name: string;
	label: string;
	type:
		| "text"
		| "tel"
		| "email"
		| "date"
		| "number"
		| "radio"
		| "checkboxes"
		| "select"
		| "consent"
		| "textarea";
	required?: boolean;
	options?: string[];
	placeholder?: string;
	suffix?: string;
	/** Grid span on md+ screens */
	wide?: boolean;
};

export type FormSection = { title: string; fields: FormField[] };

interface Props {
	route: "referrals" | "registrations";
	locale: string;
	sections: FormSection[];
	submitLabel: string;
	thankYou: {
		title: string;
		lines: string[];
		link?: { href: string; label: string };
	};
	labels: {
		required: string;
		again: string;
	};
}

type Values = Record<string, string | string[] | boolean>;

export default function SmartForm({
	route,
	locale,
	sections,
	submitLabel,
	thankYou,
	labels,
}: Props) {
	const common = formText(locale);
	const [values, setValues] = useState<Values>({});
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [trap, setTrap] = useState("");
	const [captcha, setCaptcha] = useState<string | null>(null);
	const [captchaRound, setCaptchaRound] = useState(0);
	const [sending, setSending] = useState(false);
	const [fail, setFail] = useState<Exclude<SendOutcome, "ok"> | null>(null);
	const [sent, setSent] = useState(false);
	const fields = sections.flatMap((s) => s.fields);

	const set = (name: string, v: string | string[] | boolean) => {
		setValues((prev) => ({ ...prev, [name]: v }));
		setErrors((e) => ({ ...e, [name]: "" }));
	};

	const isEmpty = (f: FormField) => {
		const v = values[f.name];
		if (f.type === "consent") return v !== true;
		if (Array.isArray(v)) return v.length === 0;
		return !v || !String(v).trim();
	};

	/** What the Worker gets: text trimmed, ticked options joined, the consent as true. */
	const payload = () =>
		Object.fromEntries(
			fields.map((f) => {
				const v = values[f.name];
				if (f.type === "consent") return [f.name, v === true];
				return [
					f.name,
					Array.isArray(v) ? v.join(", ") : String(v ?? "").trim(),
				];
			}),
		);

	async function onSubmit(e: FormEvent) {
		e.preventDefault();
		const problems: Record<string, string> = {};
		for (const f of fields)
			if (f.required && isEmpty(f)) problems[f.name] = labels.required;
		const email = fields.find((f) => f.type === "email");
		if (
			email &&
			values[email.name] &&
			!/^\S+@\S+\.\S+$/.test(String(values[email.name]).trim())
		)
			problems[email.name] = common.fail.invalid;
		setErrors(problems);
		if (Object.keys(problems).length) {
			document
				.querySelector(`[name="${Object.keys(problems)[0]}"]`)
				?.scrollIntoView({ behavior: "smooth", block: "center" });
			return;
		}
		if (!captcha) return setFail("captcha");

		setSending(true);
		setFail(null);
		const outcome = await sendToSite(route, {
			...payload(),
			lang: locale,
			captcha,
			hp_leave_empty: trap,
		});
		setSending(false);
		setCaptchaRound((n) => n + 1); // An answer works once
		if (outcome !== "ok") return setFail(outcome);
		setSent(true);
		setValues({});
	}

	if (sent) {
		return (
			<div
				className="card-base p-7 md:p-10 text-center flex flex-col items-center gap-3 assessment-step"
				role="status"
			>
				<span className="grid place-items-center w-16 h-16 rounded-full bg-[#0a7f5a]/10 text-[#0a7f5a] text-4xl">
					<MdCheckCircle aria-hidden="true" />
				</span>
				<h2 className="text-xl md:text-2xl font-extrabold text-90">
					{thankYou.title}
				</h2>
				{thankYou.lines.map((l) => (
					<p key={l} className="text-75 max-w-xl leading-relaxed">
						{l}
					</p>
				))}
				<div className="flex flex-wrap justify-center gap-2 mt-2">
					{thankYou.link && (
						<a href={thankYou.link.href} className="btn-grad">
							{thankYou.link.label}
						</a>
					)}
					<button
						type="button"
						className="btn-soft"
						onClick={() => setSent(false)}
					>
						{labels.again}
					</button>
				</div>
			</div>
		);
	}

	return (
		<form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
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
			{sections.map((section, si) => (
				<fieldset key={section.title} className="card-base p-5 md:p-7">
					<legend className="sr-only">{section.title}</legend>
					<h3 className="flex items-center gap-2.5 text-base font-extrabold text-90 mb-4">
						<span className="grid place-items-center w-7 h-7 rounded-lg bg-[var(--primary)] text-white text-xs">
							{si + 1}
						</span>
						{section.title}
					</h3>
					<div className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-4">
						{section.fields.map((f) => {
							const error = errors[f.name];
							const label = (
								<span className="field-label">
									{f.label}
									{f.required && (
										<span className="text-[var(--accent-red)]"> *</span>
									)}
								</span>
							);
							const wide =
								f.wide ||
								["radio", "checkboxes", "consent", "textarea"].includes(f.type);
							return (
								<div key={f.name} className={wide ? "md:col-span-2" : ""}>
									{f.type === "consent" ? (
										<label className="choice choice--check">
											<input
												type="checkbox"
												name={f.name}
												checked={values[f.name] === true}
												onChange={(e) => set(f.name, e.target.checked)}
											/>
											<span className="choice-mark" />
											<span>
												{f.label}
												{f.required && (
													<span className="text-[var(--accent-red)]"> *</span>
												)}
											</span>
										</label>
									) : f.type === "radio" || f.type === "checkboxes" ? (
										<>
											{label}
											<div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
												{f.options?.map((o) => {
													const current = values[f.name];
													const checked =
														f.type === "radio"
															? current === o
															: Array.isArray(current) && current.includes(o);
													return (
														<label
															key={o}
															className={`choice ${f.type === "checkboxes" ? "choice--check" : ""}`}
														>
															<input
																type={f.type === "radio" ? "radio" : "checkbox"}
																name={f.name}
																checked={checked}
																onChange={() => {
																	if (f.type === "radio") set(f.name, o);
																	else {
																		const arr = Array.isArray(current)
																			? current
																			: [];
																		set(
																			f.name,
																			checked
																				? arr.filter((x) => x !== o)
																				: [...arr, o],
																		);
																	}
																}}
															/>
															<span className="choice-mark" />
															{o}
														</label>
													);
												})}
											</div>
										</>
									) : f.type === "select" ? (
										<label className="block">
											{label}
											<select
												name={f.name}
												className="field-input"
												value={String(values[f.name] ?? "")}
												onChange={(e) => set(f.name, e.target.value)}
												aria-invalid={Boolean(error)}
											>
												<option value="" />
												{f.options?.map((o) => (
													<option key={o} value={o}>
														{o}
													</option>
												))}
											</select>
										</label>
									) : f.type === "textarea" ? (
										<label className="block">
											{label}
											<textarea
												name={f.name}
												className="field-input"
												maxLength={3000}
												value={String(values[f.name] ?? "")}
												onChange={(e) => set(f.name, e.target.value)}
												placeholder={f.placeholder}
												aria-invalid={Boolean(error)}
											/>
										</label>
									) : (
										<label className="block">
											{label}
											<span className="relative block">
												<input
													name={f.name}
													type={f.type}
													inputMode={
														f.type === "tel"
															? "tel"
															: f.type === "number"
																? "decimal"
																: undefined
													}
													dir={
														["tel", "email", "number", "date"].includes(f.type)
															? "ltr"
															: undefined
													}
													className="field-input"
													maxLength={
														f.type === "email"
															? 200
															: f.type === "tel"
																? 40
																: 80
													}
													value={String(values[f.name] ?? "")}
													onChange={(e) => set(f.name, e.target.value)}
													placeholder={f.placeholder}
													aria-invalid={Boolean(error)}
												/>
												{f.suffix && (
													<span className="absolute top-1/2 -translate-y-1/2 end-4 text-sm font-bold text-50 pointer-events-none">
														{f.suffix}
													</span>
												)}
											</span>
										</label>
									)}
									{error && <p className="field-error">{error}</p>}
								</div>
							);
						})}
					</div>
				</fieldset>
			))}

			<div className="card-base p-5 md:p-6 flex flex-col gap-4">
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
					<HumanCheck
						locale={locale}
						onChange={setCaptcha}
						resetKey={captchaRound}
					/>
					<button
						type="submit"
						className="btn-grad shrink-0"
						disabled={sending}
					>
						<MdSend className="rtl:rotate-180" aria-hidden="true" />{" "}
						{sending ? common.sending : submitLabel}
					</button>
				</div>
				{fail && (
					<p className="form-fail" role="alert">
						{failText(locale, fail)}
					</p>
				)}
			</div>
		</form>
	);
}
