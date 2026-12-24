import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"

// Whether a person reads what their bots think on the way to an answer: off until they ask for it in
// a conversation's menu, then on in every one of theirs in this browser.

const THINKING: KeptValue<"shown" | "hidden", "hidden"> = {
	key: "bot-thinking",
	where: "browser",
	as: Schema.Literals(["shown", "hidden"]),
	otherwise: "hidden",
}

export class ThinkingShown extends Query.Service<ThinkingShown>()("kira/ThinkingShown", {
	args: {},
	success: Schema.Boolean,
	server: false,
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(kept) => () => Effect.map(kept.read(THINKING), (kept) => kept === "shown"),
		),
	)
}

export class ShowThinking extends AppCommand.Service<ShowThinking>()("kira/ShowThinking", {
	args: { shown: Schema.Boolean },
	invalidates: () => [ThinkingShown.entry({})],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(kept) =>
				({ shown }) =>
					kept.keep(THINKING, shown ? "shown" : "hidden"),
		),
	)
}
