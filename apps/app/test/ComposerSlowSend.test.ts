import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, beforeEach, describe, it, vi } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import {
	accepted,
	Outcome,
	pending,
	refused,
} from "../src/ui/uicontext/components/domain/Outcome.ts"
import { ReadDraft, KeepDraft } from "../src/ui/uicontext/components/KeptDraft.ts"

// SEEN: a message to a session on a sleeping computer was on its way for up to 50 seconds with its
// words nowhere, and a reload meanwhile lost them. Slow, they stand above the box; after a reload
// they are offered back and never sent by themselves, as its agent may have them already.

const Asked = UiSchema.TaggedEnum({
	Sent: { request: Schema.String },
	Answered: { refusal: Schema.NullOr(Schema.String) },
	Landed: {},
	Handed: { name: Schema.String },
})

/** A session: it sends what its box sends, answers when pressed, and shows what arrived in it. */
const Stage = Html.component({
	name: "Stage",
	props: Schema.Struct({ before: Schema.Array(Schema.String) }),
	model: Schema.Struct({
		request: Schema.String,
		outcome: Schema.NullOr(Outcome),
		landed: Schema.Boolean,
		sends: Schema.Finite,
		handed: Schema.NullOr(Schema.String),
	}),
	message: Asked,
}).make({
	init: () => ({ request: "", outcome: null, landed: false, sends: 0, handed: null }),
	update: ($, message) =>
		Asked.match(message, {
			Sent: ({ request }) =>
				$.evolve({ request, outcome: pending(request), sends: (sends) => sends + 1 }),
			Answered: ({ refusal }) =>
				$.evolve({
					outcome: refusal === null ? accepted($.model.request) : refused($.model.request, refusal),
				}),
			Landed: () => $.evolve({ landed: true }),
			Handed: ({ name }) => $.evolve({ handed: name }),
		}),
	view: (h, model) =>
		h.div.children(
			h.p.children(`Sends: ${model.sends}`),
			Composer(h, {
				key: "box",
				props: {
					label: "Message the agent",
					outcome: model.outcome,
					draftKey: "me:code:1",
					attachments: true,
					handed:
						model.handed === null
							? null
							: { id: model.handed, file: new File(["x"], model.handed, { type: "text/plain" }) },
					arrived: [...h.props.before, ...(model.landed ? ["first words"] : [])],
				},
				onEmit: (event) =>
					event._tag === "Sent" ? Asked.Sent({ request: event.request ?? "" }) : undefined,
			}),
			h.button
				.attrs({ type: "button" })
				.on("click", Asked.Answered({ refusal: null }))
				.children("Answer: taken"),
			h.button
				.attrs({ type: "button" })
				.on("click", Asked.Answered({ refusal: "Its machine did not answer." }))
				.children("Answer: refused"),
			h.button.attrs({ type: "button" }).on("click", Asked.Landed()).children("It arrives"),
			...["first.txt", "later.txt"].map((name) =>
				h.button
					.key(name)
					.attrs({ type: "button" })
					.on("click", Asked.Handed({ name }))
					.children(`Hand it ${name}`),
			),
		),
})

const box = HtmlLocator.role("textbox", { name: "Message the agent" })
const press = (name: string) => HtmlLocator.role("button", { name })
const words = Locator.text("first words")
const offer = press("Put it back")

const kept = new Map<string, string>()
beforeEach(() => {
	kept.clear()
	vi.stubGlobal("sessionStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			kept.set(key, value)
		},
		removeItem: (key: string) => {
			kept.delete(key)
		},
	})
})
afterEach(() => {
	vi.unstubAllGlobals()
})

const wait = (ms: number) =>
	Effect.promise(
		() =>
			new Promise<void>((done) => {
				setTimeout(done, ms)
			}),
	)

/** One life of the page: what is kept in the tab outlives it, as in a reload. */
const life = <A, E>(
	before: ReadonlyArray<string>,
	steps: (page: Effect.Success<ReturnType<typeof open>>) => Effect.Effect<A, E>,
) =>
	open(before).pipe(
		Effect.flatMap(steps),
		Effect.scoped,
		Effect.provide([TestHost.layer(), KeepDraft.layer, ReadDraft.layer]),
		Effect.runPromise,
	)
const open = (before: ReadonlyArray<string>) => HtmlPlay.make(Stage, { before })

const sends = (page: Effect.Success<ReturnType<typeof open>>) =>
	Effect.gen(function* () {
		yield* page.type(box, "first words")
		yield* page.keydown(box, "Enter")
		yield* page.expect(box).toHaveValue("")
	})

describe("a message that is slow on its way", () => {
	it("shows its words above the box until it is taken", () =>
		life([], (page) =>
			Effect.gen(function* () {
				yield* sends(page)
				yield* page.expect(words).toBeAbsent()
				yield* wait(3200)
				yield* page.expect(words).toExist()
				yield* page.expect(Locator.text("Sending…")).toExist()
				yield* page.click(press("Answer: taken"))
				yield* page.expect(words).toBeAbsent()
			}),
		))

	it("does not show them twice once they stand in the conversation", () =>
		life([], (page) =>
			Effect.gen(function* () {
				yield* sends(page)
				yield* wait(3200)
				yield* page.click(press("It arrives"))
				yield* page.expect(words).toBeAbsent()
			}),
		))

	it("goes back into the box when it is refused, and only there", () =>
		life([], (page) =>
			Effect.gen(function* () {
				yield* sends(page)
				yield* wait(3200)
				yield* page.click(press("Answer: refused"))
				yield* page.expect(box).toHaveValue("first words")
				yield* page.expect(Locator.text("Sending…")).toBeAbsent()
			}),
		))

	it("leaves the box again when it is seen to have arrived after all", () =>
		life([], (page) =>
			Effect.gen(function* () {
				yield* sends(page)
				yield* page.click(press("Answer: refused"))
				yield* page.expect(box).toHaveValue("first words")
				yield* page.click(press("It arrives"))
				yield* page.expect(box).toHaveValue("")
			}),
		))

	it("takes its own file with it, and leaves one attached since", () =>
		life([], (page) =>
			Effect.gen(function* () {
				const removes = (name: string) => press(`Remove ${name}`)
				yield* page.click(press("Hand it first.txt"))
				yield* sends(page)
				yield* page.click(press("Answer: refused"))
				yield* page.expect(removes("first.txt")).toExist()
				yield* page.click(press("Hand it later.txt"))
				yield* page.click(press("It arrives"))
				yield* page.expect(box).toHaveValue("")
				yield* page.expect(removes("first.txt")).toBeAbsent()
				yield* page.expect(removes("later.txt")).toExist()
			}),
		))

	it("stays in the box when its person has changed it since", () =>
		life([], (page) =>
			Effect.gen(function* () {
				yield* sends(page)
				yield* page.click(press("Answer: refused"))
				yield* page.type(box, "first words, and more")
				yield* page.click(press("It arrives"))
				yield* page.expect(box).toHaveValue("first words, and more")
			}),
		))
})

describe("a reload while a message is on its way", () => {
	it("offers its words back, says it may have been sent, and sends nothing by itself", async () => {
		await life([], sends)
		await life([], (page) =>
			Effect.gen(function* () {
				yield* wait(50)
				yield* page.expect(words).toExist()
				yield* page
					.expect(
						Locator.text("This may have been sent before the page was closed.", { exact: false }),
					)
					.toExist()
				yield* page.expect(Locator.text("Sends: 0")).toExist()
				yield* page.click(offer)
				yield* page.expect(box).toHaveValue("first words")
			}),
		)
	})

	it("lets go of them once they are seen to have arrived, for the next reload too", async () => {
		await life([], sends)
		await life([], (page) =>
			Effect.gen(function* () {
				yield* wait(50)
				yield* page.expect(offer).toExist()
				yield* page.click(press("It arrives"))
				yield* page.expect(offer).toBeAbsent()
			}),
		)
		await life([], (page) => Effect.andThen(wait(50), page.expect(offer).toBeAbsent()))
	})

	it("keeps the offer when the same words had been said before", async () => {
		await life(["first words"], sends)
		await life(["first words"], (page) => Effect.andThen(wait(50), page.expect(offer).toExist()))
	})

	it("keeps the offer while something new is sent, and that one too if it is lost as well", async () => {
		await life([], sends)
		await life([], (page) =>
			Effect.gen(function* () {
				yield* wait(50)
				yield* page.type(box, "second words")
				yield* page.keydown(box, "Enter")
				yield* page.expect(offer).toExist()
			}),
		)
		await life([], (page) =>
			Effect.gen(function* () {
				yield* wait(50)
				yield* page.expect(words).toExist()
				yield* page.expect(Locator.text("second words")).toExist()
				// the first arrives after all: the second is still nobody else's
				yield* page.click(press("It arrives"))
				yield* page.expect(words).toBeAbsent()
				yield* page.click(offer)
				yield* page.expect(box).toHaveValue("second words")
			}),
		)
	})

	it("keeps both when an offer is put back while the next is on its way", async () => {
		await life([], sends)
		await life([], (page) =>
			Effect.gen(function* () {
				yield* wait(50)
				yield* page.type(box, "second words")
				yield* page.keydown(box, "Enter")
				yield* page.click(offer)
				yield* page.expect(box).toHaveValue("first words")
			}),
		)
		await life([], (page) =>
			Effect.gen(function* () {
				yield* wait(50)
				yield* page.expect(box).toHaveValue("first words")
				yield* page.expect(Locator.text("second words")).toExist()
			}),
		)
	})

	it("offers nothing once it was taken", async () => {
		await life([], (page) => Effect.andThen(sends(page), page.click(press("Answer: taken"))))
		await life([], (page) => Effect.andThen(wait(50), page.expect(offer).toBeAbsent()))
	})
})
