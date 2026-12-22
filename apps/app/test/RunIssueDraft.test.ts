import { UiSchema } from "effect/ui"
import {
	DraftSchema,
	closedDraft,
	openDraft,
	closeDraft,
	fileable,
	newIssueOf,
	savingOf,
	writing,
} from "../src/NewIssue.ts"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, it } from "vitest"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { automationRunHref } from "../src/routes.ts"
import { StageMessage, world } from "./world.ts"
const AnyPage = Html.component({
	name: "AnyPage",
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
					view: () => NewIssueKey(h, { key: "new", props: { project: null } }),
				}),
		}),
})
const title = HtmlLocator.label("Issue title")
const description = HtmlLocator.label("Description")
const neutral = "Investigate failed automation run"
const address = automationRunHref("a1", 7)
it("copies the run address, opens C, types a title and pastes the address", async () => {
	const { layer } = world()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AnyPage, {})
		const copied = address
		yield* page.press("c")
		yield* TestHost.settle
		yield* page.type(title, neutral)
		yield* page.type(description, copied)
		yield* page.expect(title).toHaveValue(neutral)
		yield* page.expect(description).toHaveValue(address)
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

const Message = UiSchema.TaggedEnum({
	Offer: {},
	Edit: { value: Schema.String },
	Cancel: {},
	Confirm: {},
})
const scene = (write: (issue: ReturnType<typeof newIssueOf>) => void) =>
	Html.component({
		name: "RunDraft",
		message: Message,
		model: Schema.Struct({ draft: DraftSchema }),
		props: Schema.Struct({
			accessible: Schema.Boolean,
			run: Schema.Struct({
				automation: Schema.String,
				number: Schema.Int,
				inKira: Schema.Boolean,
				endedHow: Schema.String,
				why: Schema.String,
				input: Schema.String,
			}),
			initial: DraftSchema,
		}),
	}).make({
		init: ($) => ({ draft: $.props.initial }),
		update: ($, message) => {
			const { draft } = $.model
			return Message.match(message, {
				Offer: () => ({
					draft: openDraft(draft, {
						...writing(),
						title: neutral,
						description: automationRunHref($.props.run.automation, $.props.run.number),
					}),
				}),
				Edit: ({ value }) => ({
					draft: draft._tag === "Writing" ? { ...draft, title: value } : draft,
				}),
				Cancel: () => ({ draft: closeDraft(draft) }),
				Confirm: () => {
					const ready = fileable(draft)
					if (ready === undefined) {
						return $.model
					}
					write(newIssueOf(ready))
					return { draft: savingOf(ready) }
				},
			})
		},
		view: (h, { draft }) =>
			h.div.children(
				h.props.accessible &&
					h.props.run.endedHow === "failed" &&
					h.button.on("click", Message.Offer()).children("Draft issue"),
				draft._tag === "Writing" && [
					h.input
						.attrs({ "aria-label": "Issue title" })
						.value(draft.title)
						.on("input", ({ value }) => Message.Edit({ value })),
					h.textarea.attrs({ "aria-label": "Description", readonly: "" }).value(draft.description),
					h.button.on("click", Message.Cancel()).children("Cancel"),
					h.button.on("click", Message.Confirm()).children("Create issue"),
				],
			),
	})
const run = {
	automation: "a1",
	number: 7,
	inKira: true,
	endedHow: "failed",
	why: "Private error",
	input: "Private trigger",
}
const button = (name: string) => HtmlLocator.role("button", { name })
const offer = button("Draft issue")
it.each([true, false])(
	"reviews, cancels and reopens without publishing private fields (local %s)",
	async (inKira) => {
		const writes: Array<ReturnType<typeof newIssueOf>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				scene((issue) => writes.push(issue)),
				{ accessible: true, run: { ...run, inKira }, initial: closedDraft },
			)
			yield* page.click(offer)
			yield* page.expect(title).toHaveValue(neutral)
			yield* page.expect(description).toHaveValue(address)
			yield* page.type(title, "Edited")
			yield* page.click(offer)
			yield* page.expect(title).toHaveValue("Edited")
			yield* page.click(button("Cancel"))
			yield* page.expect(title).toBeAbsent()
			yield* page.click(offer)
			yield* page.expect(title).toHaveValue("Edited")
			assert.isEmpty(writes)
			yield* page.click(button("Create issue"))
			yield* page.click(offer)
			yield* page.expect(button("Create issue")).toBeAbsent()
			assert.deepStrictEqual(writes, [
				newIssueOf({ ...writing(), title: "Edited", description: address }),
			])
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	},
)
it("keeps a pending issue and offers nothing for inaccessible or successful runs", async () => {
	const pending = { ...writing(), title: "Pending", description: "Unsaved text" }
	const screen = scene(() => assert.fail("Unexpected write"))
	await Effect.gen(function* () {
		for (const initial of [pending, closeDraft(pending), savingOf(pending)]) {
			const page = yield* HtmlPlay.make(screen, { initial, run, accessible: true })
			yield* page.click(offer)
			if (initial._tag === "Saving") {
				yield* page.expect(title).toBeAbsent()
			} else {
				yield* page.expect(title).toHaveValue("Pending")
				yield* page.expect(description).toHaveValue("Unsaved text")
			}
		}
		for (const accessible of [false, true]) {
			const page = yield* HtmlPlay.make(screen, {
				initial: closedDraft,
				run: { ...run, endedHow: accessible ? "done" : "failed" },
				accessible,
			})
			yield* page.expect(offer).toBeAbsent()
		}
	}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
})
