import { addCartItem } from "@utils/cart";
import { useEffect, useRef, useState } from "react";
import { MdCheckCircleOutline, MdOutlineShoppingCart } from "react-icons/md";

/** The product page's main action: puts the product in the cart and opens the cart (components/CartPanel.tsx). */

interface Props {
	id: string;
	title: string;
	price?: string;
	url: string;
	locale?: string;
}

const TEXT = {
	en: { add: "Add to cart", added: "Added to cart" },
	ar: { add: "أضف إلى السلة", added: "أُضيف إلى السلة" },
	fa: { add: "افزودن به سبد", added: "به سبد اضافه شد" },
} as const;

export default function AddToCartButton({
	id,
	title,
	price,
	url,
	locale = "en",
}: Props) {
	const ui = TEXT[(locale in TEXT ? locale : "en") as keyof typeof TEXT];
	const [added, setAdded] = useState(false);
	const timer = useRef(0);
	useEffect(() => () => window.clearTimeout(timer.current), []);

	function handleAdd() {
		addCartItem({ id, title, price, url });
		window.dispatchEvent(new CustomEvent("cart:open"));
		setAdded(true);
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setAdded(false), 2200);
	}

	return (
		<button
			type="button"
			onClick={handleAdd}
			className={`btn-grad w-full ${added ? "!bg-[#0a7f5a]" : ""}`}
		>
			{added ? (
				<MdCheckCircleOutline
					className="text-[1.2rem] shrink-0"
					aria-hidden="true"
				/>
			) : (
				<MdOutlineShoppingCart
					className="text-[1.2rem] shrink-0"
					aria-hidden="true"
				/>
			)}
			<span aria-live="polite">{added ? ui.added : ui.add}</span>
		</button>
	);
}
