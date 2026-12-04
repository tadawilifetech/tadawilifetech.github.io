import { captchaIssued, prepareCaptcha } from "@utils/site-api";
import {
	type MouseEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { formText } from "./form-text";

/**
 * The site's security check ("Verify you are human"), the same as on sbc.om. In the background the browser
 * asks the Worker for a challenge and does a short piece of work on it, so that when the visitor ticks the
 * box the answer is usually ready. The answer goes to the form through `onChange`; it works once, so the
 * form changes `resetKey` after each attempt and the box asks for a new tick.
 */

// An answer is good for 30 minutes from its challenge; one prepared more than 10 minutes ago is made anew
const FRESH_FOR = 10 * 60 * 1000;
const TICK_LASTS = 25 * 60 * 1000;

type State = "idle" | "working" | "done" | "failed";

interface Props {
	locale: string;
	onChange: (token: string | null) => void;
	/** Change it to untick the box, after the answer was used */
	resetKey?: number;
}

export default function HumanCheck({ locale, onChange, resetKey = 0 }: Props) {
	const [state, setState] = useState<State>("idle");
	const ready = useRef<{ token: string; at: number } | null>(null);
	const preparing = useRef<Promise<string> | null>(null);
	const timer = useRef(0);
	const report = useRef(onChange);
	report.current = onChange;
	const words = formText(locale).check;

	/** Get an answer ready; calling it again while one is on its way gives the same one. */
	const prepare = useCallback(() => {
		preparing.current ??= prepareCaptcha()
			.then((token) => {
				ready.current = { token, at: Date.now() };
				return token;
			})
			.finally(() => {
				preparing.current = null;
			});
		return preparing.current;
	}, []);

	const reset = useCallback(() => {
		window.clearTimeout(timer.current);
		setState("idle");
		report.current(null);
		prepare().catch(() => undefined); // If this fails, the tick tries again and says so if it cannot
	}, [prepare]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: resetKey is the signal to start over
	useEffect(() => {
		reset();
		return () => window.clearTimeout(timer.current);
	}, [reset, resetKey]);

	async function tick(event: MouseEvent<HTMLButtonElement>) {
		// Only a real click, tap or key press counts as a tick
		if (!event.isTrusted || state === "working" || state === "done") return;
		setState("working");
		try {
			const fresh =
				ready.current && Date.now() - ready.current.at < FRESH_FOR
					? ready.current.token
					: null;
			// A beat of "Checking…" even when the answer is ready, so the tick is seen to do something
			const [token] = await Promise.all([
				fresh ?? prepare(),
				new Promise((done) => setTimeout(done, 280)),
			]);
			ready.current = null; // Used: never hand it out twice
			report.current(token);
			setState("done");
			// The answer runs out in the end; the box then waits for a new tick
			timer.current = window.setTimeout(
				reset,
				Math.max(1000, captchaIssued(token) + TICK_LASTS - Date.now()),
			);
		} catch {
			setState("failed");
		}
	}

	return (
		<button
			type="button"
			role="checkbox"
			aria-checked={state === "done"}
			className="human-check"
			data-state={state}
			onClick={tick}
		>
			<span className="human-check-box" aria-hidden="true">
				<svg viewBox="0 0 24 24">
					<path d="M5 12.5 9.5 17 19 7.5" />
				</svg>
			</span>
			<span className="human-check-label" aria-live="polite">
				{words[state]}
			</span>
			<img
				className="human-check-logo"
				src="/favicon/favicon-32x32.png"
				alt=""
				width="20"
				height="20"
			/>
		</button>
	);
}
