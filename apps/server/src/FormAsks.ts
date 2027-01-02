import type { Board } from "@kira/board/Board"
import { appNameOf, isServerOf } from "@kira/board/Connections"
import type { FormAnswer, FormShown } from "@kira/board/ServerForms"
import { replyTo } from "@kira/board/ServerForms"
import * as Effect from "effect/Effect"
import { Answered } from "./Answered.ts"
import type { CheckfuError, HostAsk, makeCheckfu } from "./Checkfu.ts"

// A form a connected server asks its person to fill in: who asks and where the answer goes are read
// from the connection kira holds, and what its person sends is checked against the form the agent
// service holds now, never against what a page says the form was.

const NO_CONNECTION =
	"kira holds no such connection any more, so an answer has nowhere it is known to go. Decline it."

/** A held call as its person is shown it: a form with who asks for it. */
interface AskShown extends Omit<HostAsk, "form" | "given"> {
	readonly form?: FormShown
}

export const shownAsk = (
	board: Pick<Board, "connections">,
	{ form, given: _, ...ask }: HostAsk,
): AskShown => {
	if (form === undefined) {
		return ask
	}
	const { server = "" } = ask
	const connection = board.connections
		.list()
		.find((each) => each.state !== "disconnected" && isServerOf(each, server))
	return {
		...ask,
		form:
			connection === undefined
				? { ...form, refused: form.refused ?? NO_CONNECTION, from: server, goesTo: null }
				: { ...form, from: appNameOf(connection), goesTo: connection.server },
	}
}

/** Sends a form's answer to the agent service, for the server that asked; one that does not fit is refused. */
export const answerForm = (
	checkfu: Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "answerQuestion">,
	run: string,
	ask: string,
	form: FormShown,
	answer: FormAnswer | undefined,
): Effect.Effect<void, Answered | CheckfuError> =>
	Effect.gen(function* () {
		if (answer === undefined) {
			// a page from before forms offers a yes or a no
			return yield* new Answered({
				status: 400,
				message: "A connected server asks for a few details. Reload the page to fill them in.",
			})
		}
		const reply = replyTo(form, answer)
		if (reply._tag === "Wrong") {
			return yield* new Answered({ status: 400, message: reply.why })
		}
		yield* checkfu.answerQuestion(run, ask, reply.text)
	})
