import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Composer, ComposerEvents, FocusDraft } from "../src/ui/uicontext/components/Composer.ts"

// KIR-666. Words selected in the message box bring up a bar to make them bold, italic, struck
// through, code, a link or a list; Cmd+B, Cmd+I and Cmd+Shift+X do the first three.

type Steps = Effect.Success<ReturnType<typeof start>>

const box = Locator.inside(HtmlLocator.label("Message"), Locator.tag("textarea"))

const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
// the box asks to be focused as it opens; the host runs no mount, so that is acknowledged
const start = () =>
	Effect.map(HtmlScene.make(Composer, { label: "Message" }), (s) =>
		s.expectMount(box, FocusDraft({ focus: false })),
	)

const bar = HtmlLocator.role("toolbar", { name: "Format" })
const press = (name: string) => Locator.inside(bar, HtmlLocator.role("button", { name }))

/** Words typed with `from`..`to` selected: the box says what the draft is now. */
const typed = (s: Steps, value: string, from: number, to: number) =>
	s
		.type(box, value, { selectionStart: from, selectionEnd: to })
		.emitted(ComposerEvents.Drafted({ text: value }))

/** What a format leaves: the box says the words it made. */
const made = (s: Steps, after: string) =>
	s
		.emitted(ComposerEvents.Drafted({ text: after }))
		// the box takes the focus back, with the words it made selected
		.resolve(HtmlCommand.Focus, { found: true })
		.resolve(HtmlCommand.Select, { found: true })
		.expect(box)
		.toHaveValue(after)

describe("the formatting bar", () => {
	it("shows while words are selected, and not for a caret alone", () => {
		scene((s) => {
			typed(s, "make it loud", 12, 12).expect(bar).toBeAbsent()
			typed(s, "make it loud", 8, 12).expect(bar).toExist()
		})
	})

	// KIR-666 walked on live: the bar stood at the box's left edge, not over the words. It hangs from
	// the words selected, set in the box's own text, so it is over them wherever they wrap to.
	it("hangs from the selected words, set where they are in the text", () => {
		scene((s) => {
			const anchor = Locator.attr("data-format-anchor", "")
			typed(s, "make it loud", 8, 12).expect(Locator.inside(anchor, bar)).toExist()
			s.expect(Locator.inside(anchor, Locator.attr("data-format-selected", ""))).toExist()
			s.expect(
				Locator.and(Locator.attr("data-format-selected", ""), Locator.text("loud")),
			).toExist()
			// the words before it are set before the anchor, so the anchor is where "loud" is
			s.expect(
				Locator.and(Locator.attr("data-format-before", ""), Locator.text("make it ")),
			).toExist()
		})
	})

	it("makes the selection bold, italic, struck through, code, a link, or a list", () => {
		scene((s) => {
			typed(s, "make it loud", 8, 12).click(press("Bold"))
			made(s, "make it **loud**")
			typed(s, "make it loud", 8, 12).click(press("Italic"))
			made(s, "make it _loud_")
			typed(s, "make it loud", 8, 12).click(press("Strikethrough"))
			made(s, "make it ~~loud~~")
			typed(s, "make it loud", 8, 12).click(press("Code"))
			made(s, "make it `loud`")
			typed(s, "see docs", 4, 8).click(press("Link"))
			made(s, "see [docs](url)")
			typed(s, "one", 0, 3).click(press("List"))
			made(s, "- one")
		})
	})

	it("is done by Cmd+B, Cmd+I and Cmd+Shift+X on the selection", () => {
		scene((s) => {
			const chord = (key: string, shift = false) =>
				s.keydown(box, key, { meta: true, shift, selectionStart: 8, selectionEnd: 12 })
			typed(s, "make it loud", 8, 12)
			chord("b")
			made(s, "make it **loud**")
			typed(s, "make it loud", 8, 12)
			chord("i")
			made(s, "make it _loud_")
			typed(s, "make it loud", 8, 12)
			chord("x", true)
			made(s, "make it ~~loud~~")
		})
	})
})
