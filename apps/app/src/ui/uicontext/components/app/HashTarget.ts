import { Duration, Effect, Stream } from "effect"
import { Router, Subscription } from "effect/ui"

// After an in-app navigation to an address with a #hash, its element is scrolled into view once it
// renders.
//
// The router already goes to a #hash element that is there when a navigation settles, and to an
// initial #hash rendered after load. A push to a page whose content loads after it settles (a
// message in a thread, a heading in a doc) found nothing and went to the top. This waits for the
// element, gives up after a few seconds, and stops when the reader scrolls, clicks or types first,
// or goes somewhere else. Back and forward are the router's: they restore the saved position.
//
//   subscriptions: () => [hashTargets()]

/** How long a push waits for its #hash element before leaving the page where it is. */
export const HASH_WAIT = Duration.seconds(5)

/** What the wait needs of the page: the browser's document and window, or a stand-in in a test. */
export interface HashPage {
	readonly find: (
		id: string,
	) => { readonly scrollIntoView: (options: ScrollIntoViewOptions) => void } | null
	/** calls `f` when the page's elements change; returns how to stop */
	readonly onChange: (f: () => void) => () => void
	/** calls `f` when the reader scrolls, clicks or types; returns how to stop */
	readonly onInput: (f: () => void) => () => void
	readonly reducedMotion: () => boolean
}

/** How a wait ended: the element was scrolled to, the reader moved first, or it never came. */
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

/** Waits for the element a #hash names and scrolls it into view, smoothly unless the reader asks for less motion. */
export const scrollToHash = (
	hash: string,
	page: HashPage,
	wait: Duration.Input = HASH_WAIT,
): Effect.Effect<Landing | null> => {
	const id = idOfHash(hash)
	if (id === null) {
		return Effect.succeed(null)
	}
	return Effect.callback<Landing>((resume) => {
		let stops: ReadonlyArray<() => void> = []
		let done = false
		const finish = (landing: Landing) => {
			if (done) {
				return
			}
			done = true
			for (const stop of stops) {
				stop()
			}
			resume(Effect.succeed(landing))
		}
		const land = () => {
			const element = page.find(id)
			if (element === null) {
				return
			}
			element.scrollIntoView({ block: "start", behavior: page.reducedMotion() ? "auto" : "smooth" })
			finish("scrolled")
		}
		land()
		if (done) {
			return
		}
		stops = [page.onChange(land), page.onInput(() => finish("moved"))]
		// a timeout or the next navigation interrupts the wait
		return Effect.sync(() => {
			done = true
			for (const stop of stops) {
				stop()
			}
		})
	}).pipe(
		Effect.timeoutOrElse({ duration: wait, orElse: () => Effect.succeed<Landing>("gave-up") }),
	)
}

/** The browser's page: a MutationObserver for new elements, and the reader's first input. */
export const browserPage = (): HashPage => ({
	find: (id) => document.getElementById(id),
	onChange: (f) => {
		const observer = new MutationObserver(f)
		observer.observe(document.documentElement, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["id"],
		})
		return () => observer.disconnect()
	},
	onInput: (f) => {
		const listening = new AbortController()
		for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
			window.addEventListener(type, f, { capture: true, passive: true, signal: listening.signal })
		}
		return () => listening.abort()
	},
	reducedMotion: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
})

/** Each push's wait for its #hash element, the last one ended by the next push. Emits nothing. */
export const followHashes = (page: () => HashPage): Stream.Stream<never, never, Router.Router> =>
	Stream.unwrap(
		Effect.map(Effect.service(Router.Router), (router) =>
			router.changes.pipe(
				Stream.filter((location) => location.action === "push" && location.hash.length > 1),
				Stream.switchMap((location) =>
					Stream.fromEffect(scrollToHash(location.hash, page())).pipe(Stream.drain),
				),
			),
		),
	)

/**
 * Scrolls each push's #hash element into view once it renders. A new navigation ends the last
 * wait. The first load and back and forward are left to the router.
 */
export const hashTargets = (
	page: () => HashPage = browserPage,
): Subscription.Subscription<never, Router.Router> =>
	Subscription.make("hash-targets", followHashes(page))
