import { ASK_TOOL, PROPOSE_PLAN_TOOL, QUESTION_SKIPPED } from "@kira/board/CodeFeed"
import { nothingSent } from "@kira/board/ServerForms"
import * as Effect from "effect/Effect"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"
import { recovering } from "./Recover.ts"

/**
 * A question (or a plan) an agent waits on is no ask for a yes: a message its person sends instead
 * skips it. A connected server's form is closed the same way, with nothing sent of it. Where a call
 * that wants a yes waits too, nothing is skipped: that is answered first. A plan is approved by no
 * message: skipping the proposal leaves the session reading only.
 */
export const skipQuestions = (
	checkfu: Pick<Checkfu, "asks" | "answerQuestion">,
	run: string,
): Effect.Effect<void, CheckfuError> =>
	Effect.gen(function* () {
		const waiting = yield* checkfu
			.asks(run)
			.pipe(recovering("what an agent waits on could not be read", []))
		if (
			waiting.every(
				(each) =>
					each.form !== undefined || each.tool === ASK_TOOL || each.tool === PROPOSE_PLAN_TOOL,
			)
		) {
			yield* Effect.forEach(waiting, ({ id, form }) =>
				checkfu.answerQuestion(
					run,
					id,
					form === undefined ? QUESTION_SKIPPED : nothingSent(form, "cancel"),
				),
			)
		}
	})
