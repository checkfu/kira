import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import { cutSaying } from "@kira/board/CodeFeed"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AgentApproval, choicesOf, inFullOf } from "../src/AgentApproval.ts"
import { leftOutOf } from "../src/CallReading.ts"
import { PickCodeAsk } from "../src/CodeRun.ts"
import { Approval } from "../src/ui/uicontext/components/Approval.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage } from "./world.ts"

const SESSION = `code_${"a".repeat(32)}`
const ask = {
	id: "7",
	choices: [
		{ id: "reject", name: "Reject", kind: "reject_once" as const },
		{ id: "always", name: "Allow always", kind: "allow_always" as const },
		{ id: "once", name: "Allow", kind: "allow_once" as const },
	],
}
interface Asked {
	readonly session: string
	readonly ask: typeof ask
	readonly title: string
	readonly input: string
	readonly owner: string | null
}
const props: Asked = {
	session: SESSION,
	ask,
	title: "Run rm -rf build",
	input: "Run rm -rf build",
	owner: null,
}
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })
const pick = (choice: string) => ({ _tag: "RequestedPick", choice }) as const

const scene = (
	more: Partial<Asked & { standing: "Waiting" | "Allowed" | "Denied" | "Unanswered" }>,
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof AgentApproval>>>) => void,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(AgentApproval, { ...props, standing: "Waiting", ...more }), work),
		),
	)

/** The card as a page draws it, for a call of these words. */
const TheCard = Html.component({
	name: "TheCard",
	props: Schema.Struct({ call: Schema.String }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () =>
						AgentApproval(h, {
							key: "card",
							props: { ...props, title: h.props.call, input: h.props.call, standing: "Waiting" },
						}),
				}),
		}),
})

describe("what an agent that is not in a terminal asks about its call", () => {
	it("words the agent's own ways as Deny, Always allow and Allow once, the yes last", () => {
		assert.deepStrictEqual(
			choicesOf(ask).map((choice) => [choice.id, choice.label, choice.primary === true]),
			[
				["reject", "Deny", false],
				["always", "Always allow", false],
				["once", "Allow once", true],
			],
		)
	})

	it("offers only the kinds the agent offered", () => {
		assert.deepStrictEqual(
			choicesOf({ id: "1", choices: [{ id: "x", name: "Yes", kind: "allow_once" }] }).map(
				(choice) => choice.label,
			),
			["Allow once"],
		)
	})

	it("says it needs its person, and sends the way they pick to the machine", () => {
		scene({}, (s) => {
			s.expect(HtmlLocator.role("group", { name: "Approval for Run rm -rf build" }))
				.toExist()
				.childEmit(Approval, "approval:7", pick("always"))
				.expectExact(PickCodeAsk.make({ id: SESSION, ask: "7", option: "always" }).pipe(asked))
				.resolve(PickCodeAsk, undefined)
		})
	})

	it("says it needs you to its person alone", () => {
		scene({}, (s) => {
			s.expect(Locator.text("Needs you")).toExist()
		})
		scene({ owner: "Bea" }, (s) => {
			s.expect(Locator.text("Needs you")).toBeAbsent()
		})
	})

	it("takes one answer at a time", () => {
		scene({}, (s) => {
			s.childEmit(Approval, "approval:7", pick("once"))
				.expectExact(PickCodeAsk.make({ id: SESSION, ask: "7", option: "once" }).pipe(asked))
				.keepPending(PickCodeAsk)
				// the second press sends nothing: settling the first leaves nothing pending
				.childEmit(Approval, "approval:7", pick("reject"))
				.resolve(PickCodeAsk, undefined)
		})
	})

	it("shows two lines as two, and writes out what nobody would see", () => {
		assert.deepStrictEqual(inFullOf({ title: "make build", input: "make build" }), [])
		const two = "echo one\nrm -rf build"
		assert.deepStrictEqual(inFullOf({ title: two, input: two }), [
			{ label: "In full", value: two, kind: "code" },
		])
		assert.strictEqual(
			inFullOf({ title: "Terminal", input: "ls \u202E# tuo" })[0]?.value,
			"ls ⟨U+202E⟩# tuo",
		)
		// what only looks like a space, and an end pushed out of sight
		assert.strictEqual(
			inFullOf({ title: "Terminal", input: `ls\u00A0a${"\n".repeat(200)}rm -rf build` })[0]?.value,
			"ls⟨U+00A0⟩a\n⟨199 empty lines⟩\nrm -rf build",
		)
		assert.strictEqual(
			inFullOf({ title: "Terminal", input: `ls${" ".repeat(3000)}; rm -rf build` })[0]?.value,
			"ls⟨3000 spaces⟩; rm -rf build",
		)
	})

	it("says so where a part of what a yes would run is not shown", async () => {
		const hidden = Locator.text("Part of this looks like a secret, so it is not shown.", {
			exact: false,
		})
		for (const [call, warned] of [
			["sh [hidden]", 1],
			["make build", 0],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheCard, { call })
				yield* page.expect(HtmlLocator.role("group", { name: `Approval for ${call}` })).toExist()
				yield* page.expect(hidden).toHaveCount(warned)
			}).pipe(
				Effect.scoped,
				Effect.provide(PickCodeAsk.toLayer(Effect.succeed(() => Effect.void))),
				Effect.runPromise,
			)
		}
		assert.lengthOf(leftOutOf(cutSaying("a".repeat(5000), 4000)), 1)
		assert.deepStrictEqual(leftOutOf("make build"), [])
	})

	it("is a quiet word once it is answered, with no buttons", () => {
		scene({ standing: "Allowed" }, (s) => {
			s.expect(HtmlLocator.role("status", { name: "Run rm -rf build: Allowed" }))
				.toExist()
				.expect(HtmlLocator.role("button", { name: "Deny" }))
				.toBeAbsent()
		})
	})

	it("says an ask its turn left behind was not answered", () => {
		scene({ standing: "Unanswered" }, (s) => {
			s.expect(HtmlLocator.role("status", { name: "Run rm -rf build: Unanswered" })).toExist()
		})
	})
})
