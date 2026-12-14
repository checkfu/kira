import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AttachmentsOn } from "../src/AttachmentsOn.ts"
import { FilesOn } from "../src/FilesOn.ts"
import { SubIssues } from "../src/issue/SubIssues.ts"
import { IssueCodeSessions } from "../src/IssueCodeSessions.ts"
import { QuietAction } from "../src/QuietRow.ts"
import { color } from "../src/ui/uicontext/components/tokens.stylex.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { withOutside } from "./outside.ts"
import { StageMessage, world } from "./world.ts"

// SEEN: under an issue's description the row of small controls was as bright as the words above
// it. They rest in the dim text color and come up to the text's own on hover and keyboard focus.

const expected = stylex.create({
	quiet: {
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
			":focus-visible": color.fg,
		},
	},
	// the file picker is a label round its hidden input: it comes up while the input has focus
	picker: {
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
			":has(:focus-visible)": color.fg,
		},
	},
})

const Row = Html.component({
	name: "Row",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			QuietAction(h, { label: "Add a link to another issue", icon: "flow" }),
			SubIssues(h, {
				key: "sub-issues",
				props: { prefix: "KIR", parent: "issue_1", archived: false, subIssues: [] },
			}),
			IssueCodeSessions(h, {
				key: "code",
				props: { issue: "issue_1", issueKey: "KIR-1", archived: false },
			}),
			FilesOn(h, { key: "files", props: { homeType: "issue", home: "issue_1", quiet: true } }),
			AttachmentsOn(h, {
				key: "links",
				props: { homeType: "issue", home: "issue_1", quiet: true },
			}),
		),
})

/** Whether a node carries every class of a look. */
const carries = (
	node: { readonly attrs?: Readonly<Record<string, string | undefined>> | undefined },
	look: string,
) => {
	const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
	return look.split(/\s+/u).every((one) => has.has(one))
}

const classesOf = (role: "button" | "link", name: string) =>
	Locator.make(name, (root) =>
		Locator.all(root, HtmlLocator.role(role, { name })).filter((node) =>
			carries(node, String(sx(expected.quiet).class ?? "")),
		),
	)

/** The file picker: the label round the input named `name`, when it carries the dim look. */
const pickerOf = (name: string) =>
	Locator.make(name, (root) =>
		Locator.all(root, Locator.tag("label")).filter(
			(label) =>
				carries(label, String(sx(expected.picker).class ?? "")) &&
				Locator.all(label, HtmlLocator.label(name)).length === 1,
		),
	)

describe("the row of small controls under a description", () => {
	it("rests dim and comes up on hover and focus", async () => {
		// a host is set up, so a coding session can be started from the row
		const { layer } = world(() => {}, ["model-1"])
		assert.isAbove(String(sx(expected.quiet).class ?? "").split(/\s+/u).length, 1)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Row, {})
			yield* page.expect(classesOf("button", "Add a link to another issue")).toHaveCount(1)
			yield* page.expect(classesOf("button", "Add sub-issues")).toHaveCount(1)
			yield* page.expect(classesOf("link", "Start a coding session")).toHaveCount(1)
			// SEEN: the attach-a-file and add-a-link icons stayed bright beside the dim ones
			yield* page.expect(classesOf("button", "Add link")).toHaveCount(1)
			yield* page.expect(pickerOf("Add files")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
