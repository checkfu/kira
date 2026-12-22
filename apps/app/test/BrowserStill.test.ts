import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import {
	accepted,
	Outcome,
	pending,
	refused,
} from "../src/ui/uicontext/components/domain/Outcome.ts"

// KIR-1586. The pinned service has no still operation. A pixel is a palette index,
// so the fixture can inspect exactly what leaves the scene without a browser or a codec.
const Rect = Schema.Struct({
	left: Schema.Number,
	top: Schema.Number,
	width: Schema.Number,
	height: Schema.Number,
})
type Rect = typeof Rect.Type
const crop = (pixels: ReadonlyArray<string>, box: Rect, selection: Rect) => {
	const width = pixels[0]?.length ?? 0
	const scale = Math.min(box.width / width, box.height / pixels.length)
	const x = (selection.left - box.left - (box.width - width * scale) / 2) / scale
	const y = (selection.top - box.top - (box.height - pixels.length * scale) / 2) / scale
	const endX = Math.max(0, Math.ceil(x + selection.width / scale))
	const endY = Math.max(0, Math.ceil(y + selection.height / scale))
	return pixels
		.slice(Math.max(0, Math.floor(y)), endY)
		.map((row) => row.slice(Math.max(0, Math.floor(x)), endX))
}

const image = (pixels: ReadonlyArray<string>) => {
	const body = pixels
		.map((row, y) =>
			Array.from(
				row,
				(color, x) => `<rect x="${x}" y="${y}" width="1" height="1" fill="#${color.repeat(3)}"/>`,
			).join(""),
		)
		.join("")
	return (
		"data:image/svg+xml," +
		encodeURIComponent(
			`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pixels[0]?.length ?? 0} ${pixels.length}">${body}</svg>`,
		)
	)
}

const original = ["0123", "4567"]
const changed = ["89ab", "cdef"]
const box = { left: 0, top: 0, width: 400, height: 200 }
const initial = { left: 0, top: 0, width: 200, height: 100 }
const Picture = Schema.Struct({ src: Schema.String, viewport: Schema.String })
const Actions = UiSchema.TaggedEnum({
	Capture: {},
	Scroll: {},
	Cancel: {},
	Move: { key: Schema.String },
	Send: { text: Schema.String, request: Schema.String },
	Refuse: {},
})

const preview = (frozen: ReadonlyArray<string>, area: Rect) => ({
	src: image(crop(frozen, box, area)),
	viewport: "400 × 200",
})
const empty = { frozen: null, area: initial, mounted: null }
const Scene = Html.component({
	name: "StillScene",
	props: Schema.Struct({
		owner: Schema.Boolean,
		service: Schema.Literals(["ready", "expired", "unavailable"]),
		limit: Schema.Number,
	}),
	model: Schema.Struct({
		frozen: Schema.NullOr(Schema.Array(Schema.String)),
		scrolled: Schema.Boolean,
		area: Rect,
		error: Schema.NullOr(Schema.String),
		outcome: Schema.NullOr(Outcome),
		mounted: Schema.NullOr(Picture),
		uploads: Schema.Number,
		sent: Schema.NullOr(Schema.Struct({ note: Schema.String, picture: Picture })),
	}),
	message: Actions,
}).make({
	init: () => ({ ...empty, scrolled: false, error: null, outcome: null, uploads: 0, sent: null }),
	update: ($, message) => {
		const { area, frozen, mounted, outcome } = $.model
		return Actions.match(message, {
			Scroll: () => $.evolve({ scrolled: true }),
			Cancel: () => $.evolve({ ...empty, error: null }),
			Capture: () => {
				if (!$.props.owner) {
					return $.evolve({ error: "Only the owner can capture." })
				}
				if ($.props.service !== "ready") {
					return $.evolve({ error: `Browser ${$.props.service}.` })
				}
				const pixels = $.model.scrolled ? changed : original
				return pixels.join("").length > $.props.limit
					? $.evolve({ error: "Image too large." })
					: $.evolve({ ...empty, frozen: pixels, error: null })
			},
			Move: ({ key }) => {
				const horizontal = key === "ArrowLeft" ? -100 : key === "ArrowRight" ? 100 : 0
				const vertical = key === "ArrowUp" ? -100 : key === "ArrowDown" ? 100 : 0
				return $.evolve({
					area: {
						...area,
						left: Math.max(0, Math.min(box.width - area.width, area.left + horizontal)),
						top: Math.max(0, Math.min(box.height - area.height, area.top + vertical)),
					},
				})
			},
			Send: ({ text, request }) => {
				if (frozen === null) {
					return $.evolve({ outcome: refused(request, "Choose a region.") })
				}
				const picture = preview(frozen, area)
				if (mounted?.src !== picture.src) {
					return $.evolve({
						mounted: picture,
						uploads: $.model.uploads + 1,
						outcome: pending(request),
					})
				}
				return $.evolve({
					...empty,
					sent: { note: text, picture: mounted },
					outcome: accepted(request),
				})
			},
			Refuse: () =>
				outcome?._tag === "Pending"
					? $.evolve({ outcome: refused(outcome.request, "Try again.") })
					: $.model,
		})
	},

	view: (h, model) =>
		h.div.children(
			h.button.on("click", Actions.Capture()).children("Capture"),
			h.button.on("click", Actions.Scroll()).children("Scroll page"),
			model.error,
			model.frozen !== null &&
				h.div.children(
					h.img.attrs({
						alt: "Frozen frame",
						src: image(model.frozen),
						width: "400",
						height: "200",
					}),
					h.button
						.on("keydown", ({ key }) => Actions.Move({ key }))
						.children("Move selection with arrows"),
					h.img.attrs({ alt: "Preview", src: preview(model.frozen, model.area).src }),
					h.p.children(
						"400 × 200. This crop and your note will go to the agent and anyone who can read the session.",
					),
					h.button.on("click", Actions.Cancel()).children("Cancel"),
				),
			Composer(h, {
				key: "note",
				props: { label: "Note", outcome: model.outcome },
				onEmit: (event) =>
					event._tag === "Sent"
						? Actions.Send({ request: event.request ?? "", text: event.text })
						: undefined,
			}),
			model.outcome?._tag === "Pending" &&
				h.button.on("click", Actions.Refuse()).children("Fail message"),
			h.p.children(`Uploads ${model.uploads}`),
			model.sent !== null &&
				h.div.children(
					h.img.attrs({ alt: "Sent crop", src: model.sent.picture.src }),
					h.p.children(model.sent.picture.viewport + " " + model.sent.note),
				),
		),
})
const button = (name: string) => HtmlLocator.role("button", { name })
const picture = (name: string) => HtmlLocator.role("img", { name })
const note = HtmlLocator.role("textbox", { name: "Note" })
const ready = { owner: true, service: "ready", limit: 8 } as const

describe("a local still for the agent", () => {
	it("uses the image bounds after scroll, ignoring the letterbox and respecting source density", () => {
		const selection = { left: 110, top: 50, width: 200, height: 100 }
		assert.deepStrictEqual(crop(original, { ...box, left: 10, top: -50, height: 400 }, selection), [
			"12",
		])
		assert.deepStrictEqual(
			crop(
				["00112233", "00112233", "44556677", "44556677"],
				{ ...box, left: -90, top: 50, width: 600 },
				selection,
			),
			["1122", "1122"],
		)
	})
	it("sends only the reviewed pixels and note, reusing the upload on retry", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Scene, ready)
			yield* page.type(note, "Misaligned")
			yield* page.click(button("Capture"))
			yield* page.click(button("Scroll page"))
			yield* page.keydown(button("Move selection with arrows"), "ArrowRight")
			const expected = image(["12"])
			yield* page.expect(picture("Preview")).toHaveAttribute("src", expected)
			yield* page.expect(Locator.text("Uploads 0")).toExist()
			yield* page
				.expect(Locator.text("anyone who can read the session", { exact: false }))
				.toExist()
			yield* page.keydown(note, "Enter")
			yield* page.click(button("Fail message"))
			yield* page.expect(note).toHaveValue("Misaligned")
			yield* page.expect(picture("Preview")).toHaveAttribute("src", expected)
			yield* page.keydown(note, "Enter")
			yield* page.expect(Locator.text("Uploads 1")).toExist()
			yield* page.expect(picture("Sent crop")).toHaveAttribute("src", expected)
			yield* page.expect(Locator.text("400 × 200 Misaligned")).toExist()
			yield* page.expect(picture("Frozen frame")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})
	it("recaptures or releases a frame without sending the draft", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Scene, ready)
			yield* page.type(note, "Keep this")
			yield* page.click(button("Capture"))
			yield* page.click(button("Scroll page"))
			yield* page.click(button("Capture"))
			yield* page.expect(picture("Preview")).toHaveAttribute("src", image(["89"]))
			yield* page.click(button("Cancel"))
			yield* page.expect(picture("Frozen frame")).toBeAbsent()
			yield* page.expect(picture("Preview")).toBeAbsent()
			yield* page.expect(note).toHaveValue("Keep this")
			yield* page.expect(Locator.text("Uploads 0")).toExist()
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})
	for (const [props, reason] of [
		[{ ...ready, owner: false }, "Only the owner can capture."],
		[{ ...ready, service: "expired" }, "Browser expired."],
		[{ ...ready, service: "unavailable" }, "Browser unavailable."],
		[{ ...ready, limit: 7 }, "Image too large."],
	] as const) {
		it(reason, async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Scene, props)
				yield* page.type(note, "Unsent")
				yield* page.click(button("Capture"))
				yield* page.expect(Locator.text(reason)).toExist()
				yield* page.expect(picture("Frozen frame")).toBeAbsent()
				yield* page.expect(note).toHaveValue("Unsent")
				yield* page.expect(Locator.text("Uploads 0")).toExist()
			}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
		})
	}
})
