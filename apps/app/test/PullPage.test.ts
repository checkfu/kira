import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { GitHubConnectionOf } from "../src/GitHubConnection.ts"
import { LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { PullLayers } from "../src/PullAtHost.ts"
import { PullPage } from "../src/PullPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, beaIsMember, StageMessage, world } from "./world.ts"

// One pull request on its own page: the board is a real one in memory, and kira's server answers for
// the code host as PullRoutes.ts does.

const HEAD = "a".repeat(40)
const AT = "/api/pulls/acme/web/7"
const bea = person(BEA, 2)

/** A pull request from no session, with two comments on lines and one on the whole. */
const seeded = (board: Board) => {
	board.projects.create({ id: "p1", title: "Web", code: true }, bea, "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "p1r")
	board.pullRequests.seen(
		{
			repo: "acme/web",
			number: 7,
			title: "Make login work",
			url: "https://github.com/acme/web/pull/7",
			state: "open",
			body: "",
			branch: "feature",
			head: HEAD,
			author: "sam-dev",
		},
		7,
	)
	for (const [id, author, body, path, line] of [
		["line:12", "grace", "Why that?", "src/login.ts", 1],
		["line:13", "maria", "Any tests?", "src/login.ts", 2],
		["comment:3", "octocat", "Nice", null, null],
	] as const) {
		board.pullComments.heard(
			{
				repo: "acme/web",
				number: 7,
				id,
				author,
				writer: "member",
				verdict: null,
				body,
				path,
				line,
				url: null,
				did: "written",
			},
			8,
		)
	}
}

const readBody = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))

/** kira's server over the code host, and what the page had it write there. */
const server = (
	over: {
		readonly checks?: "passing" | "failing" | "running"
		/** left out, as a server from before would */
		readonly later?: "can" | "set" | "not_allowed"
		readonly refuses?: string
		readonly waitForRead?: () => Effect.Effect<void>
		readonly waitForPost?: Effect.Effect<void>
		/** GitHub can't be read */
		readonly unread?: true
	} = {},
) => {
	const wrote: Array<{ readonly path: string; readonly body: Schema.Json }> = []
	const now = {
		repo: "acme/web",
		number: 7,
		stands: "open",
		into: "main",
		head: HEAD,
		checks: over.checks ?? "passing",
		...(over.later === undefined ? {} : { later: over.later }),
	}
	const answers = new Map<string, Schema.Json>([
		[
			AT,
			{
				now,
				body: "<b>It</b> logs people in.",
				work: {
					files: [
						{ path: "src/login.ts", kind: "changed", lines: { added: 1, removed: 1 }, mark: "m1" },
						{ path: "logo.png", kind: "added", lines: null, mark: "m2" },
					],
					more: 0,
				},
			},
		],
		[`${AT}/now`, now],
		[`${AT}/file`, { _tag: "Shown", before: "one\n", after: "two\n" }],
	])
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			const { pathname } = new URL(request.url, "http://kira")
			const answer = (response: Response) => HttpClientResponse.fromWeb(request, response)
			if (request.method === "GET") {
				const said = over.unread === true ? undefined : answers.get(pathname)
				return answer(
					said === undefined ? new Response("{}", { status: 404 }) : Response.json(said),
				)
			}
			wrote.push({
				path: pathname,
				body:
					request.body._tag === "Uint8Array"
						? readBody(new TextDecoder().decode(request.body.body))
						: null,
			})
			return answer(
				over.refuses === undefined
					? new Response(null, { status: 204 })
					: Response.json({ error: over.refuses }, { status: 409 }),
			)
		}),
	).pipe(
		HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")),
		HttpClient.tap(({ request }) =>
			request.method === "POST"
				? (over.waitForPost ?? Effect.void)
				: request.url.endsWith("/now")
					? (over.waitForRead?.() ?? Effect.void)
					: Effect.void,
		),
	)
	return {
		wrote,
		layer: Layer.fresh(PullLayers).pipe(
			Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
		),
	}
}

/** Who the reader is on GitHub: nobody until they signed in there. */
const github = (you: string | null) =>
	GitHubConnectionOf.toLayer(
		Effect.succeed(() =>
			Effect.succeed({
				app: {
					name: "kira",
					page: "https://github.com/apps/kira",
					install: "https://github.com/apps/kira/installations/new",
					madeBy: BEA,
					madeAt: 1,
					lost: false,
					repos: [],
				},
				cannot: null,
				you,
				byHand: false,
			}),
		),
	)

const Stage = Html.component({
	name: "Stage",
	props: Schema.Struct({ number: Schema.Finite }),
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
					view: () =>
						LookingProvider(h, {
							key: "looking",
							view: () =>
								PullPage(h, {
									key: "pull",
									props: { owner: "acme", name: "web", number: h.props.number },
								}),
						}),
				}),
		}),
})

const make = (number = 7) => HtmlPlay.make(Stage, { number })
const opened = <E>(
	made: ReturnType<typeof server>,
	steps: (
		page: Effect.Success<ReturnType<typeof make>>,
	) => Effect.Effect<void, E, TestHost.TestHost>,
	over: {
		readonly you?: string | null
		readonly seed?: (board: Board) => void
		readonly number?: number
	} = {},
) => {
	const { layer } = world(over.seed ?? seeded)
	return Effect.gen(function* () {
		yield* steps(yield* make(over.number))
	}).pipe(
		Effect.scoped,
		Effect.provide([layer, github(over.you === undefined ? "bea-gh" : over.you), made.layer]),
		Effect.runPromise,
	)
}

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const link = (name: string | RegExp) => HtmlLocator.role("link", { name })
const FILE = button(/src\/login\.ts/u)
const REVIEW = HtmlLocator.role("textbox", { name: "Your review" })
const grace = HtmlLocator.role("textbox", { name: "Reply to grace" })
const maria = HtmlLocator.role("textbox", { name: "Reply to maria" })

describe("a pull request's own page", { timeout: 60_000 }, () => {
	it("shows one that has no session: its words as plain text, its checks, its files and its talk", () =>
		opened(server(), (page) =>
			Effect.gen(function* () {
				yield* page.expect(HtmlLocator.role("heading", { name: "Make login work" })).toExist()
				yield* page.expect(Locator.text("<b>It</b> logs people in.")).toExist()
				yield* page.expect(Locator.text("Its checks pass.")).toExist()
				yield* page.expect(link(/^Session:/u)).toBeAbsent()
				yield* page.expect(link("Work on this")).toHaveAttribute("href", "/code/project/p1?pull=7")
				yield* page.expect(Locator.text("Nice")).toExist()
				yield* page.expect(FILE).toHaveAttribute("aria-expanded", "false")
				yield* page.click(FILE)
				yield* page.expect(FILE).toHaveAttribute("aria-expanded", "true")
				yield* page.expect(Locator.text("two")).toExist()
			}),
		))

	it("says how its checks stand as kira last heard, where GitHub can't be read", () =>
		opened(
			server({ unread: true }),
			(page) =>
				Effect.gen(function* () {
					yield* page.expect(HtmlLocator.role("heading", { name: "Make login work" })).toExist()
					yield* page.expect(Locator.text("Its checks are failing.")).toExist()
				}),
			{
				seed: (board) => {
					seeded(board)
					board.pullRequests.checked(
						{
							repo: "acme/web",
							sha: HEAD,
							name: "test",
							status: "completed",
							conclusion: "failure",
							url: null,
						},
						9,
					)
				},
			},
		))

	it("approves it as the reader, on the commit the page shows", async () => {
		const made = server()
		await opened(made, (page) =>
			Effect.gen(function* () {
				// words are asked for before anything but an approval
				yield* page.expect(button("Request changes")).toBeDisabled()
				yield* page.type(REVIEW, "Looks right")
				yield* page.click(button("Approve"))
				yield* page.expect(Locator.text("You approved it on GitHub.")).toExist()
				yield* page.expect(REVIEW).toHaveValue("")
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{ path: `${AT}/review`, body: { verdict: "approved", body: "Looks right", head: HEAD } },
		])
	})

	it("keeps what was written when GitHub refuses it, and says why", () =>
		opened(server({ refuses: "GitHub refused it: Not now" }), (page) =>
			Effect.gen(function* () {
				yield* page.type(REVIEW, "Looks right")
				yield* page.click(button("Approve"))
				yield* page.expect(Locator.text("GitHub refused it: Not now")).toExist()
				yield* page.expect(REVIEW).toHaveValue("Looks right")
			}),
		))

	it("offers whoever opened it a comment and no approval", () =>
		opened(
			server(),
			(page) =>
				Effect.gen(function* () {
					yield* page.expect(button("Comment")).toExist()
					yield* page.expect(button("Approve")).toBeAbsent()
				}),
			{ you: "Sam-Dev" },
		))

	it("answers a comment on a line, and offers no reply to one on the whole", async () => {
		const made = server()
		await opened(made, (page) =>
			Effect.gen(function* () {
				yield* page.expect(button("Reply to octocat")).toBeAbsent()
				yield* page.click(button("Reply to grace"))
				yield* page.type(grace, "It counts both")
				yield* page.click(button("Reply"))
				yield* page.expect(grace).toBeAbsent()
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{ path: `${AT}/reply`, body: { to: "acme/web#7/line:12", body: "It counts both" } },
		])
	})

	it("keeps each reply with its comment when switching, sending and cancelling", async () => {
		const made = server()
		await opened(made, (page) =>
			Effect.gen(function* () {
				yield* page.click(button("Reply to grace"))
				yield* page.type(grace, "It counts both.")
				yield* page.click(button("Reply to maria"))
				yield* page.expect(maria).toHaveValue("")
				yield* page.expect(maria).toBeFocused()
				yield* page.expect(button("Reply")).toBeDisabled()
				yield* page.type(maria, "Added a test.")
				yield* page.click(button("Reply to grace"))
				yield* page.expect(grace).toHaveValue("It counts both.")
				yield* page.click(button("Cancel"))
				yield* page.click(button("Reply to maria"))
				yield* page.expect(maria).toHaveValue("Added a test.")
				yield* page.keydown(maria, "Enter", { meta: true })
				yield* page.click(button("Reply to grace"))
				yield* page.expect(grace).toHaveValue("")
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{ path: `${AT}/reply`, body: { to: "acme/web#7/line:13", body: "Added a test." } },
		])
	})

	it.each(["succeeds", "fails"])("keeps the new reply when a previous one %s", async (result) => {
		const held = Deferred.makeUnsafe<void>()
		const made = server({
			waitForPost: Deferred.await(held),
			...(result === "fails" && { refuses: "Please retry." }),
		})
		await opened(made, (page) =>
			Effect.gen(function* () {
				yield* page.click(button("Reply to grace"))
				yield* page.type(grace, "It counts both.")
				yield* page.click(button("Reply"))
				yield* page.expect(grace).toBeDisabled()
				yield* page.click(button("Reply to maria"))
				yield* page.type(maria, "Added a test.")
				yield* Deferred.succeed(held, undefined)
				yield* TestHost.settle
				yield* page.expect(maria).toHaveValue("Added a test.")
				if (result === "fails") {
					yield* page.expect(Locator.text("Please retry.")).toExist()
				}
				yield* page.click(button("Reply to grace"))
				if (result === "fails") {
					yield* page.expect(Locator.text("Please retry.")).toExist()
					yield* page.expect(grace).toHaveValue("It counts both.")
				} else {
					yield* page.expect(grace).toHaveValue("")
				}
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{ path: `${AT}/reply`, body: { to: "acme/web#7/line:12", body: "It counts both." } },
		])
	})

	it("keeps an inline reply after closing the file and in the conversation", () =>
		opened(server(), (page) =>
			Effect.gen(function* () {
				const line = button("1 comment on line 1")
				yield* page.click(FILE)
				yield* page.click(line)
				yield* page.click(
					Locator.inside(
						HtmlLocator.role("region", { name: "On this line" }),
						button("Reply to grace"),
					),
				)
				yield* page.type(grace, "It counts both.")
				yield* page.click(FILE)
				yield* page.click(FILE)
				yield* page.click(line)
				yield* page.expect(grace).toHaveValue("It counts both.")
				yield* page.click(FILE)
				yield* page.click(button("Reply to grace"))
				yield* page.expect(grace).toHaveValue("It counts both.")
			}),
		))

	it("ignores the canceled lookup when Merge is opened again", async () => {
		const first = Deferred.makeUnsafe<void>()
		const second = Deferred.makeUnsafe<void>()
		let reads = 0
		const waitForRead = () => Deferred.await(++reads === 1 ? first : second)
		const made = server({ waitForRead })
		await opened(made, (page) =>
			Effect.gen(function* () {
				yield* page.click(button("Merge"))
				yield* page.click(button("Cancel"))
				yield* page.click(button("Merge"))
				yield* Deferred.succeed(first, undefined)
				yield* TestHost.settle
				yield* page.expect(Locator.text("Reading it from GitHub…")).toExist()
				yield* Deferred.succeed(second, undefined)
				yield* TestHost.settle
				yield* page.expect(Locator.text("at commit", { exact: false })).toExist()
			}),
		)
		assert.deepStrictEqual(made.wrote, [])
	})

	it("merges it after a question that says how, at the commit it was read at", async () => {
		const made = server()
		await opened(made, (page) =>
			Effect.gen(function* () {
				const dialog = HtmlLocator.role("dialog")
				yield* page.click(button("Merge"))
				yield* page.expect(Locator.text("GitHub merges it as you, as one commit")).toExist()
				assert.deepStrictEqual(made.wrote, [])
				yield* page.click(button("Merge").pipe(Locator.inside(dialog)))
				yield* page.expect(dialog).toBeAbsent()
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{ path: `${AT}/merge`, body: { head: HEAD, into: "main", method: "squash", anyway: null } },
		])
	})

	it("asks twice before merging one whose checks fail", async () => {
		const made = server({ checks: "failing" })
		await opened(made, (page) =>
			Effect.gen(function* () {
				const inside = Locator.inside(HtmlLocator.role("dialog"))
				yield* page.click(button("Merge"))
				yield* page.click(button("Merge").pipe(inside))
				assert.deepStrictEqual(made.wrote, [])
				yield* page.click(button("Merge anyway").pipe(inside))
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{
				path: `${AT}/merge`,
				body: { head: HEAD, into: "main", method: "squash", anyway: "failing" },
			},
		])
	})

	it("leaves it to GitHub while its checks run, at one press", async () => {
		const made = server({ checks: "running", later: "can" })
		await opened(made, (page) =>
			Effect.gen(function* () {
				const dialog = HtmlLocator.role("dialog")
				yield* page.click(button("Merge"))
				yield* page
					.expect(dialog)
					.toHaveText(/once it has the checks and reviews main requires\. It waits for no other/u)
				yield* page.click(button("Merge when checks pass").pipe(Locator.inside(dialog)))
				yield* page.expect(dialog).toBeAbsent()
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{
				path: `${AT}/merge`,
				body: { head: HEAD, into: "main", method: "squash", anyway: null, later: true },
			},
		])
	})

	it("still merges one with running checks now, after a second yes", async () => {
		const made = server({ checks: "running", later: "can" })
		await opened(made, (page) =>
			Effect.gen(function* () {
				const inside = Locator.inside(HtmlLocator.role("dialog"))
				yield* page.click(button("Merge"))
				yield* page.click(button("Merge now").pipe(inside))
				assert.deepStrictEqual(made.wrote, [])
				yield* page.click(button("Merge anyway").pipe(inside))
			}),
		)
		assert.deepStrictEqual(made.wrote, [
			{
				path: `${AT}/merge`,
				body: { head: HEAD, into: "main", method: "squash", anyway: "running" },
			},
		])
	})

	it("offers no wait where GitHub would not, and says why", async () => {
		for (const [over, words] of [
			[{ later: "not_allowed" }, /Its repository doesn't allow auto-merge/u],
			[{}, /kira can't tell whether GitHub would wait/u],
		] as const) {
			await opened(server({ checks: "running", ...over }), (page) =>
				Effect.gen(function* () {
					yield* page.click(button("Merge"))
					yield* page.expect(HtmlLocator.role("dialog")).toHaveText(words)
					yield* page.expect(button("Merge when checks pass")).toBeAbsent()
				}),
			)
		}
	})

	it("says that it is set to merge, and turns that off", async () => {
		const made = server({ checks: "running", later: "set" })
		await opened(made, (page) =>
			Effect.gen(function* () {
				yield* page.expect(Locator.text("Auto-merge is on", { exact: false })).toExist()
				yield* page.click(button("Turn off auto-merge"))
			}),
		)
		assert.deepStrictEqual(made.wrote, [{ path: `${AT}/merge`, body: null }])
	})

	it("leads a reader not signed in to GitHub there, with nothing to press before", () =>
		opened(
			server(),
			(page) =>
				Effect.gen(function* () {
					yield* page.expect(link("sign in to GitHub")).toHaveAttribute("href", "/settings/github")
					yield* page.expect(button("Merge")).toBeAbsent()
					yield* page.expect(button(/^Reply/u)).toBeAbsent()
					yield* page.expect(REVIEW).toBeAbsent()
				}),
			{ you: null },
		))

	it("is only read by a viewer", () =>
		opened(
			server(),
			(page) =>
				Effect.gen(function* () {
					yield* page.expect(Locator.text("Its checks pass.")).toExist()
					yield* page.expect(button("Merge")).toBeAbsent()
					yield* page.expect(link("Work on this")).toBeAbsent()
					yield* page.expect(REVIEW).toBeAbsent()
				}),
			{
				seed: (board) => {
					seeded(board)
					beaIsMember(board)
					board.people.setRole(BEA, "viewer", person("ada@example.com", 9))
				},
			},
		))

	it("says so when kira was told of no such pull request", () =>
		opened(
			server(),
			(page) =>
				page
					.expect(link("Go to Pull requests"))
					.toHaveAttribute("href", "/code/pulls")
					.pipe(Effect.asVoid),
			{ number: 8 },
		))
})
