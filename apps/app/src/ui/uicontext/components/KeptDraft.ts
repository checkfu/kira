import { Effect, Layer, Option, Schema } from "effect"
import { Command } from "effect/ui"

// Words a person has typed and not yet sent or saved, kept in the tab's session storage under a key
// the app names (the place and the person), so a reload brings them back and closing the tab lets
// them go. A browser that refuses storage (private mode, quota) just doesn't keep them. Both are
// Commands, so a test can answer them; `keptDraftLayer` is where they are kept in a browser.

/** What a kept draft is stored as: its words, read back through this schema or not at all. */
const KeptWords = /* @__PURE__ */ Schema.Struct({ text: Schema.String })
const decodeKept = /* @__PURE__ */ Schema.decodeUnknownOption(Schema.fromJsonString(KeptWords))
const encodeKept = /* @__PURE__ */ Schema.encodeSync(Schema.fromJsonString(KeptWords))
// the name the composer's drafts were first kept under: drafts kept before still come back
const storedAt = (key: string) => `composer-draft:${key}`

/** How long the words rest before they are kept: one write when the typing pauses, not one a letter. */
const KEEP_AFTER = "300 millis"

/** The words kept under `key`; "" for none. */
export class ReadDraft extends Command.Service<ReadDraft>()("uicontext/KeptDraft/Read", {
	args: { key: Schema.String },
	success: Schema.String,
}) {
	static readonly layer = this.toLayer(({ key }) =>
		Effect.sync(() => {
			try {
				const stored = sessionStorage.getItem(storedAt(key))
				return stored === null
					? ""
					: Option.match(decodeKept(stored), { onNone: () => "", onSome: (kept) => kept.text })
			} catch {
				return ""
			}
		}),
	)
}

/** Keeps the words once they rest; no words lets go of the draft at once (sent, saved or discarded). */
export class KeepDraft extends Command.Service<KeepDraft>()("uicontext/KeptDraft/Keep", {
	args: {
		key: Schema.String,
		text: Schema.String,
		/** kept at once, not once the words rest: for words that must outlive a page closed this instant */
		now: Schema.optional(Schema.Boolean),
	},
	// the latest words for a key replace the ones still waiting; other keys' are left alone
	mode: "switch",
	group: ["key"],
}) {
	static readonly layer = this.toLayer(({ key, text, now }) => {
		const write = Effect.sync(() => {
			try {
				if (text.trim() === "") {
					sessionStorage.removeItem(storedAt(key))
				} else {
					sessionStorage.setItem(storedAt(key), encodeKept({ text }))
				}
			} catch {
				// nothing to keep it in
			}
		})
		return text.trim() === "" || now === true
			? write
			: Effect.andThen(Effect.sleep(KEEP_AFTER), write)
	})
}

/** Both, kept in the tab's session storage. */
export const keptDraftLayer = /* @__PURE__ */ Layer.mergeAll(ReadDraft.layer, KeepDraft.layer)
