import { Component, Mount } from "effect/ui"
import { Effect, Schema, Stream } from "effect"

/**
 * Keeps a textarea showing its value, also when the page was drawn on the server first. Hydration
 * drops the text the server wrote inside a textarea, which empties a field the person hasn't
 * touched, so a textarea with a starting value takes this mount:
 *
 *   h.textarea.value(text).onMount(ShowText({ value: text }))
 */
export const ShowText = /* @__PURE__ */ Mount.make(
	"ShowText",
	{ args: { value: Schema.String } },
	(node: HTMLTextAreaElement, { value }, changes) => {
		const show = (next: string) => {
			if (node.value !== next) {
				node.value = next
			}
		}
		return Effect.sync(() => show(value)).pipe(
			Effect.andThen(Stream.runForEach(changes, (next) => Effect.sync(() => show(next.value)))),
			Effect.as(Component.noop),
		)
	},
)
