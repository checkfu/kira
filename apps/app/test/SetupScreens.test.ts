import { Effect, Redacted } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { SetModelKey } from "../src/ModelKeys.ts"
import { ConnectMachine } from "../src/CodeConnect.ts"
import {
	SetupConnect,
	SetupEvents,
	SetupKey,
	SetupMachine,
	SKIP_CONNECT,
	SKIP_KEY,
	SKIP_MACHINE,
} from "../src/SetupScreens.ts"
import { ConnectClients } from "../src/settings/McpClients.ts"

// The three steps offered after starting the workspace: each screen, what skipping it says, and how
// it ends for the screen that placed it.

/** What an ask comes back with is left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })

const KEY = "sk-test-0123456789"
const save = HtmlLocator.role("button", { name: "Save key" })
const skip = HtmlLocator.role("button", { name: "Skip" })
const skipRest = HtmlLocator.role("button", { name: "Skip the rest" })

const keyScene = (
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof SetupKey>>>) => void,
) => Effect.runSync(Effect.scoped(Effect.map(HtmlScene.make(SetupKey, {}), work)))

describe("setup, step one: a model key", () => {
	it("asks for a provider's key, and says what skipping costs where Skip is", () => {
		keyScene((s) => {
			s.expect(HtmlLocator.role("heading", { name: "A model key" }))
				.toExist()
				.expect(HtmlLocator.role("option", { name: "OpenAI" }))
				.toHaveAttribute("selected")
				.expect(HtmlLocator.label("Key"))
				.toHaveValue("")
				.expect(Locator.text(SKIP_KEY))
				.toExist()
				.expect(skip)
				.toExist()
		})
	})

	it("saves the key for the chosen provider as Settings does, and ends the step done", () => {
		keyScene((s) => {
			s.change(HtmlLocator.label("Provider"), "anthropic")
				.type(HtmlLocator.label("Key"), `  ${KEY}\n`)
				.click(save)
				.expectExact(
					SetModelKey.make({ provider: "anthropic", value: Redacted.make(KEY) }).pipe(asked),
				)
				.resolve(SetModelKey, undefined)
				.emitted(SetupEvents.Answered({ answer: "Done" }))
		})
	})

	it("says why a key was refused and stays on the step, with the key let go of", () => {
		keyScene((s) => {
			s.type(HtmlLocator.label("Key"), KEY)
				.click(save)
				.expectExact(
					SetModelKey.make({ provider: "openai", value: Redacted.make(KEY) }).pipe(asked),
				)
				.fail(SetModelKey, "That key was refused by the agent service.")
				.expect(Locator.text("That key was refused by the agent service."))
				.toExist()
				// nothing ended the step, and the field was let go of
				.expect(HtmlLocator.label("Key"))
				.toHaveValue("")
		})
	})

	it("does not send a key that is too short, and says so", () => {
		keyScene((s) => {
			s.type(HtmlLocator.label("Key"), "short")
				.click(save)
				.expectNone()
				.expect(Locator.text("The value is 8 characters or more, with no spaces."))
				.toExist()
		})
	})

	it("ends the step skipped, asking nothing of the service", () => {
		keyScene((s) => {
			s.click(skip).emitted(SetupEvents.Answered({ answer: "Skipped" }))
		})
		// KIR-808: or skips this step and the rest, and the workspace opens
		keyScene((s) => {
			s.click(skipRest).emitted(SetupEvents.SkippedRest())
		})
	})
})

describe("setup, step two: connecting an AI app", () => {
	const scene = (
		work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof SetupConnect>>>) => void,
	) => Effect.runSync(Effect.scoped(Effect.map(HtmlScene.make(SetupConnect, {}), work)))

	it("places the address and the apps' setup, and says what skipping costs", () => {
		scene((s) => {
			s.expect(HtmlLocator.role("heading", { name: "Connect an AI app" }))
				.toExist()
				.expect(Locator.text(SKIP_CONNECT))
				.toExist()
			assert.lengthOf(Scene.children(s.view, ConnectClients), 1)
		})
	})

	it("ends the step done, or skipped", () => {
		scene((s) => {
			s.click(HtmlLocator.role("button", { name: "Done" })).emitted(
				SetupEvents.Answered({ answer: "Done" }),
			)
		})
		scene((s) => {
			s.click(skip).emitted(SetupEvents.Answered({ answer: "Skipped" }))
		})
		scene((s) => {
			s.click(skipRest).emitted(SetupEvents.SkippedRest())
		})
	})
})

describe("setup, step three: coding sessions on this computer", () => {
	const scene = (
		work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof SetupMachine>>>) => void,
	) => Effect.runSync(Effect.scoped(Effect.map(HtmlScene.make(SetupMachine, {}), work)))

	it("places the machine panel, and says what skipping costs", () => {
		scene((s) => {
			s.expect(HtmlLocator.role("heading", { name: "Run coding sessions on this computer" }))
				.toExist()
				.expect(Locator.text(SKIP_MACHINE))
				.toExist()
			assert.lengthOf(Scene.children(s.view, ConnectMachine), 1)
		})
	})

	it("says sessions run in the cloud only where Skip is", () => {
		assert.include(SKIP_MACHINE, "cloud only")
		assert.include(SKIP_MACHINE, "Code has this again")
	})

	it("ends the step done, or skipped", () => {
		scene((s) => {
			s.click(HtmlLocator.role("button", { name: "Done" })).emitted(
				SetupEvents.Answered({ answer: "Done" }),
			)
		})
		scene((s) => {
			s.click(skip).emitted(SetupEvents.Answered({ answer: "Skipped" }))
		})
	})
})
