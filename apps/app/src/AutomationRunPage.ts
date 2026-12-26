import { spends } from "@kira/board/AutomationDefinition"
import { needsHostAt } from "@kira/board/AutomationLocal"
import type { AutomationRun, Definition } from "@kira/board/Automations"
import { lookingOf, lookingSource } from "./Looking.ts"
import { keptDrawn } from "./Drawn.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { stepAskPrefix } from "@kira/board/Approvals"
import { SECRET_SHOWN } from "@kira/board/WebHeaders"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApprovalCards } from "./ApprovalCards.ts"
import { AskedSaid, askedAtRest, BUSY, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import { runRing } from "./AutomationPage.ts"
import { wouldWords } from "./AutomationPageWording.ts"
import { causeWords, money } from "./AutomationPageWords.ts"
import { hostNotice } from "./AutomationsPage.ts"
import { filteredWords, stepCalled } from "./AutomationSteps.ts"
import {
	goesOn,
	lifeOf,
	lifeWords,
	madeFrom,
	numberOf,
	retrySendsAgain,
} from "./AutomationWords.ts"
import { CodeModels } from "./CodeRun.ts"
import { ago } from "./Dates.ts"
import {
	actorsOf,
	ApprovalsOf,
	AutomationOf,
	AutomationRunOf,
	BotNames,
	Bots,
	failureText,
	GetMe,
	nameOf,
	People,
	refusedAs,
	RetryAutomationRun,
	RunAutomationAgain,
	StopAutomationRun,
} from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { PropertyFact } from "./PropertyPickers.ts"
import type { Fact } from "./PropertyPickers.ts"
import { quietList } from "./QuietRow.ts"
import { record, RecordLayout } from "./RecordPage.ts"
import {
	AppRoute,
	automationHref,
	automationRunHref,
	automationsHref,
	runChangesHref,
} from "./routes.ts"
import { capitalized } from "./ScheduleWords.ts"
import { RunStarted } from "./RunStarted.ts"
import { RunFailure, runFailed, RunSteps } from "./RunSteps.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { formatElapsed } from "./ui/uicontext/components/domain/Time.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// One run on its own page: where it stands, what started it, each step with what it was given and
// what it gave back, and the same delivery run again, as it was or changed first. Everyone reads
// the run; what went through it is for the person it runs as, and only they stop it or run it.

const NARROW_PAGE = "@container page (max-width: 759px)"

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: space.sm, minWidth: 0 },
	title: { display: "flex", alignItems: "center", gap: space.sm },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	heading: { display: "flex", alignItems: "center", justifyContent: "space-between" },
	// as a record's other properties: a column beside it, chips on a wrapping line once it is narrow
	facts: {
		display: "flex",
		flexDirection: { default: "column", [NARROW_PAGE]: "row" },
		flexWrap: { default: "nowrap", [NARROW_PAGE]: "wrap" },
		gap: { default: 0, [NARROW_PAGE]: 6 },
		minWidth: 0,
	},
	from: { color: "inherit" },
	form: { display: "flex", flexDirection: "column", gap: space.sm },
	words: { fontFamily: font.mono, fontSize: font.sm },
})

/** How long a run took, once it has ended; null before, and for one that never started. */
const took = (run: AutomationRun): string | null =>
	run.startedAt === null || run.endedAt === null
		? null
		: formatElapsed(Math.max(0, run.endedAt - run.startedAt))

/** Where it stands, in a word or two: a run a filter stopped is done, and says where. */
const standsWords = (run: AutomationRun, definition: Definition | undefined): string => {
	const life = lifeOf(run)
	return life._tag === "Ended" && life.how === "filtered"
		? filteredWords(definition, life.step)
		: lifeWords(life)
}

/** What it was started with, being changed before it is run again; Shut while it isn't. */
const Changing = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	Schema.TaggedStruct("Open", { words: Schema.String }),
])
const SHUT: typeof Changing.Type = { _tag: "Shut" }

const AutomationRunPageMessage = UiSchema.TaggedEnum({
	ClickedAgain: {},
	OpenedChange: { words: Schema.String },
	TypedChange: { words: Schema.String },
	ClosedChange: {},
	SubmittedChange: {},
	ClickedRetry: {},
	ClickedStop: {},
	/** a new run of it is admitted: its page opens */
	Started: { run: Schema.String },
	Said: { text: Schema.String },
	Refused: { text: Schema.String },
})

const refusedWith = (failure: typeof Failure.Type) =>
	AutomationRunPageMessage.Refused({ text: failureText(failure) })

export const AutomationRunPage = Html.component({
	name: "AutomationRunPage",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		/** the automation's id */
		id: Schema.String,
		/** which of its runs, by its number, as the address says it */
		number: Schema.String,
	}),
	model: Schema.Struct({ asked: AskedSaid, changing: Changing }),
	message: AutomationRunPageMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		detail: { query: AutomationOf, args: ({ props }) => ({ id: props.id }) },
		read: {
			query: AutomationRunOf,
			args: ({ props }) => ({ run: `${props.id}.${props.number}` }),
		},
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		approvals: { query: ApprovalsOf, args: () => ({}) },
		// whether the agent service a step may need is there: said of a run that waits for it
		models: { query: CodeModels, args: () => ({}) },
	},
}).make({
	init: () => ({ asked: IDLE, changing: SHUT }),
	update: ($, message) => {
		const id = $.props.id
		const run = `${id}.${$.props.number}`
		const again = (input?: string) =>
			isBusy($.model.asked)
				? $.model
				: $.evolve({ asked: BUSY }).run(
						RunAutomationAgain.make({
							id,
							was: run,
							...(input === undefined ? {} : { input }),
						}).pipe(
							Command.match({
								onSuccess: (ran) =>
									ran.outcome === "admitted"
										? AutomationRunPageMessage.Started({ run: ran.run })
										: AutomationRunPageMessage.Refused({
												text:
													ran.outcome === "dropped"
														? `No run started: ${ran.why}`
														: "No run started.",
											}),
								onFailure: refusedWith,
							}),
						),
					)
		return AutomationRunPageMessage.match(message, {
			ClickedAgain: () => again(),
			OpenedChange: ({ words }) =>
				$.evolve({
					changing: { _tag: "Open", words },
					asked: withoutFailure($.model.asked),
				}),
			TypedChange: ({ words }) =>
				$.model.changing._tag === "Open"
					? $.evolve({
							changing: { _tag: "Open", words },
							asked: withoutFailure($.model.asked),
						})
					: $.model,
			ClosedChange: () => $.evolve({ changing: SHUT, asked: withoutFailure($.model.asked) }),
			SubmittedChange: () =>
				$.model.changing._tag === "Open" ? again($.model.changing.words) : $.model,
			ClickedRetry: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							RetryAutomationRun.make({ id, was: run }).pipe(
								Command.match({
									onSuccess: (retried) => AutomationRunPageMessage.Started({ run: retried.run }),
									onFailure: refusedWith,
								}),
							),
						),
			ClickedStop: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							StopAutomationRun.make({ id, run }).pipe(
								Command.match({
									onSuccess: () => AutomationRunPageMessage.Said({ text: "Stopping it." }),
									onFailure: refusedWith,
								}),
							),
						),
			Started: ({ run: started }) =>
				$.evolve({ asked: IDLE, changing: SHUT }).run(
					Router.push(
						AppRoute,
						AppRoute.AutomationRun({ params: { id, number: numberOf(started) } }),
					).pipe(Command.asNoop),
				),
			Said: ({ text }) => $.evolve({ asked: { _tag: "Said", text } }),
			Refused: ({ text }) => $.evolve({ asked: { _tag: "Failed", text } }),
		})
	},
	head: (h) => [
		Head.title(
			Option.match(stillOpen(h.queries.detail), {
				onNone: () => `Run ${h.props.number}`,
				onSome: ({ automation }) => `Run ${h.props.number} · ${automation.title}`,
			}),
		),
	],
	view: keptDrawn((h, model) => {
		const { props } = h
		const detail = Option.getOrUndefined(stillOpen(h.queries.detail))
		const read = Option.getOrUndefined(stillOpen(h.queries.read))
		const trail = [
			{ label: "Automations", href: automationsHref() },
			...(detail === undefined
				? []
				: [{ label: detail.automation.title, href: automationHref(props.id) }]),
			{ label: `Run ${props.number}` },
		]
		if (refusedAs(h.queries.detail, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-automation", props: { what: "automation" } })
		}
		if (detail === undefined || read === undefined) {
			const unread = AsyncResult.isFailure(h.queries.detail)
				? h.queries.detail
				: AsyncResult.isFailure(h.queries.read)
					? h.queries.read
					: undefined
			return Page(
				h,
				{ trail },
				PageColumn(
					h,
					{ width: "reading", style: styles.section },
					unread === undefined
						? PageLoading(h, "this run", LoadingShape.Issue())
						: refusedAs(unread, "NotFound")
							? EmptyState(h, {
									title: "No run like that",
									hint: "Its automation's page lists the runs there are.",
									density: "comfortable",
									placement: "page",
								})
							: NotLoaded(h, { key: "not-loaded", props: { what: "this run", page: true } }),
				),
			)
		}
		const { run, started, stillOnHost, stepsKept } = read
		const now = nowOf(h)
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email.toLowerCase()
		const writes = !detail.automation.archived && !lookingOf(h)
		const onward = writes ? goesOn(run, me, detail) : "none"
		const acts = onward !== "none"
		const busy = isBusy(model.asked)
		const version = detail.versions.find((each) => each.number === run.version)
		const definition = version?.definition
		const needsHost = definition === undefined ? null : (needsHostAt(definition) ?? null)
		const failed =
			run.endedHow === "failed" && run.why !== null
				? runFailed({ why: run.why, inKira: run.inKira }, definition?.steps)
				: null
		// the yes it waits for, which only the person it runs for is shown and may give
		const asks =
			run.state === "ended"
				? undefined
				: Option.getOrElse(stillOpen(h.queries.approvals), () => []).find(
						(each) => each.state === "asked" && each.id.startsWith(stepAskPrefix(run.id)),
					)
		const from = madeFrom(run.from)
		const lasted = took(run)
		const facts: ReadonlyArray<Fact> = [
			{ label: "What started it", words: causeWords(run.cause), icon: "pulse" },
			{ label: "Version", words: `Version ${run.version}`, icon: "branch" },
			{ label: "For", words: `For ${nameOf(actors, run.forPerson)}`, icon: "person" },
			// what a message to a bot costs is the bot's own: a run of no other spending says no sum here
			...(definition !== undefined && !spends(definition) && run.spent === 0
				? []
				: [
						{
							label: "Spent",
							words: `${money(run.spent)} of ${money(run.budget)}`,
							icon: "cube" as const,
						},
					]),
			{ label: "Asked for", words: ago(run.createdAt, now), icon: "clock" },
			...(lasted === null
				? []
				: [{ label: "Took", words: `Took ${lasted}`, icon: "timeline" as const }]),
			...(run.outside
				? [{ label: "Outside", words: "Holds words from outside", icon: "globe" as const }]
				: []),
		]
		const retries = onward === "retry" && run.endedHow === "failed" && stepsKept
		const sendsAgain = retries ? retrySendsAgain(definition?.steps) : null
		const small = { size: "sm", emphasis: "outline" } as const
		const actions = !writes
			? []
			: run.state !== "ended"
				? [
						Button(h, small)
							.attrs({ disabled: busy ? "" : undefined })
							.on("click", AutomationRunPageMessage.ClickedStop())
							.children("Stop"),
					]
				: !acts
					? []
					: [
							retries &&
								Button(h, small)
									.attrs({
										disabled: busy ? "" : undefined,
										title: "Continue from the step that failed",
										"aria-describedby": sendsAgain === null ? undefined : "run-retry-note",
									})
									.on("click", AutomationRunPageMessage.ClickedRetry())
									// beside Run again, the two said what each does: one goes on, one starts over
									.children("Retry the failed step"),
							Button(h, { size: "sm" })
								.attrs({ disabled: busy ? "" : undefined })
								.on("click", AutomationRunPageMessage.ClickedAgain())
								.children("Run again from the start"),
						]
		return Page(
			h,
			{ contained: true, trail, heading: false, actions },
			RecordLayout(h, {
				id: run.id,
				kind: "issue",
				head: [
					h.h1.attrs(sx(record.title, styles.title)).children(
						GlyphView(h, runRing(run)),
						// a test says where it stopped: the steps after it didn't run because it was a test
						`Run ${run.number}${
							run.only !== null
								? ` · test to ${definition === undefined ? run.only : stepCalled(definition, run.only)}`
								: run.dry
									? " · try"
									: ""
						}`,
					),
					h.p.attrs(sx(styles.note)).children(
						standsWords(run, definition),
						// which run it was made from, and the way back to it
						from !== null && [
							" · ",
							h.a
								.attrs({ href: automationRunHref(props.id, from.number), ...sx(styles.from) })
								.children(from.words),
						],
					),
				],
				main: [
					model.asked._tag === "Failed" &&
						model.changing._tag === "Shut" &&
						InlineNotice(h, { tone: "danger", text: model.asked.text }),
					model.asked._tag === "Said" &&
						run.state !== "ended" &&
						InlineNotice(h, { tone: "info", text: model.asked.text }),
					stillOnHost &&
						InlineNotice(h, {
							tone: "warning",
							text: "It was stopped here, but the agent service has not stopped it yet, so it may still be spending. kira keeps asking until it has.",
						}),
					// answered here, where the run is read, as in the Inbox
					asks !== undefined &&
						ApprovalCards(h, { key: `asks:${asks.id}`, props: { whenNone: null, only: asks.id } }),
					h.section.attrs({ "aria-labelledby": "run-started", ...sx(styles.section) }).children(
						h.div.attrs(sx(styles.heading)).children(
							h.h2
								.attrs({ id: "run-started", ...sx(quietList.heading) })
								.children("What started it"),
							acts &&
								run.state === "ended" &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ disabled: busy ? "" : undefined })
									.on(
										"click",
										AutomationRunPageMessage.OpenedChange({
											words: started.kind === "input" ? started.words : "",
										}),
									)
									.children("Run again with changes"),
						),
						RunStarted(h, run, started, actors, now),
					),
					run.result !== null &&
						run.result.length > 0 &&
						h.section.attrs({ "aria-labelledby": "run-would", ...sx(styles.section) }).children(
							h.h2
								.attrs({ id: "run-would", ...sx(quietList.heading) })
								.children("What it would have sent"),
							run.result.map((each) =>
								h.p
									.key(each.step)
									.attrs(sx(styles.note))
									.children(
										`${capitalized(definition === undefined ? each.step : stepCalled(definition, each.step))}: ${wouldWords(each.would)}`,
									),
							),
						),
					h.section.attrs({ "aria-labelledby": "run-steps", ...sx(styles.section) }).children(
						h.div.attrs(sx(styles.heading)).children(
							h.h2.attrs({ id: "run-steps", ...sx(quietList.heading) }).children("Steps"),
							// what it did here, with one Undo for all of it: known once it is over; a try changes nothing
							run.startedAt !== null &&
								run.endedAt !== null &&
								!run.dry &&
								ButtonLink(h, runChangesHref(props.id, props.number), {
									size: "sm",
									emphasis: "ghost",
								}).children(lookingOf(h) ? "See what it changed" : "See or undo what it changed"),
						),
						sendsAgain !== null &&
							h.p.attrs({ id: "run-retry-note", ...sx(styles.note) }).children(sendsAgain),
						run.startedAt === null
							? failed === null
								? h.p
										.attrs(sx(styles.note))
										.children(
											run.state === "ended"
												? "It ended before any step ran."
												: (hostNotice(h.queries.models, needsHost) ??
														"It waits its turn. Its steps show here once it starts."),
										)
								: RunFailure(h, failed)
							: stepsKept
								? RunSteps(h, {
										key: `steps:${run.id}`,
										props: {
											run: run.id,
											going: run.state !== "ended",
											done: run.endedHow === "done",
											began: run.startedAt,
											failed,
											inKira: run.inKira,
										},
									})
								: [
										failed !== null && RunFailure(h, failed),
										h.p
											.attrs(sx(styles.note))
											.children("The steps of this run are no longer kept."),
									],
					),
					Dialog(h, {
						key: "run-again-with-changes",
						open: model.changing._tag === "Open",
						onOpenChange: () => AutomationRunPageMessage.ClosedChange(),
						title: "Run again with changes",
						onSubmit: AutomationRunPageMessage.SubmittedChange(),
						children: DialogBody(
							h,
							h.div.attrs(sx(styles.form)).children(
								h.p
									.attrs(sx(styles.note))
									.children(
										`What it is started with, as JSON. Leave ${SECRET_SHOWN} where it stands to send the same one.`,
									),
								Textarea(h, { style: styles.words })
									.attrs({
										"aria-label": "What to start it with",
										rows: "14",
										spellcheck: "false",
									})
									.value(model.changing._tag === "Open" ? model.changing.words : "")
									.on("input", ({ value }) =>
										AutomationRunPageMessage.TypedChange({ words: value }),
									),
								// a refusal is said in the dialog: the page's own line is behind it
								model.asked._tag === "Failed" &&
									InlineNotice(h, { tone: "danger", text: model.asked.text }),
							),
						),
						footer: [
							Button(h, { emphasis: "ghost" })
								.on("click", AutomationRunPageMessage.ClosedChange())
								.children("Cancel"),
							Button(h, { tone: "primary", type: "submit" })
								.attrs({ disabled: busy ? "" : undefined })
								.children("Run it"),
						],
					}),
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
