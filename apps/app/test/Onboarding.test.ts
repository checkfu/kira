import { Effect, Schema } from "effect"
import { Command, Component } from "effect/ui"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	answered,
	asking,
	KeepOnboarding,
	Onboarding,
	ReadOnboarding,
	skippedRest,
	STARTED,
} from "../src/Onboarding.ts"
import { SetupConnect, SetupEvents, SetupKey, SetupMachine } from "../src/SetupScreens.ts"
import { ForMembers, Welcome, WelcomeEvents } from "../src/Welcome.ts"

// The setup after starting the workspace: where it stands as each step is answered, and who is
// shown it: only the person who started the workspace, once, and never again after all answers.

describe("where the setup stands", () => {
	it("goes from the key to the connection to the machine to done, keeping what was skipped", () => {
		const asked = answered(STARTED, "Skipped")
		assert.deepStrictEqual(asked, { _tag: "AskingConnect", key: "Skipped" })
		const machine = answered(asked, "Done")
		assert.deepStrictEqual(machine, { _tag: "AskingMachine", key: "Skipped", connect: "Done" })
		assert.deepStrictEqual(answered(machine, "Skipped"), {
			_tag: "Done",
			key: "Skipped",
			connect: "Done",
			machine: "Skipped",
		})
		assert.deepStrictEqual(answered(answered(answered(STARTED, "Done"), "Skipped"), "Done"), {
			_tag: "Done",
			key: "Done",
			connect: "Skipped",
			machine: "Done",
		})
	})

	// KIR-808: one press from any step opens the workspace, and the answers given stay
	it("skips every step still asked at once, keeping the answers given", () => {
		assert.deepStrictEqual(skippedRest(STARTED), {
			_tag: "Done",
			key: "Skipped",
			connect: "Skipped",
			machine: "Skipped",
		})
		assert.deepStrictEqual(skippedRest(answered(STARTED, "Done")), {
			_tag: "Done",
			key: "Done",
			connect: "Skipped",
			machine: "Skipped",
		})
	})

	it("stays done once it is", () => {
		const done: Onboarding = { _tag: "Done", key: "Done", connect: "Done", machine: "Done" }
		assert.deepStrictEqual(answered(done, "Skipped"), done)
	})
})

const member = {
	email: "bea@example.com",
	name: "Bea",
	prefix: "KIR",
	mayJoin: true,
	claiming: false,
	agentService: true,
	formerPrefixes: [],
}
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
	online,
})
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

	it("goes on where it was left: the step that was being asked, in place of the app", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, STARTED).loaded("whoami", member).loaded("keys", NO_KEYS)
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 1, connect: 0, machine: 0 })
		})
		scene((s) => {
			s.resolve(ReadOnboarding, { _tag: "AskingConnect", key: "Done" }).loaded("whoami", member)
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 1, machine: 0 })
		})
	})

	it("starts for the person who started the workspace, steps through all three, and gives the app back", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, null)
				.loaded("whoami", { ...member, name: null, claiming: true })
				.childEmit(Welcome, "welcome", WelcomeEvents.Started())
				.expectExact(KeepOnboarding.make({ stage: STARTED }).pipe(Command.asNoop))
				.resolve(KeepOnboarding, Component.noop)
				// the board has taken the join: they are a member, and what is asked is the key
				.loaded("whoami", member)
				.loaded("keys", NO_KEYS)
			assert.deepStrictEqual(shows(s), { key: 1, connect: 0, machine: 0 })
			s.childEmit(SetupKey, "setup-key", SetupEvents.Answered({ answer: "Skipped" }))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "AskingConnect", key: "Skipped" } }).pipe(
						Command.asNoop,
					),
				)
				.resolve(KeepOnboarding, Component.noop)
			assert.deepStrictEqual(shows(s), { key: 0, connect: 1, machine: 0 })
			s.childEmit(SetupConnect, "setup-connect", SetupEvents.Answered({ answer: "Done" }))
				.expectExact(
					KeepOnboarding.make({
						stage: { _tag: "AskingMachine", key: "Skipped", connect: "Done" },
					}).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 1 })
			s.loaded("machines", [])
			s.childEmit(SetupMachine, "setup-machine", SetupEvents.Answered({ answer: "Skipped" }))
				.expectExact(
					KeepOnboarding.make({
						stage: { _tag: "Done", key: "Skipped", connect: "Done", machine: "Skipped" },
					}),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text(APP))
				.toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 0 })
		})
	})

	it("gives the app back at once when the rest is skipped from the key step", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, null)
				.loaded("whoami", { ...member, name: null, claiming: true })
				.childEmit(Welcome, "welcome", WelcomeEvents.Started())
				.expectExact(KeepOnboarding.make({ stage: STARTED }).pipe(Command.asNoop))
				.resolve(KeepOnboarding, Component.noop)
				.loaded("whoami", member)
				.loaded("keys", NO_KEYS)
			assert.deepStrictEqual(shows(s), { key: 1, connect: 0, machine: 0 })
			s.childEmit(SetupKey, "setup-key", SetupEvents.SkippedRest())
				.expectExact(
					KeepOnboarding.make({
						stage: { _tag: "Done", key: "Skipped", connect: "Skipped", machine: "Skipped" },
					}).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text(APP))
				.toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 0 })
		})
	})

	it("does not ask the key step when the workspace already holds a key", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, STARTED)
				.loaded("whoami", member)
				.loaded("keys", keysOf(provider("openai", "none"), provider("anthropic", "service_key")))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "AskingConnect", key: "Done" } }).pipe(
						Command.asNoop,
					),
				)
				.resolve(KeepOnboarding, Component.noop)
			assert.deepStrictEqual(shows(s), { key: 0, connect: 1, machine: 0 })
		})
	})

	it("stays where it is when a key is saved on the key step: only the first look can skip it", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, STARTED)
				.loaded("whoami", member)
				.loaded("keys", NO_KEYS)
				.loaded("keys", keysOf(provider("openai", "key")))
			assert.deepStrictEqual(shows(s), { key: 1, connect: 0, machine: 0 })
		})
	})

	it("asks the machine step while the reader has no machine online", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, { _tag: "AskingMachine", key: "Done", connect: "Done" })
				.loaded("whoami", member)
				.loaded("machines", [
					machine("bea@example.com", "laptop", false),
					machine("sam@example.com", "desk", true),
				])
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 1 })
		})
	})

	it("does not ask the machine step when the reader already has a machine online", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, { _tag: "AskingMachine", key: "Done", connect: "Skipped" })
				.loaded("whoami", member)
				.loaded("machines", [machine("bea@example.com", "laptop", true)])
				.expectExact(
					KeepOnboarding.make({
						stage: { _tag: "Done", key: "Done", connect: "Skipped", machine: "Done" },
					}).pipe(Command.asNoop),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text(APP))
				.toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 0 })
		})
	})

	it("stays on the machine step when a machine connects while it is asked", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, { _tag: "AskingMachine", key: "Done", connect: "Done" })
				.loaded("whoami", member)
				.loaded("machines", [])
				.loaded("machines", [machine("bea@example.com", "laptop", true)])
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0, machine: 1 })
		})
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
		assert.isFalse(asking(old))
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
