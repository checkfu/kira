import { Effect, Schema } from "effect"
import { Command, Component } from "effect/ui"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { answered, KeepOnboarding, Onboarding, ReadOnboarding, STARTED } from "../src/Onboarding.ts"
import { SetupConnect, SetupEvents, SetupKey } from "../src/SetupScreens.ts"
import { ForMembers, Welcome, WelcomeEvents } from "../src/Welcome.ts"

// The setup after starting the workspace: where it stands as each step is answered, and who is
// shown it: only the person who started the workspace, once, and never again after both answers.

describe("where the setup stands", () => {
	it("goes from the key to the connection to done, keeping what was skipped", () => {
		const asked = answered(STARTED, "Skipped")
		assert.deepStrictEqual(asked, { _tag: "AskingConnect", key: "Skipped" })
		assert.deepStrictEqual(answered(asked, "Done"), {
			_tag: "Done",
			key: "Skipped",
			connect: "Done",
		})
		assert.deepStrictEqual(answered(answered(STARTED, "Done"), "Skipped"), {
			_tag: "Done",
			key: "Done",
			connect: "Skipped",
		})
	})

	it("stays done once it is", () => {
		const done: Onboarding = { _tag: "Done", key: "Done", connect: "Done" }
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
}
const APP = "The app"
const start = () =>
	HtmlScene.make(ForMembers, {}, { slots: (h) => ({ content: h.p.children(APP) }) })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const shows = (s: { readonly view: Parameters<typeof Scene.children>[0] }) => ({
	key: Scene.children(s.view, SetupKey).length,
	connect: Scene.children(s.view, SetupConnect).length,
})

describe("who is shown the setup", () => {
	it("shows a member the app when the setup was never offered here, or is done", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, null).loaded("whoami", member).expect(Locator.text(APP)).toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0 })
		})
		scene((s) => {
			s.resolve(ReadOnboarding, { _tag: "Done", key: "Skipped", connect: "Done" })
				.loaded("whoami", member)
				.expect(Locator.text(APP))
				.toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0 })
		})
	})

	it("goes on where it was left: the step that was being asked, in place of the app", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, STARTED).loaded("whoami", member)
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 1, connect: 0 })
		})
		scene((s) => {
			s.resolve(ReadOnboarding, { _tag: "AskingConnect", key: "Done" }).loaded("whoami", member)
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 1 })
		})
	})

	it("starts for the person who started the workspace, steps through both, and gives the app back", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, null)
				.loaded("whoami", { ...member, name: null, claiming: true })
				.childEmit(Welcome, "welcome", WelcomeEvents.Started())
				.expectExact(KeepOnboarding.make({ stage: STARTED }).pipe(Command.asNoop))
				.resolve(KeepOnboarding, Component.noop)
				// the board has taken the join: they are a member, and what is asked is the key
				.loaded("whoami", member)
			assert.deepStrictEqual(shows(s), { key: 1, connect: 0 })
			s.childEmit(SetupKey, "setup-key", SetupEvents.Answered({ answer: "Skipped" }))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "AskingConnect", key: "Skipped" } }).pipe(
						Command.asNoop,
					),
				)
				.resolve(KeepOnboarding, Component.noop)
			assert.deepStrictEqual(shows(s), { key: 0, connect: 1 })
			s.childEmit(SetupConnect, "setup-connect", SetupEvents.Answered({ answer: "Done" }))
				.expectExact(
					KeepOnboarding.make({ stage: { _tag: "Done", key: "Skipped", connect: "Done" } }),
				)
				.resolve(KeepOnboarding, Component.noop)
				.expect(Locator.text(APP))
				.toExist()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0 })
		})
	})

	it("shows someone who has not joined the welcome, never the setup", () => {
		scene((s) => {
			s.resolve(ReadOnboarding, STARTED).loaded("whoami", { ...member, name: null })
			s.expect(Locator.text(APP)).toBeAbsent()
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0 })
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
			assert.deepStrictEqual(shows(s), { key: 0, connect: 0 })
		})
	})
})

describe("what the browser keeps", () => {
	it("reads back each case it wrote", () => {
		const as = Schema.fromJsonString(Onboarding)
		for (const stage of [
			STARTED,
			{ _tag: "AskingConnect", key: "Skipped" },
			{ _tag: "Done", key: "Done", connect: "Skipped" },
		] as const) {
			assert.deepStrictEqual(Schema.decodeSync(as)(Schema.encodeSync(as)(stage)), stage)
		}
	})
})
