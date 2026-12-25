import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Prose } from "../src/ui/uicontext/components/Prose.ts"

// What a bot or a person wrote keeps every word, whatever Markdown makes of it. Words that looked
// like the parser's own directives (a time before a bracket, `:::note`) once drew as nothing, and
// one tag in a message once turned all of it plain.

/** A page that is these words, drawn. */
const written = (text: string) =>
	Html.component({
		name: "Written",
		model: Schema.Struct({}),
		message: Schema.TaggedUnion({ Never: {} }),
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) => h.div.attrs({ "data-testid": "written" }).children(Prose(h, text)),
	})

const all = Locator.attr("data-testid", "written")
const within = (tag: string) => Locator.inside(all, Locator.tag(tag))

const drawn = <A, E>(
	text: string,
	look: (page: Effect.Success<ReturnType<typeof play>>) => Effect.Effect<A, E>,
) =>
	Effect.gen(function* () {
		yield* look(yield* play(text))
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
/** These words, as they are, anywhere in it. */
const holding = (words: string) =>
	new RegExp(words.replaceAll(/[$()*+./?[\\\]^{|}]/gu, String.raw`\$&`), "u")
const play = (text: string) => HtmlPlay.make(written(text), {})

describe("what was written, drawn", () => {
	it.each([
		["a time before a bracket", "Standup is at 10:30[am] today", ["Standup is at 10:30[am] today"]],
		["a key named like a directive", "Press :Kbd[Ctrl+C] now", ["Press :Kbd[Ctrl+C] now"]],
		["a fence of colons", ":::note\ninside\n:::", [":::note", "inside"]],
		["a line of two colons", "::Chart\n\nafter", ["::Chart", "after"]],
		[
			"a reference link",
			"See [docs][1] now.\n\n[1]: https://example.com",
			["[docs][1]", "https://example.com"],
		],
	])("keeps every word of %s", async (_, text, words) => {
		await drawn(text, (page) =>
			Effect.forEach(words, (each) => page.expect(all).toHaveText(holding(each))),
		)
	})

	it("draws the Markdown around what it can't read", async () => {
		await drawn("Use Promise<void> in **TS**", (page) =>
			Effect.gen(function* () {
				yield* page.expect(all).toHaveText("Use Promise<void> in TS")
				yield* page.expect(within("strong")).toHaveText("TS")
			}),
		)
		await drawn("See [docs][1] and **this**", (page) =>
			page.expect(within("strong")).toHaveText("this"),
		)
		await drawn("| a | b |\n| - | - |\n| x<br>y | z |", (page) =>
			Effect.gen(function* () {
				yield* page.expect(within("table")).toExist()
				yield* page.expect(within("table")).toHaveText(holding("x<br>y"))
				yield* page.expect(within("br")).toBeAbsent()
			}),
		)
	})

	it("loads a picture kept here, and one from elsewhere only on a press: it is a link and a button", async () => {
		const far = "https://elsewhere.example/p.png?words=private"
		await drawn(`![shot](/api/files/file_1) then ![chart](${far})`, (page) =>
			Effect.gen(function* () {
				yield* page.expect(within("img")).toHaveCount(1)
				yield* page.expect(within("img")).toHaveAttribute("src", "/api/files/file_1")
				yield* page
					.expect(Locator.inside(all, HtmlLocator.role("link", { name: "chart" })))
					.toHaveAttribute("href", far)
				yield* page.expect(all).toHaveText(/elsewhere\.example/u)
				yield* page
					.expect(HtmlLocator.role("button", { name: "Show picture from elsewhere.example" }))
					.toHaveText("Show picture")
			}),
		)
		// nor a path that a browser reads as another host, or one of ours that asks a site it names
		for (const url of [
			"//elsewhere.example/p.png",
			String.raw`/\elsewhere.example/p.png`,
			"/api/logo/private-words.elsewhere.example",
			"/api/files/../logo/private-words.elsewhere.example",
			"/api/files/%2e%2e/logo/private-words.elsewhere.example",
		]) {
			await drawn(`Look ![chart](${url})`, (page) =>
				Effect.gen(function* () {
					yield* page.expect(within("img")).toBeAbsent()
					yield* page.expect(within("button")).toBeAbsent()
				}),
			)
		}
		await drawn(`[![badge](${far})](https://example.com/build)`, (page) =>
			Effect.gen(function* () {
				yield* page.expect(within("img")).toBeAbsent()
				yield* page.expect(within("button")).toBeAbsent()
				yield* page.expect(within("a")).toHaveCount(1)
				yield* page.expect(within("a")).toHaveText("badge")
				yield* page.expect(within("a")).toHaveAttribute("href", "https://example.com/build")
			}),
		)
	})

	it("keeps the words of a link it refuses, and no link", async () => {
		await drawn("Click [here](javascript:alert(1)) and **stay**", (page) =>
			Effect.gen(function* () {
				yield* page.expect(all).toHaveText("Click here and stay")
				yield* page.expect(Locator.inside(all, HtmlLocator.role("link"))).toBeAbsent()
				yield* page.expect(within("strong")).toHaveText("stay")
			}),
		)
	})

	it("leaves such a link alone inside code, where it is what was written", async () => {
		const link = "[here](javascript:alert(1))"
		await drawn(`Not \`${link}\`:\n\n\`\`\`md\n${link}\n\`\`\`\n\n[gone](data:x) <b>`, (page) =>
			Effect.gen(function* () {
				yield* page.expect(within("pre")).toHaveText(holding(link))
				yield* page
					.expect(Locator.inside(all, Locator.and(Locator.tag("p"), Locator.text("Not"))))
					.toHaveText(holding(link))
				yield* page.expect(Locator.inside(all, HtmlLocator.role("link"))).toBeAbsent()
			}),
		)
	})
})
