import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { GoBackDialog } from "./GoBackDialog.ts"
import { undoChange, undoToast } from "./Kira.ts"
import { StreamLine } from "./StreamLines.ts"
import { Left } from "./thread/ChannelRead.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// A record's activity: what changed and what was said, in the order it happened, then the
// composer. A line of history can be undone, or the record taken back to it; the part runs
// both, so an issue's page and a project's do not each carry them.

const RecordActivityMessage = UiSchema.TaggedEnum({
	PressedLine: { line: Schema.String, action: Schema.String },
	UndoSettled: { reason: Schema.NullOr(Schema.String) },
	ClosedGoBack: {},
	AskedEarlier: {},
})

const RecordActivityEvents = UiSchema.TaggedEnum({ AskedEarlier: {} })

const styles = stylex.create({
	// its parts sit in the page's own column
	root: { display: "contents" },
})

export const RecordActivity = Html.component({
	name: "RecordActivity",
	props: Schema.Struct({
		type: Schema.Literals(["issue", "project"]),
		id: Schema.String,
		archived: Schema.Boolean,
		/** the record's history, as lines of the stream; see `activityLines` */
		lines: Schema.Array(StreamLine),
		/** what is left of the history before them */
		earlier: Left,
	}),
	/** the reader wants the lines before these */
	events: RecordActivityEvents,
	model: Schema.Struct({
		/** the change the record may be taken back to, while that is being asked about */
		goingBack: Schema.NullOr(Schema.Int),
	}),
	message: RecordActivityMessage,
}).make({
	init: () => ({ goingBack: null }),
	update: ($, message) =>
		RecordActivityMessage.match(message, {
			PressedLine: ({ line, action }) =>
				action === "undo"
					? $.run(
							undoChange(Number(line)).pipe(
								Command.map(({ reason }) => RecordActivityMessage.UndoSettled({ reason })),
							),
						)
					: $.evolve({ goingBack: Number(line) }),
			UndoSettled: ({ reason }) => $.send(ToastProvider, showToast(undoToast(reason))),
			ClosedGoBack: () => $.evolve({ goingBack: null }),
			AskedEarlier: () => $.emit(RecordActivityEvents.AskedEarlier()),
		}),
	view: (h, model) => {
		const { type, id, archived, lines, earlier } = h.props
		return h.div.attrs(sx(styles.root)).children(
			ThreadPanel(h, {
				key: `thread:${id}`,
				props: {
					homeType: type,
					home: id,
					archived,
					heading: "Activity",
					lines,
					earlierLines: earlier,
				},
				onEmit: only({
					PressedLine: ({ line, action }) => RecordActivityMessage.PressedLine({ line, action }),
					AskedEarlierLines: () => RecordActivityMessage.AskedEarlier(),
				}),
			}),
			model.goingBack !== null &&
				GoBackDialog(h, {
					key: `go-back:${id}:${model.goingBack}`,
					props: { type, id, seq: model.goingBack },
					onEmit: () => RecordActivityMessage.ClosedGoBack(),
				}),
		)
	},
})
