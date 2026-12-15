import { Effect, Schema } from "effect"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

// Where Chat opens: the channel this browser was last in, else #general, else the first channel
// there is. A phone has no sidebar beside the page, so there Chat opens on its list instead.

const LAST: KeptValue<string, null> = {
	key: "chat-last-channel",
	where: "browser",
	as: Schema.String,
	otherwise: null,
}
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

/** Keeps the channel as the one to open next time. */
export const keepChannel = (id: string) =>
	Effect.flatMap(Effect.service(Kept), (store) => store.keep(LAST, id))

/** The channel kept by this browser, if any. */
export const readChannel = Effect.flatMap(Effect.service(Kept), (store) => store.read(LAST))

/** Whether the window is as narrow as the frame's phone layout. */
export const isPhone = Effect.sync(
	() => typeof matchMedia === "function" && matchMedia(PHONE).matches,
)
