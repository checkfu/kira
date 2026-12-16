import * as stylex from "@stylexjs/stylex"
import { SessionWork } from "@kira/board/MachineWords"
import { FilesName, TurnBack, TurnNumber, Turns } from "@kira/board/SessionTurns"
import type { Turn } from "@kira/board/SessionTurns"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { call } from "./CodeRun.ts"
import { WorkFiles } from "./CodeWork.ts"
import { readFailed } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"

// The turns of a machine session's agent, for its owner: one of them is picked, so the page shows
// what it alone changed, and the files can be put back to before it. All of it is read from the
// machine when asked for.

const turnsPath = (id: string) => `/api/code/sessions/${id}/turns`

/**
 * The turns its machine keeps the files of, the last first. Read again when the session moved on,
 * and when its agent starts to work or comes to rest: a turn began or ended then.
 */
export class SessionTurns extends Query.Service<SessionTurns>()("kira/SessionTurns", {
	args: { id: Schema.String, changed: Schema.Int, working: Schema.Boolean },
	success: Turns,
	/** the server's words for why not */
	error: Schema.String,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(turnsPath(id)), Turns),
		),
	)
}

const TurnWorked = Schema.Struct({ turn: TurnNumber, work: SessionWork })
export type TurnWorked = typeof TurnWorked.Type

/** The files one turn changed, with the turn: a page holds the last answer until the next comes. */
export class TurnWork extends Query.Service<TurnWork>()("kira/TurnWork", {
	args: { id: Schema.String, turn: TurnNumber, changed: Schema.Int, working: Schema.Boolean },
	success: TurnWorked,
	error: Schema.String,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, turn }) =>
					Effect.map(
						call(http, HttpClientRequest.get(`${turnsPath(id)}/${turn}`), SessionWork),
						(work) => ({ turn, work }),
					),
		),
	)
}

/** What putting the files back to before a turn would change, read as its owner asks. */
export class TurnBackLook extends Query.Service<TurnBackLook>()("kira/TurnBackLook", {
	args: { id: Schema.String, turn: TurnNumber },
	success: TurnBack,
	error: Schema.String,
	// a yes is to what is there now
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, turn }) =>
					call(http, HttpClientRequest.get(`${turnsPath(id)}/${turn}/back`), TurnBack),
		),
	)
}

const Told = Schema.Struct({ told: Schema.Boolean })

/** Puts the files back, if they are still the ones its owner was shown. */
export class PutTurnBack extends AppCommand.Service<PutTurnBack>()("kira/PutTurnBack", {
	args: { id: Schema.String, turn: TurnNumber, now: FilesName },
	success: Told,
	error: Schema.String,
	invalidates: () => [SessionTurns, TurnWork],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, turn, now }) =>
					HttpClientRequest.post(`${turnsPath(id)}/${turn}/back`).pipe(
						HttpClientRequest.bodyJson({ now }),
						Effect.mapError(() => "This couldn't be sent."),
						Effect.flatMap((request) => call(http, request, Told)),
					),
		),
	)
}

export const TurnLayers = Layer.mergeAll(
	SessionTurns.layer,
	TurnWork.layer,
	TurnBackLook.layer,
	PutTurnBack.layer,
)

const momentWords = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})

/** Every turn by the name its owner picks it by. */
export const turnNames = (
	turns: ReadonlyArray<Turn>,
	working: boolean,
): ReadonlyArray<{ readonly turn: Turn; readonly name: string; readonly when: string }> => {
	const last = turns.find(({ why }) => why === "turn")
	return turns.map((turn) => {
		const when = momentWords(turn.at)
		return {
			turn,
			when,
			name:
				turn.why === "put_back"
					? `Since files were put back, ${when}`
					: turn === last
						? `${working ? "This" : "Last"} turn, ${when}`
						: `Turn at ${when}`,
		}
	})
}

const ALL = "all"

const TurnsMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	AskedBack: {},
	CanceledBack: {},
	ConfirmedBack: { now: FilesName },
	WentBack: { told: Schema.Boolean },
	Failed: { reason: Schema.String },
})

export const CodeTurnsEvents = UiSchema.TaggedEnum({
	/** null for all the session changed */
	Picked: { turn: Schema.NullOr(TurnNumber) },
})

const styles = stylex.create({
	root: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.md,
		paddingBlockEnd: space.md,
		paddingInline: space.xl,
	},
	said: { margin: 0, fontSize: font.sm, color: color.muted },
	files: { maxBlockSize: "40vh", overflowY: "auto" },
})

export const CodeTurns = Html.component({
	name: "CodeTurns",
	props: Schema.Struct({
		session: Schema.String,
		/** when the session last moved on */
		changed: Schema.Int,
		picked: Schema.NullOr(TurnNumber),
		/** its agent works, or waits on an answer in the middle of it */
		working: Schema.Boolean,
		/** it ended: there is no agent to tell */
		over: Schema.Boolean,
	}),
	model: Schema.Struct({ asking: Schema.Boolean, asked: Asked }),
	message: TurnsMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	events: CodeTurnsEvents,
	queries: {
		turns: {
			query: SessionTurns,
			args: ({ props }) => ({
				id: props.session,
				changed: props.changed,
				working: props.working,
			}),
		},
		back: {
			query: TurnBackLook,
			args: ({ props, model }) =>
				model.asking && props.picked !== null
					? { id: props.session, turn: props.picked }
					: undefined,
		},
	},
}).make({
	init: () => ({ asking: false, asked: IDLE }),
	update: ($, message) =>
		TurnsMessage.match(message, {
			Picked: ({ value }) =>
				$.evolve({ asked: IDLE }).emit(
					CodeTurnsEvents.Picked({ turn: value === ALL ? null : Number(value) }),
				),
			AskedBack: () => $.evolve({ asking: true, asked: IDLE }),
			CanceledBack: () => (isBusy($.model.asked) ? $.model : $.evolve({ asking: false })),
			ConfirmedBack: ({ now }) =>
				$.props.picked === null || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							PutTurnBack.make({ id: $.props.session, turn: $.props.picked, now }).pipe(
								Command.match({
									onSuccess: ({ told }) => TurnsMessage.WentBack({ told }),
									onFailure: (reason) => TurnsMessage.Failed({ reason }),
								}),
							),
						),
			WentBack: ({ told }) =>
				$.evolve({ asking: false, asked: IDLE })
					.send(
						ToastProvider,
						showToast({
							id: `put-back:${$.props.session}`,
							title: told ? "The files are back. Its agent is told." : "The files are back.",
							variant: "success",
						}),
					)
					.emit(CodeTurnsEvents.Picked({ turn: null })),
			// asked again, it looks again at what would change
			Failed: ({ reason }) => $.evolve({ asking: false, asked: ended(reason) }),
		}),
	view: (h, model) => {
		const { picked, working, over } = h.props
		if (readFailed(h.queries.turns)) {
			return h.p
				.attrs(sx(styles.root, styles.said))
				.children(
					`Its turns can't be shown. ${Option.getOrElse(AsyncResult.error(h.queries.turns), () => "")}`,
				)
		}
		const turns = turnNames(
			Option.match(AsyncResult.value(h.queries.turns), {
				onNone: () => [],
				onSome: (answer) => answer.turns,
			}),
			working,
		)
		if (turns.length === 0 && picked === null) {
			return h.div
		}
		const shown = turns.find(({ turn }) => turn.number === picked)
		const name = picked === null ? "All changes" : (shown?.name ?? "A turn no longer kept")
		const failure = failureOf(model.asked)
		const look = Option.getOrUndefined(AsyncResult.value(h.queries.back))
		const unread = readFailed(h.queries.back)
		const changes = look === undefined ? 0 : look.work.files.length + look.work.more
		return h.div.attrs(sx(styles.root)).children(
			Menu(h, {
				key: "turns",
				props: {
					label: name,
					title: "Show the changes of",
					size: "sm",
					closeOnPick: true,
					entries: [
						{
							_tag: "Radio",
							group: "turn",
							value: picked === null ? ALL : String(picked),
							options: [
								{ value: ALL, label: "All changes" },
								...turns.map((each) => ({ value: String(each.turn.number), label: each.name })),
							],
						},
					],
				},
				onEmit: only({
					RequestedPickRadio: ({ value }) => TurnsMessage.Picked({ value }),
				}),
			}),
			shown !== undefined &&
				Button(h, { size: "sm" })
					.disabled(working || isBusy(model.asked))
					.attr("title", working ? "Its agent is at work. Stop it first." : undefined)
					.on("click", TurnsMessage.AskedBack())
					.children(
						shown.turn.why === "turn"
							? "Put files back to before this turn"
							: "Put files back to before that",
					),
			failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
			ConfirmDialog(h, {
				key: "put-back",
				open: model.asking && shown !== undefined,
				title: `Put files back to ${shown?.when ?? "then"}?`,
				description: unread
					? Option.getOrElse(
							AsyncResult.error(h.queries.back),
							() => "What would change could not be read.",
						)
					: look === undefined
						? "Reading what would change on your machine…"
						: changes === 0
							? "The files are as they were then already: nothing would change."
							: `${changes} ${changes === 1 ? "file changes" : "files change"} on your machine. Commits stay, and so does what was pushed. How the files are now is kept first, so you can put them back again.${over ? "" : " Its agent is told."}`,
				confirmLabel: "Put files back",
				confirmDisabled: look === undefined || unread || changes === 0 || isBusy(model.asked),
				onCancel: TurnsMessage.CanceledBack(),
				onConfirm:
					look === undefined
						? TurnsMessage.CanceledBack()
						: TurnsMessage.ConfirmedBack({ now: look.now }),
				body:
					look === undefined || changes === 0
						? []
						: [
								DialogBody(
									h,
									h.div
										.attrs(sx(styles.files))
										.children(WorkFiles(h, look.work, undefined, "Files that change back")),
								),
							],
			}),
		)
	},
})
