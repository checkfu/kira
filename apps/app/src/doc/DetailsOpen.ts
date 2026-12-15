import { Effect, Schema } from "effect"
import { Command, Mount } from "effect/ui"

// Whether a doc's details are open beside its text. A doc is its words, so they start closed; a
// person who opens them has them open on every doc, kept by this browser. One that refuses storage
// starts each doc with them closed.

const KEY = "doc-details"

/** Reads whether this person keeps the details open. */
export const ReadDetailsOpen = Mount.make("DocDetailsOpen.Read", {}, () =>
	Effect.sync(() => {
		try {
			return localStorage.getItem(KEY) === "open"
		} catch {
			return false
		}
	}),
)

/** Keeps the choice for this person's next docs. */
export const KeepDetailsOpen = Command.make(
	"doc/KeepDetailsOpen",
	{ args: { open: Schema.Boolean } },
	({ open }) =>
		Effect.sync(() => {
			try {
				if (open) {
					localStorage.setItem(KEY, "open")
				} else {
					localStorage.removeItem(KEY)
				}
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
