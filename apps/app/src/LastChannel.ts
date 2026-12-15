import { Effect } from "effect"

// Where Chat opens: the channel this browser was last in, else #general, else the first channel
// there is. A phone has no sidebar beside the page, so there Chat opens on its list instead.

const KEY = "chat-last-channel"
/** the frame's phone layout, as AppFrame's container query draws it */
const PHONE = "(max-width: 639px)"

interface Listed {
	readonly id: string
	readonly title: string
	readonly direct: boolean
}

/** The channel Chat opens, of the live ones the reader can see; null when there is none. */
export const opening = (live: ReadonlyArray<Listed>, last: string | null): string | null => {
	const named = live.filter((each) => !each.direct)
	const found =
		live.find((each) => each.id === last) ??
		named.find((each) => each.title.toLowerCase() === "general") ??
		named[0]
	return found?.id ?? null
}

/** Keeps the channel as the one to open next time. A browser that refuses storage starts at #general. */
export const keepChannel = (id: string) =>
	Effect.sync(() => {
		try {
			localStorage.setItem(KEY, id)
		} catch {
			// private browsing: nothing is kept
		}
	})

/** The channel kept by this browser, if any. */
export const readChannel = Effect.sync((): string | null => {
	try {
		return localStorage.getItem(KEY)
	} catch {
		return null
	}
})

/** Whether the window is as narrow as the frame's phone layout. */
export const isPhone = Effect.sync(
	() => typeof matchMedia === "function" && matchMedia(PHONE).matches,
)
