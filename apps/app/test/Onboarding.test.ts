import type { Import } from "@kira/board/Imports"
import { Effect, Schema } from "effect"
import { Command, Component } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	remaining,
	KeepOnboarding,
	Onboarding,
	ReadOnboarding,
	started,
} from "../src/Onboarding.ts"
import { SetupConnect, SetupEvents, SetupKey, SetupMachine } from "../src/SetupScreens.ts"
import { ForMembers, Welcome, WelcomeEvents } from "../src/Welcome.ts"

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
				.resolve(ReadOnboarding, started(false))
				.loaded("whoami", member)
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

	it("never offers it to someone who joined: nothing was kept for them", () => {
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
