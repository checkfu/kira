import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { Composer, ComposerEvents, FocusDraft } from "../src/ui/uicontext/components/Composer.ts"

// While the agent runs a reply and something is written, Queue has a second choice beside it: Stop
// and send. It says so in the event, for the app to stop the run before it sends. Without the
// prop, or when the agent is not running, there is no such button.

const field = HtmlLocator.role("textbox", { name: "Message the bot" })
const stopAndSend = HtmlLocator.role("button", { name: "Stop and send" })

const scene = (
	props: { readonly running?: boolean; readonly stopAndSend?: boolean },
	work: (s: Effect.Success<ReturnType<typeof start>>) => void,
) => Effect.runSync(Effect.scoped(Effect.map(start(props), work)))
const start = (props: { readonly running?: boolean; readonly stopAndSend?: boolean }) =>
	HtmlScene.make(Composer, { label: "Message the bot", busy: true, ...props })

describe("Stop and send", () => {
	it("appears once words are written while the agent runs, and sends with the stop asked for", () => {
		scene({ running: true, stopAndSend: true }, (s) => {
			s.expectMount(field, FocusDraft({ focus: false }))
				.expect(stopAndSend)
				.toBeAbsent()
				.type(field, "Do this instead")
				.emitted(ComposerEvents.Drafted({ text: "Do this instead" }))
				.expect(stopAndSend)
				.toExist()
				.click(stopAndSend)
				.emitted(
					ComposerEvents.Sent({
						text: "Do this instead",
						mode: null,
						queued: true,
						interrupts: true,
					}),
				)
				.emitted(ComposerEvents.Drafted({ text: "" }))
				.resolve(HtmlCommand.Focus, { found: true })
		})
	})

	it("is not offered where the page didn't ask for it, nor while the agent is idle", () => {
		scene({ running: true }, (s) => {
			s.expectMount(field, FocusDraft({ focus: false }))
				.type(field, "Do this")
				.emitted(ComposerEvents.Drafted({ text: "Do this" }))
				.expect(stopAndSend)
				.toBeAbsent()
		})
		scene({ running: false, stopAndSend: true }, (s) => {
			s.expectMount(field, FocusDraft({ focus: false }))
				.type(field, "Do this")
				.emitted(ComposerEvents.Drafted({ text: "Do this" }))
				.expect(stopAndSend)
				.toBeAbsent()
		})
	})
})
