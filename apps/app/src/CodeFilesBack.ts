import { FilesBackDone, FilesBackOffer } from "@kira/board/FilesBack"
import type { FilesBackLine as Line } from "@kira/board/FilesBack"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Command, Query, UiSchema } from "effect/ui"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { call, HostWork } from "./CodeRun.ts"
import { WorkFiles } from "./CodeWork.ts"
import { CodeGet } from "./kira/Code.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Putting a hosted session's files back to how they were before one of its turns (CODE-25): what it
// changes, before it is done; the line in the conversation that says it was; and taking it back.

/** What putting the files back to before a turn would change, read as its dialog opens. */
export class FilesBackLook extends Query.Service<FilesBackLook>()("kira/FilesBackLook", {
	args: { id: Schema.String, turn: Schema.Int },
	success: FilesBackOffer,
	/** the server's words for why not */
	error: Schema.String,
	staleTime: "0 millis",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, turn }) =>
					call(
						http,
						HttpClientRequest.get(`/api/code/sessions/${id}/files-back?turn=${turn}`),
						FilesBackOffer,
					),
		),
	)
}

/** Puts the files back to before the turn that ended at `turn`, and says whether the agent was told. */
export class PutFilesBack extends AppCommand.Service<PutFilesBack>()("kira/PutFilesBack", {
	args: { id: Schema.String, turn: Schema.Int, asked: Schema.String },
	success: FilesBackDone,
	error: Schema.String,
	invalidates: () => [CodeGet, HostWork],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id, turn, asked }) =>
				Effect.flatMap(random.uuidV4(), (key) =>
					call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/files-back`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ turn, asked: asked.slice(0, 1000), key }),
						),
						FilesBackDone,
					),
				)
		}),
	)
}

/** Takes the last time back: the files are as they were before it. */
export class UndoFilesBack extends AppCommand.Service<UndoFilesBack>()("kira/UndoFilesBack", {
	args: { id: Schema.String },
	success: FilesBackDone,
	error: Schema.String,
	invalidates: () => [CodeGet, HostWork],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id }) =>
				Effect.flatMap(random.uuidV4(), (key) =>
					call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/files-back/undo`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ key }),
						),
						FilesBackDone,
					),
				)
		}),
	)
}

export const FilesBackLive = Layer.mergeAll(
	FilesBackLook.layer,
	PutFilesBack.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
	UndoFilesBack.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
)

const NOT_TOLD =
	"The files were put back, but the agent could not be told. Say so in your next message."

/** Where it is: still to be decided (with why the last try did not go), on its way, or done untold. */
const Step = UiSchema.TaggedEnum({
	Asking: { refused: Schema.NullOr(Schema.String) },
	Doing: {},
	Untold: {},
})

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	line: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.md,
		rowGap: space.xs,
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
})

const DialogMessage = UiSchema.TaggedEnum({
	Confirmed: {},
	Canceled: {},
	Done: { told: Schema.Boolean },
	NotDone: { reason: Schema.String },
})
export const FilesBackEvents = UiSchema.TaggedEnum({ Closed: {} })

/** Asks before the files are put back: each file it changes, and what it does not undo. */
export const FilesBackDialog = Html.component({
	name: "CodeFilesBack",
	props: Schema.Struct({ session: Schema.String, turn: Schema.Int, asked: Schema.String }),
	model: Schema.Struct({ step: Step }),
	message: DialogMessage,
	events: FilesBackEvents,
	queries: {
		look: {
			query: FilesBackLook,
			args: ({ props }) => ({ id: props.session, turn: props.turn }),
		},
	},
}).make({
	init: () => ({ step: Step.Asking({ refused: null }) }),
	update: ($, message) =>
		DialogMessage.match(message, {
			Confirmed: () =>
				$.model.step._tag === "Asking"
					? $.evolve({ step: Step.Doing() }).run(
							PutFilesBack.make({
								id: $.props.session,
								turn: $.props.turn,
								asked: $.props.asked,
							}).pipe(
								Command.match({
									onSuccess: ({ told }) => DialogMessage.Done({ told }),
									onFailure: (reason) => DialogMessage.NotDone({ reason }),
								}),
							),
						)
					: $.model,
			Canceled: () => $.emit(FilesBackEvents.Closed()),
			Done: ({ told }) =>
				told ? $.emit(FilesBackEvents.Closed()) : $.evolve({ step: Step.Untold() }),
			NotDone: ({ reason }) => $.evolve({ step: Step.Asking({ refused: reason }) }),
		}),
	view: (h, model) => {
		const { step } = model
		const look = h.queries.look
		const offer = AsyncResult.isSuccess(look) ? look.value : undefined
		const work = offer?._tag === "Offered" ? offer.work : undefined
		const why =
			offer?._tag === "Cannot"
				? offer.why
				: AsyncResult.isFailure(look)
					? "What it would change could not be read. Close this and try again."
					: undefined
		return Dialog(h, {
			key: "files-back",
			open: true,
			size: "sm",
			title: "Put files back to before this turn",
			onOpenChange: (open) => (open ? undefined : DialogMessage.Canceled()),
			children: DialogBody(
				h,
				h.div
					.attrs(sx(styles.body))
					.children(
						...(step._tag === "Untold"
							? [InlineNotice(h, { tone: "warning", text: NOT_TOLD })]
							: [
									work === undefined && why === undefined
										? h.p
												.attrs({ role: "status", ...sx(styles.note) })
												.children("Reading the files…")
										: false,
									why !== undefined && InlineNotice(h, { tone: "warning", text: why }),
									work !== undefined &&
										h.p
											.attrs(sx(styles.note))
											.children(
												"The files go back to how they were before this turn. The conversation stays, and the agent is told. Anything already pushed stays pushed.",
											),
									work !== undefined && WorkFiles(h, work, undefined, "Files this changes"),
									work !== undefined &&
										work.more > 0 &&
										h.p
											.attrs(sx(styles.note))
											.children(`And ${work.more} more ${work.more === 1 ? "file" : "files"}.`),
									step._tag === "Asking" &&
										step.refused !== null &&
										InlineNotice(h, { tone: "danger", text: step.refused }),
								]),
					),
			),
			footer:
				step._tag === "Untold" || why !== undefined
					? [Button(h, { size: "sm" }).on("click", DialogMessage.Canceled()).children("Close")]
					: [
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", DialogMessage.Canceled())
								.children("Cancel"),
							Button(h, { size: "sm" })
								.disabled(step._tag === "Doing" || work === undefined)
								.on("click", DialogMessage.Confirmed())
								.children(step._tag === "Doing" ? "Putting back…" : "Put files back"),
						],
		})
	},
})

const LineStep = UiSchema.TaggedEnum({
	Still: { says: Schema.NullOr(Schema.String) },
	Undoing: {},
})
const LineMessage = UiSchema.TaggedEnum({
	Undid: {},
	Done: { told: Schema.Boolean },
	NotDone: { reason: Schema.String },
})

/** The conversation's own line for it, with Undo for its person while nothing has come of the files. */
export const FilesBackSaid = Html.component({
	name: "CodeFilesBackSaid",
	props: Schema.Struct({ session: Schema.String, words: Schema.String, undo: Schema.Boolean }),
	model: Schema.Struct({ step: LineStep }),
	message: LineMessage,
}).make({
	init: () => ({ step: LineStep.Still({ says: null }) }),
	update: ($, message) =>
		LineMessage.match(message, {
			Undid: () =>
				$.model.step._tag === "Undoing"
					? $.model
					: $.evolve({ step: LineStep.Undoing() }).run(
							UndoFilesBack.make({ id: $.props.session }).pipe(
								Command.match({
									onSuccess: ({ told }) => LineMessage.Done({ told }),
									onFailure: (reason) => LineMessage.NotDone({ reason }),
								}),
							),
						),
			Done: ({ told }) => $.evolve({ step: LineStep.Still({ says: told ? null : NOT_TOLD }) }),
			NotDone: ({ reason }) => $.evolve({ step: LineStep.Still({ says: reason }) }),
		}),
	view: (h, { step }) =>
		h.div.attrs({ role: "status", ...sx(styles.line) }).children(
			h.span.children(h.props.words),
			h.props.undo &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.disabled(step._tag === "Undoing")
					.on("click", LineMessage.Undid())
					.children(step._tag === "Undoing" ? "Undoing…" : "Undo"),
			step._tag === "Still" && step.says !== null && h.span.children(step.says),
		),
})

/** What stands under each turn, by the turn's id: every time the files were put back after it. */
export const filesBackUnder = (
	turns: ReadonlyArray<{ readonly id: string; readonly endSeq: number | null }>,
	lines: ReadonlyArray<Line>,
): ReadonlyMap<string, ReadonlyArray<Line>> => {
	const under = new Map<string, ReadonlyArray<Line>>()
	for (const line of lines) {
		const turn = turns.findLast(({ endSeq }) => endSeq !== null && endSeq <= line.after)
		if (turn !== undefined) {
			under.set(turn.id, [...(under.get(turn.id) ?? []), line])
		}
	}
	return under
}
