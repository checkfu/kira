import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import * as stylex from "@stylexjs/stylex"
import { UsageBy, UsagePeriod } from "@kira/board/Usage"
import type { UsageLine } from "@kira/board/Usage"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { modelLabel } from "./Code.ts"
import { LIST_ROW } from "./Density.ts"
import { keptDrawn } from "./Drawn.ts"
import {
	AutomationsOf,
	BotNames,
	NOT_LOADED,
	chartTimeHere,
	People,
	peopleOf,
	Projects,
	projectsOf,
	readFailed,
	UsageOf,
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { AppRoute, automationHref, botSettingsHref, projectHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Chart } from "./ui/uicontext/components/charts/Chart.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	cachedWords,
	kindWords,
	leftOut,
	lineLimitWords,
	PERIODS,
	SPLITS,
	tokenWords,
	usedWords,
} from "./UsageWords.ts"
import { stillOpen } from "./StillOpen.ts"

// What the workspace's models cost, all of it in one place: a period's whole, each day of it, and the
// same split one way. The period and the split are in the address, so a link opens on them.

const styles = stylex.create({
	page: { flex: 1, minHeight: 0, overflowY: "auto" },
	pills: { display: "flex", flexDirection: "column", gap: space.sm, padding: space.sm },
	whole: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		paddingInline: 20,
		paddingBlock: space.md,
	},
	// a phone's rows reach the edge of what holds them
	lines: { paddingInline: { default: 0, "@media (max-width: 639px)": 12 } },
	amount: { margin: 0, fontSize: font.xxl, fontWeight: 500, fontVariantNumeric: "tabular-nums" },
	said: { margin: 0, fontSize: font.base, color: color.muted },
})

const FIELDS: ReadonlyArray<Property> = [
	{ key: "cost", label: "Cost", kind: "text", readOnly: "Read from what ran" },
	{ key: "tokens", label: "Tokens", kind: "text", readOnly: "Read from what ran" },
	{ key: "cached", label: "Read again", kind: "text", readOnly: "Read from what ran" },
	{ key: "limit", label: "Limit", kind: "text", readOnly: "Set on its own page" },
]

const UsageMessage = UiSchema.TaggedEnum({
	Chose: { period: UsagePeriod, by: UsageBy },
})

const isPeriod = Schema.is(UsagePeriod)
const isBy = Schema.is(UsageBy)

export const UsagePage = Html.component({
	name: "UsagePage",
	reads: { locale: localeSource },
	props: Schema.Struct({ period: UsagePeriod, by: UsageBy }),
	model: Schema.Struct({}),
	message: UsageMessage,
	queries: {
		preferences: ownKeysQuery,
		usage: {
			query: UsageOf,
			args: ({ props: { period, by } }) => ({ period, by, ...chartTimeHere() }),
		},
		people: { query: People, args: () => ({}) },
		bots: { query: BotNames, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		automations: { query: AutomationsOf, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		UsageMessage.match(message, {
			Chose: (search) =>
				$.run(Router.replace(AppRoute, AppRoute.Usage({ search })).pipe(Command.asNoop)),
		}),
	head: () => [Head.title("Usage")],
	view: keptDrawn((h) => {
		const { period, by } = h.props
		const failed = readFailed(h.queries.usage)
		const read = Option.getOrUndefined(stillOpen(h.queries.usage))
		const people = peopleOf(h.queries.people)
		const projects = projectsOf(h.queries.projects)
		const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
		const automations = Option.getOrElse(stillOpen(h.queries.automations), () => [])
		const nameOf = (id: string): string => {
			switch (by) {
				case "kind": {
					return kindWords(id)
				}
				case "model": {
					return modelLabel(id)
				}
				case "person": {
					return people.find((each) => each.email === id)?.name ?? id
				}
				case "project": {
					return projects.find((each) => each.id === id)?.title ?? "An archived project"
				}
				case "bot": {
					return bots.find((each) => each.id === id)?.name ?? "A bot that is gone"
				}
				case "automation": {
					return automations.find((each) => each.id === id)?.title ?? "An archived automation"
				}
			}
		}
		const hrefOf = ({ id, opens }: UsageLine): string | undefined =>
			id === null || !opens
				? undefined
				: by === "bot"
					? botSettingsHref(id, "costs")
					: by === "project"
						? projectHref(id)
						: automationHref(id)
		const itemOf = (line: UsageLine): Item => {
			const href = hrefOf(line)
			return {
				id: line.id ?? "none",
				title:
					line.id === null
						? (SPLITS.find(({ value }) => value === by)?.none ?? "None")
						: nameOf(line.id),
				...(href === undefined ? {} : { href }),
				values: {
					cost: usedWords(line),
					tokens: tokenWords(line),
					cached: cachedWords(line),
					limit: lineLimitWords(by, line),
				},
			}
		}
		const lines = read?.lines ?? []
		return Page(
			h,
			{ trail: [{ label: "Usage" }] },
			h.div.attrs(sx(styles.page)).children(
				h.div.attrs(sx(styles.pills)).children(
					PillRow(h, {
						key: "period",
						label: "Period",
						value: period,
						options: PERIODS,
						onChange: (value) =>
							UsageMessage.Chose({ by, period: isPeriod(value) ? value : period }),
					}),
					PillRow(h, {
						key: "by",
						label: "Split by",
						value: by,
						options: SPLITS,
						onChange: (value) => UsageMessage.Chose({ period, by: isBy(value) ? value : by }),
					}),
				),
				read !== undefined &&
					lines.length > 0 &&
					h.section
						.key("whole")
						.attrs({ "aria-label": "In all", ...sx(styles.whole) })
						.children(
							h.p.attrs(sx(styles.amount)).children(usedWords(read.whole).replace(/^at/u, "At")),
							h.p
								.attrs(sx(styles.said))
								.children(
									[tokenWords(read.whole), cachedWords(read.whole)]
										.filter((words) => words !== "")
										.join(", "),
								),
							Chart(h, {
								key: "days",
								props: {
									type: "bar",
									label: "Cost each day",
									series: [
										{
											id: "cost",
											label: "Cost",
											points: read.days.map(({ day, amount }) => ({ x: day, y: amount })),
										},
									],
									x: { kind: "time", unit: "day" },
									format: { style: "currency", currency: "USD" },
									height: 180,
									empty: "No day has a price.",
								},
							}),
							leftOut(read.whole).map((words) =>
								h.p.key(words).attrs(sx(styles.said)).children(words),
							),
						),
				h.div.attrs(sx(styles.lines)).children(
					RecordList(h, {
						key: "lines",
						props: {
							ownKeys: ownKeysOf(h),
							pageKeys: true,
							rowHeight: LIST_ROW,
							label: "Usage",
							heads: SPLITS.find(({ value }) => value === by)?.label ?? "Name",
							records: lines.map(itemOf),
							loading: AsyncResult.isInitial(h.queries.usage),
							fields: FIELDS,
							columns: [
								{ key: "cost" },
								{ key: "tokens" },
								{ key: "cached", quiet: lines.every(({ cached }) => cached === 0) },
								{ key: "limit", quiet: lines.every(({ limit }) => limit === null) },
							],
							barFields: false,
							noPeekButton: true,
							selectable: false,
							noun: { one: "line", other: "lines" },
							empty: failed
								? { title: "Couldn't load the usage", hint: NOT_LOADED, art: "statuses" }
								: {
										title: "Nothing used in this period",
										hint: "What coding sessions, bots and automations cost is added up here as they run.",
										art: "statuses",
									},
						},
						slots: {
							empty: failed
								? NotLoaded(h, { key: "not-loaded", props: { what: "the usage" } })
								: null,
						},
					}),
				),
			),
		)
	}),
})
