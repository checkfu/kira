import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import { cutSaying } from "@kira/board/CodeFeed"
import type { CodeChange } from "@kira/board/CodeFeed"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AgentApproval, choicesOf, inFullOf } from "../src/AgentApproval.ts"
import { leftOutOf } from "../src/CallReading.ts"
import { PickCodeAsk } from "../src/CodeRun.ts"
import { Diff } from "../src/ui/uicontext/components/Diff.ts"
import { Approval } from "../src/ui/uicontext/components/Approval.ts"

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
	readonly said: string
	readonly changes: ReadonlyArray<CodeChange>
	readonly moreChanges: number
	readonly owner: string | null
}
const props: Asked = {
	session: SESSION,
	ask,
	title: "Run rm -rf build",
	input: "Run rm -rf build",
	said: "Run rm -rf build",
	changes: [],
	moreChanges: 0,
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

const Shown = Schema.Struct({ before: Schema.String, after: Schema.String, title: Schema.String })
const Warned = Schema.Struct({ warnings: Schema.Array(Schema.String) })
/** What the card is given to warn of: a scene draws nothing of a child, so it is read from what the child is given. */
const warnedOf = (s: { readonly view: Parameters<typeof Scene.children>[0] }) =>
	Scene.children(s.view, Approval).map(({ props: given }) =>
		Schema.is(Warned)(given) ? given.warnings : null,
	)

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

	// SEEN: an edit was allowed by its path alone, with nothing on the card of what it would change
	it("shows the change a yes is for, and says where it is cut", () => {
		const change = { path: "a.ts", edits: [{ before: "1", after: "2" }], whole: false, cut: true }
		scene({ title: "Edit a.ts", input: "a.ts", changes: [change] }, (s) => {
			assert.deepStrictEqual(
				Scene.children(s.view, Diff).map(({ props: given }) =>
					Schema.is(Shown)(given) ? [given.before, given.after, given.title] : null,
				),
				[["1", "2", "a.ts"]],
			)
			assert.deepStrictEqual(warnedOf(s), [["The change is too long to show whole here."]])
			// and again between the change and the answers: a long one puts the card's head out of sight
			s.expect(Locator.text("The change is too long to show whole here.")).toExist()
		})
		scene({ title: "Edit a.ts", input: "a.ts", moreChanges: 3 }, (s) => {
			assert.deepStrictEqual(warnedOf(s), [["3 more changes are not shown here."]])
		})
	})

	it("numbers the lines of a whole file, and never those of a piece of one", () => {
		const change = { path: "a.ts", edits: [{ before: "1", after: "2" }], cut: false }
		scene(
			{
				changes: [
					{ ...change, whole: false },
					{ ...change, path: "b.ts", whole: true },
				],
			},
			(s) =>
				assert.deepStrictEqual(
					Scene.children(s.view, Diff).map(({ props: given }) =>
						Schema.is(Schema.Struct({ piece: Schema.Literal(true) }))(given),
					),
					[true, false],
				),
		)
		const drawn = {
			id: "a",
			before: "a\nb\nc\nd\ne\nf\ntea\n",
			after: "a\nb\nc\nd\ne\nf\ncoffee\n",
		}
		for (const [piece, numbers] of [
			[false, 2],
			[true, 0],
		] as const) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(HtmlScene.make(Diff, { ...drawn, piece }), (s) =>
						s
							.expect(Locator.text("coffee"))
							.toExist()
							.expect(Locator.text("7"))
							.toHaveCount(numbers),
					),
				),
			)
		}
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

	it("says so where a part of what a yes would run is not shown", () => {
		const hidden =
			"Part of this looks like a secret, so it is not shown. Allow it only if you know what is there."
		scene({ title: "sh [hidden]", input: "sh [hidden]" }, (s) => {
			assert.deepStrictEqual(warnedOf(s), [[hidden]])
		})
		// someone who can't answer is not told when to allow it
		scene({ title: "sh [hidden]", input: "sh [hidden]", owner: "Ada" }, (s) => {
			assert.deepStrictEqual(warnedOf(s), [
				["Part of this looks like a secret, so it is not shown."],
			])
		})
		scene({}, (s) => {
			assert.deepStrictEqual(warnedOf(s), [[]])
		})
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
