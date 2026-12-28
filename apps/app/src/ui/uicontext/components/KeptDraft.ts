import { Effect, Layer, Option, Schema } from "effect"
import { Command } from "effect/ui"

// Words a person has typed and not yet sent or saved, kept in the tab's session storage under a key
// the app names (the place and the person), so a reload brings them back and closing the tab lets
// them go. A browser that refuses storage (private mode, quota) just doesn't keep them. Both are
// Commands, so a test can answer them; `keptDraftLayer` is where they are kept in a browser.

/** What a kept draft is stored as: its words, read back through this schema or not at all. */
export const KeptWords = /* @__PURE__ */ Schema.Struct({
	text: Schema.String,
	/** Another entry folded into these words, if cleanup was interrupted. */
	consumes: Schema.optionalKey(Schema.String),
	refusal: Schema.optionalKey(
		Schema.Struct({ from: Schema.NullOr(Schema.String), reason: Schema.String }),
	),
})
const decodeKept = /* @__PURE__ */ Schema.decodeUnknownOption(Schema.fromJsonString(KeptWords))
const encodeKept = /* @__PURE__ */ Schema.encodeSync(Schema.fromJsonString(KeptWords))
// the name the composer's drafts were first kept under: drafts kept before still come back
const storedAt = (key: string) => `composer-draft:${key}`

/** How long the words rest before they are kept: one write when the typing pauses, not one a letter. */
const KEEP_AFTER = "300 millis"

const read = ({ key }: { readonly key: string }) =>
	Effect.sync(() => {
		try {
			const stored = sessionStorage.getItem(storedAt(key))
			return stored === null ? null : Option.getOrNull(decodeKept(stored))
		} catch {
			return null
		}
	})

export class ReadKeptWords extends Command.Service<ReadKeptWords>()(
	"uicontext/KeptDraft/ReadKeptWords",
	{
		args: { key: Schema.String },
		success: Schema.NullOr(KeptWords),
	},
) {
	static readonly layer = this.toLayer(read)
}

/** The words kept under `key`; "" for none. */
export class ReadDraft extends Command.Service<ReadDraft>()("uicontext/KeptDraft/Read", {
	args: { key: Schema.String, consumedBy: Schema.optionalKey(Schema.String) },
	success: Schema.String,
}) {
	static readonly layer = this.toLayer(({ key, consumedBy }) =>
		Effect.gen(function* () {
			if (consumedBy !== undefined && (yield* read({ key: consumedBy }))?.consumes === key) {
				yield* Effect.sync(() => {
					try {
						sessionStorage.removeItem(storedAt(key))
					} catch {
						// The combined draft already includes this entry.
					}
				})

				return ""
			}
			return (yield* read({ key }))?.text ?? ""
		}),
	)
}

/** Keeps the words once they rest; no words lets go of the draft at once (sent, saved or discarded). */
export class KeepDraft extends Command.Service<KeepDraft>()("uicontext/KeptDraft/Keep", {
	args: {
		key: Schema.String,
		...KeptWords.fields,
		/** kept at once, not once the words rest: for words that must outlive a page closed this instant */
		now: Schema.optional(Schema.Boolean),
	},
	// the latest words for a key replace the ones still waiting; other keys' are left alone
	mode: "switch",
	group: ["key"],
}) {
	static readonly layer = this.toLayer(({ key, now, ...draft }) => {
		const { text, refusal, consumes } = draft
		const write = () => {
			try {
				if (refusal === undefined && text.trim() === "") {
					sessionStorage.removeItem(storedAt(key))
				} else {
					sessionStorage.setItem(storedAt(key), encodeKept(draft))
				}
				if (consumes !== undefined) {
					sessionStorage.removeItem(storedAt(consumes))
				}
			} catch {
				// nothing to keep it in
			}
		}
		const hidden = () => {
			if (globalThis.document?.hidden) {
				write()
			}
		}
		return consumes !== undefined || refusal !== undefined || text.trim() === "" || now === true
			? Effect.sync(write)
			: Effect.acquireUseRelease(
					Effect.sync(() => {
						globalThis.addEventListener?.("pagehide", write)
						globalThis.document?.addEventListener?.("visibilitychange", hidden)
					}),
					() => Effect.andThen(Effect.sleep(KEEP_AFTER), Effect.sync(write)),
					() =>
						Effect.sync(() => {
							globalThis.removeEventListener?.("pagehide", write)
							globalThis.document?.removeEventListener?.("visibilitychange", hidden)
						}),
				)
	})
}

/** Words kept for one place, kept for another from now on: unless that one has words of its own. */
export class MoveDraft extends Command.Service<MoveDraft>()("uicontext/KeptDraft/Move", {
	args: { from: Schema.String, to: Schema.String },
}) {
	static readonly layer = this.toLayer(({ from, to }) =>
		Effect.gen(function* () {
			const { text } = (yield* read({ key: from })) ?? { text: "" }
			if (text.trim() === "" || (yield* read({ key: to })) !== null) {
				return
			}
			yield* Effect.sync(() => {
				try {
					sessionStorage.setItem(storedAt(to), encodeKept({ text }))
					sessionStorage.removeItem(storedAt(from))
				} catch {
					// nothing to keep it in
				}
			})
		}),
	)
}

/** Drafts kept in the tab's session storage. */
export const keptDraftLayer = /* @__PURE__ */ Layer.mergeAll(
	ReadDraft.layer,
	ReadKeptWords.layer,
	KeepDraft.layer,
	MoveDraft.layer,
)
