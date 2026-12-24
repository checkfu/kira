import { Question } from "@kira/board/Questions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { figuresOf, NAMES_READ } from "./dashboard/Figure.ts"
import { readFailed, refusalWords } from "./Kira.ts"
import { offsetHere, QuestionAnswerOf } from "./kira/Dashboards.ts"
import { OutsideMark } from "./Outside.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, density, font } from "./ui/uicontext/components/tokens.stylex.ts"

// A live chart in a doc, drawn over its code block: the question the block's text asks, answered now
// for whoever is reading, as a dashboard's chart is.

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		padding: 16,
		minWidth: 0,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
		pointerEvents: "auto",
	},
	head: { display: "flex", alignItems: "center", gap: 8, minHeight: density.control },
	title: {
		flexGrow: 1,
		minWidth: 0,
		margin: 0,
		fontSize: font.base,
		fontWeight: 500,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	waiting: { margin: 0, minHeight: 160, fontSize: font.base, color: color.muted },
})

const UNCONFIRMED =
	"The bot that last changed this doc had read words from outside the team. The numbers are the workspace's own; which ones it chose to show, and what it called them, may not be."

const DocChartMessage = UiSchema.TaggedEnum({ ClickedEdit: {} })
const DocChartEvents = UiSchema.TaggedEnum({
	/** the block is to be shown as the text it is, to be changed */
	RequestedText: {},
})

export const DocChart = Html.component({
	name: "DocChart",
	props: Schema.Struct({
		/** the block it is drawn over */
		block: Schema.String,
		title: Schema.String,
		question: Question,
		readOnly: Schema.Boolean,
		/** the doc's text was last written by a bot that had read words from outside */
		unconfirmed: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: DocChartMessage,
	events: DocChartEvents,
	queries: {
		answers: {
			query: QuestionAnswerOf,
			args: ({ props }) => ({ question: props.question, offset: offsetHere() }),
		},
		...NAMES_READ,
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		DocChartMessage.match(message, { ClickedEdit: () => $.emit(DocChartEvents.RequestedText()) }),
	view: (h) => {
		const { block, title, question, readOnly, unconfirmed } = h.props
		const answers = Option.getOrUndefined(AsyncResult.value(h.queries.answers))
		return h.section
			.attrs({ "data-database-for": block, "aria-label": title, ...sx(styles.root) })
			.children(
				h.div.attrs(sx(styles.head)).children(
					h.p.attrs({ dir: "auto", title, ...sx(styles.title) }).children(title),
					unconfirmed && OutsideMark(h, UNCONFIRMED, "unconfirmed"),
					!readOnly &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-label": `Edit ${title} as text` })
							.on("click", DocChartMessage.ClickedEdit())
							.children("Edit as text"),
				),
				answers !== undefined
					? figuresOf(h.queries)(h, "chart", title, question, answers)
					: readFailed(h.queries.answers)
						? InlineNotice(h, {
								tone: "danger",
								text:
									refusalWords(h.queries.answers) ||
									"This chart couldn't be loaded. Check your connection and reload.",
							})
						: h.p.attrs(sx(styles.waiting)).children("Counting…"),
			)
	},
})
