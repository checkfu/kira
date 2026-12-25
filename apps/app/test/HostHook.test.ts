import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ForgetHostHook, HearFromHost, RegisterHostHook } from "../src/settings/HostHook.ts"
import { hostHookLabels as WORDS } from "../src/settings/locale/en/hostHook.ts"

// KIR-520: registering the agent service's webhook is a person's press in Settings, never by itself.
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })
const press = HtmlLocator.role("button", { name: "Hear at once" })
const DOOR = "https://kira.example.com"

const scene = (
	hook: {
		state: "off" | "waiting" | "hearing" | "missed"
		registeredAt: number | null
		heardAt: number | null
		lacks?: ReadonlyArray<string>
	},
	door: string | null,
	work: (s: Effect.Success<ReturnType<typeof start>>) => void,
) => Effect.runSync(Effect.scoped(Effect.map(start(hook, door), work)))

const start = (
	hook: {
		state: "off" | "waiting" | "hearing" | "missed"
		registeredAt: number | null
		heardAt: number | null
		lacks?: ReadonlyArray<string>
	},
	door: string | null,
) =>
	Effect.map(HtmlScene.make(HearFromHost, {}), (s) =>
		s
			.loaded("hook", { lacks: [], machines: null, budgets: null, efforts: null, ...hook })
			.loaded("door", { url: door }),
	)

describe("hearing from the agent service at once", () => {
	it("says how kira asks now, and a press registers at the door's address", () => {
		scene({ state: "off", registeredAt: null, heardAt: null }, DOOR, (s) => {
			s.expect(Locator.text(WORDS["settings.hostHook.off"]))
				.toExist()
				.click(press)
				.expectExact(RegisterHostHook.make({ door: DOOR }).pipe(asked))
				.resolve(RegisterHostHook, undefined)
		})
	})

	it("cannot be pressed with no public address, and says why", () => {
		scene({ state: "off", registeredAt: null, heardAt: null }, null, (s) => {
			s.expect(Locator.text(WORDS["settings.hostHook.local"], { exact: false }))
				.toExist()
				.expect(press)
				.toBeDisabled()
		})
	})

	it("once registered offers to stop, and stopping takes it away", () => {
		scene({ state: "hearing", registeredAt: 1, heardAt: 2 }, DOOR, (s) => {
			s.expect(Locator.text(WORDS["settings.hostHook.hearing"]))
				.toExist()
				.expect(press)
				.toBeAbsent()
				.click(HtmlLocator.role("button", { name: "Stop" }))
				.expectExact(ForgetHostHook.make({}).pipe(asked))
				.resolve(ForgetHostHook, undefined)
		})
	})

	it("says what the agent service's release can't do, and nothing when it can do it all", () => {
		const without = "A hosted session's files can't be opened."
		const hook = { state: "off", registeredAt: null, heardAt: null } as const
		scene({ ...hook, lacks: [without] }, DOOR, (s) => {
			s.expect(Locator.text(`${without} ${WORDS["settings.hostHook.lacksUntil"]}`)).toExist()
		})
		scene(hook, DOOR, (s) => {
			s.expect(Locator.text(WORDS["settings.hostHook.lacksUntil"], { exact: false })).toBeAbsent()
		})
	})
})
