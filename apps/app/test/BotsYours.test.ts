import { NO_HOST } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import type { HostedBot } from "@kira/board/HostedBots"
import { Refused } from "@kira/board/Refused"
import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, beforeEach, describe, it, vi } from "vitest"
import { AS_YOU_MEANS, HOST_UNREACHABLE_BOTS } from "../src/bots/parts.ts"
import { NOT_SAVED_YET } from "../src/UnsavedText.ts"
import { Yours } from "../src/bots/Yours.ts"
import { MakeHostedBot } from "../src/Kira.ts"
import type { Failure } from "../src/kira/Client.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, UNREACHED, world } from "./world.ts"
import { SCENE_ME } from "./scene.ts"

const TheYours = Html.component({
	name: "TheYours",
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
							props: {}, // (in a main of the stage's own, so a test can read the page top to bottom)
							view: () => h.main.children(Yours(h, { key: "page" })),
						}),
				}),
		}),
})

const MAX = `agent_${"d".repeat(32)}`

/** What the agents' host can run, where the workspace has one. */
const MODELS = ["anthropic/model-1"]
/** What a chat costs, said where a bot is made. */
const SPENDS = "Each chat is paid for by this workspace."
const anyNewBot = HtmlLocator.role("button", { name: "New bot" })
/** The header's New bot: the empty list has one too */
const newBot = Locator.inside(Locator.tag("header"), anyNewBot)
const dialog = HtmlLocator.role("dialog", { name: "Make a bot" })
/** what a bot is made without, until More is pressed */

/** A workspace with a host: the form that makes a bot is there. */
const hosted = () => world(undefined, MODELS)

describe("your bots, each opening where its person talks to it", () => {
	it("goes to its conversation once there is one, and to its page until then", async () => {
		const OWL = `agent_${"e".repeat(32)}`
		const MAIN = `chat_${"2".repeat(32)}`
		const { layer } = world((made) => {
			for (const [id, name, at] of [
				[MAX, "Max", 3],
				[OWL, "Owl", 5],
			] as const) {
				made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, at), null)
				made.hosted.made(
					id,
					{ agent: `host-${name}`, vault: "host-vault", keyDigest: name },
					at + 1,
				)
			}
			made.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(BEA, 8))
		}, MODELS)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			const list = HtmlLocator.role("list", { name: "Your bots" })
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link", { name: /Max/u })))
				.toHaveAttribute("href", `/bots/chats/${MAIN}`)
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link", { name: /Owl/u })))
				.toHaveAttribute("href", `/bots/yours/${OWL}`)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("your bots on a workspace with no agents' host", () => {
	it("says what is missing and what to set, in place of a form that could only be refused", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(HtmlLocator.role("status")).toHaveText(NO_HOST)
			// said once: the empty list under it says only that there are none (KIR-1031)
			yield* page.expect(Locator.text("You have no bots yet")).toExist()
			yield* page.expect(Locator.text("agent service", { exact: false })).toHaveCount(1)
			// and the empty list does not tell a person to make a bot they cannot make
			yield* page.expect(Locator.text("Make one, then say something to it.")).toBeAbsent()
			// nothing to make a bot on: the header offers no New bot, and the empty list none either
			yield* page.expect(anyNewBot).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})

describe("your bots when the agents' host does not answer", () => {
	it("says the host could not be reached and nothing starts until it can, and keeps your bots listed", async () => {
		const down = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
		}, UNREACHED)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(HtmlLocator.role("status")).toHaveText(HOST_UNREACHABLE_BOTS)
			yield* page.expect(anyNewBot).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: /Max/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(down.layer), Effect.runPromise)
	})
})

describe("making a bot of your own", () => {
	// SEEN: the choice listed the host's ids, and one model twice: once plain, once by a route
	// KIR-672: a first bot is made with what it should do, what it runs on and what it may do, all in the dialog
	it("asks a name, a face, what it should do, its model and whether it may change things, all at once", async () => {
		const { layer } = world(undefined, ["claude-sonnet-5-5", "claude-haiku-5-5"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toExist()
			yield* page.expect(HtmlLocator.role("radiogroup")).toExist()
			yield* page.expect(HtmlLocator.role("textbox", { name: "What it should do" })).toExist()
			yield* page.expect(HtmlLocator.label("Model")).toExist()
			yield* page.expect(HtmlLocator.role("switch", { name: "Let it change things" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers each model once, by a name a person knows, the usual one first", async () => {
		const { layer } = world(undefined, [
			"claude-sonnet-5-5",
			"cloudflare-ai-gateway/claude-sonnet-5-5",
			// the same model, its version written with a dot
			"openrouter/anthropic/claude-sonnet-5.5",
			"claude-haiku-5-5",
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			const model = HtmlLocator.label("Model")
			yield* page.expect(Locator.inside(model, HtmlLocator.role("option"))).toHaveCount(2)
			yield* page
				.expect(HtmlLocator.role("option", { name: "Claude Sonnet 5.5 (the usual)" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Claude Haiku 5.5" })).toExist()
			// a picker names them: no line naming one, and a chat's spend still said
			yield* page.expect(Locator.text("Runs on", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text(SPENDS)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no model to pick while the host lists one only", async () => {
		const { layer } = world(undefined, [
			"claude-sonnet-5-5",
			"cloudflare-ai-gateway/claude-sonnet-5-5",
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toExist()
			yield* page.expect(HtmlLocator.label("Model")).toBeAbsent()
			// SEEN: making a bot said nothing of what it runs on or what a chat costs. The one model
			// is named, and a chat's spend said in the words an automation's run uses; no price
			yield* page.expect(Locator.text("Runs on Claude Sonnet 5.5.")).toExist()
			yield* page.expect(Locator.text(SPENDS)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens Make a bot in a dialog from the header's New bot, its name first", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			// the page holds no form: making a bot is the dialog's, as filing an issue is
			yield* page.expect(dialog).toBeAbsent()
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeAbsent()
			yield* page.click(newBot)
			yield* page.expect(dialog).toExist()
			// the open dialog puts the caret in its first field, as New issue's does
			yield* page
				.expect(Locator.inside(dialog, HtmlLocator.role("textbox", { name: /Name/u })))
				.toHaveAttribute("autofocus", "")
			yield* page
				.expect(Locator.inside(dialog, HtmlLocator.role("button", { name: "Make bot" })))
				.toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})

	// KIR-226: the four controls the phone's 44px rules reach (TouchTargets.test.ts) are in the dialog, over a
	// stand-in board with no agent service
	it("holds, in its dialog, the name field, the switch and the two buttons a finger reaches", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			for (const control of [
				HtmlLocator.role("textbox", { name: /Name/u }),
				HtmlLocator.role("switch", { name: "Let it change things" }),
				HtmlLocator.role("button", { name: "Cancel" }),
				HtmlLocator.role("button", { name: "Make bot" }),
			]) {
				yield* page.expect(Locator.inside(dialog, control)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})

	it("closes on Discard and keeps nothing that was typed", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			yield* page.type(HtmlLocator.role("textbox", { name: /Name/u }), "Max")
			yield* page.click(HtmlLocator.role("radio", { name: "Green square" }))
			// a name and a face are a change: what closes it is Discard
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "Discard" })))
			yield* page.expect(dialog).toBeAbsent()
			yield* page.click(newBot)
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toHaveValue("")
			yield* page
				.expect(HtmlLocator.role("radio", { name: "Orange blob" }))
				.toHaveAttribute("aria-checked", "true")
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})

	it("names what it looks like as a group, one mark picked at a time", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			const marks = HtmlLocator.role("radiogroup", { name: "Looks like" })
			yield* page.expect(Locator.inside(marks, HtmlLocator.role("radio"))).toHaveCount(8)
			yield* page
				.expect(HtmlLocator.role("radio", { name: "Orange blob" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.click(HtmlLocator.role("radio", { name: "Green square" }))
			yield* page
				.expect(HtmlLocator.role("radio", { name: "Green square" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page
				.expect(HtmlLocator.role("radio", { name: "Orange blob" }))
				.toHaveAttribute("aria-checked", "false")
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})

	it("lists the bots you have a row each, and says so with a New bot when there are none", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(Locator.text("You have no bots yet")).toExist()
			// "works in kira as you" is said once at the top; what that lets it do waits for a first bot
			yield* page.expect(Locator.text("works in kira as you", { exact: false })).toExist()
			yield* page.expect(Locator.text(AS_YOU_MEANS)).toBeAbsent()
			yield* page.expect(Locator.text("Make one, then say something to it.")).toExist()
			// the empty list's New bot opens the same dialog as the header's
			yield* page.expect(anyNewBot).toHaveCount(2)
			yield* page.click(Locator.and(anyNewBot, Locator.not(newBot)))
			yield* page.expect(dialog).toExist()
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
		const withOne = world((made) => {
			made.hosted.make(
				{
					id: `agent_${"d".repeat(32)}`,
					name: "Max",
					emoji: "🦊",
					instructions: "Keep my issues tidy",
				},
				person(BEA, 3),
				null,
			)
		}, MODELS)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			// one line: the name, then how it stands and what it was told, quiet
			yield* page
				.expect(
					Locator.inside(HtmlLocator.role("list", { name: "Your bots" }), HtmlLocator.role("link")),
				)
				.toHaveText(/Max\s*Being made… · Keep my issues tidy/u)
			yield* page.expect(Locator.text("You have no bots yet")).toBeAbsent()
			yield* page.expect(Locator.text(AS_YOU_MEANS)).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOne.layer), Effect.runPromise)
	})

	it("says under the instructions what they are for, read out with the field", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			const field = HtmlLocator.role("textbox", { name: "What it should do" })
			// a sentence goes under the field, not squeezed onto the label's line as a hint
			yield* page.expect(field).toHaveAttribute("aria-describedby", "bot-instructions-description")
			yield* page
				.expect(Locator.attr("id", "bot-instructions-description"))
				.toHaveText(/It acts in kira as you/u)
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})
})

describe("a bot that could not be made", () => {
	it("keeps the dialog open with what was typed, and says why", () => {
		const asked = Command.match({
			onSuccess: (_: HostedBot) => "made",
			onFailure: (_: typeof Failure.Type) => "failed",
		})
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Yours, {}), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("people", [])
						.loaded("bots", [])
						.loaded("chats", [])
						.loaded("models", MODELS)
						.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
						// the dialog's frame is there, closed, from the start
						.expectMount(DialogFrame({}))
						// the empty list's New bot: the header's is the dialog's own trigger
						.click(Locator.and(anyNewBot, Locator.not(newBot)))
						.type(HtmlLocator.role("textbox", { name: /Name/u }), "Max")
						.click(HtmlLocator.role("radio", { name: "Green square" }))
						.click(HtmlLocator.role("button", { name: "Make bot" }))
						.expectExact(
							MakeHostedBot.make({
								name: "Max",
								emoji: "square-green",
								instructions: "",
								model: null,
							}).pipe(asked),
						)
						.fail(MakeHostedBot, new Refused({ tag: "Unavailable", message: "No room for a bot." }))
						.expect(dialog)
						.toExist()
						.expect(Locator.text("No room for a bot."))
						.toExist()
						.expect(HtmlLocator.role("textbox", { name: /Name/u }))
						.toHaveValue("Max")
						.expect(HtmlLocator.role("radio", { name: "Green square" }))
						.toHaveAttribute("aria-checked", "true")
				}),
			),
		)
	})
})

/** This tab's session storage, as a browser keeps it: where what was typed waits for a reload. */
const kept = new Map<string, string>()
const sessionStorageHere = {
	getItem: (key: string) => kept.get(key) ?? null,
	setItem: (key: string, value: string) => {
		kept.set(key, value)
	},
	removeItem: (key: string) => {
		kept.delete(key)
	},
	clear: () => {
		kept.clear()
	},
	key: (index: number) => [...kept.keys()][index] ?? null,
	get length() {
		return kept.size
	},
}

// The dialog against its blank: opened, nothing is unsaved; any field changed (a face picked as
// much as words typed) is "Not saved yet", and what closes it is Discard. Before, only what it
// should do counted: a name and a face were let go by Cancel with nothing said.
describe("Make a bot, as every form has its words", () => {
	beforeEach(() => {
		kept.clear()
		vi.stubGlobal("sessionStorage", sessionStorageHere)
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})
	const todo = HtmlLocator.role("textbox", { name: "What it should do" })
	const notSaved = Locator.inside(dialog, Locator.text(NOT_SAVED_YET))
	const inDialog = (name: string) => Locator.inside(dialog, HtmlLocator.role("button", { name }))

	it("opens blank and says nothing is unsaved; a face picked is a change, as typing is", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			yield* page.expect(notSaved).toBeAbsent()
			yield* page.expect(inDialog("Cancel")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Green square" }))
			yield* page.expect(notSaved).toExist()
			yield* page.expect(inDialog("Discard")).toExist()
			// the face it started with again: nothing is changed
			yield* page.click(HtmlLocator.role("radio", { name: "Orange blob" }))
			yield* page.expect(notSaved).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})

	it("lets what was typed go with Discard: the next one opens blank", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(newBot)
			yield* page.type(todo, "Keep the board tidy.")
			yield* page.click(inDialog("Discard"))
			yield* page.expect(dialog).toBeAbsent()
			yield* page.click(newBot)
			yield* page.expect(todo).toHaveValue("")
			yield* page.expect(notSaved).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})
})

describe("a bot made to only read", () => {
	it("is made with its switch for changing things off, and asks nothing more", () => {
		const asked = Command.match({
			onSuccess: (_: HostedBot) => "made",
			onFailure: (_: typeof Failure.Type) => "failed",
		})
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Yours, {}), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("people", [])
						.loaded("bots", [])
						.loaded("chats", [])
						.loaded("models", MODELS)
						.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
						.expectMount(DialogFrame({}))
						.click(Locator.and(anyNewBot, Locator.not(newBot)))
						.type(HtmlLocator.role("textbox", { name: /Name/u }), "Max")
						.click(HtmlLocator.role("switch", { name: "Let it change things" }))
						.click(HtmlLocator.role("button", { name: "Make bot" }))
						.expectExact(
							MakeHostedBot.make({
								name: "Max",
								emoji: "blob-orange",
								instructions: "",
								model: null,
								mayWrite: false,
							}).pipe(asked),
						)
						.fail(MakeHostedBot, new Refused({ tag: "Unavailable", message: "Not now." }))
				}),
			),
		)
	})
})
