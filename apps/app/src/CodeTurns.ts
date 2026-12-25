import * as stylex from "@stylexjs/stylex"
import { SessionWork } from "@kira/board/MachineWords"
import { TurnNumber, Turns } from "@kira/board/SessionTurns"
import type { Turn } from "@kira/board/SessionTurns"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { readFrom, Unread, unreadWords } from "./CodeRun.ts"
import { readFailed } from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { shortMoment } from "./Dates.ts"
import { stillOpen } from "./StillOpen.ts"

// The turns of a machine session's agent, for its owner: one of them is picked, so the page shows
// what it alone changed. All of it is read from the machine when asked for. Putting the files back to
// before one is in the conversation, under the turn (CodeFilesBack.ts).

const turnsPath = (id: string) => `/api/code/sessions/${id}/turns`

/**
 * The turns its machine keeps the files of, the last first. Read again when the session moved on,
 * and when its agent starts to work or comes to rest: a turn began or ended then.
 */
export class SessionTurns extends Query.Service<SessionTurns>()("kira/SessionTurns", {
	args: { id: Schema.String, changed: Schema.Int, working: Schema.Boolean },
	success: Turns,
	/** the server's words for why not */
	error: Unread,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					readFrom(http, HttpClientRequest.get(turnsPath(id)), Turns),
		),
	)
}

const TurnWorked = Schema.Struct({ turn: TurnNumber, work: SessionWork })
export type TurnWorked = typeof TurnWorked.Type

/** The files one turn changed, with the turn: a page holds the last answer until the next comes. */
export class TurnWork extends Query.Service<TurnWork>()("kira/TurnWork", {
	args: { id: Schema.String, turn: TurnNumber, changed: Schema.Int, working: Schema.Boolean },
	success: TurnWorked,
	error: Unread,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, turn }) =>
					Effect.map(
						readFrom(http, HttpClientRequest.get(`${turnsPath(id)}/${turn}`), SessionWork),
						(work) => ({ turn, work }),
					),
		),
	)
}

export const TurnLayers = Layer.mergeAll(SessionTurns.layer, TurnWork.layer)

/** Every turn by the name its owner picks it by. */
export const turnNames = (
	turns: ReadonlyArray<Turn>,
	working: boolean,
): ReadonlyArray<{ readonly turn: Turn; readonly name: string; readonly when: string }> => {
	const last = turns.find(({ why }) => why === "turn")
	return turns.map((turn) => {
		const when = shortMoment(turn.at)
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
})

const CodeTurnsEvents = UiSchema.TaggedEnum({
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
	}),
	model: Schema.Struct({}),
	message: TurnsMessage,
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
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		TurnsMessage.match(message, {
			Picked: ({ value }) =>
				$.emit(CodeTurnsEvents.Picked({ turn: value === ALL ? null : Number(value) })),
		}),
	view: (h) => {
		const { picked, working } = h.props
		if (readFailed(h.queries.turns)) {
			return h.p
				.attrs(sx(styles.root, styles.said))
				.children(
					`Its turns can't be shown. ${Option.getOrElse(Option.map(AsyncResult.error(h.queries.turns), unreadWords), () => "")}`,
				)
		}
		const turns = turnNames(
			Option.match(stillOpen(h.queries.turns), {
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
		)
	},
})
