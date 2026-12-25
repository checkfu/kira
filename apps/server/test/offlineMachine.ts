import * as Effect from "effect/Effect"
import type { MachineHand } from "../src/MachineRoutes.ts"

/**
 * A hand that reaches no machine, whole: every fake of one is made from it, so a call a hand
 * has can never be left out of a fake and pass here, while the real one has none.
 */
export const NOT_CONNECTED: MachineHand = {
	names: () => Effect.succeed([]),
	folderNames: () => Effect.succeed([]),
	stop: () => Effect.succeed({ _tag: "Offline" }),
	setting: () => Effect.succeed({ _tag: "Offline" }),
	say: () => Effect.succeed({ _tag: "Offline" }),
	forget: () => Effect.succeed({ _tag: "Offline" }),
	online: () => Effect.succeed(false),
	outdated: () => Effect.succeed(false),
	commit: () => Effect.succeed({ _tag: "Offline" }),
	review: () => Effect.succeed({ _tag: "Offline" }),
	push: () => Effect.succeed({ _tag: "Offline" }),
	pushTo: () => Effect.succeed({ _tag: "Offline" }),
	merge: () => Effect.succeed({ _tag: "Offline" }),
	branches: () => Effect.succeed({ _tag: "Offline" }),
	conversations: () => Effect.succeed({ _tag: "Offline" }),
	arrange: () => Effect.succeed({ _tag: "Offline" }),
	files: () => Effect.succeed({ _tag: "Offline" }),
	shells: () => Effect.succeed({ _tag: "Offline" }),
	folderAct: () => Effect.succeed({ _tag: "Offline" }),
	runLog: () => Effect.succeed({ _tag: "Offline" }),
	pick: () => Effect.succeed({ _tag: "Offline" }),
	turns: () => Effect.succeed({ _tag: "Offline" }),
	poke: () => Effect.void,
	runs: () => Effect.succeed(false),
	takesFiles: () => Effect.succeed(false),
}
