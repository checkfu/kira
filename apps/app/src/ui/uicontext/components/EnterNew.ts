import { Component, Mount } from "effect/ui"
import { Effect, Schema, Stream } from "effect"

/** Ends the entrances playing in `node` and below, so what's already there shows at rest. */
const settle = (node: Element) => {
	if (typeof node.getAnimations !== "function") {
		return
	}
	for (const animation of node.getAnimations({ subtree: true })) {
		const iterations = animation.effect?.getTiming().iterations ?? 1
		if (animation instanceof CSSAnimation && Number.isFinite(iterations)) {
			animation.finish()
		}
	}
}

/**
 * Only items added later play their entrance: put it on a list (or a chart) whose items animate in.
 * What the list holds when it's drawn, and again whenever `key` changes (another conversation, another
 * run, another set of series), shows at rest; an item that arrives afterwards animates.
 */
export const EnterNew = /* @__PURE__ */ Mount.make(
	"Motion.EnterNew",
	{ args: { key: Schema.String } },
	(node: Element, _args, changes) =>
		Effect.sync(() => settle(node)).pipe(
			Effect.andThen(Stream.runForEach(changes, () => Effect.sync(() => settle(node)))),
			Effect.as(Component.noop),
		),
)
