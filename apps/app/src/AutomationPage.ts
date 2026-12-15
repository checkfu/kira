import { actWords } from "@kira/board/ActCatalog"
import { isRecord } from "@kira/board/JsonValues"
import { keptDrawn } from "./Drawn.ts"
import { PageLoading } from "./PageLoading.ts"
import { flow, triggerIcon } from "./AutomationFlow.ts"
import { atOnceWords } from "./AutomationPaceFields.ts"
import { turnedAway, TurnedAwayList } from "./AutomationTurnedAway.ts"
import { VersionFlow } from "./AutomationVersionFlow.ts"
import { BotFace } from "./bots/Face.ts"
import { ArchivedBanner, archivedWords } from "./ArchivedBanner.ts"
import * as stylex from "@stylexjs/stylex"
import { firstRunsAs, runsAsChoices } from "./RunsAs.ts"
import { openChannels } from "./AutomationTells.ts"
import {
	Channels,
	HostedBots,
	actorsOf,
	AutomationOf,
	BotChatGet,
	BotNames,
	Bots,
	EditAutomation,
	failureText,
	GetMe,
	nameOf,
	AutomationSecretsOf,
	MakeAutomationHook,
	People,
	ReadRunInput,
	ReadRunOutputs,
	RetryAutomationRun,
	StopAutomationRun,
	RunAutomationNow,
	TablesOf,
	Docs,
	SaveAutomationDraft,
	TurnOffAutomation,
	TurnOnAutomation,
} from "./Kira.ts"
import { AskedSaid, BUSY, ended, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import type {
	Automation,
	AutomationVersion,
	Cause,
	Definition,
	EventCondition,
	EventWhen,
	AutomationRun,
	Step,
	Trigger,
} from "@kira/board/Automations"
import { changeWords, conditionWords, fieldAsked, namedWords } from "@kira/board/FieldWords"
import type { NameOf } from "@kira/board/FieldWords"
import { nameIn, namesFrom, columnsFor, docsNamed } from "./AutomationNames.ts"
import { columnIn } from "@kira/board/RowEvents"
import type { ColumnWords } from "@kira/board/RowEvents"
import { OutwardPolicy, POLICY_WORDS, startingPolicy } from "@kira/board/Outward"
import { chatLifeOf } from "@kira/board/HostedBots"
import type { BotChat } from "@kira/board/HostedBots"
import {
	an,
	conditionsOf,
	Backlog,
	HOOK_OVERLAP,
	startsNothing,
	STOPS_AFTER,
	upTo,
} from "@kira/board/Automations"
import { atOnceOf, queueMostOf } from "@kira/board/AutomationPace"
import { needsHostAt } from "@kira/board/AutomationLocal"
import { EVENT_CATALOG, EVENT_RECORDS, eventNamed, EventOn } from "@kira/board/AutomationEvents"
import { Clock, Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { hostMissing, hostNotice } from "./AutomationsPage.ts"
import { leavePrompt, saveAfterPause } from "./SaveAfterPause.ts"
import { whenHidden } from "./WhenHidden.ts"
import { AutomationHandOver } from "./AutomationHandOver.ts"
import {
	ENDED,
	goesOn,
	madeFrom,
	numberOf,
	runsAsWords,
	standing,
	standingWords,
	ringOf,
	retrySendsAgain,
} from "./AutomationWords.ts"
import type { RunFailed } from "./RunSteps.ts"
import { RunFailure, runFailed } from "./RunSteps.ts"
import { Builder, focusAfter, StepCard, stepDrag } from "./AutomationBuilder.ts"
import { onlyMovesCaret } from "./AutomationPillField.ts"
import { waitWords } from "./AutomationWait.ts"
import { waitedWords, WAITING_EVENT } from "./AutomationWaited.ts"
import { dateCauseWords, dateWords } from "./AutomationDateForm.ts"
import { queueWords } from "./AutomationQueueForm.ts"
import { queuePeople } from "./AutomationQueuePart.ts"
import type { Draft } from "./AutomationForm.ts"
import {
	Building,
	definitionOf,
	edited,
	stepAfter,
	Form,
	FormEdit,
	formOf,
	nameWords,
	savedOf,
	STARTER,
	turned,
	Writing,
} from "./AutomationForm.ts"
import { PlainWordsDraft } from "./PlainWordsDraft.ts"
import { KeepDraft, keptDraftLayer, ReadDraft } from "./ui/uicontext/components/KeptDraft.ts"
import { discardedUndo, Kept, KEPT, unsavedKey } from "./UnsavedText.ts"
import { stepCalled, filteredWords } from "./AutomationSteps.ts"
import { REMADE_SAID_FOR, remadeWords } from "./CodeStart.ts"
import { ago } from "./Dates.ts"
import { capitalized, cronWords, listed } from "./ScheduleWords.ts"
import type { Failure } from "./kira/Client.ts"
import { nowOf, nowSource } from "./Now.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { PropertyFact, PropertyPickers } from "./PropertyPickers.ts"
import type { Fact, PickerRow } from "./PropertyPickers.ts"
import { quietList } from "./QuietRow.ts"
import { record, RecordLayout } from "./RecordPage.ts"
import {
	AppRoute,
	automationRunHref,
	automationRunsHref,
	automationVersionHref,
	automationsHref,
	botChatHref,
	botsYoursHref,
} from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLabel, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { archivingTo, ArchivingField, AS_READ, READ_BACK } from "./Archiving.ts"
import { AutomationSecretsSection } from "./AutomationSecretsSection.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { FormField, Input, Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { CodeModels } from "./CodeRun.ts"
import { LabelsOf } from "./kira/Labels.ts"
import { Projects } from "./kira/Issues.ts"
import { AutomationsOf } from "./kira/Automations.ts"
import { peopleOf, projectsOf } from "./kira/Selectors.ts"
import { DOOR_UNREAD, GetDoor } from "./settings/Door.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	font,
	signal,
	space,
	status as statusColor,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"

// One automation: whether it is on, its newest version (the trigger, each step, and anything
// that keeps it from being turned on), and turning that version on. A person turns on exactly
// the version shown here, choosing for each step that reaches outside whether every run may go
// ahead or each one waits for a yes. A draft an untrusted bot saved says so before anything.

const styles = stylex.create({
	/** a card's name that opens a new draft at its step: a title until pointed at */
	openStep: {
		appearance: "none",
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: "inherit",
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
		textDecorationLine: { default: "none", ":hover": "underline" },
		textUnderlineOffset: 3,
		// a finger gets 44px around its words
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	column: {
		paddingBlock: space.xl,
		paddingInline: space.md,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
	},
	/** what turning it on will do, under the state: a line of its own among the rows or chips */
	stateNote: {
		margin: 0,
		flexBasis: "100%",
		paddingInline: space.sm,
		paddingBlockEnd: space.xs,
		fontSize: font.sm,
		color: color.muted,
	},
	/** what turning it on decides, under its properties */
	side: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		marginBlockStart: space.lg,
		paddingInline: space.sm,
	},
	glyph: { display: "grid", flexShrink: 0 },
	state: { margin: 0, fontSize: font.sm, fontWeight: weight.medium },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	// the whole block opens the run, its reason with it: the link in it reaches over all of it. SEEN on
	// live: the row lit up under the pointer, and only the words "Run 1" answered a press
	run: {
		position: "relative",
		display: "flex",
		flexDirection: "column",
		marginInline: -8,
		paddingInline: 8,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":has(a:focus-visible)": `2px solid ${color.focusRing}` },
	},
	runRow: { marginInline: 0, paddingInline: 0, backgroundColor: "transparent" },
	runOpens: {
		color: "inherit",
		textDecoration: "none",
		outline: "none",
		"::after": { content: "''", position: "absolute", inset: 0 },
	},
	// what a run says under its line stands under its name, past the mark
	runUnder: { paddingInlineStart: 22, paddingBlockEnd: 6 },
	/** what is pressed for itself, above the link that covers the run */
	runAbove: { position: "relative", zIndex: 1 },
	runName: { flexShrink: 0, fontWeight: weight.medium },
	runLink: {
		color: "inherit",
		textDecorationLine: { default: "none", ":hover": "underline" },
	},
	// under its line, at full width, wrapping wherever it must. SEEN: in the line, a long reason
	// made the row wider than a 390 screen and pushed Retry off it
	why: { margin: 0, fontSize: font.sm, color: color.danger, overflowWrap: "anywhere" },
	kind: { flexShrink: 0, color: color.muted },
	// the step's words on top, its policy select under them: the side column is too narrow for both
	// on a line (SEEN at 1440: the words wrapped one to a line beside the select)
	outward: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr)",
		justifyItems: "start",
		gap: space.xs,
		paddingBlock: space.sm,
	},
	stepWords: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minWidth: 0,
		maxWidth: "100%",
		fontSize: font.sm,
	},
	// a long step name gives way to an ellipsis; its title says it whole
	stepName: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	/** what a step does, in words, under its line */
	sentence: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	/** a row's own action, at its end */
	end: { marginInlineStart: "auto", flexShrink: 0 },
	versionHead: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
	},
	backlog: {
		display: "flex",
		flexDirection: "column",
		alignItems: "flex-start",
		gap: space.sm,
		minWidth: 0,
	},
	actions: { display: "flex", gap: space.sm },
	test: { display: "flex", flexDirection: "column", gap: space.xs },
	editor: {
		minBlockSize: 280,
		fontFamily: "ui-monospace, monospace",
		fontSize: font.meta,
		borderRadius: corner.control,
	},
})

/** Which change of a record starts it: "When an issue is filed", "When an issue's labels change". */
const whenWords = (
	on: EventOn,
	when: EventWhen | undefined,
	columns: ReadonlyArray<ColumnWords>,
): string => {
	const { noun, made } = EVENT_RECORDS[on]
	switch (when?.kind ?? "any") {
		case "created":
			return `When ${an(noun)} is ${made}`
		case "changed":
			return when?.kind === "changed" && when.field !== undefined
				? `When ${an(noun)}'s ${changeWords(on, when.field, columns)}`
				: `When ${an(noun)} changes`
		case "any":
			return `When ${an(noun)} is ${made} or changes`
		// every one a thing can have is named in the catalog, so this is one that never happens to it
		case "happens":
			return `When something happens to ${an(noun)}`
	}
}

/** An "any of these" group in words, after the conditions that all hold: "and one of: …, or …". */
const anyWords = (
	on: EventOn,
	group: ReadonlyArray<EventCondition> | undefined,
	nameBy: NameOf,
	columns: ReadonlyArray<ColumnWords>,
	after: boolean,
): string => {
	if (group === undefined || group.length === 0) {
		return ""
	}
	const each = group.map((condition) => conditionWords(on, condition, nameBy, columns))
	const said =
		each.length === 1 ? (each[0] ?? "") : `${each.slice(0, -1).join(", ")} or ${each.at(-1)}`
	return `${after ? ", and " : ", if "}${each.length === 1 ? "" : "one of: "}${said}`
}

/**
 * How a trigger reads, after "Starts:": which change starts it and every condition it holds, so
 * a person reads what it waits for. What it names is said by its name.
 */
export const triggerWords = (
	trigger: Trigger,
	nameBy: NameOf = () => undefined,
	/** a table's columns, for what a row's cells are called */
	columnsBy: (table: string) => ReadonlyArray<ColumnWords> = () => [],
): string => {
	const columns =
		trigger.kind === "event" || trigger.kind === "date"
			? conditionsOf(trigger).flatMap((condition) =>
					condition.field === "table_id" && "is" in condition
						? columnsBy(String(condition.is))
						: [],
				)
			: []
	switch (trigger.kind) {
		case "manual":
			return trigger.on === undefined
				? "Run by hand"
				: `Run by hand on ${an(EVENT_RECORDS[trigger.on].noun)}`
		case "schedule":
			return `${cronWords(trigger.cron)} (${trigger.timezone})`
		case "event": {
			const conditions = conditionsOf(trigger)
			const named = eventNamed(trigger.on, trigger.when, conditions)
			// a change of one field no event is named for is said by the field
			const byName =
				named !== undefined &&
				!(
					trigger.when?.kind === "changed" &&
					trigger.when.field !== undefined &&
					(named.event.field === true || columnIn(trigger.when.field) !== undefined)
				)
			const starts = byName
				? `When ${named.event.words.charAt(0).toLowerCase()}${named.event.words.slice(1)}${
						trigger.when?.kind === "happens" && trigger.when.event === WAITING_EVENT
							? ` for ${waitedWords(trigger.when.after)}`
							: ""
					}`
				: whenWords(trigger.on, trigger.when, columns)
			const asked = conditions.filter((_, at) => named?.said.has(at) !== true)
			return `${starts}${trigger.project === undefined ? "" : ` in ${namedWords("project", trigger.project, nameBy)}`}${
				asked.length === 0
					? ""
					: `, if ${listed(asked.map((condition) => conditionWords(trigger.on, condition, nameBy, columns)))}`
			}${anyWords(trigger.on, trigger.any, nameBy, columns, asked.length > 0)}`
		}
		case "date":
			return `${dateWords(trigger)}${trigger.project === undefined ? "" : `, in ${namedWords("project", trigger.project, nameBy)}`}${
				conditionsOf(trigger).length === 0
					? ""
					: `, if ${listed(conditionsOf(trigger).map((condition) => conditionWords(trigger.on, condition, nameBy, columns)))}`
			}${anyWords(trigger.on, trigger.any, nameBy, columns, conditionsOf(trigger).length > 0)}`
		case "webhook":
			return "When its webhook is called"
		case "email":
			return "When its address gets an email"
		case "queue":
			return queueWords(trigger, {
				person: (id) => namedWords("actor", id, nameBy),
				project: (id) => namedWords("project", id, nameBy),
			})
	}
}

/** Said on a version that starts by email, in a workspace with no mail address. */
export const EMAIL_STARTS_NOTHING =
	"This workspace takes no email yet, so this one never starts. Whoever runs it sets a mail address: the README says how, under “Email to an automation”. Or pick another start in a new draft."

/** What a trigger with an address of its own says about it, by what sends to it. */
const ADDRESSED = {
	webhook: {
		heading: "Webhook",
		label: "Webhook address",
		says: "Anything sent to its address starts a run, marked outside. A new address replaces the one before, which keeps working ten minutes.",
	},
	email: {
		heading: "Email",
		label: "Email address",
		says: "An email to its address starts a run, marked outside: anyone with the address can send one, and who it says it is from is not proven. What is attached is not kept, only its names. A new address replaces the one before, which keeps working ten minutes.",
	},
} as const

/** Whether a trigger has an address of its own, which its person makes on its page. */
const isAddressed = (kind: Trigger["kind"]): kind is keyof typeof ADDRESSED =>
	Object.hasOwn(ADDRESSED, kind)

/** Cents as dollars, as a run shows what it spent. */
export const money = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** A field of a record as a sentence says it; one of a type no trigger listens to, as it is kept. */
const labelOf = (type: string, field: string): string =>
	Schema.is(EventOn)(type) ? fieldAsked(type, field).words.label.toLowerCase() : field

/** What started a run, in a few words. */
export const causeWords = (cause: Cause): string => {
	switch (cause.kind) {
		case "manual":
			return "Run by hand"
		case "schedule":
			return "On schedule"
		case "event": {
			// SEEN: "A issue changed" for a run on a label put on
			if (cause.field === "queue") {
				return `${cause.type === "code_session" ? "A coding session" : "An issue"} in its queue`
			}
			const record = Schema.is(EventOn)(cause.type) ? EVENT_RECORDS[cause.type] : undefined
			// what happened to it is said as its event is: "A coding session ends"
			const happened = EVENT_CATALOG.find(
				({ on, when }) =>
					on === cause.type && when.kind === "happens" && when.event === cause.field,
			)
			if (happened !== undefined) {
				return happened.words
			}
			const which = an(record?.noun ?? cause.type)
			const said = `${which.charAt(0).toUpperCase()}${which.slice(1)}`
			return cause.field === "created"
				? `${said} was ${record?.made ?? "added"}`
				: `${said}'s ${labelOf(cause.type, cause.field)} changed`
		}
		case "date":
			return dateCauseWords(cause.type, cause.field)
		case "webhook":
			return "Its webhook"
		case "email":
			return "An email"
		case "run":
			return "Another run"
	}
}

/** What a tool step sends, in a line: each value it names, nested ones too, by their names. */
const inputWords = (input: Schema.Json): string =>
	typeof input === "object" && input !== null && !Array.isArray(input)
		? Object.entries(input)
				.map(([name, value]) =>
					typeof value === "object" && value !== null && !Array.isArray(value)
						? inputWords(value)
						: `${name} ${typeof value === "string" ? value : JSON.stringify(value)}`,
				)
				.join(", ")
		: JSON.stringify(input)

/** A step in a few words: what it does and where, as far as one line shows. */
export const stepWords = (step: Step): string => {
	switch (step.kind) {
		case "agent":
			return step.prompt
		case "tool":
			return `${step.connection ?? "a connection filled in at run time"} · ${step.tool ?? "a tool filled in at run time"} · ${inputWords(step.input)}`
		case "act":
			return actWords(step.command, step.input)
		case "web":
			return `${step.method} ${step.url}`
		case "code":
			return step.tools.length === 0
				? "No tools"
				: step.tools.map((tool) => `${tool.connection} · ${tool.tool}`).join(", ")
		case "if":
			return `${step.rules.length} ${step.rules.length === 1 ? "rule" : "rules"}`
		case "decide":
			return step.question
		case "transform":
			return step.template
		case "loop":
			return `Each of ${step.items}, at most ${step.max}`
		case "wait":
			return waitWords(String(step.seconds))
		case "approve":
			return step.message
		case "sub":
			// Checkfu cannot hand a woken run a value yet: what the other automation answers stays there
			return `${step.automation} · its result isn't passed on yet`
		case "parallel":
			return step.branches.join(", ")
		case "end":
			return step.result ?? ""
	}
}

/**
 * How the editor opens on a definition: in the builder when it can show it, else as text. `from`
 * is the version the draft starts from (0 when there is none yet): what its save replaces.
 */
const opening = (definition: Definition, from: number, step?: string) => {
	const shown = formOf(definition)
	return "form" in shown
		? AutomationPageMessage.OpenedBuilder({ form: shown.form, from, step })
		: AutomationPageMessage.OpenedEditor({ text: JSON.stringify(definition, null, 2), from })
}

/**
 * What turning the newest version on changes of whom it runs as: `from`, whom it acts as until then,
 * once it has been on; and whether the reader picks a bot of theirs for it, since the version names
 * someone else's. Null when it is the reader's already.
 */
const takingOf = (
	detail: {
		readonly automation: Pick<Automation, "live">
		readonly runsAs: string | null
		readonly draftRunsAs: string | null
	},
	me: string | undefined,
): { readonly from: string | null; readonly picks: boolean } | null => {
	const draftIs = detail.draftRunsAs ?? detail.runsAs
	if (me === undefined || draftIs === null || detail.runsAs === null) {
		return null
	}
	const picks = draftIs.toLowerCase() !== me
	const from =
		detail.automation.live !== null && detail.runsAs.toLowerCase() !== me ? detail.runsAs : null
	return picks || from !== null ? { from, picks } : null
}

/** What turning it on as the reader's does, said before it is done. */
export const takingOverMeans = (from: string | null): string =>
	from === null
		? "It runs as you from then on: it acts and spends as you, through a bot of yours."
		: `From now on it acts and spends as you, through a bot of yours. Until now it did so as ${from}, who is told. Its webhook and email addresses keep working.`

/** What a draft's editor is headed: the version it started from. */
const draftHeading = (from: number) => (from === 0 ? "First draft" : `Draft from version ${from}`)

/**
 * What an open draft says once a newer version than the one it started from has been saved: its
 * save would leave that version's changes out, so it is not offered.
 */
export const newerSaved = (latest: number) =>
	`Version ${latest} was saved while this draft was open, and this draft does not have its changes. Copy what you want to keep, cancel this draft, and start again from version ${latest}.`

const Policy = OutwardPolicy

/**
 * The run a line is about, and until when the line holds: "Queued run 2." until it starts,
 * "Stopping run 2." until it has ended.
 */
const SaidAbout = Schema.Struct({
	run: Schema.String,
	until: Schema.Literals(["started", "ended"]),
})

/** How long Run now takes no press once it is turned on. */
const HOLD_MS = 1000

/**
 * Whether Run now takes a press. Turning it on shows Run now beside Turn off, which takes Turn on's
 * place; a moment's hold besides keeps a hurried second press from spending a run: Turned, it is
 * held until the page's clock is read, then Held until a time on that clock, then Open again.
 */
const RunPress = Schema.Union([
	Schema.TaggedStruct("Open", {}),
	Schema.TaggedStruct("Turned", {}),
	Schema.TaggedStruct("Held", { until: Schema.Int }),
])

const OPEN = { _tag: "Open" as const }

/**
 * Run now on one that is off: asked first whether to turn on the version shown and run it, then
 * TurningOn while that is on its way, and its run asked for once it is on.
 */
const RunAsk = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Asking", {}),
	Schema.TaggedStruct("TurningOn", {}),
])

const NOT_ASKING = { _tag: "Closed" as const }

const AutomationPageMessage = UiSchema.TaggedEnum({
	PickedPolicy: { step: Schema.String, policy: Policy },
	ClickedTurnOn: { backlog: Schema.NullOr(Backlog) },
	/** it ran as someone else until now: yes to its acting and spending as the reader, on this bot */
	ConfirmedTakeOver: { as: Schema.NullOr(Schema.String) },
	PickedTakeOverBot: { bot: Schema.String },
	CanceledTakeOver: {},
	/** turning it on came back: Run now, just shown, waits a moment before a press */
	TurnedOn: { error: Schema.NullOr(Schema.String) },
	/** turning it off came back, and the page has read it again */
	TurnedOff: { error: Schema.NullOr(Schema.String) },
	HeldUntil: { until: Schema.Int },
	Freed: { until: Schema.Int },
	ClickedTurnOff: {},
	/** the state's picker, beside the page as an issue's status is */
	OpenedState: {},
	ClosedState: {},
	TypedState: { query: Schema.String },
	/** "on", "latest" (a newer version on in place of the one that is), or "off" */
	PickedState: { value: Schema.String },
	ClickedRun: {},
	/** Run now on one that is off, asked about: turned on and run, or nothing */
	ConfirmedTurnOnAndRun: {},
	CanceledTurnOnAndRun: {},
	ClickedTry: { version: Schema.NullOr(Schema.Int) },
	/** a test that would spend is asked about first */
	AskedTest: { version: Schema.Int, step: Schema.String },
	CanceledTest: {},
	ClickedTest: { version: Schema.Int, step: Schema.String },
	ClickedRetry: { run: Schema.String },
	/** a retry the board refused: said by the run it was asked of */
	RetryRefused: { run: Schema.String, text: Schema.String },
	ClickedStop: { run: Schema.String, number: Schema.Int },
	/**
	 * `opens`: the run whose page opens, one just asked for by hand. `about`: the run
	 * `said` speaks of and until when it holds, so the line goes when the run has moved past it.
	 */
	Ran: {
		said: Schema.String,
		opens: Schema.NullOr(Schema.String),
		about: Schema.NullOr(SaidAbout),
	},
	ClickedMakeHook: {},
	/** asked first, as the address before stops working: a new one is made, or nothing is */
	ConfirmedMakeHook: {},
	CanceledMakeHook: {},
	MadeHook: { address: Schema.NullOr(Schema.String) },
	OpenedEditor: { text: Schema.String, from: Schema.Int },
	TypedDefinition: { text: Schema.String },
	/** with the step it was opened at, whose name it starts in */
	OpenedBuilder: { form: Form, from: Schema.Int, step: Schema.optional(Schema.String) },
	/** a step's settings opened beside the path, or (null) closed */
	OpenedStep: { step: Schema.NullOr(Schema.String) },
	EditedForm: { edit: FormEdit },
	ClickedAsText: {},
	ClickedAsForm: {},
	ClickedSave: {},
	ClosedEditor: {},
	/** Undo, after the editor's Discard: the draft it let go is open again, as it was */
	UndidDiscard: {},
	Done: { error: Schema.NullOr(Schema.String) },
	/** the webhook sample taken from the newest run's input */
	ClickedSampleFromRun: {},
	/** the fields of what a test's steps gave back, taken from its newest run */
	ClickedFieldsFromRun: {},
	/** what each step gave back, as JSON text by step id; empty when none gave fields */
	ReadOutputs: { outputs: Schema.Record(Schema.String, Schema.String) },
	/** that input, as it was read: empty when the run kept none to show */
	ReadSample: { words: Schema.String },
	Saved: { error: Schema.NullOr(Schema.String) },
	TypedTitle: { title: Schema.String },
	/** typing in the title paused: what is typed is saved, and stays in the field as typed */
	TitlePaused: {},
	/** the save a pause or leaving the field sent was not kept: `was` is the title it was typed over again */
	TitleNotKept: { was: Schema.String, error: Schema.String },
	/** the save leaving the field sent was kept: `to` is the title now */
	TitleChanged: { to: Schema.String },
	ChangedTitle: { title: Schema.String },
	ClickedArchive: {},
	/** a new one begun from this one's newest draft */
	ClickedDuplicate: {},
	CanceledArchive: {},
	ConfirmedArchive: {},
	Archived: { error: Schema.NullOr(Schema.String) },
	/** an archived one back among the others, off as it was archived */
	ClickedRestore: {},
	Restored: { error: Schema.NullOr(Schema.String) },
	/** Enter in the title: it is kept as the field is left, and a title has one line */
	EnteredTitle: {},
	/** Escape in the title: the name it has is put back */
	EscapedTitle: {},
	/** a move away while the open draft holds changes: held, to ask first */
	Leaving: { attempt: Router.Attempt },
	StayedOnDraft: {},
	LeftDraft: {},
	/** a version is saved while the address says a bot drafts it: the address lets the chat go */
	Drafted: {},
	/** the person and the automation are known: what the tab kept of an open draft is looked for */
	LookForKept: {},
	/** what the tab kept of an open draft, read: "" for none */
	ReadKept: { text: Schema.String },
	/** the open draft changed and rested: it is kept for a reload */
	KeepOpenDraft: {},
})

/**
 * An open draft as the tab keeps it while it holds changes: where it started and what it holds. A
 * reload brings it back, until it is saved, discarded or left on purpose.
 */
const KeptOpenDraft = Schema.Struct({
	from: Schema.Int,
	draft: Schema.Union([Building, Writing]),
})
const keptOpenDraftText = Schema.encodeSync(Schema.fromJsonString(KeptOpenDraft))
const keptOpenDraftFrom = Schema.decodeUnknownOption(Schema.fromJsonString(KeptOpenDraft))
/** Where the person's open draft of an automation is kept in the tab. */
const keptPlace = (id: string) => `automation-draft:${id}`

/** Discard, and its Undo: the two messages that leave Undo where it is (every other lets it go). */
const undoesOrDiscards = (message: typeof AutomationPageMessage.Type) =>
	message._tag === "ClosedEditor" || message._tag === "UndidDiscard"

/**
 * A bot asked to draft it, as the chat the address names stands: at work on it, stopped to wait
 * for its person, or never started, and why. None with no such chat of the reader's, or once it
 * rests: its draft shows as a version, or the chat says why there is none.
 */
export type Drafting =
	| { readonly _tag: "None" }
	| { readonly _tag: "Drafting"; readonly bot: string; readonly chat: string }
	| { readonly _tag: "Waiting"; readonly bot: string; readonly chat: string }
	| {
			readonly _tag: "DidNotStart"
			readonly bot: string
			readonly chat: string
			readonly why: string
	  }

const NOT_DRAFTING: Drafting = { _tag: "None" }

/** How the chat drafting it stands, as its page says it. */
export const draftingOf = (chat: BotChat | undefined): Drafting => {
	if (chat === undefined) {
		return NOT_DRAFTING
	}
	const life = chatLifeOf(chat)
	switch (life._tag) {
		case "Starting":
		case "Working": {
			return { _tag: "Drafting", bot: chat.bot, chat: chat.id }
		}
		case "Waiting": {
			return { _tag: "Waiting", bot: chat.bot, chat: chat.id }
		}
		case "NotStarted": {
			return { _tag: "DidNotStart", bot: chat.bot, chat: chat.id, why: life.why }
		}
		case "Resting": {
			return NOT_DRAFTING
		}
	}
}

type AskedToDraft = Exclude<Drafting, { readonly _tag: "None" }>

/** What the page says of a bot asked to draft it, by the bot's name. */
const draftingTitle = (drafting: AskedToDraft, bot: string): string => {
	switch (drafting._tag) {
		case "Drafting": {
			return `${bot} is drafting it…`
		}
		case "Waiting": {
			return `${bot} is waiting for you`
		}
		case "DidNotStart": {
			return `${bot}'s chat didn't start`
		}
	}
}

const draftingHint = (drafting: AskedToDraft): string => {
	switch (drafting._tag) {
		case "Drafting": {
			return "The draft shows here as a new version when it's saved. Nothing runs until a person turns a version on."
		}
		case "Waiting": {
			return "It needs you in the chat before it saves a draft. Nothing runs until a person turns a version on."
		}
		case "DidNotStart": {
			return drafting.why
		}
	}
}

/** Asks for a run of one that is on, now, and says what came of it. */
const runNow = (id: string) =>
	RunAutomationNow.make({ id }).pipe(
		Command.match({
			onSuccess: (ran) =>
				AutomationPageMessage.Ran({
					// run by hand to see it go, as a try is
					opens: ran.outcome === "admitted" ? ran.run : null,
					about: ran.outcome === "admitted" ? { run: ran.run, until: "started" } : null,
					said:
						ran.outcome === "admitted"
							? `Queued run ${ran.run.slice(ran.run.lastIndexOf(".") + 1)}.`
							: ran.outcome === "dropped"
								? `No run started: ${ran.why}`
								: "No run started.",
				}),
			onFailure: (failure: typeof Failure.Type) =>
				AutomationPageMessage.Done({ error: failureText(failure) }),
		}),
	)

/** Run now's press, held for a while after it was turned on, as the page's clock says. */
const holding = (
	press: typeof RunPress.Type,
): ReadonlyArray<Subscription.Subscription<typeof AutomationPageMessage.Type>> =>
	press._tag === "Turned"
		? [
				Subscription.make("run-held", "turned", () =>
					Stream.fromEffect(
						Effect.map(Clock.currentTimeMillis, (at) =>
							AutomationPageMessage.HeldUntil({ until: Math.floor(at) + HOLD_MS }),
						),
					),
				),
			]
		: press._tag === "Held"
			? [
					Subscription.make("run-held", press.until, (until) =>
						Stream.fromEffect(
							Effect.flatMap(Clock.currentTimeMillis, (at) =>
								Effect.as(
									Effect.sleep(Math.max(0, until - at)),
									AutomationPageMessage.Freed({ until }),
								),
							),
						),
					),
				]
			: []

const TitleField = Html.ref("AutomationPage.title", "textarea")
/** The draft written as text: it takes the caret each time it opens. */
const DefinitionField = Html.ref("AutomationPage.definition", "textarea")
const focusDefinition = HtmlCommand.Focus.make({ ref: DefinitionField }).pipe(Command.asNoop)

/** Enter keeps the title, never a second line, and Escape puts it back; a word being composed is typing. */
const titleKey = ({ key, composing }: { readonly key: string; readonly composing: boolean }) =>
	composing
		? undefined
		: key === "Enter"
			? AutomationPageMessage.EnteredTitle()
			: key === "Escape"
				? AutomationPageMessage.EscapedTitle()
				: undefined

/** How long the address before keeps working once a new one is made, as the board keeps it. */
const OVERLAP_MINUTES = HOOK_OVERLAP / 60_000

/**
 * What making a new webhook address does to the one before, asked before it is made: the board
 * keeps only a digest, so an address shown here is never shown again.
 */
const newAddressMeans = (shown: boolean) =>
	shown
		? `The address shown now won't be shown again. It keeps working for ${OVERLAP_MINUTES} minutes after the new one is made, then stops.`
		: `If it has an address already, that one keeps working for ${OVERLAP_MINUTES} minutes after the new one is made, then stops. Whatever sends to it needs the new one.`

/** What an automation that is off says of trying it: a step at a time, without turning it on. */
export const TEST_WITHOUT_TURNING_ON = "Test to here on a step tries it without turning it on."

/** What Run now on one that is off does after its run, asked before it is turned on. */
export const STAYS_ON = "It stays on after this run, until it is turned off here."

/** What archiving an automation does, asked before it is done. */
export const ARCHIVE_MEANS =
	"It is turned off and moves from the automations list to Archived, so nothing starts it again. Its versions and runs are kept, and it can be restored."

/** What an archived one's page says above its title, beside Restore. */
export const ARCHIVED_SAYS = archivedWords("automation")

/** What a test of a draft up to one step is, on the button that starts one. */
const TEST_TO_HERE =
	"Runs this version from its start and stops after this step. It sends nothing outside Kira."

/** What a test that reaches a bot step costs, said before it runs. */
const testSpends = (step: string, budget: number) =>
	`This runs the version from its start and stops after ${step}. Its bot steps act in Kira as its bot and spend model time on this workspace's key, up to this automation's ${money(budget)} a run. It sends nothing outside Kira.`

/** No draft is being written. */
const CLOSED = { _tag: "Closed" as const }

/** What a try is, beside the button that starts one. */
const TRY_SENDS = "A try sends nothing outside Kira."
const TRY_THINKS =
	"A try sends nothing outside Kira. Its bot steps still act in Kira as its bot, and spend model time."

/** Where an automation stands, as the mark before its state. */
const standingRing = (automation: Automation): Glyph =>
	ringOf(standing(automation)._tag, standingWords(automation))

/** Why a run failed, under its line; its Details are opened there, so they are above the run's link. */
const RunWhy = <M>(h: Html.H<M>, failed: RunFailed) =>
	h.div
		.attrs(sx(styles.runUnder, failed.raw.length > 0 && styles.runAbove))
		.children(RunFailure(h, failed))

/** How a run stands, as the one mark every list and page shows for it. */
export const runRing = (
	run: Pick<AutomationRun, "state" | "endedHow">,
	label: string = run.state === "ended" ? ENDED[run.endedHow ?? "done"] : run.state,
): Glyph => {
	switch (run.endedHow ?? run.state) {
		case "done":
			return { _tag: "Ring", color: signal.success, progress: 1, mark: "check", label }
		case "failed":
			return { _tag: "Ring", color: signal.danger, progress: 1, mark: "cross", label }
		case "over_budget":
			return { _tag: "Ring", color: signal.warning, progress: 1, mark: "cross", label }
		case "stopped":
		case "ended":
			return { _tag: "Ring", color: statusColor.canceled, progress: 1, mark: "slash", label }
		case "running":
			return { _tag: "Ring", color: statusColor.progress, progress: 0.5, label }
		case "waiting":
			return { _tag: "Ring", color: signal.warning, progress: 0.25, label }
		default:
			return { _tag: "Ring", color: statusColor.backlog, progress: 0, dashed: true, label }
	}
}

/**
 * What an action would have done, in a line: what it does, then each field its words leave out.
 * SEEN: a try said {"command":"MessagePost","input":{"channel":"general","body":"Hello"}}
 */
const wouldAct = (command: string, input: Schema.Json): string => {
	const said = actWords(command, input)
	const rest = isRecord(input)
		? Object.entries(input).flatMap(([field, value]) => {
				const text = typeof value === "string" ? value : JSON.stringify(value)
				return said.includes(text) ? [] : [`${field} ${text}`]
			})
		: []
	return rest.length === 0 ? said : `${said} (${rest.join(", ")})`
}

/** What a try's step would have done, in a line: "POST https://hooks.example.com/x". */
export const wouldWords = (would: Schema.Json): string => {
	if (typeof would === "string") {
		return `would run ${would}`
	}
	if (isRecord(would) && typeof would["command"] === "string") {
		return wouldAct(would["command"], would["input"] ?? null)
	}
	if (
		typeof would === "object" &&
		would !== null &&
		"url" in would &&
		typeof would["url"] === "string"
	) {
		const method =
			"method" in would && typeof would["method"] === "string" ? would["method"] : "GET"
		return `${method} ${would["url"]}`
	}
	return JSON.stringify(would)
}

/** A run made from another says which: "Retry of #3 · ", "#3 again · ". */
const madeFromWords = (triggerKey: string) => {
	const from = madeFrom(triggerKey)
	return from === null ? "" : `${from.words} · `
}

/**
 * Whether what was said of a run still holds: while the run has not moved past what was said of
 * it, and while the page has not read the run yet. What was said of no run holds until the next ask.
 */
export const stillTrue = (
	about: typeof SaidAbout.Type | null,
	runs: ReadonlyArray<{ readonly id: string; readonly state: string }>,
): boolean => {
	const run = about === null ? undefined : runs.find((each) => each.id === about.run)
	return (
		about === null ||
		run === undefined ||
		(about.until === "started" ? run.state === "queued" : run.state !== "ended")
	)
}

/** A step dragged to another place in its list: the same edit the keys make. */
const StepDrag = stepDrag<typeof AutomationPageMessage.Type>("AutomationPage.StepDrag", (edit) =>
	AutomationPageMessage.EditedForm({ edit }),
)

export const AutomationPage = Html.component({
	name: "AutomationPage",
	props: Schema.Struct({
		id: Schema.String,
		/** the chat a bot was asked to draft it in, from the address (`?drafting=`): just made so */
		drafting: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	model: Schema.Struct({
		/** what was last asked of the board from here; the next ask takes down what the last came to */
		asked: AskedSaid,
		/**
		 * The run that what was last said is about ("Queued try 1…", "Stopping run 3."), and until
		 * when it holds. The line goes once the run has moved past that, and its row says the rest.
		 * Null when what was said is about no run.
		 */
		about: Schema.NullOr(SaidAbout),
		/** the policies picked here, over each step's starting one */
		picked: Schema.Record(Schema.String, Policy),
		/** the test being asked about before it runs, since it would spend; null when none is */
		testing: Schema.NullOr(Schema.Struct({ version: Schema.Int, step: Schema.String })),
		/**
		 * The version the open draft started from (0: none yet). Its save says it replaces this
		 * one, so the board refuses it once a newer version exists. Set as the editor opens.
		 */
		from: Schema.Int,
		/** the draft being written, one way at a time: in the builder or as text; Closed when none is */
		draft: Schema.Union([Schema.TaggedStruct("Closed", {}), Building, Writing]),
		/** whether the open draft was changed since it opened: it is only here until it is saved */
		changed: Schema.Boolean,
		/** the step whose settings are open beside the path, by its id; none when null */
		step: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** a move away held while the open draft holds changes, until the person says to leave or stay */
		leaving: Schema.NullOr(Router.Attempt),
		/**
		 * A changed draft the editor's Discard let go, and the version it started from, for Undo:
		 * until another draft is opened or saved
		 */
		letGo: Schema.Union([
			Kept,
			Schema.TaggedStruct("Discarded", {
				draft: Schema.Union([Building, Writing]),
				from: Schema.Int,
			}),
		]).pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
		/** a webhook address just made, shown this once */
		address: Schema.NullOr(Schema.String),
		/** whether making a new address is being asked about before it is made */
		askingHook: Schema.Boolean,
		/**
		 * What is typed in its title, until it is kept; null when nothing is. `saw` is the title
		 * it was typed over: the one shown as the typing began, then each one a pause saved.
		 */
		// a page kept in the browser's history by an earlier build has none: nothing typed
		naming: Schema.NullOr(Schema.Struct({ words: Schema.String, saw: Schema.String })).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** whether archiving it is being asked about before it is done */
		archiving: Schema.Boolean,
		/** the state's picker, while it is open, and what is typed in it */
		picker: Schema.NullOr(Schema.Struct({ key: Schema.Literals(["state"]), query: Schema.String })),
		/** whether Run now takes a press, held a moment after it was turned on */
		press: RunPress,
		/**
		 * turning it on would make it the reader's, where it is someone else's: asked about first, with
		 * the bot picked for it (null for the first that can); null when nothing is asked
		 */
		taking: Schema.NullOr(
			Schema.Struct({
				backlog: Schema.NullOr(Backlog),
				thenRun: Schema.Boolean,
				bot: Schema.NullOr(Schema.String),
			}),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** Run now on one that is off: asked about, then turning it on to run it */
		runAsk: RunAsk.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NOT_ASKING))),
		/**
		 * Its turning on or off, while on its way: the in-between piece archiving uses
		 * (Archiving.ts), `archived` there being what was asked of `on`. The button pressed says
		 * so at once, and another press sends nothing
		 */
		turning: ArchivingField,
		/** a retry refused, and why, said under the run it was asked of until a retry is asked again */
		refused: Schema.NullOr(Schema.Struct({ run: Schema.String, text: Schema.String })),
	}),
	message: AutomationPageMessage,
	// Back, forward and a reload start no call again: nothing is on its way. An address shown once
	// is never written to the browser's history
	restore: (model) => ({
		...model,
		turning: AS_READ,
		taking: null,
		runAsk: NOT_ASKING,
		address: null,
	}),
	reads: { locale: localeSource, now: nowSource },
	queries: {
		// where a webhook is delivered: the public door, since sign-in stands in front of the app
		door: { query: GetDoor, args: () => ({}) },
		detail: { query: AutomationOf, args: ({ props }) => ({ id: props.id }) },
		// who reads it: turned on by anyone but the person it runs as, it becomes theirs
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		channels: { query: Channels, args: () => ({}) },
		secrets: { query: AutomationSecretsOf, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		// the chat the address says a bot drafts it in: read only while it says so
		chat: {
			query: BotChatGet,
			args: ({ props }) =>
				props.drafting === undefined || props.drafting === null
					? undefined
					: { id: props.drafting },
		},
		models: { query: CodeModels, args: () => ({}) },
		// a trigger's labels are said by name; archived ones too, as an issue shows them
		labels: { query: LabelsOf, args: () => ({ archived: true }) },
		// the tables a condition on a row names, archived ones too
		tables: { query: TablesOf, args: () => ({ archived: true, inDocs: true }) },
		docs: {
			query: Docs,
			args: ({ model, queries }) =>
				docsNamed(
					model.draft._tag === "Building"
						? model.draft.form.trigger
						: AsyncResult.getOrElse(queries.detail, () => undefined)?.versions[0]?.definition
								.trigger,
				),
		},
		// a trigger may be in one project, said and picked by its name
		projects: { query: Projects, args: () => ({}) },
		// a "Run another automation" step picks one by its name
		automations: { query: AutomationsOf, args: () => ({}) },
	},
})
	.make({
		init: () => ({
			asked: IDLE,
			about: null,
			from: 0,
			picked: {},
			testing: null,
			draft: CLOSED,
			letGo: KEPT,
			changed: false,
			step: null,
			leaving: null,
			address: null,
			askingHook: false,
			naming: null,
			archiving: false,
			picker: null,
			press: OPEN,
			taking: null,
			runAsk: NOT_ASKING,
			turning: AS_READ,
			refused: null,
		}),
		subscriptions: ($) => {
			const naming = $.model.naming
			const saved =
				Option.getOrUndefined(AsyncResult.value($.queries.detail))?.automation.latest ?? 0
			const drafting = $.props.drafting ?? null
			const keptKey = unsavedKey($.queries.me, keptPlace($.props.id))
			return [
				...holding($.model.press),
				// its draft saved, the address no longer says a bot is drafting it: a reload or a shared
				// link opens the page as it is
				drafting !== null &&
					saved > 0 &&
					Subscription.make("automation-drafted", drafting, () =>
						Stream.make(AutomationPageMessage.Drafted()),
					),
				// who is reading it and what it is are known: look for a draft kept from before a reload
				keptKey !== null &&
					saved > 0 &&
					Subscription.make("automation-draft-look", keptKey, () =>
						Stream.make(AutomationPageMessage.LookForKept()),
					),
				// a changed draft is kept in the tab as it rests, so a reload brings it back
				keptKey !== null &&
					$.model.changed &&
					$.model.draft._tag !== "Closed" &&
					Subscription.make(
						"automation-draft-keep",
						keptOpenDraftText({ from: $.model.from, draft: $.model.draft }),
						() => Stream.make(AutomationPageMessage.KeepOpenDraft()),
					),
				// a changed draft asks before it is left, in the app and in the browser (a reload, a closed tab)
				...($.model.changed
					? [
							Router.blocked(`automation-draft:${$.props.id}`, (attempt) =>
								AutomationPageMessage.Leaving({ attempt }),
							),
							Subscription.make("automation-draft-leave", $.props.id, () => leavePrompt),
						]
					: []),
				// a title typed in is saved when typing pauses, not only when its field is left, and at
				// once when the page is hidden
				naming !== null &&
					saveAfterPause("automation-title", naming.words, () =>
						AutomationPageMessage.TitlePaused(),
					),
				naming !== null && whenHidden(AutomationPageMessage.TitlePaused()),
				// and a reload or a closed tab is asked about while it is not kept
				naming !== null &&
					naming.words.trim() !== "" &&
					naming.words.trim() !== naming.saw &&
					Subscription.make("automation-title-leave", "", () => leavePrompt),
			]
		},
		update: ($, message) => {
			const detail = Option.getOrUndefined(AsyncResult.value($.queries.detail))
			// where this tab keeps the person's open draft of this automation, and letting it go
			const keptKey = unsavedKey($.queries.me, keptPlace($.props.id))
			const forgetKept = keptKey === null ? [] : [KeepDraft.make({ key: keptKey, text: "" })]
			const finished = (onDone: (error: string | null) => typeof AutomationPageMessage.Type) =>
				Command.match({
					onSuccess: () => onDone(null),
					onFailure: (failure: typeof Failure.Type) => onDone(failureText(failure)),
				})
			/** What turns it on now, by its kind: the live version's trigger. */
			const liveKind = detail?.versions.find((version) => version.number === detail.automation.live)
				?.definition.trigger.kind
			/** A new webhook or email address, in place of the one shown: the question about it is answered. */
			const makeHook = () => {
				if (detail === undefined) {
					return $.evolve({ askingHook: false })
				}
				const door = Option.getOrUndefined(AsyncResult.value($.queries.door))
				if (door === undefined) {
					// its address is built on the door's: unread, it would be given the wrong one
					return $.evolve({ askingHook: false, asked: { _tag: "Failed", text: DOOR_UNREAD } })
				}
				const address = door.mail
				if (liveKind === "email" && address === undefined) {
					return $.evolve({
						askingHook: false,
						asked: { _tag: "Failed", text: EMAIL_STARTS_NOTHING },
					})
				}
				return $.evolve({ askingHook: false, asked: BUSY, address: null }).run(
					MakeAutomationHook.make({
						id: detail.automation.id,
						takes:
							liveKind === "email" && address !== undefined
								? { _tag: "Email", address }
								: { _tag: "Webhook", door: door.url },
					}).pipe(
						Command.match({
							onSuccess: (address) => AutomationPageMessage.MadeHook({ address }),
							onFailure: (failure: typeof Failure.Type) =>
								AutomationPageMessage.Done({ error: failureText(failure) }),
						}),
					),
				)
			}
			/** Turns the draft to the other way of writing it, when it is written this way. */
			const turn = (from: Draft["_tag"]) => {
				const now = $.model.draft
				if (now._tag !== from) {
					return $.model
				}
				const other = turned(now)
				return "draft" in other
					? $.evolve({ draft: other.draft, asked: withoutFailure($.model.asked) }).run(
							...(other.draft._tag === "Writing" ? [focusDefinition] : []),
						)
					: $.evolve({ asked: { _tag: "Failed", text: other.refused } })
			}
			/**
			 * Turns on the version shown, with the policies picked; the state's picker closes. `thenRun`:
			 * asked for by Run now, it is run once it is on.
			 */
			const me = Option.getOrUndefined(AsyncResult.value($.queries.me))?.email.toLowerCase()
			const turnOn = (
				backlog: Backlog | null,
				thenRun: boolean,
				yes?: { readonly as: string | null },
			) => {
				const latest = detail?.automation
				// someone else's until now: what it means is asked first, once
				if (yes === undefined && detail !== undefined && takingOf(detail, me) !== null) {
					return $.evolve({
						picker: null,
						runAsk: NOT_ASKING,
						taking: { backlog, thenRun, bot: null },
					})
				}
				const to = latest === undefined ? null : archivingTo($.model.turning, latest.id, true)
				if (latest === undefined || latest.latestDigest === null || to === null) {
					return $.evolve({ picker: null, runAsk: NOT_ASKING })
				}
				// shown at once, sent once: see Archiving.ts
				return $.evolve({
					asked: withoutFailure($.model.asked),
					picker: null,
					taking: null,
					turning: to,
					runAsk: thenRun ? { _tag: "TurningOn" } : NOT_ASKING,
				}).run(
					TurnOnAutomation.make({
						id: latest.id,
						was: latest.latest,
						digest: latest.latestDigest,
						policies: $.model.picked,
						...(backlog === null ? {} : { backlog }),
						...(yes === undefined || yes.as === null ? {} : { as: yes.as }),
					}).pipe(
						finished((error) => AutomationPageMessage.TurnedOn({ error })),
						// with the page read on, so Run now shows with its hold, never after it ran out
						Command.afterRefetch(READ_BACK),
					),
				)
			}
			const turnOff = () => {
				const to =
					detail === undefined ? null : archivingTo($.model.turning, detail.automation.id, false)
				return detail === undefined || to === null
					? $.evolve({ picker: null })
					: $.evolve({ asked: withoutFailure($.model.asked), picker: null, turning: to }).run(
							TurnOffAutomation.make({ id: detail.automation.id }).pipe(
								finished((error) => AutomationPageMessage.TurnedOff({ error })),
								// with the page read off, so it never shows on again in between
								Command.afterRefetch(READ_BACK),
							),
						)
			}
			const handled = AutomationPageMessage.match(message, {
				PickedPolicy: ({ step, policy }) =>
					$.evolve({ picked: { ...$.model.picked, [step]: policy } }),
				ClickedTurnOn: ({ backlog }) => turnOn(backlog, false),
				ConfirmedTakeOver: ({ as }) =>
					$.model.taking === null
						? $.model
						: turnOn($.model.taking.backlog, $.model.taking.thenRun, { as }),
				PickedTakeOverBot: ({ bot }) =>
					$.model.taking === null ? $.model : $.evolve({ taking: { ...$.model.taking, bot } }),
				CanceledTakeOver: () => $.evolve({ taking: null }),
				// on, and asked to run by Run now: its run is asked for at once, Run now held all the same
				TurnedOn: ({ error }) =>
					error !== null
						? $.evolve({ asked: ended(error), turning: AS_READ, runAsk: NOT_ASKING })
						: $.model.runAsk._tag === "TurningOn" && detail !== undefined
							? $.evolve({
									asked: BUSY,
									press: { _tag: "Turned" },
									turning: AS_READ,
									runAsk: NOT_ASKING,
								}).run(runNow(detail.automation.id))
							: $.evolve({ asked: IDLE, press: { _tag: "Turned" }, turning: AS_READ }),
				TurnedOff: ({ error }) => $.evolve({ asked: ended(error), turning: AS_READ }),
				HeldUntil: ({ until }) =>
					$.model.press._tag === "Turned" ? $.evolve({ press: { _tag: "Held", until } }) : $.model,
				Freed: ({ until }) =>
					$.model.press._tag === "Held" && $.model.press.until === until
						? $.evolve({ press: OPEN })
						: $.model,
				ClickedTurnOff: () => turnOff(),
				OpenedState: () => $.evolve({ picker: { key: "state", query: "" } }),
				ClosedState: () => $.evolve({ picker: null }),
				TypedState: ({ query }) =>
					$.model.picker === null ? $.model : $.evolve({ picker: { ...$.model.picker, query } }),
				// the state's own picker turns it on or off, as the page's other controls do
				PickedState: ({ value }) =>
					value === "off" && detail?.automation.on === true
						? turnOff()
						: (value === "on" && detail?.automation.on === false) || value === "latest"
							? turnOn(null, false)
							: $.evolve({ picker: null }),
				// off, it is asked first whether to turn it on and run it
				ClickedRun: () =>
					detail === undefined
						? $.model
						: !detail.automation.on && takingOf(detail, me) !== null
							? turnOn(null, true)
							: !detail.automation.on
								? $.evolve({ runAsk: { _tag: "Asking" } })
								: $.model.press._tag !== "Open"
									? $.model
									: $.evolve({ asked: BUSY }).run(runNow(detail.automation.id)),
				ConfirmedTurnOnAndRun: () =>
					$.model.runAsk._tag === "Asking" ? turnOn(null, true) : $.model,
				CanceledTurnOnAndRun: () =>
					$.model.runAsk._tag === "Asking" ? $.evolve({ runAsk: NOT_ASKING }) : $.model,
				ClickedRetry: ({ run }) =>
					detail === undefined
						? $.model
						: $.evolve({ asked: BUSY, refused: null }).run(
								RetryAutomationRun.make({ id: detail.automation.id, was: run }).pipe(
									Command.match({
										onSuccess: (retried) =>
											AutomationPageMessage.Ran({
												opens: null,
												about: { run: retried.run, until: "started" },
												said: `Queued run ${retried.run.slice(retried.run.lastIndexOf(".") + 1)}, from the step that failed.`,
											}),
										// SEEN: refused while it was off, Retry did nothing to be seen by the run
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.RetryRefused({ run, text: failureText(failure) }),
									}),
								),
							),
				ClickedStop: ({ run, number }) =>
					detail === undefined
						? $.model
						: $.evolve({ asked: BUSY }).run(
								StopAutomationRun.make({ id: detail.automation.id, run }).pipe(
									Command.match({
										onSuccess: () =>
											AutomationPageMessage.Ran({
												opens: null,
												about: { run, until: "ended" },
												said: `Stopping run ${number}.`,
											}),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							),
				RetryRefused: ({ run, text }) => $.evolve({ asked: IDLE, refused: { run, text } }),
				AskedTest: ({ version, step }) =>
					$.evolve({ testing: { version, step }, asked: withoutFailure($.model.asked) }),
				CanceledTest: () => $.evolve({ testing: null }),
				ClickedTest: ({ version, step }) =>
					detail === undefined || isBusy($.model.asked)
						? $.model
						: $.evolve({ asked: BUSY, testing: null }).run(
								RunAutomationNow.make({ id: detail.automation.id, version, step }).pipe(
									Command.match({
										onSuccess: (ran) =>
											AutomationPageMessage.Ran({
												opens: ran.outcome === "admitted" ? ran.run : null,
												about:
													ran.outcome === "admitted" ? { run: ran.run, until: "started" } : null,
												said:
													ran.outcome === "admitted"
														? `Queued test ${ran.run.slice(ran.run.lastIndexOf(".") + 1)}: it stops after ${nameWords(step)} and sends nothing outside.`
														: ran.outcome === "dropped"
															? `No test started: ${ran.why}`
															: "No test started.",
											}),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							),
				ClickedTry: ({ version }) =>
					detail === undefined
						? $.model
						: $.evolve({ asked: BUSY }).run(
								RunAutomationNow.make({
									id: detail.automation.id,
									dry: true,
									...(version === null ? {} : { version }),
								}).pipe(
									Command.match({
										onSuccess: (ran) =>
											AutomationPageMessage.Ran({
												opens: ran.outcome === "admitted" ? ran.run : null,
												about:
													ran.outcome === "admitted" ? { run: ran.run, until: "started" } : null,
												said:
													ran.outcome === "admitted"
														? `Queued try ${ran.run.slice(ran.run.lastIndexOf(".") + 1)}: it sends nothing outside.`
														: ran.outcome === "dropped"
															? `No try started: ${ran.why}`
															: "No try started.",
											}),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							),
				// one is run by hand to see what it does: its own page opens as it goes, unless a changed
				// draft would be left for it. Its row links to it all the same
				Ran: ({ said, opens, about }) => {
					const told = $.evolve({ asked: { _tag: "Said", text: said }, about })
					return opens === null || $.model.changed
						? told
						: told.run(
								Router.push(
									AppRoute,
									AppRoute.AutomationRun({
										params: { id: $.props.id, number: numberOf(opens) },
									}),
								).pipe(Command.asNoop),
							)
				},
				// an address shown, or one in use, is not let go by a press: asked first, saying what goes
				ClickedMakeHook: () =>
					detail !== undefined &&
					($.model.address !== null || (liveKind !== undefined && isAddressed(liveKind)))
						? $.evolve({ askingHook: true })
						: makeHook(),
				ConfirmedMakeHook: () => makeHook(),
				CanceledMakeHook: () => $.evolve({ askingHook: false }),
				MadeHook: ({ address }) => $.evolve({ address, asked: IDLE }),
				OpenedEditor: ({ text, from }) =>
					$.evolve({
						draft: { _tag: "Writing", text },
						from,
						changed: false,
						letGo: KEPT,
						asked: withoutFailure($.model.asked),
					}).run(focusDefinition),
				TypedDefinition: ({ text }) =>
					$.model.draft._tag === "Writing"
						? $.evolve({ draft: { _tag: "Writing", text }, changed: true })
						: $.model,
				// opened at a step: its settings are open beside the path
				OpenedBuilder: ({ form, from, step }) =>
					$.evolve({
						draft: { _tag: "Building", form },
						from,
						changed: false,
						step: step ?? null,
						letGo: KEPT,
						asked: withoutFailure($.model.asked),
					}),
				// closed: focus goes back to the step's card
				OpenedStep: ({ step }) =>
					step === null && $.model.step !== null
						? $.evolve({ step: null }).run(
								HtmlCommand.Focus.make({ ref: StepCard.at($.model.step) }).pipe(Command.asNoop),
							)
						: $.evolve({ step }),
				EditedForm: ({ edit }) => {
					const now = $.model.draft
					if (now._tag !== "Building") {
						return $.model
					}
					const form = edited(now.form, edit)
					// the caret moving is no change to the draft; one a key or a chip moved takes focus
					return (
						onlyMovesCaret(edit)
							? $.evolve({ draft: { _tag: "Building", form } })
							: $.evolve({
									draft: { _tag: "Building", form },
									step: stepAfter(edit, now.form, form, $.model.step),
									changed: true,
									asked: withoutFailure($.model.asked),
								})
					).run(...focusAfter(now.form, form, edit))
				},
				ClickedAsText: () => turn("Building"),
				ClickedAsForm: () => turn("Writing"),
				// a changed draft is let go by Discard, and Undo opens it again. SEEN: Cancel dropped every
				// change with one press and nothing brought them back
				ClosedEditor: () => {
					const draft = $.model.draft
					return $.evolve({
						draft: CLOSED,
						changed: false,
						asked: withoutFailure($.model.asked),
						letGo:
							$.model.changed && draft._tag !== "Closed"
								? { _tag: "Discarded", draft, from: $.model.from }
								: KEPT,
					}).run(...forgetKept)
				},
				UndidDiscard: () => {
					const letGo = $.model.letGo
					return letGo._tag === "Discarded" && $.model.draft._tag === "Closed"
						? $.evolve({
								draft: letGo.draft,
								from: letGo.from,
								changed: true,
								letGo: KEPT,
							}).run(...(letGo.draft._tag === "Writing" ? [focusDefinition] : []))
						: $.model
				},
				ClickedSave: () => {
					if (detail === undefined || $.model.draft._tag === "Closed" || isBusy($.model.asked)) {
						return $.model
					}
					// a newer version than the draft's was saved meanwhile: this one would leave it out
					if (detail.automation.latest !== $.model.from) {
						return $.evolve({
							asked: { _tag: "Failed", text: newerSaved(detail.automation.latest) },
						})
					}
					const saved = savedOf($.model.draft)
					if ("refused" in saved) {
						return $.evolve({ asked: { _tag: "Failed", text: saved.refused } })
					}
					return $.evolve({ asked: BUSY }).run(
						SaveAutomationDraft.make({
							id: detail.automation.id,
							// the version the draft started from, not the newest read since
							was: $.model.from,
							definition: saved.definition,
						}).pipe(finished((error) => AutomationPageMessage.Saved({ error }))),
					)
				},
				Done: ({ error }) => $.evolve({ asked: ended(error) }),
				ClickedSampleFromRun: () => {
					const newest = detail?.runs.at(0)
					return newest === undefined || isBusy($.model.asked)
						? $.model
						: $.evolve({ asked: BUSY }).run(
								ReadRunInput.make({ run: newest.id }).pipe(
									Command.match({
										onSuccess: (words) => AutomationPageMessage.ReadSample({ words }),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							)
				},
				ClickedFieldsFromRun: () => {
					// a test's run if there is one, else the newest run: what its steps gave is as good a sample
					const tested = detail?.runs.find((run) => run.dry) ?? detail?.runs.at(0)
					return tested === undefined || isBusy($.model.asked)
						? $.model
						: $.evolve({ asked: BUSY }).run(
								ReadRunOutputs.make({ run: tested.id }).pipe(
									Command.match({
										onSuccess: (outputs) => AutomationPageMessage.ReadOutputs({ outputs }),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							)
				},
				ReadOutputs: ({ outputs }) =>
					Object.keys(outputs).length === 0
						? $.evolve({
								asked: ended("No step of that run gave back fields to pick from."),
							})
						: $.evolve({
								asked: IDLE,
								draft:
									$.model.draft._tag === "Building"
										? {
												_tag: "Building",
												form: edited($.model.draft.form, { _tag: "SetOutputs", outputs }),
											}
										: $.model.draft,
							}),
				ReadSample: ({ words }) =>
					words === ""
						? $.evolve({
								asked: ended("That run kept no input to show. Send one more, or paste a sample."),
							})
						: $.evolve({
								asked: IDLE,
								draft:
									$.model.draft._tag === "Building"
										? {
												_tag: "Building",
												form: edited($.model.draft.form, {
													_tag: "Set",
													field: "sample",
													value: words,
												}),
											}
										: $.model.draft,
							}),
				Saved: ({ error }) =>
					error === null
						? $.evolve({
								asked: IDLE,
								draft: CLOSED,
								changed: false,
								picked: {},
								letGo: KEPT,
							}).run(...forgetKept)
						: $.evolve({ asked: ended(error) }),
				TypedTitle: ({ title }) =>
					detail === undefined
						? $.model
						: $.evolve({
								naming: { words: title, saw: $.model.naming?.saw ?? detail.automation.title },
							}),
				ChangedTitle: ({ title }) => {
					const was = $.model.naming?.saw ?? detail?.automation.title
					const to = title.trim()
					// the field keeps what was typed until the save is answered: refused (renamed meanwhile,
					// say), the words stay, with why. SEEN: let go as it was sent, a refusal put the old
					// title back and the typed one was gone
					return was === undefined || to === "" || to === was
						? $.evolve({ naming: null })
						: $.evolve({ naming: { words: title, saw: was }, asked: BUSY }).run(
								EditAutomation.make({ id: $.props.id, field: "title", was, to }).pipe(
									Command.match({
										onSuccess: () => AutomationPageMessage.TitleChanged({ to }),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.TitleNotKept({ was, error: failureText(failure) }),
									}),
								),
							)
				},
				// a pause in typing saves it too, and leaves the field as the person has it (not over
				// someone else's newer title, nor while something else is asked: leaving the field
				// sends it then)
				TitlePaused: () => {
					const naming = $.model.naming
					if (naming === null || detail === undefined || isBusy($.model.asked)) {
						return $.model
					}
					const to = naming.words.trim()
					const was = naming.saw
					return to === "" || to === was || detail.automation.title !== was
						? $.model
						: $.evolve({ naming: { ...naming, saw: to } }).run(
								EditAutomation.make({ id: $.props.id, field: "title", was, to }).pipe(
									Command.match({
										onSuccess: () => Component.noop,
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.TitleNotKept({ was, error: failureText(failure) }),
									}),
								),
							)
				},
				TitleChanged: ({ to }) =>
					$.evolve({
						naming: (naming) =>
							naming === null
								? null
								: { words: naming.words.trim() === to ? to : naming.words, saw: to },
						asked: IDLE,
					}),
				TitleNotKept: ({ was, error }) =>
					$.evolve({
						naming: (naming) => (naming === null ? null : { ...naming, saw: was }),
						asked: ended(error),
					}),
				ClickedDuplicate: () =>
					$.run(
						Router.push(AppRoute, AppRoute.AutomationCopy({ params: { id: $.props.id } })).pipe(
							Command.asNoop,
						),
					),
				ClickedArchive: () => $.evolve({ archiving: true, asked: withoutFailure($.model.asked) }),
				CanceledArchive: () => $.evolve({ archiving: false }),
				ConfirmedArchive: () =>
					!$.model.archiving || isBusy($.model.asked)
						? $.model
						: $.evolve({ archiving: false, asked: BUSY }).run(
								EditAutomation.make({
									id: $.props.id,
									field: "archived",
									was: false,
									to: true,
								}).pipe(finished((error) => AutomationPageMessage.Archived({ error }))),
							),
				// archived, it stays here, as every record does: the notice says so, with Restore beside it
				Archived: ({ error }) => $.evolve({ asked: error === null ? IDLE : ended(error) }),
				ClickedRestore: () =>
					isBusy($.model.asked)
						? $.model
						: $.evolve({ asked: BUSY }).run(
								EditAutomation.make({
									id: $.props.id,
									field: "archived",
									was: true,
									to: false,
								}).pipe(finished((error) => AutomationPageMessage.Restored({ error }))),
							),
				// restored, it stays here: off, among the others again
				Restored: ({ error }) => $.evolve({ asked: error === null ? IDLE : ended(error) }),
				// leaving the field sends its change, which keeps the title
				EnteredTitle: () => $.run(HtmlCommand.blur(TitleField, () => Component.noop)),
				// put back before the field is left, so leaving it keeps nothing
				EscapedTitle: () =>
					$.evolve({ naming: null }).run(HtmlCommand.blur(TitleField, () => Component.noop)),
				Leaving: ({ attempt }) => $.evolve({ leaving: attempt }),
				StayedOnDraft: () => $.evolve({ leaving: null }),
				// let go of, the draft no longer holds the move, and it goes on
				LeftDraft: () =>
					$.model.leaving === null
						? $.model
						: $.evolve({ draft: CLOSED, changed: false, leaving: null }).run(
								...forgetKept,
								Router.Retry.make({ attempt: $.model.leaving }).pipe(Command.asNoop),
							),
				LookForKept: () =>
					keptKey === null || $.model.draft._tag !== "Closed" || $.model.changed
						? $.model
						: $.run(
								ReadDraft.make({ key: keptKey }).pipe(
									Command.map((text) => AutomationPageMessage.ReadKept({ text })),
								),
							),
				// only into a page with no draft open, and only what reads back as a draft
				ReadKept: ({ text }) => {
					if (text === "" || $.model.draft._tag !== "Closed" || $.model.changed) {
						return $.model
					}
					const kept = Option.getOrUndefined(keptOpenDraftFrom(text))
					return kept === undefined
						? $.model
						: $.evolve({ draft: kept.draft, from: kept.from, changed: true, letGo: KEPT })
				},
				KeepOpenDraft: () =>
					keptKey === null || !$.model.changed || $.model.draft._tag === "Closed"
						? $.model
						: $.run(
								KeepDraft.make({
									key: keptKey,
									text: keptOpenDraftText({ from: $.model.from, draft: $.model.draft }),
								}),
							),
				Drafted: () =>
					$.run(
						Router.replace(AppRoute, AppRoute.Automation({ params: { id: $.props.id } })).pipe(
							Command.asNoop,
						),
					),
			})
			// Undo after Discard lasts until the person does anything else here: then it is gone, so it
			// never brings a draft back into a page that has moved on
			return undoesOrDiscards(message)
				? handled
				: $.combine(
						() => handled,
						(at) => at.evolve({ letGo: KEPT }),
					)
		},
		head: (h) => [
			Head.title(
				Option.match(AsyncResult.value(h.queries.detail), {
					onNone: () => "Automation",
					onSome: ({ automation }) => automation.title.trim() || "Automation",
				}),
			),
		],
		view: keptDrawn((h, model) => {
			// an ask on its way holds every button until it is answered
			const busy = model.asked._tag === "Busy"
			const detail = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
			if (detail === undefined) {
				return Page(
					h,
					{ trail: [{ label: "Automations", href: automationsHref() }] },
					PageColumn(
						h,
						{ width: "reading", style: styles.column },
						AsyncResult.isFailure(h.queries.detail)
							? EmptyState(h, {
									title: "No automation like that",
									hint: "It may have been erased. The automations page lists the ones there are.",
									density: "comfortable",
									placement: "page",
								})
							: PageLoading(h, "this automation"),
					),
				)
			}
			const { automation, versions, outward, policies, runs, queueMatching: matching } = detail
			const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
			// the chat the address says a bot drafts it in, while it says so
			const drafting =
				h.props.drafting === undefined || h.props.drafting === null
					? NOT_DRAFTING
					: draftingOf(Option.getOrUndefined(AsyncResult.value(h.queries.chat)))
			// it acts and spends as one person, the one "Runs as" names, whoever runs it. Any member saves
			// a draft, runs it, stops it or puts it away; turned on by someone else, it is theirs
			const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email.toLowerCase()
			const mine = detail.runsAs !== null && me === detail.runsAs.toLowerCase()
			// a version that is not on is tried by the person it would run as. A server from before says
			// only who the automation runs as, which was the same person then
			const draftIs = detail.draftRunsAs ?? detail.runsAs
			const drafts = draftIs !== null && me === draftIs.toLowerCase()
			// archived, it is read: only Restore and Duplicate act on it
			const writes = !detail.automation.archived
			const takes = takingOf(detail, me)
			const labels = Option.getOrElse(AsyncResult.value(h.queries.labels), () => [])
			const names = namesFrom({
				people: peopleOf(h.queries.people),
				actors,
				projects: projectsOf(h.queries.projects),
				labels,
				channels: Option.getOrElse(AsyncResult.value(h.queries.channels), () => []),
				tables: Option.getOrElse(AsyncResult.value(h.queries.tables), () => []),
				docs: Option.getOrElse(AsyncResult.value(h.queries.docs), () => []),
			})
			const nameBy = nameIn(names)
			const columnsBy = (table: string) => columnsFor(names, table)
			const now = nowOf(h)
			const latest: AutomationVersion | undefined = versions.find(
				(version) => version.number === automation.latest,
			)
			const live: AutomationVersion | undefined = versions.find(
				(version) => version.number === automation.live,
			)
			// a flow of steps Kira runs itself needs no agent service: a missing host is no news for it
			const needsHost = latest === undefined ? null : (needsHostAt(latest.definition) ?? null)
			// its own address, for a live version that has one: an email's only where the workspace has a mail address
			const door = Option.getOrUndefined(AsyncResult.value(h.queries.door))
			const mailless = door !== undefined && door.mail === undefined
			const starts = live?.definition.trigger.kind
			const addressed =
				starts === undefined || !isAddressed(starts) || (starts === "email" && mailless)
					? undefined
					: ADDRESSED[starts]
			const hosted = Option.getOrElse(AsyncResult.value(h.queries.hosted), () => [])
			const choices = runsAsChoices(
				Option.getOrElse(AsyncResult.value(h.queries.bots), () => []),
				hosted,
			)
			const firstBot = firstRunsAs(choices)
			const runnable = choices.filter((bot) => bot.runs)
			// the bot it would run as once the reader turns it on: the one picked, else their first
			const takingBot = model.taking?.bot ?? firstBot
			const opened = opening(
				latest === undefined ? STARTER(firstBot) : latest.definition,
				latest?.number ?? 0,
			)
			const { draft: written } = model
			// a new draft may be opened from the version shown, as "…" offers it
			const editable = writes && written._tag === "Closed" && latest !== undefined
			// a newer version was saved while this draft was open: its save is not offered
			const outrun = written._tag !== "Closed" && automation.latest !== model.from
			const unwritten =
				written._tag === "Building" && model.asked._tag === "Failed"
					? definitionOf(written.form)
					: null
			// the reason it can't start here stands on the page; what the board would refuse for it isn't
			// offered. SEEN: Turn on, refused in the words already there, so a press changed nothing
			const stuck = hostMissing(h.queries.models, latest?.definition)
			const liveStuck = stuck && hostMissing(h.queries.models, live?.definition)
			// the version shown may be turned on: none of its problems, and not on already
			const turnable =
				latest !== undefined &&
				!stuck &&
				latest.problems.length === 0 &&
				!automation.archived &&
				!(automation.on && automation.live === latest.number)
			const nothingStarts =
				latest === undefined ? undefined : startsNothing(latest.definition.trigger)
			// a version with no problems may be tested up to a step, and a test that meets a bot spends
			const testable =
				latest !== undefined &&
				(drafts || automation.live === latest.number) &&
				latest.problems.length === 0 &&
				!automation.archived
			const spends =
				latest !== undefined &&
				Object.values(latest.definition.steps).some((step) => step.kind === "agent")
			// a draft may be tried before it is turned on: one that is not live, with no problems
			const draft =
				drafts &&
				latest !== undefined &&
				latest.problems.length === 0 &&
				latest.number !== automation.live &&
				!automation.archived
					? latest
					: undefined
			// a try sends nothing outside, but an agent step in it still thinks, and that costs
			const thinks = [automation.on ? live : undefined, draft].some(
				(version) =>
					version !== undefined &&
					Object.values(version.definition.steps).some((step) => step.kind === "agent"),
			)
			// what a try spends, said where it is picked
			const tryWords = thinks ? TRY_THINKS : TRY_SENDS
			// every quiet action waits behind one button, so the bar fits a phone with its one action
			const more = [
				...(draft === undefined
					? []
					: [
							{
								_tag: "Item" as const,
								value: "try-draft",
								label: "Try this draft",
								description: tryWords,
								disabled: busy || stuck,
							},
						]),
				...(automation.on
					? [
							{
								_tag: "Item" as const,
								value: "try",
								label: "Try it",
								description: tryWords,
								disabled: busy || liveStuck,
							},
						]
					: []),
				...(writes && written._tag === "Closed" && latest !== undefined
					? [{ _tag: "Item" as const, value: "edit", label: "Edit as a new draft" }]
					: []),
				// a new one begun from its newest draft, unsaved until its person saves it
				...(latest === undefined
					? []
					: [{ _tag: "Item" as const, value: "duplicate", label: "Duplicate" }]),
				// the same steps, run as a bot of the reader's: asked first, as turning it on is
				...(takes !== null &&
				writes &&
				!stuck &&
				latest !== undefined &&
				latest.problems.length === 0
					? [
							{
								_tag: "Item" as const,
								value: "take-over",
								label: "Take it over",
								description: "Turns it on as yours, with a bot of yours",
								disabled: busy,
							},
						]
					: []),
				...(automation.archived
					? []
					: [
							{ _tag: "Separator" as const },
							{ _tag: "Item" as const, value: "archive", label: "Archive", disabled: busy },
						]),
			]
			const morePicked = (value: string) =>
				value === "try-draft" && draft !== undefined
					? AutomationPageMessage.ClickedTry({ version: draft.number })
					: value === "try"
						? AutomationPageMessage.ClickedTry({ version: null })
						: value === "take-over"
							? AutomationPageMessage.ClickedTurnOn({ backlog: null })
							: value === "edit"
								? opened
								: value === "duplicate"
									? AutomationPageMessage.ClickedDuplicate()
									: value === "archive"
										? AutomationPageMessage.ClickedArchive()
										: undefined
			const policyOf = (step: string, fixed: boolean) =>
				model.picked[step] ??
				(automation.live === automation.latest ? policies[step] : undefined) ??
				startingPolicy("step", { fixed })
			// the version shown turns on from the state control, or the page's one action, unless a queue
			// asks first what to do with what already matches it
			const turned = turnedAway(detail.triggers)
			const asksBacklog = matching !== null && matching > 0
			const turnOn = turnable && !asksBacklog ? latest : undefined
			// where it stands, picked as an issue's status is: on (the version shown, when it may be turned
			// on), or off
			const stateRow: PickerRow<"state"> = {
				key: "state",
				field: {
					key: "state",
					label: "State",
					kind: "select",
					required: true,
					options: [
						{
							value: "on",
							label: automation.on
								? standingWords(automation)
								: turnOn === undefined
									? "On"
									: `On · version ${turnOn.number}`,
							glyph: automation.on
								? standingRing(automation)
								: ringOf("On", turnOn === undefined ? "On" : `On · version ${turnOn.number}`),
							offered: automation.on || turnOn !== undefined,
						},
						...(automation.on && turnOn !== undefined
							? [
									{
										value: "latest",
										label: `On · version ${turnOn.number}`,
										glyph: ringOf("On", `On · version ${turnOn.number}`),
									},
								]
							: []),
						{ value: "off", label: "Off", glyph: ringOf("Off", "Off") },
					],
				},
				value: automation.on ? "on" : "off",
				empty: "State",
				unset: { _tag: "Dashes" },
			}
			const facts: ReadonlyArray<Fact> = [
				...(automation.archived
					? [{ label: "State", words: "Archived", icon: "archive" as const }]
					: []),
				...(latest === undefined
					? []
					: [
							{
								label: "Starts",
								words: capitalized(triggerWords(latest.definition.trigger, nameBy, columnsBy)),
								// what starts it, by its own mark. SEEN: a clock for a webhook too
								icon: triggerIcon(latest.definition.trigger.kind),
							},
							{
								label: "Runs as",
								words: `Runs as ${runsAsWords(actors, latest.definition.bot)}`,
								icon: "bot" as const,
							},
							{
								label: "Spends at most",
								words: `At most ${money(latest.definition.budget)} a run`,
								icon: "cube" as const,
							},
							...(atOnceOf(latest.definition) === 1
								? []
								: [
										{
											label: "Runs at once",
											words: atOnceWords(latest.definition),
											icon: "activity" as const,
										},
									]),
							...(detail.spentMonth === 0
								? []
								: [
										{
											label: "Spent this month",
											words: `${money(detail.spentMonth)} spent this month`,
											icon: "cube" as const,
										},
									]),
						]),
				{
					label: "Version on",
					words:
						automation.on && automation.live !== null
							? `Version ${automation.live} is on`
							: "No version is on",
					icon: "check" as const,
				},
				...(latest === undefined
					? []
					: [
							{
								label: "Saved",
								words: `Saved by ${nameOf(actors, latest.by)} ${ago(latest.at, now)}`.trim(),
								icon: "pencil" as const,
							},
						]),
			]
			// the page's actions, last at the end: Turn on there, and once it is on, Turn off in that spot.
			// SEEN: Run now took Turn on's place, so a double click turned it on and spent a run; it sits
			// before Turn off, never under a pointer that pressed Turn on
			// its turning on or off on its way: the button pressed says so at once, in its place, and
			// takes another press without sending it again
			const turning =
				model.turning._tag === "OnItsWay" && model.turning.id === automation.id
					? model.turning.archived
						? "on"
						: "off"
					: null
			/** a test to this step is being asked about, because it spends */
			const testingAt = (step: string) =>
				model.testing?.version === latest?.number && model.testing?.step === step
			const trigger = latest?.definition.trigger
			const takesRecord = trigger?.kind === "manual" && trigger.on !== undefined
			const primary = !writes
				? []
				: automation.on
					? [
							// one that takes a record is run from that record's own menu
							!takesRecord &&
								Button(h, { size: "sm" })
									.attrs({
										disabled:
											busy || liveStuck || turning !== null || model.press._tag !== "Open"
												? ""
												: undefined,
									})
									.on("click", AutomationPageMessage.ClickedRun())
									.children("Run now"),
							Button(h, { size: "sm", emphasis: "outline" })
								.attrs({
									disabled: busy ? "" : undefined,
									"aria-busy": turning === "off" ? "true" : undefined,
								})
								.on("click", AutomationPageMessage.ClickedTurnOff())
								.children(ButtonLabel(h, turning === "off", "Turn off", "Turning off…")),
						]
					: turnOn === undefined
						? []
						: [
								// off, it asks first whether to turn it on and run it; it stands where it does once on
								!takesRecord &&
									Button(h, { size: "sm" })
										.attrs({
											disabled: busy || turning !== null ? "" : undefined,
											"aria-busy": model.runAsk._tag === "TurningOn" ? "true" : undefined,
										})
										.on("click", AutomationPageMessage.ClickedRun())
										.children("Run now"),
								Button(h, { size: "sm" })
									.attrs({
										disabled: busy ? "" : undefined,
										"aria-busy": turning === "on" ? "true" : undefined,
									})
									.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: null }))
									.children(
										ButtonLabel(
											h,
											turning === "on",
											`Turn on version ${turnOn.number}`,
											"Turning on…",
										),
									),
							]
			return Page(
				h,
				{
					// a record's page: its properties beside it, in a container narrow widths are read by
					contained: true,
					trail: [{ label: "Automations", href: automationsHref() }, { label: automation.title }],
					// the title below is the page's heading, typed into to rename it
					heading: false,
					actions: [
						more.some((entry) => entry._tag === "Item") &&
							Menu(h, {
								key: "more",
								props: {
									label: "More",
									iconOnly: true,
									emphasis: "ghost",
									size: "sm",
									align: "end",
									entries: more,
								},
								onEmit: only({ RequestedPick: ({ value }) => morePicked(value) }),
							}),
						...primary,
					],
				},
				RecordLayout(h, {
					id: automation.id,
					kind: "issue",
					// archived: put back from here, off
					banner:
						automation.archived &&
						ArchivedBanner(h, {
							what: "automation",
							restore: { pressed: AutomationPageMessage.ClickedRestore(), busy },
						}),
					head: [
						writes
							? h.textarea
									.attrs({ "aria-label": "Title", rows: "1", ...sx(record.field, record.title) })
									.value(model.naming?.words ?? automation.title)
									.ref(TitleField)
									.on("input", ({ value }) => AutomationPageMessage.TypedTitle({ title: value }))
									.on("change", ({ value }) => AutomationPageMessage.ChangedTitle({ title: value }))
									.on("keydown", titleKey, { preventDefault: true })
							: h.h1.attrs(sx(record.field, record.title)).children(automation.title),
						// whom it acts as, whoever runs it, said once, quietly
						!mine &&
							detail.runsAs !== null &&
							h.p
								.attrs(sx(styles.note))
								.children(
									`Runs as ${nameOf(actors, detail.runsAs)}, whoever runs it: it acts and spends as them. Turn it on yourself to make it yours.`,
								),
						// and, for that person, a draft someone else saved to run as themselves
						mine &&
							!drafts &&
							draftIs !== null &&
							h.p
								.attrs(sx(styles.note))
								.children(
									`Version ${automation.latest} would run as ${nameOf(actors, draftIs)}. Until it is turned on, it runs as you.`,
								),
						automation.description !== "" &&
							h.p.attrs(sx(styles.note)).children(automation.description),
					],
					main: [
						// SEEN: one the host refused turned itself off at once, and the page said only "Off"
						detail.offWhy !== null && InlineNotice(h, { tone: "danger", text: detail.offWhy }),
						// its host forgot it, and Kira made it there again: said for a week
						detail.remadeAt !== null &&
							(now ?? 0) - detail.remadeAt < REMADE_SAID_FOR &&
							InlineNotice(h, { tone: "info", text: remadeWords(detail.remadeAt, now) }),
						// not beside a refusal in the same words: Turn on and Run now say it too
						hostNotice(h.queries.models, needsHost) !== null &&
							!(
								model.asked._tag === "Failed" &&
								model.asked.text === hostNotice(h.queries.models, needsHost)
							) &&
							InlineNotice(h, {
								tone: "info",
								text: hostNotice(h.queries.models, needsHost) ?? "",
							}),
						model.asked._tag === "Failed" &&
							InlineNotice(h, { tone: "danger", text: model.asked.text }),
						outrun &&
							model.asked._tag !== "Failed" &&
							InlineNotice(h, { tone: "warning", text: newerSaved(automation.latest) }),
						// a line about a queued run follows the run: once it starts, its row says how it goes
						model.asked._tag === "Said" &&
							stillTrue(model.about, runs) &&
							InlineNotice(h, { tone: "info", text: model.asked.text }),
						// where the editor was, once its Discard let a changed draft go: Undo opens it again
						written._tag === "Closed" &&
							model.letGo._tag === "Discarded" &&
							h.div
								.attrs(sx(styles.actions))
								.children(discardedUndo(h, model.letGo, AutomationPageMessage.UndidDiscard())),
						written._tag === "Building"
							? h.section
									.attrs({ "aria-labelledby": "automation-builder", ...sx(styles.section) })
									.children(
										h.h2
											.attrs({ id: "automation-builder", ...sx(quietList.heading) })
											.children(draftHeading(model.from)),
										Builder(h, {
											form: written.form,
											names,
											projects: projectsOf(h.queries.projects),
											// never this one: a step that runs its own automation would run itself
											automations: AsyncResult.getOrElse(h.queries.automations, () => []).filter(
												(each) => each.id !== h.props.id,
											),
											people: queuePeople(h.queries.people, h.queries.bots),
											bots: choices,
											// a draft may keep the bot it runs as, whoever's it is
											heldBot:
												latest === undefined
													? undefined
													: {
															id: latest.definition.bot,
															name: runsAsWords(actors, latest.definition.bot),
														},
											channels: openChannels(
												Option.getOrElse(AsyncResult.value(h.queries.channels), () => []),
											),
											botsHref: botsYoursHref(),
											secrets: Option.getOrElse(AsyncResult.value(h.queries.secrets), () => []),
											problem: unwritten !== null && "why" in unwritten ? unwritten : null,
											edit: (edit) => AutomationPageMessage.EditedForm({ edit }),
											drag: StepDrag,
											sampleFromRun:
												runs.length > 0 ? AutomationPageMessage.ClickedSampleFromRun() : undefined,
											fieldsFromRun:
												runs.length > 0 ? AutomationPageMessage.ClickedFieldsFromRun() : undefined,
											open: model.step,
											onOpen: (step) => AutomationPageMessage.OpenedStep({ step }),
										}),
										h.div.attrs(sx(styles.actions)).children(
											Button(h, { size: "sm", tone: "primary" })
												.attrs({ disabled: busy || outrun ? "" : undefined })
												.on("click", AutomationPageMessage.ClickedSave())
												.children("Save draft"),
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", AutomationPageMessage.ClickedAsText())
												.children("Edit as text"),
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", AutomationPageMessage.ClosedEditor())
												.children(model.changed ? "Discard" : "Cancel"),
										),
									)
							: written._tag === "Writing"
								? h.section.attrs(sx(styles.section)).children(
										h.label
											.attrs({ for: "automation-definition", ...sx(quietList.heading) })
											.children(draftHeading(model.from)),
										Textarea(h)
											.ref(DefinitionField)
											.attrs({
												id: "automation-definition",
												spellcheck: "false",
												...sx(styles.editor),
											})
											.value(written.text)
											.on("input", ({ value }) =>
												AutomationPageMessage.TypedDefinition({ text: value }),
											),
										h.div.attrs(sx(styles.actions)).children(
											Button(h, { size: "sm", tone: "primary" })
												.attrs({ disabled: busy || outrun ? "" : undefined })
												.on("click", AutomationPageMessage.ClickedSave())
												.children("Save draft"),
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", AutomationPageMessage.ClickedAsForm())
												.children("Edit in the builder"),
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", AutomationPageMessage.ClosedEditor())
												.children(model.changed ? "Discard" : "Cancel"),
										),
									)
								: latest === undefined
									? [
											// with no version yet, a bot drafting it from plain words is a first way in;
											// while one is at work on it, its chat is the way to it, and it isn't asked again
											writes &&
												drafting._tag !== "Drafting" &&
												drafting._tag !== "Waiting" &&
												PlainWordsDraft(h, {
													key: "plain-words",
													props: { id: automation.id, title: automation.title, was: 0 },
												}),
											writes
												? drafting._tag === "None"
													? EmptyState(h, {
															title: "No draft yet",
															hint: "A bot can save one, or write one here. Nothing runs until a person turns a version on.",
															density: "comfortable",
															actions: Button(h, { size: "sm" })
																.on("click", opened)
																.children("Write a draft"),
														})
													: EmptyState(h, {
															title: draftingTitle(
																drafting,
																hosted.find((bot) => bot.id === drafting.bot)?.name ?? "Your bot",
															),
															hint: draftingHint(drafting),
															density: "comfortable",
															actions: [
																ButtonLink(h, botChatHref(drafting.chat), { size: "sm" }).children(
																	"Open the chat",
																),
																Button(h, { size: "sm", emphasis: "ghost" })
																	.on("click", opened)
																	.children("Write a draft"),
															],
														})
												: EmptyState(h, {
														title: "No draft yet",
														hint: "Nothing runs until the person it runs as saves a draft and turns it on.",
														density: "comfortable",
													}),
										]
									: [
											latest.outside &&
												InlineNotice(h, {
													tone: "warning",
													text: "A bot its person doesn't trust wrote this version. Read every step before turning it on.",
												}),
											h.section
												.attrs({ "aria-labelledby": "version", ...sx(styles.section) })
												.children(
													h.div.attrs(sx(styles.versionHead)).children(
														h.h2
															.attrs({ id: "version", ...sx(quietList.heading) })
															.children(
																`Version ${latest.number}${automation.live === latest.number && automation.on ? " · on" : ""}`,
															),
														// SEEN: with version 1 on, a saved version 2 was turned on only from the State
														// menu, which nothing said
														automation.on &&
															turnOn !== undefined &&
															Button(h, { size: "sm" })
																.attrs({ disabled: busy || turning !== null ? "" : undefined })
																.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: null }))
																.children(`Turn on version ${turnOn.number}`),
													),
													latest.problems.length > 0 &&
														InlineNotice(h, {
															tone: "danger",
															// what is wrong with a step is said on the step, below
															text: `It can't be turned on yet: ${
																latest.problems
																	.filter((problem) => problem.step === null)
																	.map((problem) => problem.why)
																	.join(" ") ||
																`${latest.problems.length} ${latest.problems.length === 1 ? "step needs" : "steps need"} fixing.`
															}`,
														}),
													// one saved while there still were: its problems were found then, and none was
													latest.problems.length === 0 &&
														nothingStarts !== undefined &&
														InlineNotice(h, { tone: "warning", text: nothingStarts }),
													latest.definition.trigger.kind === "email" &&
														mailless &&
														InlineNotice(h, { tone: "warning", text: EMAIL_STARTS_NOTHING }),
													latest.definition.budget === 0 &&
														InlineNotice(h, {
															tone: "warning",
															text: "Its budget is 0¢, so a run that spends anything is stopped. Give it one in a new draft.",
														}),
													// SEEN by the owner: the steps were rows in one box, with nothing saying what
													// starts them. As the kit's flow diagram draws a workflow: what starts it on the
													// first card, each step a card under it, a line from each to the next
													VersionFlow(h, {
														version: latest,
														starts: capitalized(
															triggerWords(latest.definition.trigger, nameBy, columnsBy),
														),
														titled: (id) =>
															AsyncResult.getOrElse(h.queries.automations, () => []).find(
																(each) => each.id === id,
															)?.title,
														face: (id) =>
															BotFace(h, {
																bot: hosted.find((bot) => bot.id === id) ?? { id, emoji: "" },
															}),
														// a new draft may be opened: its name opens it at this step
														title: editable
															? ({ name, called }) =>
																	h.button
																		.attrs({
																			type: "button",
																			"aria-label": `Change ${called}`,
																			...sx(flow.title, styles.openStep),
																		})
																		.on("click", opening(latest.definition, latest.number, name))
																		.children(called)
															: undefined,
														end: ({ name, kind, called, bare, number }) =>
															testable &&
															STOPS_AFTER.has(kind) &&
															// what comes after the step tested isn't run, so it needs nothing here
															!hostMissing(h.queries.models, upTo(latest.definition, name)) &&
															!testingAt(name) &&
															Button(h, { size: "sm", emphasis: "ghost", style: styles.end })
																.attrs({
																	disabled: busy ? "" : undefined,
																	"aria-label": `Test to ${bare ? `step ${number}` : called}`,
																	title: TEST_TO_HERE,
																})
																.on(
																	"click",
																	// one with a bot step on its way spends: asked about first
																	spends
																		? AutomationPageMessage.AskedTest({
																				version: latest.number,
																				step: name,
																			})
																		: AutomationPageMessage.ClickedTest({
																				version: latest.number,
																				step: name,
																			}),
																)
																.children("Test to here"),
														after: ({ name, called }) =>
															testable &&
															testingAt(name) &&
															h.div
																.attrs({
																	role: "group",
																	"aria-label": `Test to ${called}`,
																	...sx(styles.test),
																})
																.children(
																	h.p
																		.attrs(sx(styles.note))
																		.children(testSpends(called, latest.definition.budget)),
																	h.div.attrs(sx(styles.actions)).children(
																		Button(h, { size: "sm" })
																			.attrs({ disabled: busy ? "" : undefined })
																			.on(
																				"click",
																				AutomationPageMessage.ClickedTest({
																					version: latest.number,
																					step: name,
																				}),
																			)
																			.children("Run the test"),
																		Button(h, { size: "sm", emphasis: "ghost" })
																			.on("click", AutomationPageMessage.CanceledTest())
																			.children("Cancel"),
																	),
																),
													}),
												),
											// another way to write the next version, after the one there is
											writes &&
												PlainWordsDraft(h, {
													key: "plain-words",
													props: {
														id: automation.id,
														title: automation.title,
														was: latest.number,
														runsAs: latest.definition.bot,
													},
												}),
											addressed !== undefined &&
												h.section.attrs(sx(styles.section)).children(
													h.h2.attrs(sx(quietList.heading)).children(addressed.heading),
													model.address === null
														? h.p.attrs(sx(styles.note)).children(addressed.says)
														: h.div.children(
																Input(h)
																	.attrs({ "aria-label": addressed.label, readonly: "" })
																	.value(model.address),
																h.p
																	.attrs(sx(styles.note))
																	.children(
																		"Copy it now: Kira keeps only a digest, and won't show it again.",
																	),
															),
													writes &&
														h.div.attrs(sx(styles.actions)).children(
															Button(h, { size: "sm", emphasis: "ghost" })
																.attrs({ disabled: busy ? "" : undefined })
																.on("click", AutomationPageMessage.ClickedMakeHook())
																.children("Make a new address"),
														),
													// what a new address does to the one before, said before it is made
													ConfirmDialog(h, {
														key: "new-hook-address",
														open: model.askingHook,
														title: "Make a new address?",
														description: newAddressMeans(model.address !== null),
														confirmLabel: "Make a new address",
														onCancel: AutomationPageMessage.CanceledMakeHook(),
														onConfirm: AutomationPageMessage.ConfirmedMakeHook(),
													}),
												),
											runs.length > 0 &&
												h.section.attrs(sx(styles.section)).children(
													h.h2.attrs(sx(quietList.heading)).children("Runs"),
													h.ol.attrs({ "aria-label": "Runs", ...sx(quietList.list) }).children(
														runs.map((run) =>
															h.li
																.key(run.id)
																.attrs({
																	"aria-label": `Run ${run.number} ${run.state === "ended" ? (run.endedHow ?? "ended") : run.state}`,
																	...sx(styles.run),
																})
																.children(
																	// its line, then why it failed under it at full width. SEEN: kept in the line, it
																	// was squeezed beside it, and cut off at 390 wide
																	h.div.attrs(sx(quietList.row, styles.runRow)).children(
																		h.span
																			.attrs(sx(styles.glyph))
																			.children(GlyphView(h, runRing(run))),
																		h.a
																			.attrs({
																				href: automationRunHref(automation.id, run.number),
																				...sx(styles.runName, styles.runOpens),
																			})
																			.children(
																				// a test says where it stopped: the steps after it didn't run because it was a test
																				`Run ${run.number}${run.only !== null ? ` · test to ${stepCalled(latest.definition, run.only)}` : run.dry ? " · try" : ""}`,
																			),
																		h.span
																			.attrs(sx(quietList.title, styles.kind))
																			.children(
																				`${madeFromWords(run.triggerKey)}${causeWords(run.cause)} · for ${nameOf(actors, run.forPerson)}${run.spent > 0 ? ` · ${money(run.spent)} of ${money(run.budget)}` : ""}${run.outside ? " · outside" : ""}`,
																			),
																		h.span
																			.attrs(sx(quietList.state))
																			.children(ago(run.createdAt, now)),
																		writes &&
																			goesOn(run, me, detail) === "retry" &&
																			run.endedHow === "failed" &&
																			Button(h, {
																				size: "sm",
																				emphasis: "ghost",
																				style: styles.runAbove,
																			})
																				.attrs({
																					disabled: busy ? "" : undefined,
																					"aria-label": `Retry run ${run.number}`,
																					title:
																						retrySendsAgain(
																							versions.find(
																								(version) => version.number === run.version,
																							)?.definition.steps,
																						) ?? undefined,
																				})
																				.on(
																					"click",
																					AutomationPageMessage.ClickedRetry({ run: run.id }),
																				)
																				.children("Retry"),
																		writes &&
																			run.state !== "ended" &&
																			Button(h, {
																				size: "sm",
																				emphasis: "ghost",
																				style: styles.runAbove,
																			})
																				.attrs({
																					disabled: busy ? "" : undefined,
																					"aria-label": `Stop run ${run.number}`,
																				})
																				.on(
																					"click",
																					AutomationPageMessage.ClickedStop({
																						run: run.id,
																						number: run.number,
																					}),
																				)
																				.children("Stop"),
																	),
																	run.result !== null &&
																		run.result.length > 0 &&
																		h.p
																			.attrs({
																				"aria-label": `What try ${run.number} would have sent`,
																				...sx(styles.sentence, styles.runUnder),
																			})
																			.children(
																				run.result
																					.map(
																						(each) =>
																							`${capitalized(stepCalled(latest.definition, each.step))}: ${wouldWords(each.would)}`,
																					)
																					.join(" · "),
																			),
																	// why it failed, as the host said it, or why it never reached the host
																	run.endedHow === "failed" &&
																		run.why !== null &&
																		RunWhy(
																			h,
																			runFailed(
																				{ why: run.why, inKira: run.inKira },
																				versions.find((version) => version.number === run.version)
																					?.definition.steps,
																			),
																		),
																	// a run a filter stopped is done: it says where
																	run.endedHow === "done" &&
																		filteredWords(
																			versions.find((version) => version.number === run.version)
																				?.definition,
																			run.why,
																		) !== null &&
																		h.p
																			.attrs(sx(styles.note, styles.runUnder))
																			.children(
																				filteredWords(
																					versions.find((version) => version.number === run.version)
																						?.definition,
																					run.why,
																				) ?? "",
																			),
																	// a retry refused, said by the run it was asked of
																	model.refused?.run === run.id &&
																		h.p
																			.attrs({ role: "alert", ...sx(styles.why, styles.runUnder) })
																			.children(model.refused.text),
																),
														),
													),
													// the newest are here; the list has them all, and its filters
													h.p.attrs(sx(styles.sentence)).children(
														h.a
															.attrs({
																href: automationRunsHref({ automation: automation.id }),
																...sx(styles.runLink),
															})
															.children("All its runs"),
													),
												),
											turned.length > 0 &&
												h.section
													.attrs(sx(styles.section))
													.children(
														h.h2.attrs(sx(quietList.heading)).children("Did not start"),
														TurnedAwayList(h, turned, now),
													),
											versions.length > 1 &&
												h.section.attrs(sx(styles.section)).children(
													h.h2.attrs(sx(quietList.heading)).children("Versions"),
													h.ol.attrs({ "aria-label": "Versions", ...sx(quietList.list) }).children(
														versions.map((version) =>
															h.li
																.key(String(version.number))
																.attrs(sx(quietList.row))
																.children(
																	h.a
																		.attrs({
																			href: automationVersionHref(automation.id, version.number),
																			...sx(styles.runName, styles.runLink),
																		})
																		.children(`Version ${version.number}`),
																	h.span
																		.attrs(sx(quietList.title, styles.kind))
																		.children(
																			`${nameOf(actors, version.by)}${version.number === automation.live ? " · on" : ""}${version.problems.length > 0 ? ` · ${version.problems.length} to fix` : ""}`,
																		),
																	h.span.attrs(sx(quietList.state)).children(ago(version.at, now)),
																),
														),
													),
												),
										],
						// the writer's own keys, whichever way the draft is being written
						writes && AutomationSecretsSection(h, { key: "secrets" }),
						ConfirmDialog(h, {
							key: "leave-draft",
							open: model.leaving !== null,
							title: "Leave without saving this draft?",
							description:
								"Its changes go if you leave. The versions already saved stay as they are.",
							confirmLabel: "Leave",
							onCancel: AutomationPageMessage.StayedOnDraft(),
							onConfirm: AutomationPageMessage.LeftDraft(),
						}),
						// Run now on one that is off: turned on, then run, or nothing
						turnOn !== undefined &&
							ConfirmDialog(h, {
								key: "turn-on-and-run",
								open: model.runAsk._tag === "Asking",
								title: `Turn on version ${turnOn.number} and run it now?`,
								description: STAYS_ON,
								confirmLabel: "Turn on and run",
								onCancel: AutomationPageMessage.CanceledTurnOnAndRun(),
								onConfirm: AutomationPageMessage.ConfirmedTurnOnAndRun(),
							}),
						// turning it on makes it act and spend as the reader, where it was someone else's
						ConfirmDialog(h, {
							key: "take-over",
							open: model.taking !== null,
							title: `Turn on ${automation.title} as yours?`,
							description: [
								takingOverMeans(
									takes === null || takes.from === null ? null : nameOf(actors, takes.from),
								),
								...(model.taking?.thenRun === true ? [STAYS_ON] : []),
							].join(" "),
							body:
								takes?.picks !== true
									? []
									: [
											runnable.length > 0
												? FormField(h, { id: "take-over-bot", label: "Runs as" }, (attrs) =>
														Select(h, { size: "sm" })
															.attrs(attrs)
															.value(takingBot)
															.on("change", ({ value }) =>
																AutomationPageMessage.PickedTakeOverBot({ bot: value }),
															)
															.children(
																runnable.map((bot) =>
																	h.option
																		.key(bot.id)
																		.attrs({
																			value: bot.id,
																			selected: bot.id === takingBot ? "" : undefined,
																		})
																		.children(bot.name),
																),
															),
													)
												: h.p
														.attrs(sx(styles.note))
														.children(
															"None of your bots can run it now. ",
															h.a
																.attrs({ href: botsYoursHref() })
																.children("Make or resume one under Bots"),
															", then turn it on.",
														),
										],
							confirmDisabled: takes?.picks === true && takingBot === "",
							confirmLabel:
								model.taking?.thenRun === true ? "Turn on and run" : "Turn it on as mine",
							onCancel: AutomationPageMessage.CanceledTakeOver(),
							onConfirm: AutomationPageMessage.ConfirmedTakeOver({
								as: takes?.picks === true ? takingBot : null,
							}),
						}),
						ConfirmDialog(h, {
							key: "archive-automation",
							open: model.archiving,
							title: `Archive ${automation.title}?`,
							description: ARCHIVE_MEANS,
							confirmLabel: "Archive",
							onCancel: AutomationPageMessage.CanceledArchive(),
							onConfirm: AutomationPageMessage.ConfirmedArchive(),
						}),
					],
					// what it is, as an issue's properties are: where it stands acts, the rest is read
					side: [
						PropertyPickers(h, {
							rows: automation.archived ? [] : [stateRow],
							state: model.picker,
							messages: {
								opened: () => AutomationPageMessage.OpenedState(),
								closed: AutomationPageMessage.ClosedState(),
								typed: (query) => AutomationPageMessage.TypedState({ query }),
								picked: (value) => AutomationPageMessage.PickedState({ value }),
							},
							look: "rows",
							after: [
								// what turning it on will do, quiet under the state that does it
								...(written._tag === "Closed" && turnable
									? [
											h.p
												.key("turning-on")
												.attrs(sx(styles.stateNote))
												.children(
													outward.length === 0
														? "None of its steps reach outside Kira."
														: "Each step that reaches outside: let every run go ahead, or have each run wait for approval.",
												),
										]
									: []),
								// off, with a version to turn on: no Run now until it is, and a step can be tried before
								...(!automation.on && turnOn !== undefined
									? [
											h.p
												.key("test-without-on")
												.attrs(sx(styles.stateNote))
												.children(TEST_WITHOUT_TURNING_ON),
										]
									: []),
								...facts.map((fact) => PropertyFact(h, fact, "rows")),
							],
						}),
						writes &&
							detail.runsAs !== null &&
							me !== undefined &&
							latest !== undefined &&
							AutomationHandOver(h, {
								key: `hand-over:${automation.id}`,
								props: { id: automation.id, title: automation.title, runsAs: detail.runsAs, me },
							}),
						// what turning it on decides, by the state control and the page's action that do it
						written._tag === "Closed" &&
							turnable &&
							(outward.length > 0 || asksBacklog) &&
							h.section.attrs({ "aria-label": "Turning it on", ...sx(styles.side) }).children(
								outward.map((each) =>
									h.div
										.key(each.step)
										.attrs(sx(styles.outward))
										.children(
											h.span.attrs(sx(styles.stepWords)).children(
												h.span
													.attrs({
														title: `${capitalized(stepCalled(latest.definition, each.step))} · ${each.kind}`,
														...sx(styles.stepName),
													})
													.children(
														`${capitalized(stepCalled(latest.definition, each.step))} · ${each.kind}`,
													),
												h.span
													.attrs(sx(styles.note))
													.children(
														each.fixed
															? "Nothing is filled in at run time"
															: "Some inputs are filled in at run time",
													),
											),
											Select(h, { size: "sm" })
												.attrs({ "aria-label": `${nameWords(each.step)}: each run` })
												.value(policyOf(each.step, each.fixed))
												.on("change", ({ value }) =>
													AutomationPageMessage.PickedPolicy({
														step: each.step,
														policy: Schema.is(OutwardPolicy)(value) ? value : "ask",
													}),
												)
												.children(
													...OutwardPolicy.literals.map((policy) =>
														h.option
															.key(policy)
															.attrs({
																value: policy,
																selected:
																	policyOf(each.step, each.fixed) === policy ? "" : undefined,
															})
															.children(POLICY_WORDS[policy]),
													),
												),
											!each.fixed && policyOf(each.step, each.fixed) === "always"
												? h.p
														.attrs({ ...sx(styles.note), role: "alert" })
														.children(
															"Always allow sends it even when its words came from outside Kira, with nobody asked.",
														)
												: h.div.attrs({ hidden: "" }),
										),
								),
								asksBacklog &&
									// the column beside the automation is narrow: one answer under the other
									h.div.attrs(sx(styles.backlog)).children(
										h.p
											.attrs(sx(styles.state))
											.children(
												`${matching} ${matching === 1 ? "record matches" : "records match"} its queue now.${matching > queueMostOf(latest.definition) ? ` That is more than ${queueMostOf(latest.definition)}, so only new ones are worked unless you say so.` : ""}`,
											),
										Button(h, {
											size: "sm",
											emphasis: matching > queueMostOf(latest.definition) ? "ghost" : "solid",
										})
											.attrs({ disabled: busy ? "" : undefined })
											.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: "work" }))
											.children(
												`Turn on and work ${matching === 1 ? "this one" : `these ${matching}`} too`,
											),
										Button(h, {
											size: "sm",
											emphasis: matching > queueMostOf(latest.definition) ? "solid" : "ghost",
										})
											.attrs({ disabled: busy ? "" : undefined })
											.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: "only_new" }))
											.children("Turn on for only new ones from now"),
									),
							),
					],
				}),
			)
		}),
	})
	.pipe(Component.provide(keptDraftLayer))
