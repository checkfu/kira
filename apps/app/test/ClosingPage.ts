import { Effect } from "effect"

type Closing = { preventDefault: () => void }
type Asking = (event: Closing) => void
type Window = {
	addEventListener?: ((kind: string, listener: Asking) => void) | undefined
	removeEventListener?: ((kind: string, listener: Asking) => void) | undefined
}

/**
 * The page's own "this page is closing" event, as a test can ask it: the node a test runs in has
 * no window, so one is stood in for while the effect runs. `closing()` is what a browser does as a
 * tab is closed: it says whether the page asked to be kept open.
 */
export const withClosingPage = <A, E, R>(
	run: (closing: () => boolean) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const page: Window = globalThis
			const asked = new Set<Asking>()
			const had = { add: page.addEventListener, remove: page.removeEventListener }
			page.addEventListener = (kind, listener) => {
				if (kind === "beforeunload") {
					asked.add(listener)
				}
			}
			page.removeEventListener = (kind, listener) => {
				if (kind === "beforeunload") {
					asked.delete(listener)
				}
			}
			const closing = () => {
				let prevented = false
				for (const listener of asked) {
					listener({
						preventDefault: () => {
							prevented = true
						},
					})
				}
				return prevented
			}
			return { had, closing }
		}),
		({ closing }) => run(closing),
		({ had }) =>
			Effect.sync(() => {
				const page: Window = globalThis
				page.addEventListener = had.add
				page.removeEventListener = had.remove
			}),
	)
