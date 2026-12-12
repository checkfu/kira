import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { MachinesOnline } from "../src/Code.ts"
import { CodeHome } from "../src/CodeHomePage.ts"
import { codeSessionHref } from "../src/routes.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Code's home on a real board in memory, driven as a person drives it: what is
// typed there becomes a session in the board, on the person's own machine.

const STUDIO = `machine_${"a".repeat(32)}`

/**
 * Which machines have their line up. The board does not know: each machine's line is held
 * outside it, and there is none here, so the test says.
 */
const online = (machines: ReadonlyArray<string>) =>
	MachinesOnline.toLayer(Effect.succeed(() => Effect.succeed(machines)))

/** The door's address, which the server gives and the board does not: none, as in local dev. */
const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

/** Code's home as the shell draws it: under the words, the clock and the toasts. */
const Home = Html.component({
	name: "Home",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => CodeHome(h, { key: "page", props: { project: null } }),
						}),
				}),
		}),
})

describe("Code's home", () => {
	it("starts a session on the person's own machine, and the board holds it after", async () => {
		const { board, layer } = world((board) => {
			board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
		})
		const prompt = HtmlLocator.role("textbox", { name: "Start a session" })
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.type(prompt, "Fix the login bug")
			yield* page.keydown(prompt, "Enter")
			// its answer takes the person to the session
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide([layer, online([STUDIO]), door]), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.deepStrictEqual(
			[session?.owner, session?.machine, session?.harness, session?.life],
			[BEA, STUDIO, "claude-code", { _tag: "Starting" }],
		)
		assert.strictEqual(board.code.get(session?.id ?? "")?.prompt, "Fix the login bug")
		assert.strictEqual(at, codeSessionHref(session?.id ?? ""))
	})
})
