import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { Composer, ComposerEvents, FocusDraft } from "../src/ui/uicontext/components/Composer.ts"

// The send button rests quiet: with nothing written it has no fill and can't be pressed; once
// there are words it is the filled one, the one coloured thing in the composer.

const send = HtmlLocator.role("button", { name: "Send" })
const field = HtmlLocator.role("textbox", { name: "Leave a comment" })

const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () => HtmlScene.make(Composer, { label: "Leave a comment" })

describe("the composer's send button", () => {
	it("is quiet and can't be pressed while the field is empty, and filled once words are written", () => {
		scene((s) => {
			s.expectMount(field, FocusDraft({ focus: false }))
				.expect(send)
				.toHaveAttributes({ "data-look": "quiet", disabled: /^/u })
				.type(field, "Looks good")
				.emitted(ComposerEvents.Drafted({ text: "Looks good" }))
				.expect(send)
				.toHaveAttributes({ "data-look": "filled", disabled: false })
				// emptied again, it goes back to quiet
				.type(field, "   ")
				.emitted(ComposerEvents.Drafted({ text: "   " }))
				.expect(send)
				.toHaveAttributes({ "data-look": "quiet", disabled: /^/u })
		})
	})
})
