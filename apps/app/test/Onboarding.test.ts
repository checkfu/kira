import type { Import } from "@kira/board/Imports"
import type { Role } from "@kira/board/People"
import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	remaining,
	INVITED,
	KeepOnboarding,
	Onboarding,
	ReadOnboarding,
	started,
} from "../src/Onboarding.ts"
import { SetupConnect, SetupEvents, SetupKey, SetupMachine } from "../src/SetupScreens.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { ForMembers, Welcome, WelcomeEvents } from "../src/Welcome.ts"
import { StageMessage, world } from "./world.ts"

const member = {
	email: "bea@example.com",
	name: "Bea",
	prefix: "KIR",
	mayJoin: true,
	claiming: false,
	agentService: true,
	tracker: false,
	formerPrefixes: [],
}
const STARTED = started(true)
/** The workspace's people, with the reader in this role. */
const peopleAs = (role: Role) => [
	{
		email: member.email,
		name: member.name,
		joinedAt: 1,
		state: "active" as const,
		invitedBy: null,
		invitedAt: null,
		role,
		owner: role === "owner",
	},
]
const APP = "The app"
const provider = (id: string, state: "key" | "service_key" | "none") => ({
	id,
	label: id,
	state,
	models: 0,
	others: [],
})
const keysOf = (...providers: ReadonlyArray<ReturnType<typeof provider>>) => ({
	service: { connected: true, canKeepKeys: true },
	providers,
})
const NO_KEYS = keysOf(provider("openai", "none"))
const machine = (owner: string, name: string, online: boolean) => ({
	id: `m-${name}`,
	owner,
	name,
	connectedAt: 0,
	lastSeenAt: null,
	revokedAt: null,
	connector: null,
	online,
})
const IMPORT: Omit<Import, "state"> = {
	id: "import-1",
	source: "github",
	by: member.email,
	done: 0,
	total: 0,
	offered: { people: [], private: [] },
	people: {},
	ticked: [],
	counts: {},
	left: [],
	leftInAll: 0,
	why: null,
	target: null,
	startedAt: 0,
	endedAt: null,
}
const start = () =>
	HtmlScene.make(ForMembers, {}, { slots: (h) => ({ content: h.p.children(APP) }) })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const shows = (s: { readonly view: Parameters<typeof Scene.children>[0] }) => ({
	key: Scene.children(s.view, SetupKey).length,
	connect: Scene.children(s.view, SetupConnect).length,
	machine: Scene.children(s.view, SetupMachine).length,
})

describe("who is shown the setup", () => {
	it("shows a member the app when the setup was never offered here, or is done", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, null).loaded("whoami", member).expect(Locator.text(APP)).toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 0 })
		})
		scene((s) => {
			s.resolve(ReadOnboarding, {
				_tag: "Done",
				key: "Skipped",
				connect: "Done",
				machine: "Skipped",
			})
				.loaded("whoami", member)
				.expect(Locator.text(APP))
				.toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 0 })
		})
	})

	it("opens the app immediately and lets its starter choose a step out of order", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, null)
				.loaded("whoami", { ...member, name: null, claiming: true })
				.childEmit(Welcome, "welcome", WelcomeEvents.Started({ setup: STARTED }))
				.expectExact(KeepOnboarding.make({ stage: STARTED }).pipe(Command.asNoop))
				.resolve(KeepOnboarding, Component.noop)
				.loaded("whoami", member)
				.loaded("people", peopleAs("owner"))
				.loaded("imports", [])
				.loaded("keys", NO_KEYS)
				.loaded("machines", [])
				.expect(Locator.text(APP))
				.toExist()
			s.click(HtmlLocator.role("button", { name: "Connect a machine" })).loaded("machines", [
				machine(member.email, "Mac", true),
			])
			assert.equal(shows(s).machine, 1)
			s.childEmit(SetupMachine, "setup-machine", SetupEvents.Answered({ answer: "Done" }))
				.expectExact(
					KeepOnboarding.make({
						stage: { _tag: "Checklist", remaining: ["import", "key", "connect"] },
					}).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text(APP))
				.toExist()
			s.click(HtmlLocator.role("button", { name: "Add a model key" }))
			s.childEmit(SetupKey, "setup-key", SetupEvents.Answered({ answer: "Skipped" }))
				.expectExact(
					KeepOnboarding.make({
						stage: { _tag: "Checklist", remaining: ["import", "connect"] },
					}).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
			s.click(HtmlLocator.role("button", { name: "Connect an AI app" }))
			s.childEmit(SetupConnect, "setup-connect", SetupEvents.Answered({ answer: "Skipped" }))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "Checklist", remaining: ["import"] } }).pipe(
						Command.asNoop,
					),
				)
				.resolve(KeepOnboarding, Component.noop)
			s.click(HtmlLocator.role("button", { name: "Dismiss" }))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "Checklist", remaining: [] } }).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text("Finish setting up"))
				.toBeAbsent()
		})
	})
	it("hides an existing key and only the reader's online machine", () =>
		scene((s) => {
			s.resolve(ReadOnboarding, STARTED)
				.loaded("whoami", member)
				.loaded("people", peopleAs("owner"))
				.loaded("imports", [])
				.loaded("keys", keysOf(provider("openai", "service_key")))
				.loaded("machines", [machine("other", "Mac", true), machine(member.email, "Mine", false)])
				.expect(Locator.text("Add a model key"))
				.toBeAbsent()
				.expect(Locator.text("Connect a machine"))
				.toExist()
				.loaded("machines", [machine(member.email, "Mine", true)])
				.expect(Locator.text("Connect a machine"))
				.toBeAbsent()
				.click(HtmlLocator.role("button", { name: "Dismiss" }))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "Checklist", remaining: [] } }).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text(APP))
				.toExist()
		}))
	it("offers to bring work in first, until an import is done or the step is skipped", () => {
		const opened = (s: Effect.Success<ReturnType<typeof start>>) =>
			s
				.resolve(ReadOnboarding, { _tag: "Checklist", remaining: ["import"] })
				.loaded("whoami", member)
				.loaded("people", peopleAs("owner"))
				.loaded("imports", [])
				.expect(HtmlLocator.role("link", { name: "Bring your work in" }))
				.toHaveAttribute("href", "/settings/import")
		assert.equal(remaining(STARTED)[0], "import")
		scene((s) => {
			opened(s)
				.loaded("imports", [{ ...IMPORT, state: "running" }])
				.expect(Locator.text("Bring your work in"))
				.toExist()
				.loaded("imports", [{ ...IMPORT, state: "done" }])
				.expect(Locator.text("Finish setting up"))
				.toBeAbsent()
		})
		scene((s) => {
			opened(s)
				.click(HtmlLocator.role("button", { name: "Skip bringing your work in" }))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "Checklist", remaining: [] } }).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text("Finish setting up"))
				.toBeAbsent()
		})
	})
	it("resumes unfinished steps from older browsers", () => {
		assert.deepStrictEqual(remaining({ _tag: "AskingConnect", key: "Done" }), [
			"connect",
			"machine",
		])
		assert.deepStrictEqual(remaining({ _tag: "AskingMachine", key: "Done", connect: "Skipped" }), [
			"machine",
		])
	})
	it("shows someone who has not joined the welcome, never the setup", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, STARTED).loaded("whoami", { ...member, name: null })
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 0 })
			assert.lengthOf(Scene.children(s.view, Welcome), 1)
		})
	})

	it("offers a member who was invited their own two steps, and a viewer none", () => {
		const joined = (s: Effect.Success<ReturnType<typeof start>>, role: Role) =>
			s
				.resolve(ReadOnboarding, INVITED)
				.loaded("whoami", member)
				.loaded("machines", [])
				// nothing is offered before their role is read
				.expect(Locator.text("Finish setting up"))
				.toBeAbsent()
				.loaded("people", peopleAs(role))
		scene((s) => {
			joined(s, "member")
				.expect(HtmlLocator.role("button", { name: "Connect an AI app" }))
				.toExist()
				.expect(HtmlLocator.role("button", { name: "Connect a machine" }))
				.toExist()
				.expect(Locator.text("Add a model key"))
				.toBeAbsent()
				.expect(Locator.text("Bring your work in"))
				.toBeAbsent()
		})
		scene((s) => {
			joined(s, "viewer")
				.expect(Locator.text("Finish setting up"))
				.toBeAbsent()
				.expect(Locator.text(APP))
				.toExist()
		})
	})

	it("offers a member no step only an admin can finish, whatever was kept", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, { _tag: "Checklist", remaining: ["import", "key"] })
				.loaded("whoami", member)
				.loaded("people", peopleAs("member"))
				.loaded("imports", [])
				.loaded("keys", NO_KEYS)
				.expect(Locator.text("Finish setting up"))
				.toBeAbsent()
		})
	})

	it("never offers it where nothing was kept", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, null)
				.loaded("whoami", { ...member, name: null })
				.loaded("whoami", member)
				.expect(Locator.text(APP))
				.toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 0 })
		})
	})
})

const DraftMessage = UiSchema.TaggedEnum({ Typed: { value: Schema.String } })
/** Something in the app that is being written, and is kept nowhere but there. */
const Draft = Html.component({
	name: "Draft",
	model: Schema.Struct({ words: Schema.String }),
	message: DraftMessage,
}).make({
	init: () => ({ words: "" }),
	update: ($, message) =>
		DraftMessage.match(message, { Typed: ({ value }) => $.evolve({ words: value }) }),
	view: (h, model) =>
		h.div.children(
			h.input
				.attrs({ "aria-label": "Draft" })
				.on("input", ({ value }) => DraftMessage.Typed({ value })),
			h.p.children(`Written: ${model.words}`),
		),
})
const TheApp = Html.component({
	name: "TheApp",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () =>
				ForMembers(h, { key: "for-members", slots: { content: Draft(h, { key: "draft" }) } }),
		}),
})

describe("the app beside its first steps", () => {
	it("goes on as it was when they are let go of, with what is being written in it", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheApp, {})
			yield* page.expect(Locator.text("Finish setting up")).toExist()
			yield* page.type(HtmlLocator.label("Draft"), "Half a thought")
			yield* page.click(HtmlLocator.role("button", { name: "Dismiss" }))
			yield* page.expect(Locator.text("Finish setting up")).toBeAbsent()
			yield* page.expect(Locator.text("Written: Half a thought")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layer,
				ReadOnboarding.toLayer(Effect.succeed(() => Effect.succeed(INVITED))),
				KeepOnboarding.toLayer(Effect.succeed(() => Effect.void)),
			]),
			Effect.runPromise,
		)
	})
})

describe("what the browser keeps", () => {
	it("reads a state kept before the machine step existed as finished", () => {
		const as = Schema.fromJsonString(Onboarding)
		const old = Schema.decodeSync(as)('{"_tag":"Done","key":"Skipped","connect":"Done"}')
		assert.deepStrictEqual(old, { _tag: "Done", key: "Skipped", connect: "Done", machine: "Done" })
		assert.deepStrictEqual(remaining(old), [])
	})

	it("reads back each case it wrote", () => {
		const as = Schema.fromJsonString(Onboarding)
		for (const stage of [
			STARTED,
			{ _tag: "AskingConnect", key: "Skipped" },
			{ _tag: "AskingMachine", key: "Done", connect: "Skipped" },
			{ _tag: "Done", key: "Done", connect: "Skipped", machine: "Skipped" },
		] as const) {
			assert.deepStrictEqual(Schema.decodeSync(as)(Schema.encodeSync(as)(stage)), stage)
		}
	})
})
