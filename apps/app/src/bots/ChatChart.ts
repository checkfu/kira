import { Option, Schema } from "effect"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { drawnOf } from "../dashboard/Charts.ts"
import { Chart } from "../ui/uicontext/components/charts/Chart.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// A chart a bot draws in its answer: a fenced `chart` block of the numbers it found, as JSON. What it
// is told of it is in botSystem (CheckfuTools.ts). One that can't be read stays the code it is.

const Row = Schema.Struct({
	label: Schema.String.check(Schema.isMaxLength(200)),
	series: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	value: Schema.NullOr(Schema.Finite),
})
/** The most lines or sets of bars one chart tells apart. */
const SERIES_MOST = 8

const ChatChart = Schema.Struct({
	title: Schema.String.check(Schema.isMaxLength(200), Schema.isPattern(/\S/u)),
	shape: Schema.Literals(["bar", "line"]),
	rows: Schema.Array(Row).check(
		Schema.isMinLength(1),
		Schema.isMaxLength(200),
		Schema.makeFilter(
			(rows) =>
				new Set(rows.map(({ series }) => series)).size <= SERIES_MOST ||
				`At most ${SERIES_MOST} series`,
		),
	),
})
type ChatChart = typeof ChatChart.Type

const read = Schema.decodeUnknownOption(Schema.fromJsonString(ChatChart))

/** The chart a fenced block holds; none for any other block, and for one that can't be read. */
export const chartIn = (language: Option.Option<string>, text: string): ChatChart | undefined =>
	Option.getOrNull(language) === "chart" ? Option.getOrUndefined(read(text)) : undefined

const styles = stylex.create({
	card: {
		padding: space.lg,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		minWidth: 0,
	},
	title: { margin: 0, fontSize: font.sm, fontWeight: 600, marginBlockEnd: space.sm },
})

/** The chart, under its title. */
export const chartView = <M>(h: Html.H<M>, key: string, { title, shape, rows }: ChatChart) => {
	const chart = drawnOf(
		rows.map(({ label, series, value }) => ({
			label,
			series: series ?? null,
			value,
			unpriced: 0,
		})),
		(label) => label ?? "",
		(series) => series ?? title,
	)
	return h.div.attrs(sx(styles.card)).children(
		h.p.attrs({ dir: "auto", ...sx(styles.title) }).children(title),
		Chart(h, {
			key,
			props: {
				type: shape,
				label: title,
				series: chart.series,
				x: { kind: "category" },
				horizontal: shape === "bar" && chart.series.length === 1,
				height: 220,
			},
		}),
	)
}
