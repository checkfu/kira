import { lookingOf, lookingSource } from "./Looking.ts"
import { templateOf } from "./AutomationTemplate.ts"
import { AppCommand } from "./AppCommand.ts"
import { saveFile } from "./Download.ts"
import { keptDrawn } from "./Drawn.ts"
import { AutomationsOf } from "./kira/Automations.ts"
import type { AutomationVersion } from "@kira/board/Automations"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Mount, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, IDLE, isBusy } from "./Asked.ts"
import { columnsFor, docsNamed, namesFrom, nameIn } from "./AutomationNames.ts"
import { money, triggerWords } from "./AutomationPageWords.ts"
import { triggerIcon } from "./AutomationFlow.ts"
import { versionDiffers } from "./AutomationVersionDiff.ts"
import type { Differs, VersionDiffers } from "./AutomationVersionDiff.ts"
import { VersionFlow } from "./AutomationVersionFlow.ts"
import { archivedNow, onVersion, runsAsWords } from "./AutomationWords.ts"
import { BotFace } from "./bots/Face.ts"
import { ago } from "./Dates.ts"
import {
	actorsOf,
	AutomationOf,
	BotNames,
	Bots,
	Channels,
	failureText,
	GetMe,
	HostedBots,
	CyclesOf,
	LabelsOf,
	nameOf,
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
	refusedAs,
	SaveAutomationDraft,
	TablesOf,
	Docs,
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { PropertyFact } from "./PropertyPickers.ts"
import type { Fact } from "./PropertyPickers.ts"
import { quietList } from "./QuietRow.ts"
import { record, RecordLayout } from "./RecordPage.ts"
import { AppRoute, automationHref, automationsHref } from "./routes.ts"
import { capitalized } from "./ScheduleWords.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// One saved version of an automation, read: its flow as it was, what is different in it from
// another version, and saving it again as the next draft. Nothing here turns a version on.

const NARROW_PAGE = "@container page (max-width: 759px)"

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: space.sm, minWidth: 0 },
	preview: {
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		maxBlockSize: "24rem",
		overflowY: "auto",
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	heading: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
	},
	compare: { inlineSize: "auto" },
	changes: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	change: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		minWidth: 0,
		padding: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
	},
	name: { margin: 0, fontSize: font.base, fontWeight: weight.medium, overflowWrap: "anywhere" },
	label: { margin: 0, fontSize: font.sm, color: color.muted },
	// as it was beside as it is, one over the other once the page is narrow
	sides: {
		display: "grid",
		gridTemplateColumns: { default: "1fr 1fr", [NARROW_PAGE]: "minmax(0, 1fr)" },
		gap: space.sm,
		margin: 0,
	},
	side: {
		minWidth: 0,
		margin: 0,
		maxBlockSize: 320,
		overflow: "auto",
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderRadius: corner.control,
		fontSize: font.sm,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	was: { backgroundColor: `color-mix(in srgb, ${color.danger} 8%, ${color.panel})` },
	of: { display: "block", fontSize: font.xs, color: color.muted },
	now: { backgroundColor: `color-mix(in srgb, ${color.success} 8%, ${color.panel})` },
	facts: {
		display: "flex",
		flexDirection: { default: "column", [NARROW_PAGE]: "row" },
		flexWrap: { default: "nowrap", [NARROW_PAGE]: "wrap" },
		gap: { default: 0, [NARROW_PAGE]: 6 },
		minWidth: 0,
	},
})

const ShowCall = Mount.make("Automation.ShowCall", {}, (node: HTMLElement) =>
	Effect.sync(() => node.scrollIntoView({ block: "center" })).pipe(Effect.as(Component.noop)),
)

const DownloadTemplate = AppCommand.make(
	"Automation/DownloadTemplate",
	{ args: { text: Schema.String } },
	({ text }) => saveFile("automation.kira.json", "application/json", text),
)
const AutomationVersionPageMessage = UiSchema.TaggedEnum({
	/** which version to compare with; "" for none */
	PickedOther: { value: Schema.String },
	ClickedRestore: {},
	Downloaded: { text: Schema.String },
	Restored: {},
	Refused: { text: Schema.String },
})

const HOW = { added: "Added", removed: "Removed", changed: "Changed" } as const

/** A thing that differs, as the older version has it and as the newer one does. */
const differsView = <M>(
	h: Html.H<M>,
	{ label, was, now }: Differs,
	older: number,
	newer: number,
) => {
	const side = (number: number, words: string | null, look: stylex.StyleXStyles) =>
		h.div
			.attrs({
				role: "group",
				"aria-label": `${label}, version ${number}`,
				tabindex: "0",
				...sx(styles.side, look),
			})
			.children(
				// which version is which, said and not left to the colour
				h.span.attrs(sx(styles.of)).children(`Version ${number}`),
				h.span.children(words === null || words === "" ? "Nothing" : words),
			)
	return h.div
		.key(label)
		.attrs(sx(styles.section))
		.children(
			h.p.attrs(sx(styles.label)).children(label),
			h.div
				.attrs(sx(styles.sides))
				.children(side(older, was, styles.was), side(newer, now, styles.now)),
		)
}

/** Everything that differs, or that nothing does. */
const changesView = <M>(h: Html.H<M>, changes: VersionDiffers, older: number, newer: number) =>
	changes.about.length === 0 && changes.steps.length === 0
		? h.p.attrs(sx(styles.note)).children(`Versions ${older} and ${newer} do the same.`)
		: h.ul
				.attrs({
					"aria-label": `Changes from version ${older} to version ${newer}`,
					...sx(styles.changes),
				})
				.children(
					changes.about.map((each) =>
						h.li
							.key(`about:${each.label}`)
							.attrs(sx(styles.change))
							.children(differsView(h, each, older, newer)),
					),
					changes.steps.map((step) =>
						h.li
							.key(`step:${step.name}`)
							.attrs(sx(styles.change))
							.children(
								h.p.attrs(sx(styles.name)).children(`${HOW[step.how]}: ${step.called}`),
								step.fields.map((each) => differsView(h, each, older, newer)),
							),
					),
				)

export const AutomationVersionPage = Html.component({
	name: "AutomationVersionPage",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		/** the automation's id */
		id: Schema.String,
		/** which version, as the address says it */
		number: Schema.String,
		/** the version it is compared with, as the address says it */
		other: Schema.NullOr(Schema.String),
		step: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({ asked: Asked }),
	message: AutomationVersionPageMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		detail: { query: AutomationOf, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		automations: { query: AutomationsOf, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		cycles: { query: CyclesOf, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ({ archived: true }) },
		channels: { query: Channels, args: () => ({}) },
		tables: { query: TablesOf, args: () => ({ archived: true, inDocs: true }) },
		docs: {
			query: Docs,
			args: ({ props, queries }) =>
				docsNamed(
					Option.getOrElse(stillOpen(queries.detail), () => undefined)?.versions.find(
						(each) => String(each.number) === props.number,
					)?.definition.trigger,
				),
		},
	},
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) => {
		const { id, number } = $.props
		return AutomationVersionPageMessage.match(message, {
			PickedOther: ({ value }) =>
				$.run(
					Router.replace(
						AppRoute,
						AppRoute.AutomationVersion({
							params: { id, number },
							search: value === "" ? {} : { with: value },
						}),
					).pipe(Command.asNoop),
				),
			Downloaded: ({ text }) => $.run(DownloadTemplate.make({ text }).pipe(Command.asNoop)),
			ClickedRestore: () => {
				const detail = Option.getOrUndefined(stillOpen($.queries.detail))
				const version = detail?.versions.find((each) => String(each.number) === number)
				return detail === undefined || version === undefined || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SaveAutomationDraft.make({
								id,
								was: detail.automation.latest,
								definition: version.definition,
							}).pipe(
								Command.match({
									onSuccess: () => AutomationVersionPageMessage.Restored(),
									onFailure: (failure) =>
										AutomationVersionPageMessage.Refused({ text: failureText(failure) }),
								}),
							),
						)
			},
			// the draft it became is the newest version: the automation's page shows it
			Restored: () =>
				$.evolve({ asked: IDLE }).run(
					Router.push(AppRoute, AppRoute.Automation({ params: { id } })).pipe(Command.asNoop),
				),
			Refused: ({ text }) => $.evolve({ asked: { _tag: "Failed", text } }),
		})
	},
	head: (h) => [
		Head.title(
			Option.match(stillOpen(h.queries.detail), {
				onNone: () => `Version ${h.props.number}`,
				onSome: ({ automation }) => `Version ${h.props.number} · ${automation.title}`,
			}),
		),
	],
	view: keptDrawn((h, model) => {
		const { props } = h
		const detail = Option.getOrUndefined(stillOpen(h.queries.detail))
		const find = (number: string | null): AutomationVersion | undefined =>
			detail?.versions.find((each) => String(each.number) === number)
		const version = find(props.number)
		const trail = [
			{ label: "Automations", href: automationsHref() },
			...(detail === undefined
				? []
				: [{ label: detail.automation.title, href: automationHref(props.id) }]),
			{ label: `Version ${props.number}` },
		]
		if (detail === undefined || version === undefined) {
			return Page(
				h,
				{ trail },
				PageColumn(
					h,
					{ width: "reading", style: styles.section },
					detail === undefined && !AsyncResult.isFailure(h.queries.detail)
						? PageLoading(h, "this version", LoadingShape.Issue())
						: detail !== undefined || refusedAs(h.queries.detail, "NotFound")
							? EmptyState(h, {
									title: "No version like that",
									hint: "Its automation's page lists the newest hundred.",
									density: "comfortable",
									placement: "page",
								})
							: NotLoaded(h, { key: "not-loaded", props: { what: "this version", page: true } }),
				),
			)
		}
		const { automation } = detail
		const { definition } = version
		const template = templateOf(definition)
		const now = nowOf(h)
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const names = namesFrom({
			people: peopleOf(h.queries.people),
			actors,
			projects: projectsOf(h.queries.projects),
			labels: Option.getOrElse(stillOpen(h.queries.labels), () => []),
			cycles: Option.getOrElse(stillOpen(h.queries.cycles), () => []),
			channels: Option.getOrElse(stillOpen(h.queries.channels), () => []),
			tables: Option.getOrElse(stillOpen(h.queries.tables), () => []),
			docs: Option.getOrElse(stillOpen(h.queries.docs), () => []),
			issues: detail.issues,
			prefix: prefixShown(h.queries.me),
		})
		const startsWords = (trigger: typeof definition.trigger) =>
			capitalized(triggerWords(trigger, nameIn(names), (table) => columnsFor(names, table)))
		const hosted = Option.getOrElse(stillOpen(h.queries.hosted), () => [])
		const newest = version.number === automation.latest
		const turnedOn = onVersion(automation)
		const on = turnedOn === version.number
		const other = props.other === props.number ? undefined : find(props.other)
		// always from the older to the newer, whichever of them is open: what was added reads as added
		const [older, newer] =
			other === undefined || other.number > version.number
				? [version, other ?? version]
				: [other, version]
		const others = detail.versions.filter((each) => each.number !== version.number)
		const facts: ReadonlyArray<Fact> = [
			{ label: "Saved by", words: `Saved by ${nameOf(actors, version.by)}`, icon: "person" },
			{ label: "When", words: ago(version.at, now), icon: "clock" },
			{
				label: "Starts",
				words: startsWords(definition.trigger),
				icon: triggerIcon(definition.trigger.kind),
			},
			{ label: "Asks", words: `Asks ${runsAsWords(actors, definition.bot)}`, icon: "bot" },
			{ label: "Budget", words: `At most ${money(definition.budget)} a run`, icon: "cube" },
		]
		return Page(
			h,
			{
				contained: true,
				trail,
				heading: false,
				// the newest is the draft already: there is nothing to bring back
				actions: !lookingOf(h) &&
					!archivedNow(automation) &&
					!newest && [
						Button(h, { size: "sm", emphasis: "outline" })
							.attrs({
								disabled: isBusy(model.asked) ? "" : undefined,
								title: "Save it as the next version. It is not turned on",
							})
							.on("click", AutomationVersionPageMessage.ClickedRestore())
							.children("Restore as a new draft"),
					],
			},
			RecordLayout(h, {
				id: `${automation.id}.v${version.number}`,
				kind: "issue",
				head: [
					h.h1.attrs(sx(record.title)).children(`Version ${version.number}`),
					h.p
						.attrs(sx(styles.note))
						.children(
							on
								? "On: this is the version that runs."
								: newest
									? "The newest version. It is not on."
									: "An earlier version. It is not on.",
						),
				],
				main: [
					model.asked._tag === "Failed" &&
						InlineNotice(h, { tone: "danger", text: model.asked.text }),
					version.outside &&
						InlineNotice(h, {
							tone: "warning",
							text: "A bot its person doesn't trust wrote this version. Read every step before using it.",
						}),
					h.details.children(
						h.summary.children("Review template for export"),
						template.text === undefined
							? h.p.attrs(sx(styles.note)).children(template.error)
							: h.div.attrs(sx(styles.section)).children(
									h.p
										.attrs(sx(styles.note))
										.children(
											"Check every line for private text before sharing. Only these fields travel. The bot, budget, notifications and run history stay here.",
										),
									h.pre.attrs(sx(styles.preview)).children(template.text),
									Button(h, { size: "sm", emphasis: "outline" })
										.on("click", AutomationVersionPageMessage.Downloaded({ text: template.text }))
										.children("Download reviewed template"),
								),
					),
					others.length > 0 &&
						h.section
							.attrs({ "aria-labelledby": "version-changes", ...sx(styles.section) })
							.children(
								h.div.attrs(sx(styles.heading)).children(
									h.h2
										.attrs({ id: "version-changes", ...sx(quietList.heading) })
										.children("What is different"),
									Select(h, { style: styles.compare })
										.attrs({ "aria-label": "Compare with" })
										.on("change", ({ value }) =>
											AutomationVersionPageMessage.PickedOther({ value }),
										)
										.children(
											[
												["", "Compare with…"] as const,
												...others.map(
													(each) =>
														[
															String(each.number),
															`Version ${each.number}${each.number === turnedOn ? " · on" : ""}`,
														] as const,
												),
											].map(([value, words]) =>
												h.option
													.key(value)
													.attrs({
														value,
														selected: value === String(other?.number ?? "") ? "" : undefined,
													})
													.children(words),
											),
										),
								),
								other !== undefined &&
									changesView(
										h,
										versionDiffers(older.definition, newer.definition, {
											trigger: startsWords,
											bot: (bot) => (bot === "" ? "Nobody picked" : runsAsWords(actors, bot)),
											money,
										}),
										older.number,
										newer.number,
									),
							),
					h.section.attrs({ "aria-labelledby": "version-does", ...sx(styles.section) }).children(
						h.h2.attrs({ id: "version-does", ...sx(quietList.heading) }).children("What it does"),
						VersionFlow(h, {
							version,
							end: ({ name }) =>
								name === props.step && h.mark.onMount(ShowCall()).children("Calls this automation"),
							starts: startsWords(definition.trigger),
							titled: (id) =>
								Option.getOrElse(stillOpen(h.queries.automations), () => []).find(
									(each) => each.id === id,
								)?.title,
							named: (id) => hosted.find((bot) => bot.id === id)?.name,
							face: (id) =>
								BotFace(h, { bot: hosted.find((bot) => bot.id === id) ?? { id, emoji: "" } }),
						}),
					),
				],
				side: [
					h.div
						.attrs(sx(styles.facts))
						.children(facts.map((fact) => PropertyFact(h, fact, "rows"))),
				],
			}),
		)
	}),
})
