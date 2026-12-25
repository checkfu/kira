import * as Effect from "effect/Effect"
import type { withMachineRuns } from "../src/BotMachineRuns.ts"
import { CheckfuError } from "../src/Checkfu.ts"

const NOT_ASKED = Effect.fail(new CheckfuError({ status: 500, message: "The service was asked." }))
/** An agent service none of this is to reach: every call of it fails, and says which run it was for. */
export const service = (asked: Array<string>): Parameters<typeof withMachineRuns>[1] => {
	const not = (run: string | null) =>
		Effect.suspend(() => {
			asked.push(run ?? "no session")
			return NOT_ASKED
		})
	return {
		message: not,
		interrupt: not,
		latest: not,
		asks: not,
		confirm: not,
		answerQuestion: not,
		wanted: not,
		used: not,
		turnCosts: not,
		attach: not,
		attachedFile: not,
		liveView: not,
		outputs: not,
		keptOutputs: not,
		outputHistory: not,
		workspaceFile: not,
		workspaceFolder: not,
		workspaceSearch: not,
	}
}
