import { Effect, Layer, Schema, Stream } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AppCommand } from "../src/AppCommand.ts"
import { FAULT_WORDS, FaultNote } from "../src/FaultNote.ts"
import { Failure } from "../src/kira/Client.ts"
import { BROKEN } from "../src/kira/Readable.ts"
import { failureText } from "../src/kira/Selectors.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage } from "./world.ts"

// A command that dies of a fault in its code used to take the component that ran it off the page,
// with whatever the person had written in it. The component stays, words and all, and a note says so.

class DiesLater extends AppCommand.Service<DiesLater>()("test/DiesLater", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(() => Effect.die("a fault"))
}

/** Dies before it has made anything to run. */
class DiesAtOnce extends AppCommand.Service<DiesAtOnce>()("test/DiesAtOnce", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(() => {
		throw new Error("a fault")
	})
}

class DiesStreaming extends AppCommand.Service<DiesStreaming>()("test/DiesStreaming", {
	args: {},
	success: Schema.Void,
	stream: true,
}) {
	static readonly layer = this.toLayer(() => Stream.die("a fault"))
}

/** Can be refused, in the words its component shows. */
class DiesRefusable extends AppCommand.Service<DiesRefusable>()("test/DiesRefusable", {
	args: {},
	success: Schema.Void,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(() => Effect.die("a fault"))
}

class DiesFailing extends AppCommand.Service<DiesFailing>()("test/DiesFailing", {
	args: {},
	success: Schema.Void,
	error: Failure,
}) {
	static readonly layer = this.toLayer(() => Effect.die("a fault"))
}

const DiesPlain = AppCommand.make("test/DiesPlain", { args: {} }, () => Effect.die("a fault"))

const Works = AppCommand.make("test/Works", { args: { to: Schema.String } }, ({ to }) =>
	Effect.succeed(to),
)

const WriterMessage = UiSchema.TaggedEnum({
	Wrote: { words: Schema.String },
	ClickedLater: {},
	ClickedAtOnce: {},
	ClickedStreaming: {},
	ClickedPlain: {},
	ClickedWorks: {},
	ClickedRefusable: {},
	ClickedFailing: {},
	Refused: { why: Schema.String },
	Ended: {},
	Worked: { to: Schema.String },
})

const Writer = Html.component({
	name: "Writer",
	model: Schema.Struct({
		words: Schema.String,
		saved: Schema.String,
		saving: Schema.Boolean,
		why: Schema.String,
	}),
	message: WriterMessage,
}).make({
	init: () => ({ words: "", saved: "", saving: false, why: "" }),
	update: ($, message) =>
		WriterMessage.match(message, {
			Wrote: ({ words }) => $.evolve({ words }),
			ClickedLater: () =>
				$.evolve({}).run(DiesLater.make({}).pipe(Command.as(WriterMessage.Ended()))),
			ClickedAtOnce: () =>
				$.evolve({}).run(DiesAtOnce.make({}).pipe(Command.as(WriterMessage.Ended()))),
			ClickedStreaming: () =>
				$.evolve({}).run(DiesStreaming.make({}).pipe(Command.as(WriterMessage.Ended()))),
			ClickedPlain: () =>
				$.evolve({}).run(DiesPlain.make({}).pipe(Command.as(WriterMessage.Ended()))),
			ClickedWorks: () =>
				$.evolve({}).run(
					Works.make({ to: $.model.words }).pipe(Command.map((to) => WriterMessage.Worked({ to }))),
				),
			ClickedRefusable: () =>
				$.evolve({ saving: true }).run(
					DiesRefusable.make({}).pipe(
						Command.match({
							onSuccess: () => WriterMessage.Ended(),
							onFailure: (why) => WriterMessage.Refused({ why }),
						}),
					),
				),
			ClickedFailing: () =>
				$.evolve({ saving: true }).run(
					DiesFailing.make({}).pipe(
						Command.match({
							onSuccess: () => WriterMessage.Ended(),
							onFailure: (failure) => WriterMessage.Refused({ why: failureText(failure) }),
						}),
					),
				),
			Refused: ({ why }) => $.evolve({ saving: false, why }),
			Ended: () => $.evolve({}),
			Worked: ({ to }) => $.evolve({ saved: to }),
		}),
	view: (h, model) =>
		h.div.children(
			h.input
				.attrs({ "aria-label": "Words", value: model.words })
				.on("input", (event) => WriterMessage.Wrote({ words: event.value })),
			h.button.on("click", WriterMessage.ClickedLater()).children("Later"),
			h.button.on("click", WriterMessage.ClickedAtOnce()).children("At once"),
			h.button.on("click", WriterMessage.ClickedStreaming()).children("Streaming"),
			h.button.on("click", WriterMessage.ClickedPlain()).children("Plain"),
			h.button.on("click", WriterMessage.ClickedRefusable()).children("Refusable"),
			h.button.on("click", WriterMessage.ClickedFailing()).children("Failing"),
			h.button
				.attrs({ disabled: model.saving ? "" : undefined })
				.on("click", WriterMessage.ClickedWorks())
				.children("Works"),
			h.p.children(model.why),
			h.p.children(`Saved: ${model.saved}`),
		),
})

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				Toaster(h, {
					children: h.div.children(FaultNote(h, { key: "fault" }), Writer(h, { key: "writer" })),
				}),
		}),
})

const layers = Layer.mergeAll(
	DiesLater.layer,
	DiesAtOnce.layer,
	DiesStreaming.layer,
	DiesRefusable.layer,
	DiesFailing.layer,
	TestHtmlHost.layer(),
).pipe(Layer.provideMerge(TestHost.layer()))

describe("a command that dies", () => {
	it.each(["Later", "At once", "Streaming", "Plain"])(
		"leaves the page and its words, says so, and the next one runs (%s)",
		async (name) => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				const words = HtmlLocator.role("textbox", { name: "Words" })
				yield* page.type(words, "not yet saved")
				yield* page.click(HtmlLocator.role("button", { name }))
				yield* page.expect(Locator.text(FAULT_WORDS.title)).toExist()
				yield* page.expect(words).toHaveValue("not yet saved")
				yield* page.click(HtmlLocator.role("button", { name: "Works" }))
				yield* page.expect(Locator.text("Saved: not yet saved")).toExist()
			}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		},
	)

	it.each(["Refusable", "Failing"])(
		"that can be refused is, so the form hears it and is ready again (%s)",
		async (name) => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				const words = HtmlLocator.role("textbox", { name: "Words" })
				yield* page.type(words, "not yet saved")
				yield* page.click(HtmlLocator.role("button", { name }))
				yield* page.expect(Locator.text(BROKEN)).toExist()
				yield* page.expect(Locator.text(FAULT_WORDS.description)).toBeAbsent()
				yield* page.expect(words).toHaveValue("not yet saved")
				yield* page.click(HtmlLocator.role("button", { name: "Works" }))
				yield* page.expect(Locator.text("Saved: not yet saved")).toExist()
			}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		},
	)

	it("is how every command of the app is made", () => {
		const sources = import.meta.glob<string>("../src/**/*.ts", {
			query: "?raw",
			import: "default",
			eager: true,
		})
		const bare = Object.keys(sources).filter(
			(file) =>
				!file.startsWith("../src/ui/") &&
				file !== "../src/AppCommand.ts" &&
				/\bCommand\.(Service<|make\()/.test((sources[file] ?? "").replaceAll("AppCommand.", "")),
		)
		assert.isAbove(Object.keys(sources).length, 300)
		assert.deepStrictEqual(bare, [])
	})
})
