import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { CodeFromIssue } from "../src/CodeHomePage.ts"
import { IssueCodeSessions } from "../src/IssueCodeSessions.ts"
import { NowProvider } from "../src/Now.ts"
import { codeSessionHref } from "../src/routes.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "effect/ui/kit"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An issue's coding sessions, on a real board in memory: the ones that work on
// it, a way to start one where the agents' host is set up, and that start.

const MAC = "machine_0123456789abcdef0123456789abcdef"

const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

const OnIssue = Html.component({
	name: "OnIssue",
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
						IssueCodeSessions(h, {
							key: "code",
							props: { issue: "i1", issueKey: "KIR-1", archived: false },
						}),
				}),
		}),
})

const FromIssue = Html.component({
	name: "FromIssue",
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
							key: "toasts",
							view: () => CodeFromIssue(h, { key: "from", props: { key: "KIR-1" } }),
						}),
				}),
		}),
})

const withIssue = (models: ReadonlyArray<string>, sessions = 0, machine = false) =>
	world((board) => {
		if (machine) {
			board.machines.connect({ id: MAC, name: "Mac" }, person(BEA, 1))
		}
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p1")
		board.issues.file(
			{ id: "i1", title: "Login fails", project: "p1", status: "todo" },
			person(BEA, 3),
			"i1",
		)
		for (let n = 0; n < sessions; n += 1) {
			board.code.host(
				{ id: `code_${n}`, title: `Try ${n}`, prompt: "Go", issue: "i1" },
				person(BEA, 4 + n),
				`s${n}`,
			)
		}
	}, models)

describe("an issue's coding sessions", () => {
	it("lists the sessions that work on it, each a link, and offers another", async () => {
		const { layer } = withIssue(["sonnet"], 2)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnIssue, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Coding sessions" })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: /Try 0/u }))
				.toHaveAttribute("href", codeSessionHref("code_0"))
			yield* page.expect(HtmlLocator.role("link", { name: /Try 1/u })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Start another coding session" }))
				.toHaveAttribute("href", "/code/issue/KIR-1")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("offers a start where the host is set up, and nothing where it is not", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnIssue, {})
			yield* page.expect(HtmlLocator.role("link", { name: "Start a coding session" })).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Coding sessions" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([withIssue(["sonnet"]).layer, door]), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnIssue, {})
			yield* page.expect(HtmlLocator.role("link", { name: "Start a coding session" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([withIssue([]).layer, door]), Effect.runPromise)
	})

	it("offers a start where there is no host but the person has a machine of their own", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnIssue, {})
			yield* page.expect(HtmlLocator.role("link", { name: "Start a coding session" })).toExist()
		}).pipe(Effect.scoped, Effect.provide([withIssue([], 0, true).layer, door]), Effect.runPromise)
	})

	it("starts one from the issue: in its project, on the host, and the issue moves on", async () => {
		const { board, layer } = withIssue(["sonnet"])
		const prompt = HtmlLocator.role("textbox", { name: "Start a session" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromIssue, {})
			yield* page.expect(prompt).toHaveValue("Work on KIR-1: Login fails")
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-1 Login fails" }))
				.toHaveAttribute("href", "/issue/KIR-1/login-fails")
			yield* page.keydown(prompt, "Enter")
			yield* page.expect(prompt).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.deepStrictEqual(
			[session?.issue, session?.project, session?.machine, session?.model],
			["i1", "p1", null, "sonnet"],
		)
		assert.strictEqual(board.issues.get("i1")?.status, "in_progress")
	})
})
