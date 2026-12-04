import { failText, formText } from "@components/forms/form-text";
import HumanCheck from "@components/forms/HumanCheck";
import {
	buildCartWhatsAppMessage,
	type CartItem,
	clearCart,
	getCartCount,
	getCartItems,
	getCartTotal,
	onCartUpdated,
	removeCartItem,
	updateCartItemQuantity,
} from "@utils/cart";
import { buildWhatsAppUrl } from "@utils/contact";
import { type SendOutcome, sendToSite } from "@utils/site-api";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaWhatsapp } from "react-icons/fa6";
import {
	MdAdd,
	MdArrowBack,
	MdCheckCircle,
	MdClose,
	MdDeleteOutline,
	MdOutlineShoppingCart,
	MdRemove,
	MdSend,
} from "react-icons/md";

/**
 * The cart in the navbar. The visitor collects products, then sends them to us as a product request
 * (POST /orders on the site's Cloudflare Worker), which lands in the admin inbox and in Telegram.
 * WhatsApp stays as a second way to send the same list.
 */

const TEXT = {
	en: {
		cart: "Cart",
		empty: "Your cart is empty.",
		lead: "Review the products, then send us your request.",
		request: "Request these products",
		clear: "Clear",
		total: "Estimated total",
		items: "Items",
		whatsapp: "Or send the list on WhatsApp",
		detailsTitle: "Your details",
		detailsLead:
			"We will call you to confirm availability, price and delivery.",
		name: "Full name",
		phone: "Phone",
		email: "Email",
		city: "City",
		note: "Note",
		notePh: "Anything we should know?",
		send: "Send request",
		back: "Back to cart",
		doneTitle: "Request sent",
		doneText:
			"Thank you. Our team will call you shortly to confirm your order.",
		close: "Close",
		remove: "Remove",
		less: "Decrease quantity",
		more: "Increase quantity",
	},
	ar: {
		cart: "السلة",
		empty: "السلة فارغة.",
		lead: "راجع المنتجات ثم أرسل لنا طلبك.",
		request: "اطلب هذه المنتجات",
		clear: "مسح",
		total: "الإجمالي التقديري",
		items: "القطع",
		whatsapp: "أو أرسل القائمة عبر واتساب",
		detailsTitle: "بياناتك",
		detailsLead: "سنتصل بك لتأكيد التوفر والسعر والتوصيل.",
		name: "الاسم الكامل",
		phone: "الهاتف",
		email: "البريد الإلكتروني",
		city: "المدينة",
		note: "ملاحظة",
		notePh: "هل هناك ما يجب أن نعرفه؟",
		send: "إرسال الطلب",
		back: "العودة إلى السلة",
		doneTitle: "تم إرسال طلبك",
		doneText: "شكراً لك. سيتصل بك فريقنا قريباً لتأكيد طلبك.",
		close: "إغلاق",
		remove: "إزالة",
		less: "إنقاص الكمية",
		more: "زيادة الكمية",
	},
	fa: {
		cart: "سبد خرید",
		empty: "سبد خرید خالی است.",
		lead: "محصولات را بررسی کنید و درخواست خود را بفرستید.",
		request: "درخواست این محصولات",
		clear: "پاک کردن",
		total: "مجموع تقریبی",
		items: "تعداد اقلام",
		whatsapp: "یا فهرست را در واتساپ بفرستید",
		detailsTitle: "مشخصات شما",
		detailsLead: "برای تأیید موجودی، قیمت و ارسال با شما تماس می‌گیریم.",
		name: "نام کامل",
		phone: "تلفن",
		email: "ایمیل",
		city: "شهر",
		note: "توضیحات",
		notePh: "نکته‌ای هست که باید بدانیم؟",
		send: "ارسال درخواست",
		back: "بازگشت به سبد",
		doneTitle: "درخواست شما ارسال شد",
		doneText: "سپاسگزاریم. تیم ما به‌زودی برای تأیید سفارش با شما تماس می‌گیرد.",
		close: "بستن",
		remove: "حذف",
		less: "کم کردن",
		more: "زیاد کردن",
	},
} as const;

/** The Worker takes 1 to 99 of each product. */
const MAX_QUANTITY = 99;

type Step = "cart" | "details" | "done";
type Field = "name" | "phone" | "email" | "city" | "note";
const EMPTY: Record<Field, string> = {
	name: "",
	phone: "",
	email: "",
	city: "",
	note: "",
};

interface Props {
	locale?: string;
}

export default function CartPanel({ locale = "en" }: Props) {
	const ui = TEXT[(locale in TEXT ? locale : "en") as keyof typeof TEXT];
	const common = formText(locale);
	const [items, setItems] = useState<CartItem[]>([]);
	const [open, setOpen] = useState(false);
	const [mounted, setMounted] = useState(false);
	const [desktop, setDesktop] = useState(true);
	const [step, setStep] = useState<Step>("cart");
	const [values, setValues] = useState(EMPTY);
	const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
	const [trap, setTrap] = useState("");
	const [captcha, setCaptcha] = useState<string | null>(null);
	const [captchaRound, setCaptchaRound] = useState(0);
	const [sending, setSending] = useState(false);
	const [fail, setFail] = useState<Exclude<SendOutcome, "ok"> | null>(null);
	const root = useRef<HTMLDivElement>(null);
	const total = getCartTotal(items);
	const count = getCartCount(items);

	useEffect(() => {
		setMounted(true);
		setItems(getCartItems());
		const unsubscribe = onCartUpdated(setItems);

		const wide = window.matchMedia("(min-width: 640px)");
		const onWidth = () => setDesktop(wide.matches);
		onWidth();
		wide.addEventListener("change", onWidth);

		// Opened from a product: on wide screens the cart drops down from the navbar, which the layout hides
		// once the page is scrolled past the banner (Layout.astro, .navbar-hidden), so go back up to it
		const openHandler = () => {
			setOpen(true);
			const hidden = root.current
				?.closest("#navbar-wrapper")
				?.classList.contains("navbar-hidden");
			if (
				wide.matches &&
				(hidden || (root.current?.getBoundingClientRect().top ?? 0) < 0)
			)
				window.scrollTo({ top: 0, behavior: "smooth" });
		};
		window.addEventListener("cart:open", openHandler);
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
		};
		window.addEventListener("keydown", onKey);

		return () => {
			unsubscribe();
			wide.removeEventListener("change", onWidth);
			window.removeEventListener("cart:open", openHandler);
			window.removeEventListener("keydown", onKey);
		};
	}, []);

	// The bottom sheet keeps the page still behind it; a click outside the desktop dropdown closes it
	useEffect(() => {
		if (!open) return;
		if (!desktop) {
			document.body.style.overflow = "hidden";
			return () => {
				document.body.style.overflow = "";
			};
		}
		const onDown = (e: MouseEvent) => {
			if (root.current && !root.current.contains(e.target as Node))
				setOpen(false);
		};
		document.addEventListener("mousedown", onDown);
		return () => document.removeEventListener("mousedown", onDown);
	}, [open, desktop]);

	// Once the panel is closed after a sent request, it opens on the (now empty) cart again
	useEffect(() => {
		if (!open && step === "done") setStep("cart");
	}, [open, step]);

	// The details step makes no sense without products (the cart was emptied in another tab, say)
	useEffect(() => {
		if (step === "details" && items.length === 0) setStep("cart");
	}, [step, items.length]);

	const set = (field: Field) => (value: string) => {
		setValues((v) => ({ ...v, [field]: value }));
		setErrors((e) => ({ ...e, [field]: undefined }));
	};

	function sendOnWhatsApp() {
		if (items.length === 0) return;
		window.open(
			buildWhatsAppUrl(buildCartWhatsAppMessage(items, locale)),
			"_blank",
			"noopener,noreferrer",
		);
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		const v = Object.fromEntries(
			Object.entries(values).map(([k, x]) => [k, x.trim()]),
		) as Record<Field, string>;
		const problems: Partial<Record<Field, string>> = {};
		if (!v.name) problems.name = common.required;
		if (!v.phone) problems.phone = common.required;
		if (v.email && !/^\S+@\S+\.\S+$/.test(v.email))
			problems.email = common.fail.invalid;
		setErrors(problems);
		if (Object.keys(problems).length) {
			document
				.querySelector<HTMLElement>(`#cart-${Object.keys(problems)[0]}`)
				?.focus();
			return;
		}
		if (!captcha) return setFail("captcha");

		setSending(true);
		setFail(null);
		const outcome = await sendToSite("orders", {
			...v,
			items: items.map(({ title, url, quantity, price }) => ({
				title,
				url,
				quantity,
				price: price ?? "",
			})),
			lang: locale,
			captcha,
			hp_leave_empty: trap,
		});
		setSending(false);
		setCaptchaRound((n) => n + 1); // An answer works once
		if (outcome !== "ok") return setFail(outcome);
		clearCart();
		setItems([]);
		setValues(EMPTY);
		setStep("done");
	}

	const input = (
		field: Exclude<Field, "note">,
		label: string,
		type: string,
		extra: {
			required?: boolean;
			ltr?: boolean;
			auto?: string;
			placeholder?: string;
		} = {},
	) => (
		<label className="block min-w-0" htmlFor={`cart-${field}`}>
			<span className="field-label">
				{label}
				{extra.required ? (
					<span className="text-[var(--accent-red)]"> *</span>
				) : (
					<span className="field-optional"> ({common.optional})</span>
				)}
			</span>
			<input
				id={`cart-${field}`}
				name={field}
				type={type}
				className="field-input"
				value={values[field]}
				onChange={(e) => set(field)(e.target.value)}
				autoComplete={extra.auto}
				placeholder={extra.placeholder}
				dir={extra.ltr ? "ltr" : undefined}
				maxLength={field === "email" ? 200 : field === "phone" ? 40 : 100}
				aria-invalid={Boolean(errors[field])}
			/>
			{errors[field] && (
				<span className="field-error block">{errors[field]}</span>
			)}
		</label>
	);

	const header = (
		<div className="flex items-start justify-between gap-3 border-b border-black/5 px-4 py-3 dark:border-white/10 shrink-0">
			<div className="min-w-0">
				{step === "details" ? (
					<button
						type="button"
						className="inline-flex items-center gap-1.5 font-bold text-90 hover:text-[var(--primary)]"
						onClick={() => setStep("cart")}
					>
						<MdArrowBack className="rtl:rotate-180" aria-hidden="true" />{" "}
						{ui.back}
					</button>
				) : (
					<div className="font-bold text-90">{ui.cart}</div>
				)}
				{step === "cart" && items.length > 0 && (
					<div className="text-xs text-50 mt-0.5">{ui.lead}</div>
				)}
			</div>
			<button
				type="button"
				className="btn-plain rounded-lg h-8 w-8 shrink-0"
				onClick={() => setOpen(false)}
				aria-label={ui.close}
			>
				<MdClose className="text-[1.2rem]" aria-hidden="true" />
			</button>
		</div>
	);

	const cartList = (
		<ul className="flex flex-col gap-2">
			{items.map((item) => (
				<li
					key={item.id}
					className="rounded-xl border border-black/5 px-3 py-2.5 dark:border-white/10"
				>
					<div className="flex items-start justify-between gap-2">
						<div className="min-w-0 flex-1">
							<a
								href={item.url}
								className="block truncate font-semibold text-90 hover:text-[var(--primary)] text-sm leading-snug"
								onClick={() => setOpen(false)}
							>
								{item.title}
							</a>
							{item.price && (
								<div className="mt-0.5 text-xs font-semibold text-[var(--primary)]">
									{item.price}
								</div>
							)}
						</div>
						<div className="flex items-center gap-1 shrink-0">
							<button
								type="button"
								className="btn-regular rounded-lg h-7 w-7"
								onClick={() =>
									setItems(updateCartItemQuantity(item.id, item.quantity - 1))
								}
								aria-label={ui.less}
							>
								<MdRemove aria-hidden="true" />
							</button>
							<span className="min-w-6 text-center text-sm font-bold text-90">
								{item.quantity}
							</span>
							<button
								type="button"
								className="btn-regular rounded-lg h-7 w-7 disabled:opacity-40"
								disabled={item.quantity >= MAX_QUANTITY}
								onClick={() =>
									setItems(
										updateCartItemQuantity(
											item.id,
											Math.min(MAX_QUANTITY, item.quantity + 1),
										),
									)
								}
								aria-label={ui.more}
							>
								<MdAdd aria-hidden="true" />
							</button>
							<button
								type="button"
								className="btn-plain rounded-lg h-7 w-7 ms-1"
								onClick={() => setItems(removeCartItem(item.id))}
								aria-label={ui.remove}
							>
								<MdDeleteOutline aria-hidden="true" />
							</button>
						</div>
					</div>
				</li>
			))}
		</ul>
	);

	const summary = (
		<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-black/[0.03] px-3 py-2.5 dark:bg-white/[0.04] text-sm">
			<span className="text-50">
				{ui.items}: <b className="text-90">{count}</b>
			</span>
			{total.value !== null && (
				<span className="text-50">
					{ui.total}: <b className="text-[var(--primary)]">{total.label}</b>
				</span>
			)}
		</div>
	);

	const detailsForm = (
		<form
			id="cart-checkout"
			onSubmit={submit}
			noValidate
			className="flex flex-col gap-3.5"
		>
			<div>
				<div className="font-extrabold text-90">{ui.detailsTitle}</div>
				<p className="text-xs text-50 mt-0.5">{ui.detailsLead}</p>
			</div>
			{summary}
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
			{input("name", ui.name, "text", { required: true, auto: "name" })}
			<div className="grid grid-cols-2 gap-3">
				{input("phone", ui.phone, "tel", {
					required: true,
					ltr: true,
					auto: "tel",
					placeholder: "+968",
				})}
				{input("city", ui.city, "text", { auto: "address-level2" })}
			</div>
			{input("email", ui.email, "email", { ltr: true, auto: "email" })}
			<label className="block" htmlFor="cart-note">
				<span className="field-label">
					{ui.note}
					<span className="field-optional"> ({common.optional})</span>
				</span>
				<textarea
					id="cart-note"
					name="note"
					rows={2}
					maxLength={2000}
					className="field-input !min-h-[4.5rem]"
					value={values.note}
					onChange={(e) => set("note")(e.target.value)}
					placeholder={ui.notePh}
				/>
			</label>
			<HumanCheck
				locale={locale}
				onChange={setCaptcha}
				resetKey={captchaRound}
			/>
			{fail && (
				<p className="form-fail" role="alert">
					{failText(locale, fail)}
				</p>
			)}
		</form>
	);

	const done = (
		<div
			className="flex flex-col items-center text-center gap-2 px-2 py-6"
			role="status"
		>
			<span className="grid place-items-center w-12 h-12 rounded-full bg-[#0a7f5a]/10 text-[#0a7f5a] text-3xl">
				<MdCheckCircle aria-hidden="true" />
			</span>
			<div className="text-lg font-extrabold text-90">{ui.doneTitle}</div>
			<p className="text-sm text-75 leading-relaxed">{ui.doneText}</p>
			<button
				type="button"
				className="btn-soft !h-10 mt-2"
				onClick={() => setOpen(false)}
			>
				{ui.close}
			</button>
		</div>
	);

	const footer =
		step === "cart" && items.length > 0 ? (
			<div className="border-t border-black/5 px-4 py-3 dark:border-white/10 shrink-0 flex flex-col gap-2.5">
				{summary}
				<div className="flex items-center gap-2">
					<button
						type="button"
						className="btn-soft !h-11 !px-4 text-sm"
						onClick={() => {
							clearCart();
							setItems([]);
						}}
					>
						{ui.clear}
					</button>
					<button
						type="button"
						className="btn-grad !h-11 flex-1 text-sm"
						onClick={() => {
							setFail(null);
							setStep("details");
						}}
					>
						{ui.request}
					</button>
				</div>
				<button
					type="button"
					className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#0d8a4b] dark:text-[#4ade80] hover:underline"
					onClick={sendOnWhatsApp}
				>
					<FaWhatsapp aria-hidden="true" /> {ui.whatsapp}
				</button>
			</div>
		) : step === "details" ? (
			<div className="border-t border-black/5 px-4 py-3 dark:border-white/10 shrink-0">
				<button
					type="submit"
					form="cart-checkout"
					className="btn-grad !h-11 w-full text-sm"
					disabled={sending}
				>
					<MdSend className="rtl:rotate-180" aria-hidden="true" />{" "}
					{sending ? common.sending : ui.send}
				</button>
			</div>
		) : null;

	const body =
		step === "done" ? (
			done
		) : step === "details" ? (
			detailsForm
		) : items.length === 0 ? (
			<div className="px-2 py-8 text-sm text-50 text-center">{ui.empty}</div>
		) : (
			cartList
		);

	const panelContent = (
		<div className="card-base overflow-hidden border border-black/5 dark:border-white/10 flex flex-col max-h-[85vh] sm:max-h-[min(40rem,calc(100vh-6rem))]">
			{header}
			<div className="overflow-y-auto overscroll-contain px-3.5 py-3 flex-1 min-h-0">
				{body}
			</div>
			{footer}
		</div>
	);

	const mobilePanelLayer = (
		<div
			className={`sm:hidden fixed inset-0 z-[999] transition-all duration-300 ${open ? "visible" : "invisible"}`}
		>
			<div
				className={`absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
				onClick={() => setOpen(false)}
			/>
			<div
				className={`absolute bottom-0 inset-x-0 transition-transform duration-300 ease-out ${open ? "translate-y-0" : "translate-y-full"}`}
			>
				<div className="flex justify-center pt-2 pb-1">
					<div className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/20" />
				</div>
				{panelContent}
			</div>
		</div>
	);

	return (
		<div className="relative z-50" ref={root}>
			<button
				aria-label={ui.cart}
				aria-expanded={open}
				className="btn-plain rounded-xl h-10 w-10"
				onClick={() => setOpen((v) => !v)}
				type="button"
			>
				<div className="relative">
					<MdOutlineShoppingCart
						className="text-[1.35rem]"
						aria-hidden="true"
					/>
					{count > 0 && (
						<span className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[0.65rem] font-bold text-white">
							{count}
						</span>
					)}
				</div>
			</button>
			{/* One panel at a time: the dropdown on wide screens, the bottom sheet on phones */}
			<div
				className={`hidden sm:block absolute top-11 pt-5 z-[999] w-[23rem] ltr:right-0 rtl:left-0 transition-all ${open ? "" : "float-panel-closed pointer-events-none"}`}
				inert={!open}
			>
				{desktop && panelContent}
			</div>
			{mounted && !desktop
				? createPortal(mobilePanelLayer, document.body)
				: null}
		</div>
	);
}
