import type { GitHubConnection } from "@kira/wire/GitHubAppApi"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import {
	ForgetGitHub,
	GitHubConnectionOf,
	LeaveForGitHub,
	SignInToGitHub,
	SignOutOfGitHub,
} from "../src/GitHubConnection.ts"
import { GitHub } from "../src/settings/GitHub.ts"
import { BEA, world } from "./world.ts"

const NONE: GitHubConnection = { app: null, cannot: null, you: null, byHand: false }
const app = {
	name: "kira acme",
	page: "https://github.com/apps/kira-acme",
	install: "https://github.com/apps/kira-acme/installations/new",
	madeBy: BEA,
	madeAt: 1,
	lost: false,
	repos: [
		{ name: "acme/web", private: true, used: true },
		{ name: "acme/api", private: true, used: false },
	],
}
const kira = (connection: GitHubConnection) => {
	const asked: Array<string> = []
	let there = connection
	const layer = Layer.mergeAll(
		GitHubConnectionOf.toLayer(Effect.succeed(() => Effect.sync(() => there))),
		LeaveForGitHub.toLayer(
			Effect.succeed(({ organization }) =>
				Effect.sync(() => {
					asked.push(`leave ${organization}`)
				}),
			),
		),
		SignInToGitHub.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					asked.push("sign in")
				}),
			),
		),
		SignOutOfGitHub.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					asked.push("sign out")
					there = { ...there, you: null }
				}),
			),
		),
		ForgetGitHub.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					asked.push("forget")
					there = NONE
				}),
			),
		),
	).pipe(Layer.provideMerge(world(() => undefined).layer))
	return { asked, layer }
}
const button = (name: string) => HtmlLocator.role("button", { name })
const says = (words: string) => Locator.text(words, { exact: false })

describe("GitHub in Settings", () => {
	it("takes a person to GitHub for their account or an organization, never a made-up name", async () => {
		const { asked, layer } = kira(NONE)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(GitHub, {})
			const organization = HtmlLocator.role("textbox", { name: "Organization" })
			yield* page.type(organization, "acme/../x")
			yield* page.click(button("Connect GitHub"))
			yield* page.expect(says("isn't an organization's name")).toExist()
			expect(asked).toEqual([])
			yield* page.type(organization, "acme")
			yield* page.click(button("Connect GitHub"))
			yield* page.expect(button("Going to GitHub…")).toExist()
			expect(asked).toEqual(["leave acme"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says why it can't be connected where GitHub couldn't reach kira", async () => {
		const { layer } = kira({ ...NONE, cannot: "A local stage has none." })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(GitHub, {})
			yield* page.expect(says("A local stage has none.")).toExist()
			yield* page.expect(button("Connect GitHub")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("signs a person in as themselves, says as whom, and signs them out", async () => {
		const out = kira({ ...NONE, app })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(GitHub, {})
			yield* page.click(button("Sign in"))
			yield* page.expect(button("Going to GitHub…")).toExist()
			expect(out.asked).toEqual(["sign in"])
		}).pipe(Effect.scoped, Effect.provide(out.layer), Effect.runPromise)
		const signedIn = kira({ ...NONE, app, you: "bea-codes" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(GitHub, {})
			yield* page.expect(says("Signed in as bea-codes")).toExist()
			yield* page.click(button("Sign out"))
			yield* page.expect(button("Sign in")).toExist()
			expect(signedIn.asked).toEqual(["sign out"])
		}).pipe(Effect.scoped, Effect.provide(signedIn.layer), Effect.runPromise)
	})

	it("lists its repositories, says which has no project, and lets go only after a yes", async () => {
		const { asked, layer } = kira({ ...NONE, app })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(GitHub, {})
			yield* page.expect(says("Connected by Bea")).toExist()
			yield* page.expect(says("No project is on it")).toExist()
			yield* page.click(button("Disconnect"))
			expect(asked).toEqual([])
			yield* page.click(
				button("Disconnect").pipe(
					Locator.inside(HtmlLocator.role("dialog", { name: "Disconnect GitHub?" })),
				),
			)
			yield* page.expect(button("Connect GitHub")).toExist()
			expect(asked).toEqual(["forget"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says the app is gone, and offers no page of it", async () => {
		const { layer } = kira({ ...NONE, app: { ...app, lost: true, repos: [] } })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(GitHub, {})
			yield* page.expect(says("GitHub no longer has this app")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Choose repositories" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
