import { HtmlLocator, HtmlPlay, HtmlScene, TestFiles } from "effect/ui/html/testing"
import { Html } from "effect/ui/html"
import { Locator, Scene, TestHost } from "effect/ui/testing"
import { ConnectAgent } from "../src/design/ConnectAgent.ts"
import { BotListed } from "@kira/board/ApiPeople"
import { Effect, Layer, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { designSkill } from "@kira/board/DesignSkill"
import { DesignSkill, installCommand, SKILL_FOLDERS } from "../src/settings/DesignSkill.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { Mcp } from "../src/settings/Mcp.ts"
import { ScriptKeys } from "../src/settings/ScriptKeys.ts"
import { BEA, world } from "./world.ts"
import { ConnectClients, DOOR_LOCAL_COMMAND } from "../src/settings/McpClients.ts"
import { doorLabels } from "../src/settings/locale/en/door.ts"

// Settings' "Connect an AI app": the address an AI app connects to and how each common app is given
// it (the blocks are ConnectClients, tested in McpClients.test.ts), above the apps connected now.

describe("settings: connect an AI app", () => {
	it("places the address and the apps' blocks above the apps connected", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Mcp, {}), (s) => {
					s.expect(HtmlLocator.role("heading", { name: "Connect an AI app" }))
						.toExist()
						.expect(HtmlLocator.role("heading", { name: "Connected apps" }))
						.toExist()
					assert.lengthOf(Scene.children(s.view, ConnectClients), 1)
				}),
			),
		)
	})
})

describe("settings: keys for scripts", () => {
	it("makes a key, shows it the once with where it goes, and lists it with the connected apps", async () => {
		const { layer, board } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ScriptKeys, {})
			// nothing in a closed fold takes the focus, and a press on it is the browser's own to answer
			Object.assign(page.root.get(Locator.tag("details")).attrs ?? {}, { open: "" })
			yield* page.type(HtmlLocator.label("New key's name"), "Nightly build")
			yield* page.click(HtmlLocator.role("button", { name: "Make key" }))
			yield* page.expect(HtmlLocator.label("The key for Nightly build")).toExist()
			// it is under the list it was just added to: where it is shown is where the page goes
			yield* page.expect(Locator.attr("tabindex", "-1")).toBeFocused()
			assert.deepStrictEqual(
				board.bots.of(BEA).map((bot) => [bot.client, bot.script, bot.trusted]),
				[["Nightly build", true, false]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** The skill with the toasts its copies are told in. */
const Skill = Html.component({
	name: "SkillTest",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => ToastProvider(h, { props: {}, view: () => DesignSkill(h, { key: "skill" }) }),
})

describe("the design skill", () => {
	it("is saved as one file, the skill made from the guide this kira has", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Skill, {})
			yield* page.click(HtmlLocator.role("button", { name: "Download the design skill" }))
			const [file] = yield* TestFiles.downloads
			assert.strictEqual(file?.name, "SKILL.md")
			assert.strictEqual(
				yield* Effect.promise(() => file?.text() ?? Promise.resolve("")),
				designSkill(),
			)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(TestHost.layer(), TestFiles.layer)),
			Effect.runPromise,
		)
	})

	it("goes into a folder called as the skill is, in each agent's own", () => {
		for (const { folder } of SKILL_FOLDERS) {
			assert.include(designSkill(), "name: kira-design\n")
			assert.include(installCommand(folder), `mv ~/Downloads/SKILL.md ${folder}/kira-design/`)
		}
	})
})

describe("a design's Connect your agent", () => {
	const startAgent = () => HtmlScene.make(ConnectAgent, {})
	const agent = (work: (s: Effect.Success<ReturnType<typeof startAgent>>) => void) =>
		Effect.runSync(Effect.scoped(Effect.map(startAgent(), work)))

	it("says the same to a run on this machine, and what it always said elsewhere", () => {
		agent((s) => {
			s.loaded("bots", [])
				.loaded("hosted", [])
				.loaded("door", { url: null, local: true })
				.expect(Locator.text(doorLabels["settings.door.localPrinted"]))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_COMMAND))
				.toExist()
				.expect(Locator.text(doorLabels["settings.door.unknown"]))
				.toBeAbsent()
		})
		agent((s) => {
			s.loaded("bots", [])
				.loaded("hosted", [])
				.loaded("door", { url: null })
				.expect(Locator.text(doorLabels["settings.door.unknown"]))
				.toExist()
		})
	})

	// SEEN (KIR-1398): the steps took a third of the inspector on every design, while the person's
	// own agent had just drawn on it
	it("leaves out the steps for a person whose own app is connected, and says where they are", () => {
		const bot = (connected: boolean) =>
			Schema.decodeSync(BotListed)({
				id: `agent_${"c".repeat(32)}`,
				client: "Claude Code",
				owner: "ada@example.com",
				connected,
				connectedAt: 1,
				disconnectedAt: connected ? null : 2,
				paused: false,
				mayWrite: true,
				trusted: true,
				mayStartCode: false,
				memory: null,
			})
		agent((s) => {
			s.loaded("bots", [bot(true)])
				.loaded("hosted", [])
				.loaded("door", { url: null, local: true })
				.expect(Locator.text(doorLabels["settings.door.localPrinted"]))
				.toBeAbsent()
				.expect(HtmlLocator.role("link", { name: "Connect another" }))
				.toHaveAttribute("href", "/settings/mcp")
		})
		// one signed out is no agent connected: the steps are back
		agent((s) => {
			s.loaded("bots", [bot(false)])
				.loaded("hosted", [])
				.loaded("door", { url: null, local: true })
				.expect(Locator.text(doorLabels["settings.door.localPrinted"]))
				.toExist()
		})
	})
})
