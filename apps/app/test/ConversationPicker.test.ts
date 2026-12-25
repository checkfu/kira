import type { MachineConversations } from "@kira/board/MachineConversations"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { StartCode } from "../src/Code.ts"
import { ConversationPicker } from "../src/ConversationPicker.ts"
import { ConversationsThere } from "../src/ConversationsThere.ts"

const Started = UiSchema.TaggedEnum({ Started: { id: Schema.String } })
const STUDIO = `machine_${"a".repeat(32)}`

/** A form that says which session it was told was started. */
const Form = Html.component({
	name: "Form",
	model: Schema.Struct({ session: Schema.String }),
	message: Started,
}).make({
	init: () => ({ session: "" }),
	update: { Started: ($, { id }) => $.evolve({ session: id }) },
	view: (h, model) =>
		h.div.children(
			ConversationPicker(h, {
				key: "conversations",
				props: {
					project: "p1",
					machine: { id: STUDIO, name: "Studio" },
					agent: { id: "codex", name: "Codex" },
					gives: { without: ["program:notes"] },
				},
				onEmit: ({ id }) => Started.Started({ id }),
			}),
			h.output.attrs({ "aria-label": "told" }).children(model.session),
		),
})

const LISTED: MachineConversations = {
	_tag: "Listed",
	folder: "/work/web",
	conversations: [
		{ id: "one", title: "Fix the login", at: 1_800_000_000_000 },
		{ id: "two", title: null, at: null },
	],
}

describe("going on from a conversation on a machine", () => {
	const button = HtmlLocator.role("button", { name: "Continue a conversation from Studio…" })
	const note = HtmlLocator.role("note")
	const row = (name: RegExp) => HtmlLocator.role("menuitem", { name })
	const yes = HtmlLocator.role("button", { name: "Share and continue" })
	const told = HtmlLocator.role("status", { name: "told" })
	const page = HtmlPlay.make(Form, {})
	type Page = Effect.Success<typeof page>
	/** The form over a machine that answers so; and every start asked for. */
	const play = (
		there: Effect.Effect<MachineConversations, string>,
		work: (page: Page) => ReturnType<Page["click"]>,
	) => {
		const starts: Array<Parameters<typeof StartCode.make>[0]> = []
		return page.pipe(
			Effect.flatMap(work),
			Effect.scoped,
			Effect.provide([
				TestHost.layer(),
				ConversationsThere.toLayer(() => there),
				StartCode.toLayer((asked) =>
					Effect.sync(() => {
						starts.push(asked)
						return { id: "code_1" }
					}),
				),
			]),
			Effect.as(starts),
			Effect.runPromise,
		)
	}

	it("opens the one picked, once its person has said yes to everyone reading it", async () => {
		const starts = await play(Effect.succeed(LISTED), (form) =>
			Effect.gen(function* () {
				yield* form.click(button)
				yield* form.expect(row(/Untitled conversation/u)).toExist()
				yield* form.click(row(/Fix the login/u))
				yield* form
					.expect(HtmlLocator.role("dialog", { name: "Continue “Fix the login” in kira?" }))
					.toHaveText(/Everyone in this workspace will be able to read all of it/u)
				yield* form.expect(told).toHaveText("")
				yield* form.click(yes)
				yield* form.expect(told).toHaveText("code_1")
			}),
		)
		assert.deepStrictEqual(starts, [
			{
				prompt: "",
				project: "p1",
				machine: STUDIO,
				agent: "codex",
				agentName: "Codex",
				askedIn: null,
				conversation: "one",
				title: "Fix the login",
				without: ["program:notes"],
			},
		])
	})

	it("starts nothing when its person takes it back", async () => {
		const starts = await play(Effect.succeed(LISTED), (form) =>
			Effect.gen(function* () {
				yield* form.click(button)
				yield* form.click(row(/Fix the login/u))
				yield* form.click(HtmlLocator.role("button", { name: "Cancel" }))
				yield* form.expect(told).toHaveText("")
			}),
		)
		assert.deepStrictEqual(starts, [])
	})

	it("says why there is nothing to pick", () => {
		const answers: ReadonlyArray<readonly [Effect.Effect<MachineConversations, string>, RegExp]> = [
			[Effect.succeed({ ...LISTED, conversations: [] }), /has no conversations in \/work\/web/u],
			[Effect.succeed({ _tag: "NoFolder" }), /no folder on Studio yet/u],
			[Effect.succeed({ _tag: "CantList" }), /can't list its conversations/u],
			[Effect.succeed({ _tag: "Failed", why: "Sign in first." }), /Sign in first/u],
			[Effect.fail("Update the connector"), /Update the connector/u],
		]
		return Effect.runPromise(
			Effect.forEach(answers, ([there, words]) =>
				Effect.promise(() =>
					play(there, (form) =>
						Effect.gen(function* () {
							yield* form.click(button)
							yield* form.expect(note).toHaveText(words)
						}),
					),
				),
			),
		)
	})
})
