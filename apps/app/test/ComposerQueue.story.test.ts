import type { Component } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { Story } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { accepted, pending, refused } from "../src/ui/uicontext/components/domain/Outcome.ts"

// Every order in which messages are written and sent, the place answers (taken or refused), and
// refused words are put back. Each message is a number, one past the last written: whatever is in
// the box, offered beside it, on its way or waiting behind that reads, put together, as those still
// the person's, in order (words put back go before the box's, whatever was offered after them). Only
// two things let words go: the place taking them, and their person discarding an offer.

type Model = Component.Model<typeof Composer>
type Message = Component.Message<typeof Composer>

const MESSAGES = 3

const wordsIn = (text: string): ReadonlyArray<string> =>
	text.split(/\s+/u).filter((word) => word !== "")

const sendOf = (model: Model) => model.submission?.send ?? { _tag: "Idle" as const }

/** The words offered, then those on their way, then those waiting behind them, then the box's. */
const heldBy = (model: Model): ReadonlyArray<string> => {
	const send = sendOf(model)
	return [
		...(model.submission?.offers ?? []).flatMap((offer) => wordsIn(offer.words)),
		...(send._tag === "Sending"
			? [send.words, ...send.queued.map((each) => each.words)].flatMap(wordsIn)
			: []),
		...wordsIn(model.draft),
	]
}

/** The words still the person's after a message, given those before it. */
const keptAfter = (before: Model, message: Message): ReadonlyArray<string> => {
	const held = heldBy(before)
	const send = sendOf(before)
	if (message._tag === "ChangedDraft") {
		return [...heldBy({ ...before, draft: "" }), ...wordsIn(message.text)]
	}
	if (
		message._tag === "SettledSubmission" &&
		message.outcome._tag === "Accepted" &&
		send._tag === "Sending"
	) {
		const taken = wordsIn(send.words)
		return held.filter((word) => !taken.includes(word))
	}
	if (message._tag === "ClickedDiscard") {
		const gone = wordsIn(before.submission?.offers[message.at]?.words ?? "")
		return held.filter((word) => !gone.includes(word))
	}
	return held
}

describe("the composer's queue, in every order", () => {
	it("keeps every word in one place, in order, until the place takes it", () => {
		const explored = Story.explore(
			Composer,
			{ label: "Message", outcome: pending("none") },
			{
				messages: (model): ReadonlyArray<Message> => {
					const send = sendOf(model)
					const last = Math.max(0, ...heldBy(model).map(Number))
					const more: ReadonlyArray<Message> =
						last < MESSAGES
							? [{ _tag: "ChangedDraft", text: `${model.draft} ${last + 1}`.trim(), caret: null }]
							: []
					const answers: ReadonlyArray<Message> =
						send._tag === "Sending"
							? [accepted(send.request), refused(send.request, "It is archived.")].map(
									(outcome) => ({ _tag: "SettledSubmission", outcome }),
								)
							: []
					const offers = (model.submission?.offers ?? []).flatMap(
						(_, at): ReadonlyArray<Message> => [
							{ _tag: "ClickedPutBack", at },
							{ _tag: "ClickedDiscard", at },
						],
					)
					return [...more, { _tag: "SubmittedDraft" }, ...answers, ...offers]
				},
				commands: [
					// where the caret goes is the Plays' to prove (SendQueue.test.ts): it answers nothing
					[HtmlCommand.Focus, { success: [] }],
					[HtmlCommand.Select, { success: [] }],
				],
				transition: ({ before, message, after }) => {
					if (message._tag === "ClickedPutBack") {
						assert.sameMembers([...heldBy(after)], [...heldBy(before)])
					} else {
						assert.deepStrictEqual(heldBy(after), keptAfter(before, message))
					}
				},
				depth: 7,
			},
		)
		assert.isAbove(explored.states, 100)
	})
})
