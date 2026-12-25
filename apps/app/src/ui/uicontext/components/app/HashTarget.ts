import { Duration, Effect, Schema, Stream } from "effect"
import { Router, Subscription } from "effect/ui"

// An address with a #hash lands on its element, and stays there while the page loads around it.
//
// The router goes to a #hash element once: when a push settles, or when an initial one first renders.
// A push to a page whose content loads after it settles (a message in a thread, a heading in a doc)
// found nothing and went to the top, and what loaded above a target afterwards pushed it out of sight.
// This waits for the element, goes back to it when something above moves it, and is over after a few
// seconds, or as soon as the reader scrolls, clicks, types or goes somewhere else. A reload, back and
// forward are the router's: they restore the saved position.
//
//   subscriptions: () => [hashTargets()]

/** How long the page is watched for a #hash element, and for what moves it. */
export const HASH_WAIT = Duration.seconds(5)

/** What this needs of the page: the browser's document and window, or a stand-in in a test. */
export interface HashPage {
	readonly find: (id: string) => {
		readonly scrollIntoView: (options: ScrollIntoViewOptions) => void
		/** how far down its page it is, in pixels, wherever the page is scrolled to */
		readonly place: () => number
	} | null
	/** calls `f` when what the page holds changes; returns how to stop */
	readonly onChange: (f: () => void) => () => void
	/** calls `f` when the reader scrolls, clicks or types; returns how to stop */
	readonly onInput: (f: () => void) => () => void
	readonly reducedMotion: () => boolean
	/** whether the browser opened this page anew, not by a reload or by back and forward */
	readonly opened: () => boolean
}

/** How it ended: the element was scrolled to, the reader moved first, or it never came. */
export type Landing = "scrolled" | "moved" | "gave-up"

/** The element id a #hash names, or null for none: a malformed escape, as in `#%`, is matched as written. */
export const idOfHash = (hash: string): string | null => {
	if (hash.length <= 1) {
		return null
	}
	const raw = hash.slice(1)
	try {
		return decodeURIComponent(raw)
	} catch {
		return raw
	}
}

/**
 * Waits for the element a #hash names and scrolls it into view: smoothly where `smooth`, unless the
 * reader asks for less motion. Until the wait is over it is scrolled to again, at once, when it moves.
 */
export const scrollToHash = (
	hash: string,
	page: HashPage,
	smooth = true,
): Effect.Effect<Landing | null> => {
	const id = idOfHash(hash)
	if (id === null) {
		return Effect.succeed(null)
	}
	return Effect.suspend(() => {
		/** where it was when last scrolled to */
		let landed: number | null = null
		const land = () => {
			const element = page.find(id)
			if (element === null) {
				return
			}
			const place = element.place()
			if (landed !== null && Math.abs(place - landed) <= 1) {
				return
			}
			const glides = landed === null && smooth && !page.reducedMotion()
			landed = place
			element.scrollIntoView({ block: "start", behavior: glides ? "smooth" : "instant" })
		}
		const endedBy = (end: Landing): Landing => (landed === null ? end : "scrolled")
		return Effect.callback<Landing>((resume) => {
			let stops: ReadonlyArray<() => void> = []
			const stop = () => {
				for (const each of stops) {
					each()
				}
			}
			stops = [
				page.onChange(land),
				page.onInput(() => {
					stop()
					resume(Effect.succeed(endedBy("moved")))
				}),
			]
			land()
			// the time is up, or the next navigation came
			return Effect.sync(stop)
		}).pipe(
			Effect.timeoutOrElse({
				duration: HASH_WAIT,
				orElse: () => Effect.sync(() => endedBy("gave-up")),
			}),
		)
	})
}

/** How far down its page an element is: what scrolls around it is added back. */
const placeOf = (element: Element): number => {
	let place = element.getBoundingClientRect().top
	for (let around = element.parentElement; around !== null; around = around.parentElement) {
		place += around.scrollTop
	}
	return place
}

/** The browser's page: a MutationObserver and pictures that load, and the reader's first input. */
export const browserPage = (): HashPage => ({
	find: (id) => {
		const element = document.getElementById(id)
		return element === null
			? null
			: {
					scrollIntoView: (options) => element.scrollIntoView(options),
					place: () => placeOf(element),
				}
	},
	onChange: (f) => {
		const observer = new MutationObserver(f)
		observer.observe(document.documentElement, {
			childList: true,
			characterData: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["id"],
		})
		const listening = new AbortController()
		document.addEventListener("load", f, { capture: true, signal: listening.signal })
		return () => {
			observer.disconnect()
			listening.abort()
		}
	},
	onInput: (f) => {
		const listening = new AbortController()
		for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
			window.addEventListener(type, f, { capture: true, passive: true, signal: listening.signal })
		}
		return () => listening.abort()
	},
	reducedMotion: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
	opened: () => {
		const isNavigation = Schema.is(Schema.instanceOf(PerformanceNavigationTiming))
		return performance
			.getEntriesByType("navigation")
			.some((entry) => isNavigation(entry) && entry.type === "navigate")
	},
})

/**
 * Each push's #hash element, and that of the address the page was opened at, followed until the next
 * push, back or forward. A replace is the same place still. Emits nothing.
 */
export const followHashes = (page: () => HashPage): Stream.Stream<never, never, Router.Router> =>
	Stream.unwrap(
		Effect.map(Effect.service(Router.Router), (router) =>
			router.changes.pipe(
				Stream.filter((location) => location.action !== "replace"),
				Stream.switchMap((location) => {
					const at = page()
					const pushed = location.action === "push"
					return pushed || (location.action === "initial" && at.opened())
						? Stream.fromEffect(scrollToHash(location.hash, at, pushed)).pipe(Stream.drain)
						: Stream.empty
				}),
			),
		),
	)

/** Lands on the #hash element of each address the page is opened at or goes to, once it renders. */
export const hashTargets = (
	page: () => HashPage = browserPage,
): Subscription.Subscription<never, Router.Router> =>
	Subscription.make("hash-targets", followHashes(page))
