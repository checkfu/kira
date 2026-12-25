import { appNameOf } from "@kira/board/Connections"
import { withAccount } from "./bots/AccountNames.ts"
import type { ApiOperation } from "@kira/board/ApiAutomation"
import { an, NODES_MOST } from "@kira/board/Automations"
import { WebhookSample } from "@kira/board/WebhookSamples"
import { EVENT_RECORDS } from "@kira/board/AutomationEvents"
import { RunOn } from "@kira/board/AutomationHere"
import * as stylex from "@stylexjs/stylex"
import { HookAddress } from "./HookAddress.ts"
import type { RunsAsChoice } from "./RunsAs.ts"
import { Schema } from "effect"
import {
	actionOfText,
	actionSchemaOf,
	samplesOf,
	toolFieldsOf,
	toolInputText,
	unfilledOf,
} from "./AutomationToolForms.ts"
import { secretRef, secretsIn } from "@kira/board/SecretRefs"
import type { NewSecret } from "@kira/board/SecretRefs"
import type { WebhookVerification } from "@kira/board/AutomationDefinition"
import {
	NO_SIGNATURE_CHECK,
	VERIFY_TOLERANCE,
	WEBHOOK_VERIFY_WORDS,
} from "@kira/board/AutomationDefinition"
import type { ToolAction, ToolField } from "./AutomationToolForms.ts"
import { SigningSecretForm } from "./AutomationSigningSecret.ts"
import type { SigningSecretNeeds } from "./AutomationSigningSecret.ts"
import { Command } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { eventPicked, fieldChoices, isWaiting, startsEntries } from "./AutomationEventPick.ts"
import type { Form, FormEdit, FormKind, FormStep, FormTrigger, Within } from "./AutomationForm.ts"
import {
	ADDABLE,
	LOOPED,
	caretKey,
	cronAt,
	cronPicked,
	STEP_UI,
	nameWords,
	OFTEN,
	oftenOf,
	recordOf,
	startedFields,
	stepFieldsBefore,
	itemFields,
	stepsBefore,
	usersOf,
	zoneOf,
} from "./AutomationForm.ts"
import type { NamedStep } from "./AutomationSteps.ts"
import { actionsOf, actWords, CATALOG, CATALOG_APPS, catalogAction } from "@kira/board/ActCatalog"
import {
	choiceWords,
	actFieldsOf,
	cellField,
	cellLabel,
	cellsOfColumns,
	cellsWritten,
	oneRow,
	rowTable,
	MESSAGE_PLACES,
	messageLayout,
	placeIn,
	fieldText,
	inputOf,
	pickedValue,
	picksOf,
	withItem,
} from "./AutomationActForm.ts"
import { WAIT_UNIT_WORDS, WAIT_UNITS, waitParts, waitWords } from "./AutomationWait.ts"
import type { WaitUnit } from "./AutomationWait.ts"
import { PillField, pillFocus, saidBy } from "./AutomationPillField.ts"
import { spokenOf } from "./AutomationPills.ts"
import { dragSort, dragSortAttrs } from "./ui/uicontext/components/DragSort.ts"
import { actionGives, inserted, sampleFields } from "./AutomationSample.ts"
import { BranchColumns } from "./AutomationBranchView.ts"
import { APP_ICONS } from "./AutomationCatalog.ts"
import { stepEntries, stepPicked } from "./AutomationStepPick.ts"
import { AutomationPick, heldProblem } from "./AutomationPick.ts"
import type { Pickable } from "./AutomationPick.ts"
import { branchesHeld, isLooped, locate, stepNumbers, stepsIn } from "./AutomationFormPaths.ts"
import { chatPicked, chatPickedBy } from "./AutomationChatPick.ts"
import { ConditionsPart } from "./AutomationConditions.ts"
import { columnChoices, columnsIn, tablePicked, tablePickedBy } from "./AutomationRowPick.ts"
import type { NamedThing, Names } from "./AutomationNames.ts"
import { PaceFields } from "./AutomationPaceFields.ts"
import { TellsFields } from "./AutomationTells.ts"
import { pathsIn, pathWords } from "./AutomationSteps.ts"
import { WebHeadersFields } from "./WebHeadersFields.ts"
import { DatePart } from "./AutomationDatePart.ts"
import { WaitedPart } from "./AutomationWaited.ts"
import { QueuePart } from "./AutomationQueuePart.ts"
import type { QueueNeeds } from "./AutomationQueuePart.ts"
import { modelChoices, modelLabel } from "./Code.ts"
import { cronWords, listed } from "./ScheduleWords.ts"
import { cronFault, cronFaultWords, isZone } from "@kira/board/Cron"
import { flow, FlowHead, stepIcon, stepTint, triggerIcon } from "./AutomationFlow.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { scheduleEnded } from "@kira/board/AutomationSchedule"
import { localOf } from "./OnceMoment.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { Sheet } from "./ui/uicontext/components/Sheet.ts"
import { field as kit, Input, Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { AppRoute } from "./routes.ts"

// An automation's draft as the path a run takes: what starts it at the top, a line down through each
// step, a "+" on the line between two to add one there, and below it each run's bot and budget.
// Each change is a FormEdit the page applies; the page saves what it says.

/** Each step's name field, by its step's id. */
const StepName = Html.ref("AutomationBuilder.stepName", "input")

/** Each step's card, by its step's id: its settings' close puts focus back on it. */
export const StepCard = Html.ref("AutomationBuilder.stepCard", "button")

/**
 * The mount that hears a step dragged to another place in its list. A page makes its own once, with
 * the message that carries an edit: the drop is the same edit the keys make.
 */
export const stepDrag = <M>(name: string, edited: (edit: FormEdit) => M) =>
	dragSort(name, (event) =>
		event.phase === "drop"
			? edited({ _tag: "MoveStepBefore", step: event.item, before: event.before, zone: event.zone })
			: undefined,
	)

/** The mount a page gives the builder, for a step dragged. */
type StepDragMount<M> = ReturnType<typeof stepDrag<M>>

/**
 * What a page runs after an edit: a step moved keeps the focus, whichever way it was moved, and a
 * text field's caret that a key or a chip moved is put back.
 */
export const focusAfter = (before: Form, after: Form, edit: FormEdit) => {
	const step =
		edit._tag === "MoveStepBefore"
			? after.moved?.step
			: edit._tag === "UndoMove"
				? before.moved?.step
				: undefined
	return step === undefined
		? pillFocus(after, edit)
		: [HtmlCommand.Focus.make({ ref: StepCard.at(step) }).pipe(Command.asNoop)]
}

const styles = stylex.create({
	builder: { display: "flex", flexDirection: "column", gap: space.lg },
	part: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		margin: 0,
		padding: 0,
		borderStyle: "none",
		minWidth: 0,
	},
	/** a part's name, as a form's field label reads */
	legend: { padding: 0, fontSize: font.sm, fontWeight: weight.medium, color: color.fg },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	grow: { flexGrow: 1, flexBasis: "10rem", inlineSize: "auto", minInlineSize: "8rem" },
	/** a control as wide as what it says, in a line of them */
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	then: { margin: 0, fontSize: font.xs, color: color.muted },
	up: { transform: "rotate(180deg)" },
	/** a prompt grows with what is written in it */
	prose: { fieldSizing: "content", minBlockSize: "3lh", maxBlockSize: "24lh", resize: "none" },
	code: {
		fieldSizing: "content",
		minBlockSize: "4lh",
		maxBlockSize: "24lh",
		resize: "none",
		fontFamily: "ui-monospace, monospace",
		fontSize: font.sm,
	},
	/**
	 * Each run's fields: as many to a line as fit the column at 12rem each, sharing it, one under
	 * another on a phone. SEEN: in a wrapping row the third pushed past the card's edge at desktop
	 * width, its label as long as a line.
	 */
	runs: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 12rem), 1fr))",
		alignItems: "end",
		gap: space.sm,
	},
	/** a field in a grid's column: never wider than it */
	cell: { minInlineSize: 0 },
	/** what a try resolved, as JSON: as it is written, never a control over it */
	said: { margin: 0, fontFamily: "ui-monospace, monospace", fontSize: font.xs },
	/** the cron line, behind its own disclosure: the schedule is said in words above it */
	advanced: { display: "flex", flexDirection: "column", gap: space.sm },
	advancedSummary: {
		inlineSize: "fit-content",
		fontSize: font.sm,
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
	/** a card's title, which opens the step's settings: pressed or dragged anywhere on the card */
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
		"::after": { content: '""', position: "absolute", inset: 0, borderRadius: corner.card },
	},
	/** a link inside the settings: said in the line's words, underlined as a link reads */
	link: {
		color: "inherit",
		textDecorationLine: { default: "underline", ":hover": "none" },
		textUnderlineOffset: 3,
	},
	/** what a step does, in a line, under its head */
	summary: {
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
		overflowWrap: "anywhere",
		whiteSpace: "pre-line",
	},
	/** the settings in the panel: one column of fields */
	panel: { display: "flex", flexDirection: "column", gap: space.md },
	/** the panel's own actions: kind, and where the step goes */
	// on one line: the kind gives way, so at 390 its move and remove stay beside it
	panelTools: { display: "flex", alignItems: "center", gap: space.sm },
	panelKind: { inlineSize: "auto", minInlineSize: 0, flexShrink: 1, textOverflow: "ellipsis" },
})

/** Said beside a request's retries, and where they would be for one that has none. */
export const ONLY_GET_AGAIN =
	"Only a GET is tried again if it fails: the agent service sends any other request once."

interface BuilderOptions<M> {
	readonly form: Form
	/** what a condition picks by name and keeps as its id */
	readonly names: Names
	/** the workspace's projects: an event may be one in a project, kept as its id */
	readonly projects: ReadonlyArray<{
		readonly id: string
		readonly title: string
		readonly archived: boolean
	}>
	/** everyone and every bot a queue's records may be of, by the id the record keeps */
	readonly people: ReadonlyArray<{ readonly id: string; readonly name: string }>
	/** the bot it runs as already, named: one of someone else's may stay, for them to turn on */
	readonly heldBot?: { readonly id: string; readonly name: string } | undefined
	/** the person's bots, each named for what it is, with whether it can run an automation now */
	readonly bots: ReadonlyArray<RunsAsChoice>
	/** where a person makes a bot, when none of theirs can run one */
	readonly botsHref: string
	/** the person's bots are not read yet: none is said to be unable to run one until they are */
	readonly readingBots?: boolean
	/** the channels everyone reads, to tell how a run ends in */
	readonly channels: ReadonlyArray<{ readonly id: string; readonly name: string }>
	/** the person's automation secrets, by name: a webhook's check and a web step's headers sign with one */
	readonly secrets: ReadonlyArray<NewSecret>
	/** the workspace's automations but this one: a "Run another automation" step picks from the ones that are on */
	readonly automations: ReadonlyArray<Pickable>
	/** the workspace's connections a tool step may call, each with the actions it was confirmed to have */
	readonly connections: ReadonlyArray<{
		readonly id: string
		readonly server: string
		/** what its account is called, where the app is connected more than once */
		readonly label: string | null
		/** an MCP server, or an API app made from a catalogue entry */
		readonly kind: "mcp" | "api"
		/** the catalogue entry an API app was made from; null for an MCP server */
		readonly catalogId: string | null
		/**
		 * Whose the connection is and how it stands, as the page read them: only the working
		 * workspace's are offered, since a bot's own or a broken one would fail the step's check.
		 * Absent (an older page), every connection is offered as before.
		 */
		readonly owner?: string | undefined
		readonly state?: string | undefined
		readonly tools: ReadonlyArray<{
			readonly name: string
			/** the schema of what the tool takes, as its check listed it; empty where it said none */
			readonly inputSchema?: Schema.Json | undefined
		}>
	}>
	/**
	 * The operations of the open tool step's API app, as kira read them: null when it read none or
	 * couldn't read, left out while the read is on its way.
	 */
	readonly apiActions?: ReadonlyArray<ApiOperation> | null | undefined
	/** the models the open chat step's bot can run on beside its own; none until they are read */
	readonly otherModels: ReadonlyArray<string>
	/** the API app's name from the catalogue, for the link that connects it; null when it didn't say */
	readonly appName?: string | null
	/** the step a problem is at, to say it there */
	readonly problem: { readonly step: string | null; readonly why: string } | null
	/** the steps a version of this draft comes to on the host, with the ones kira adds; null while it can't be written */
	readonly nodes: number | null
	readonly edit: (edit: FormEdit) => M
	/** the mount that hears a step dragged to another place in its list: the page's own, from `stepDrag` */
	readonly drag: StepDragMount<M>
	/** takes the newest run's input as the webhook's sample, where there is a run to take it from */
	readonly sampleFromRun?: M | undefined
	/** takes the fields of what a test's steps gave back, where there is a run to take them from */
	readonly fieldsFromRun?: M | undefined
	/** the webhook's card, when what starts it is one: its address, and a test request listened for */
	readonly webhook?: {
		/** an automation exists: its address is made, and a test request can be listened for */
		readonly saved: boolean
		/** its address was made; the card says so where this session has none to show */
		readonly made: boolean
		/** the address as it was shown this once; null when this session has none */
		readonly address: string | null
		/** the test request, listened for; only a saved automation's draft can hear one */
		readonly listen?: {
			readonly state: Listen
			readonly onListen: M
			/** takes the heard request back out of the draft's sample */
			readonly onRemove: M
		}
	}
	/** the form that keeps the webhook's signing secret on this server, by this automation; there while the person may */
	readonly signingSecret?: { readonly automation: string } | undefined
	/** a tool step tried without a run: how its try stands, its samples, and the press that asks */
	readonly tryStep?: {
		readonly state: TryState
		/** what is typed for the samples, by the field path each fills */
		readonly samples: Readonly<Record<string, string>>
		/** asks for the try: the samples go with it, as the fields and the step's own input hold them */
		readonly ask: (step: string, samples: Record<string, Schema.Json>) => M
		/** a sample field typed in */
		readonly typed: (step: string, path: string, value: string) => M
	}
	/** the step whose settings are open beside the path, by its id; null when none is */
	readonly open: string | null
	/** a step's settings asked to open, or (null) to close */
	readonly onOpen: (step: string | null) => M
}

/**
 * One step of the draft tried without a run: nothing asked, the ask on its way, what the step
 * would call, or why it came to nothing. The page keeps it; the builder only shows it.
 */
type TryState =
	| { readonly _tag: "Idle" }
	| { readonly _tag: "Asking"; readonly step: string }
	| {
			readonly _tag: "Tested"
			readonly step: string
			readonly verdict: string
			readonly actionName: string | null
			readonly arguments: Schema.Json | null
	  }
	| { readonly _tag: "Refused"; readonly step: string; readonly why: string }
/** A test request a webhook's draft listens for: nothing yet, or listening since a moment. What
 * it hears is the draft's sample, and there it is said. */
export const Listen = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Listening", { since: Schema.Finite }),
	Schema.TaggedStruct("Heard", { sample: WebhookSample }),
])
export type Listen = typeof Listen.Type

/** How long a listen waits for a test request: five minutes, then it stops. */
export const LISTEN_MOST = 5 * 60 * 1000

/** What the card says of the address a draft with a webhook start is given at its save. */
const ADDRESS_AT_SAVE =
	"Save this draft and its address is made: what is sent to it is kept as a sample until it is turned on."

/** What the card says when an address was made and this session has none to show. */
const ADDRESS_MADE = "Its address is made: it is shown on its page, and it keeps working."

/** The check a picked name names, with the secret that signs it still to be picked. */
const checkPicked = (value: string): WebhookVerification | undefined => {
	switch (value) {
		case "None":
			return NO_SIGNATURE_CHECK
		case "Header":
			// the field's own placeholder: a header must be named, and this one stands until it is typed over
			return { _tag: "Header", secretRef: "", header: "X-Signature", algorithm: "sha256" }
		case "StandardWebhooks":
			return { _tag: "StandardWebhooks", secretRef: "" }
		case "SharedToken":
			return { _tag: "SharedToken", secretRef: "", header: "X-Webhook-Token" }
		case "GitHub":
			return { _tag: "GitHub", secretRef: "" }
		case "Stripe":
			return { _tag: "Stripe", secretRef: "" }
		default:
			return undefined
	}
}

/** The check with one of the person's secrets put in as the one that signs it. */
const withSecret = (check: WebhookVerification, name: string): WebhookVerification => {
	const signs = secretRef(name)
	switch (check._tag) {
		case "None":
			return check
		case "Header":
			return { ...check, secretRef: signs }
		case "StandardWebhooks":
			return { _tag: "StandardWebhooks", secretRef: signs }
		case "SharedToken":
			return { ...check, secretRef: signs }
		case "GitHub":
			return { _tag: "GitHub", secretRef: signs }
		case "Stripe":
			return { _tag: "Stripe", secretRef: signs }
	}
}

/** A test request, as the card says it: the press, and the wait. */
const ListenPart = <M>(h: Html.H<M>, state: Listen, onListen: M, onRemove: M): View.Content<M> => {
	switch (state._tag) {
		case "Idle":
			return h.div.children(
				Button(h, { size: "sm" }).on("click", onListen).children("Listen for a test request"),
			)
		case "Listening":
			return h.p
				.attrs(sx(styles.note))
				.children("Listening for a test request: send one to its address.")
		case "Heard":
			return h.div
				.attrs(sx(styles.row))
				.children(
					h.p
						.attrs(sx(styles.note))
						.children(
							state.sample.note === null
								? `Heard a request at ${new Date(state.sample.at).toLocaleString()}: its fields are on the step's form now.`
								: `Heard a request at ${new Date(state.sample.at).toLocaleString()}, but it was not taken: ${state.sample.note}`,
						),
					Button(h, { size: "sm", emphasis: "ghost" }).on("click", onRemove).children("Remove"),
				)
	}
}

/** The webhook's card: its address, a test request listened for, and how a delivery must be signed. */
const WebhookCard = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
): View.Content<M, SigningSecretNeeds> => {
	const card = options_.webhook
	const check = options_.form.trigger.verification ?? NO_SIGNATURE_CHECK
	const words = WEBHOOK_VERIFY_WORDS.find((each) => each._tag === check._tag)
	const set = (verification: WebhookVerification) =>
		options_.edit({ _tag: "SetVerification", verification })
	return h.div.attrs(sx(kit.label)).children(
		// its address: made when the draft with it is saved, shown once, and kept for the session here
		card !== undefined &&
			(!card.saved
				? h.p.attrs(sx(styles.note)).children(ADDRESS_AT_SAVE)
				: card.address !== null
					? h.div.children(
							HookAddress(h, "Its webhook address", card.address),
							h.p.attrs(sx(styles.note)).children("Anything sent to it starts a run."),
						)
					: h.p.attrs(sx(styles.note)).children(card.made ? ADDRESS_MADE : ADDRESS_AT_SAVE)),
		// a test request, listened for while the draft is of an automation
		card?.saved === true &&
			card.listen !== undefined &&
			ListenPart(h, card.listen.state, card.listen.onListen, card.listen.onRemove),
		h.label.attrs({ for: "trigger-check" }).children("How a delivery must be signed"),
		Select(h, { style: styles.fit })
			.attrs({ id: "trigger-check", "aria-label": "How a delivery must be signed" })
			.on("change", ({ value }) => {
				const picked = checkPicked(value)
				// the message the view dispatches: a change that names no scheme edits nothing
				return picked === undefined ? undefined : set(picked)
			})
			.children(
				options(
					h,
					WEBHOOK_VERIFY_WORDS.map(({ _tag, name }) => [_tag, name] as const),
					check._tag,
				),
			),
		check._tag !== "None" &&
			words !== undefined &&
			h.p.attrs(sx(styles.note)).children(words.setup),
		check._tag !== "None" &&
			h.div.attrs(sx(styles.row)).children(
				options_.secrets.length > 0 &&
					Menu(h, {
						key: "check-secret",
						props: {
							label: "Which secret signs it",
							title: "Which secret signs it",
							entries: options_.secrets.map((each) => ({
								_tag: "Item" as const,
								value: each.name,
								label: `Secret: ${each.name}`,
							})),
						},
						onEmit: only({
							RequestedPick: ({ value }) => set(withSecret(check, value)),
						}),
					}),
				h.span
					.attrs(sx(styles.note))
					.children(
						check.secretRef === ""
							? options_.secrets.length > 0
								? "Pick which of your secrets signs it."
								: "Add one under Your secrets, then pick it here: its value is never shown again."
							: `It signs with ${check.secretRef}.`,
					),
			),
		// the value itself, kept at the press: the flow is to make the secret and then pick it, so a
		// value only the holder has reaches the check on this server through this form alone
		check._tag !== "None" &&
			options_.signingSecret !== undefined &&
			SigningSecretForm(h, {
				key: "check-secret-value",
				props: {
					automation: options_.signingSecret.automation,
					name: check.secretRef === "" ? "" : (secretsIn(check.secretRef)[0] ?? ""),
				},
			}),
		// the header a scheme reads: the one a signature comes in, or the one a shared token is sent in
		(check._tag === "Header" || check._tag === "SharedToken") &&
			h.div.attrs(sx(styles.row)).children(
				Input(h)
					.attrs({
						"aria-label":
							check._tag === "Header"
								? "The header it signs in"
								: "The header the token is sent in",
						placeholder: check._tag === "Header" ? "X-Signature" : "X-Webhook-Token",
						spellcheck: "false",
						autocapitalize: "off",
					})
					.value(check.header)
					.on("input", ({ value }) => set({ ...check, header: value })),
				check._tag === "Header" &&
					h.div.attrs(sx(styles.row)).children(
						Select(h, { style: styles.fit })
							.attrs({ "aria-label": "How the signature is made" })
							.on("change", ({ value }) =>
								set({ ...check, algorithm: value === "sha1" ? "sha1" : "sha256" }),
							)
							.children(
								options(
									h,
									[
										["sha256", "SHA-256"],
										["sha1", "SHA-1"],
									],
									check.algorithm,
								),
							),
						Input(h)
							.attrs({ "aria-label": "Minutes a delivery may be late", inputmode: "numeric" })
							.value(String((check.tolerance ?? VERIFY_TOLERANCE) / 60))
							.on("input", ({ value }) => {
								const minutes = Number(value)
								return Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440
									? set({ ...check, tolerance: minutes * 60 })
									: undefined
							}),
					),
			),
	)
}

/** What the fields of each run take: the draft they edit, and where a person makes a bot. */
interface RunsOptions<M> {
	readonly form: Form
	readonly channels: ReadonlyArray<{ readonly id: string; readonly name: string }>
	readonly edit: (edit: FormEdit) => M
}

const TRIGGER_WORDS = [
	["manual", "By hand"],
	["schedule", "On a schedule"],
	["event", "When something changes in kira"],
	["date", "By a date it has"],
	["queue", "For each record in a queue"],
	["webhook", "When its webhook is called"],
	["email", "When its address gets an email"],
] as const

const options = <M>(
	h: Html.H<M>,
	all: ReadonlyArray<readonly [string, string]>,
	picked: string,
): ReadonlyArray<View.Content<M>> =>
	all.map(([value, words]) =>
		h.option
			.key(value)
			.attrs({ value, selected: value === picked ? "" : undefined })
			.children(words),
	)

/** How many nodes a draft holds before it is told how near it is to the most the agent service takes. */
const NODES_NEAR = 24

/** What a start by hand is placed in, in words: nowhere in particular, or a record's menu. */
const appearsIn = (on: string): string => {
	const record = RunOn.literals.find((each) => each === on)
	return record === undefined
		? "Nowhere in particular"
		: `${capitalWords(an(EVENT_RECORDS[record].noun))}'s menu`
}

const capitalWords = (words: string): string =>
	`${words.slice(0, 1).toUpperCase()}${words.slice(1)}`

/** The menu's value for a start by hand that is on no record. */
const NOWHERE = "nowhere"

/** The value a menu item takes for the choice whose own value is "": any, or none. */
const ANY = "any"

/**
 * A choice among a few, as a menu whose button says what is picked and what it is a choice of: for a
 * refinement beside the list of what starts it. A long list can be searched.
 */
const choiceMenu = <M>(
	h: Html.H<M>,
	choice: {
		/** what it is a choice of, and its place among the others */
		readonly names: string
		readonly all: ReadonlyArray<readonly [string, string]>
		readonly picked: string
		readonly pick: (value: string) => M
	},
): View.Content<M> =>
	Menu(h, {
		key: choice.names,
		props: {
			names: choice.names,
			label: choice.all.find(([value]) => value === choice.picked)?.[1] ?? choice.all[0]?.[1] ?? "",
			emphasis: "outline",
			size: "sm",
			entries: choice.all.map(([value, label]) => ({
				_tag: "Item" as const,
				value: value === "" ? ANY : value,
				label,
			})),
			...(choice.all.length > SEARCH_FROM
				? {
						search: {
							placeholder: `Find ${choice.names.toLowerCase()}…`,
							empty: "Nothing matches",
						},
					}
				: {}),
		},
		onEmit: only({ RequestedPick: ({ value }) => choice.pick(value === ANY ? "" : value) }),
	})

/** How many choices a menu holds before it can be searched. */
const SEARCH_FROM = 8

/** The time zone of the person at the screen. */
const zoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** The project what starts it is in: any, until one is picked. */
const inProject = <M>(h: Html.H<M>, options_: BuilderOptions<M>): View.Content<M> => {
	const { project: picked } = options_.form.trigger
	return choiceMenu(h, {
		names: "In which project",
		all: [
			["", "in any project"],
			...options_.projects
				.filter((project) => !project.archived || project.id === picked)
				.map((project) => [project.id, `in ${project.title}`] as const),
			// one not read yet, or gone: the draft keeps it until another is picked
			...(picked === "" || options_.projects.some((project) => project.id === picked)
				? []
				: [[picked, "in a project"] as const]),
		],
		picked,
		pick: (value) => options_.edit({ _tag: "SetTrigger", field: "project", value }),
	})
}

/** The channel a message is in, whom it mentions or the table a row is in: any, until one is picked. */
const onePart = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	asked: {
		readonly field: "channel" | "mentions" | "table"
		/** the one picked, "" for any; null when the event is not about one */
		readonly picked: string | null
		readonly label: string
		readonly any: string
		readonly gone: string
		readonly names: ReadonlyArray<NamedThing> | undefined
	},
): View.Content<M> | false => {
	const { picked } = asked
	const names = asked.names ?? []
	return (
		picked !== null &&
		choiceMenu(h, {
			names: asked.label,
			all: [
				["", asked.any],
				...names
					.filter((each) => each.stands || each.id === picked)
					.map(({ id, name }) => [id, name] as const),
				// one not read yet, or gone: the draft keeps it until another is picked
				...(picked === "" || names.some(({ id }) => id === picked)
					? []
					: [[picked, asked.gone] as const]),
			],
			picked,
			pick: (value) => options_.edit({ _tag: "SetTrigger", field: asked.field, value }),
		})
	)
}

/** The table a start on rows is about: the one place it is picked, kept or let go. */
const tablePart = <M>(h: Html.H<M>, trigger: FormTrigger, options_: BuilderOptions<M>) =>
	onePart(h, options_, {
		field: "table",
		picked: tablePicked(trigger),
		label: "Which table",
		any: "in any table",
		gone: "a table",
		names: options_.names.table,
	})

const triggerPart = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
): View.Content<M, QueueNeeds | SigningSecretNeeds> => {
	const { trigger } = options_.form
	const set = (field: Extract<FormEdit, { _tag: "SetTrigger" }>["field"], value: string) =>
		options_.edit({ _tag: "SetTrigger", field, value })
	// the first card, as on its page: what starts it, by its icon, its kind and its words
	const starts = TRIGGER_WORDS.find(([kind]) => kind === trigger.kind)?.[1] ?? "Starts"
	// the fields a change may be of, when the event picked is a change of any
	const changed = trigger.kind === "event" ? fieldChoices(trigger) : null
	const columns = columnChoices(trigger, options_.names)
	// what a choice beside the event says is not said again under "Only if"
	const said =
		trigger.kind === "event"
			? [
					tablePickedBy(trigger),
					chatPickedBy(trigger, "channel"),
					chatPickedBy(trigger, "mentions"),
				].filter((each) => each !== undefined)
			: []
	const asksMore = trigger.conditions.some((each) => !said.includes(each))
	// a schedule picked by name, at its time, or one written as a cron line
	const often = oftenOf(trigger.cron)
	// the days of a schedule picked by name with a time: the time input writes them with its time
	const days = often._tag === "Picked" && often.choice._tag === "At" ? often.choice : null
	// a written line naming no time is said wrong where it is written, and never read as a time
	const fault = cronFault(trigger.cron)
	return h.li.attrs({ "aria-labelledby": "path-starts", ...sx(flow.card) }).children(
		FlowHead(h, {
			icon: triggerIcon(trigger.kind),
			start: true,
			kind: "Starts",
			title: h.h3.attrs({ id: "path-starts", ...sx(flow.title) }).children(starts),
		}),
		h.div.attrs(sx(styles.row)).children(
			// everything that can start it in one list, searched by what happens: the one control, which
			// says what is chosen
			Menu(h, {
				key: "starts",
				props: {
					names: "What starts it",
					label: (trigger.kind === "event" ? eventPicked(trigger)?.words : undefined) ?? starts,
					emphasis: "outline",
					size: "sm",
					entries: startsEntries(TRIGGER_WORDS.filter(([kind]) => kind !== "event")),
					search: { placeholder: "Find what starts it…", empty: "Nothing starts it that way" },
				},
				onEmit: only({
					RequestedPick: ({ value }) =>
						options_.edit({ _tag: "PickStarts", value, zone: zoneHere() }),
				}),
			}),
			// where a start by hand appears, when it is on a record: a second choice, said as one
			trigger.kind === "manual" &&
				Menu(h, {
					key: "appears-in",
					props: {
						// said on the button itself: nothing else on the card says what this second choice is
						label: `Appears in: ${appearsIn(trigger.runOn ?? "")}`,
						emphasis: "outline",
						size: "sm",
						entries: [
							{ _tag: "Item" as const, value: NOWHERE, label: appearsIn("") },
							...RunOn.literals.map((on) => ({
								_tag: "Item" as const,
								value: on,
								label: appearsIn(on),
							})),
						],
					},
					onEmit: only({
						RequestedPick: ({ value }) => set("runOn", value === NOWHERE ? "" : value),
					}),
				}),
			trigger.kind === "manual" &&
				trigger.runOn === null &&
				h.label.attrs(sx(kit.label, styles.grow)).children(
					"Required inputs for calls",
					Input(h)
						.attrs({ placeholder: "Optional, e.g. text, label" })
						.value(trigger.inputs ?? "")
						.on("input", ({ value }) => set("inputs", value)),
				),
			trigger.kind === "event" && [
				isWaiting(trigger) &&
					WaitedPart(h, trigger.waited, (waited) => options_.edit({ _tag: "SetWaited", waited })),
				changed !== null &&
					choiceMenu(h, {
						names: "Which field changes",
						all: changed,
						picked: trigger.whenField,
						pick: (value) => set("whenField", value),
					}),
				tablePart(h, trigger, options_),
				columns !== null &&
					choiceMenu(h, {
						names: "Which column",
						all: columns,
						picked: trigger.whenField,
						pick: (value) => set("whenField", value),
					}),
				onePart(h, options_, {
					field: "channel",
					picked: chatPicked(trigger, "channel"),
					label: "Which channel",
					any: "in any channel",
					gone: "a channel",
					names: options_.names.channel,
				}),
				onePart(h, options_, {
					field: "mentions",
					picked: chatPicked(trigger, "mentions"),
					label: "Who is mentioned",
					any: "anybody",
					gone: "a person or a bot",
					names: options_.names.actor,
				}),
				inProject(h, options_),
			],
		),
		trigger.kind === "schedule" &&
			h.div.attrs(sx(styles.row)).children(
				// the usual ones picked by name; any other is written below, and this says so
				h.label.attrs(sx(kit.label, styles.grow)).children(
					"How often",
					// named for itself: a label's name would run on into its options
					Select(h)
						.attrs({ "aria-label": "How often" })
						.on("change", ({ value }) => set("cron", cronPicked(value, trigger.cron)))
						.children(
							options(
								h,
								[
									...OFTEN.map((each) => [each.id, each.words] as const),
									...(often._tag === "Picked"
										? []
										: [["", "Another time, written as a cron line"] as const]),
								],
								often._tag === "Picked" ? often.choice.id : "",
							),
						),
				),
				// some days at a time: the time picked here, as the reader's clock shows times
				days !== null &&
					h.label.attrs(sx(kit.label)).children(
						"At",
						Input(h)
							.attrs({ type: "time", "aria-label": "At" })
							.value(often._tag === "Picked" ? (often.at ?? "") : "")
							.on("input", ({ value }) =>
								set("cron", cronAt(days.days, value, days.monthDay) ?? trigger.cron),
							),
					),
				h.label.attrs(sx(kit.label, styles.grow)).children(
					"Time zone",
					// searchable: typing "ber" lists Berlin; any zone the browser knows is offered
					Input(h)
						.attrs({ spellcheck: "false", list: "time-zones", "aria-label": "Time zone" })
						.value(trigger.timezone)
						.on("input", ({ value }) => set("timezone", value)),
					h.datalist
						.attrs({ id: "time-zones" })
						.children(ZONES.map((zone) => h.option.key(zone).attrs({ value: zone }))),
				),
			),
		trigger.kind === "schedule" &&
			fault === null &&
			h.p
				.attrs(sx(styles.note))
				.children(
					isZone(trigger.timezone)
						? `Runs ${cronWords(trigger.cron)}, by the clock in ${trigger.timezone}.`
						: "That isn't a time zone. Pick one from the list.",
				),
		trigger.kind === "schedule" &&
			trigger.once === null &&
			h.label.attrs(sx(kit.label)).children(
				"Last day (inclusive)",
				Input(h)
					.attrs({ type: "date", "aria-label": "Last day", min: "1970-01-01", max: "2999-12-31" })
					.value(trigger.through)
					.on("change", ({ value }) => set("through", value)),
			),
		trigger.kind === "schedule" &&
			trigger.through !== "" &&
			h.p
				.attrs(sx(styles.note))
				.children(
					`${scheduleEnded(trigger.through, trigger.timezone, new Date().getTime()) ? "Ended on" : "Runs through"} ${trigger.through} in ${trigger.timezone}.`,
				),
		trigger.kind === "schedule" &&
			trigger.through === "" &&
			h.label.attrs(sx(kit.label)).children(
				"Or once, at",
				Input(h)
					.attrs({ type: "datetime-local", "aria-label": "Run once at" })
					.value(trigger.once === null ? "" : localOf(trigger.once, trigger.timezone))
					.on("change", ({ value }) => set("once", value)),
			),
		trigger.kind === "schedule" &&
			trigger.once !== null &&
			h.p
				.attrs(sx(styles.note))
				.children(`It runs once, then, by the clock in ${trigger.timezone}, and turns itself off.`),
		// a run missed while kira was down: dropped, or run once late
		trigger.kind === "schedule" &&
			Checkbox(h, {
				key: "catch-up",
				checked: trigger.catchUp,
				label: "If a run is missed, run it once when kira is back",
				onToggle: (checked) => set("catchUp", checked ? "1" : ""),
			}),
		// the plain schedule above says it; the cron line is for one the list doesn't name, open then
		trigger.kind === "schedule" &&
			h.details
				.attrs({
					open: often._tag === "Picked" ? undefined : "",
					...sx(styles.advanced),
				})
				.children(
					h.summary.attrs(sx(styles.advancedSummary)).children("Write it as a cron line"),
					h.label.attrs(sx(kit.label)).children(
						"As a cron line",
						Input(h)
							.attrs({ spellcheck: "false", "aria-label": "As a cron line" })
							.value(trigger.cron)
							.on("input", ({ value }) => set("cron", value)),
					),
					fault !== null &&
						InlineNotice(h, {
							tone: "danger",
							text: `That cron line names no time: ${cronFaultWords(fault)}.`,
						}),
				),
		trigger.kind === "date" && DatePart(h, trigger, options_.edit),
		trigger.kind === "date" &&
			h.div.attrs(sx(styles.row)).children(tablePart(h, trigger, options_), inProject(h, options_)),
		...(trigger.kind === "queue"
			? QueuePart(
					h,
					trigger.queue,
					{
						people: options_.people,
						projects: options_.projects,
						cycles: options_.names.cycle ?? [],
					},
					options_.edit,
				)
			: []),
		(trigger.kind === "event" || trigger.kind === "date") &&
			asksMore &&
			h.p
				.attrs(sx(styles.note))
				.children(trigger.kind === "date" ? "Only if, by then:" : "Only if, after the change:"),
		(trigger.kind === "event" || trigger.kind === "date") &&
			asksMore &&
			ConditionsPart(h, trigger, trigger.conditions, {}, options_.names, options_.edit, said),
		(trigger.kind === "event" || trigger.kind === "date") &&
			h.div.attrs(sx(styles.row)).children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", options_.edit({ _tag: "AddCondition" }))
					.children(asksMore ? "And only if…" : "Only if…"),
			),
		(trigger.kind === "event" || trigger.kind === "date") &&
			trigger.any.length > 0 &&
			h.p.attrs(sx(styles.note)).children("And one of these:"),
		(trigger.kind === "event" || trigger.kind === "date") &&
			trigger.any.length > 0 &&
			ConditionsPart(h, trigger, trigger.any, { group: "any" }, options_.names, options_.edit),
		(trigger.kind === "event" || trigger.kind === "date") &&
			h.div.attrs(sx(styles.row)).children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", options_.edit({ _tag: "AddCondition", group: "any" }))
					.children(trigger.any.length === 0 ? "Any of these…" : "Or this…"),
			),
		trigger.kind === "webhook" && WebhookCard(h, options_),
		(trigger.kind === "webhook" || trigger.kind === "email") &&
			h.div.attrs(sx(kit.label)).children(
				h.label
					.attrs({ for: "trigger-sample" })
					.children("A sample of what it receives (optional)"),
				Textarea(h, { style: styles.code })
					.attrs({
						id: "trigger-sample",
						spellcheck: "false",
						placeholder: '{ "customer": { "email": "…" } }',
					})
					.value(options_.form.sample ?? "")
					.on("input", ({ value }) => options_.edit({ _tag: "Set", field: "sample", value })),
				options_.sampleFromRun !== undefined &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", options_.sampleFromRun)
						.children("Use the latest run's input"),
				h.span
					.attrs(sx(styles.note))
					.children(
						"Paste one delivery as JSON, and each of its fields can be picked in a step. It is kept with the draft, not saved with the steps.",
					),
			),
		trigger.kind === "email" &&
			h.p
				.attrs(sx(styles.note))
				.children(
					"Once it's turned on, make its address on its page: it is shown once. It works once the workspace has a mail address; its page says if there is none.",
				),
	)
}

/** A square button with only an icon: its name read aloud and shown on hover. */
const iconButton = <M>(
	h: Html.H<M>,
	options_: {
		readonly label: string
		readonly icon: "trash" | "chevronDown"
		readonly up?: boolean
		readonly press: M
	},
) =>
	Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
		.attrs({ "aria-label": options_.label, title: options_.label })
		.on("click", options_.press)
		.children(
			options_.up === true
				? h.span.attrs(sx(styles.up)).children(FrameIcon(h, options_.icon))
				: FrameIcon(h, options_.icon),
		)

type TextField =
	| "mapping"
	| "prompt"
	| "url"
	| "body"
	| "script"
	| "result"
	| "input"
	| "question"
	| "message"
	| "items"
	| "template"

/** What a step can take from what started its run: its fields, and a sample's when one is given. */
const startedFrom = ({ form, names }: { readonly form: Form; readonly names: Names }) => [
	...startedFields(form.trigger, columnsIn(form.trigger, names)),
	...(form.trigger.kind === "webhook" || form.trigger.kind === "email"
		? sampleFields(form.sample)
		: []),
]

/** Where the caret is in a text field, by its name, when it is the one last used. */
const caretIn = (form: Form, field: string): number | null =>
	form.caret?.field === field ? form.caret.at : null

/** The list a change is to, when it is not the path: spread into an edit. */
const where = (within: Within | undefined) => (within === undefined ? {} : { within })

/** Which list a step is in, said after its name: nothing for the path. */
const listWords = (within: Within | undefined) =>
	within === undefined ? "" : ` in ${nameWords(within.owner)}, path ${within.branch + 1}`

/** A key for what is drawn in a list, so two lists never share one. */
const placed = (within: Within | undefined, at: number) =>
	`${within?.owner ?? "path"}-${within?.branch ?? 0}-${at}`

/** A step's number, the same on its card, in its settings and wherever it is named. */
const numberOf = (form: Form, step: FormStep | undefined) =>
	step === undefined ? 0 : (stepNumbers(form).get(step.id) ?? 0)

/** A draft's step as words read it: by where it is on the path, and whether its bot writes. */
const drafted = (form: Form, id: string): NamedStep | undefined => {
	const found = locate(form, id)
	const step = found === undefined ? undefined : stepsIn(form, found.within)[found.index]
	return found === undefined || step === undefined
		? undefined
		: {
				called: `step ${numberOf(form, step)}, ${nameWords(id)}`,
				writes: step.kind === "agent",
				gives: step.kind === "act" ? actionGives(step.command) : undefined,
			}
}

/**
 * What can be put at the end of a step's text from the run: what the step before gave, any step
 * before it, and a field of what started the run. Nothing when there is none of them.
 */
const fillRow = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	within: Within | undefined,
	field: string,
	put: (text: string) => M,
): View.Content<M> | false => {
	const before = stepsBefore(options_.form, at, within)
	const tested = stepFieldsBefore(options_.form, at, within)
	const started = startedFrom(options_)
	const items = itemFields(options_.form, within)
	const name = nameWords(step.id)
	const one = started.length === 1 ? started[0] : undefined
	// one step before, nothing tested of it: its whole output is a button; else a menu of it and its fields
	const just = before.length === 1 && tested.length === 0 ? before[0] : undefined
	return (
		(before.length > 0 || started.length > 0 || items.length > 0) &&
		h.div.attrs(sx(styles.row)).children(
			...items.map((each) =>
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ "aria-label": `Put ${each.words.toLowerCase()} in ${name}'s ${field}` })
					.on("click", put(each.text))
					.children(`+ ${each.words}`),
			),
			just !== undefined &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ "aria-label": `Put what the step before gave in ${name}'s ${field}` })
					.on("click", put(just.text))
					.children("+ What the step before gave"),
			// any step before has run by now, so each is offered, not only the one just before
			(before.length > 1 || tested.length > 0) &&
				Menu(h, {
					key: `before-${step.id}-${field}`,
					props: {
						label: "+ What a step before gave",
						title: `Put what a step before gave in ${name}'s ${field}`,
						emphasis: "ghost",
						size: "sm",
						entries: [...before, ...tested].map((each) => ({
							_tag: "Item" as const,
							value: each.text,
							label: each.words,
						})),
						search: {
							placeholder: `Find a step's output for ${name}'s ${field}…`,
							empty: "Nothing of a step by that name",
						},
					},
					onEmit: only({ RequestedPick: ({ value }) => put(value) }),
				}),
			one !== undefined &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ "aria-label": `Put ${one.words.toLowerCase()} in ${name}'s ${field}` })
					.on("click", put(one.text))
					.children(`+ ${one.words}`),
			started.length > 1 &&
				Menu(h, {
					key: `started-${step.id}-${field}`,
					props: {
						label: "+ What started it",
						title: `Put a field of what started it in ${name}'s ${field}`,
						emphasis: "ghost",
						size: "sm",
						entries: started.map((each) => ({
							_tag: "Item" as const,
							value: each.text,
							label: each.words,
						})),
						search: {
							placeholder: `Find what started it for ${name}'s ${field}…`,
							empty: "Nothing it brings by that name",
						},
					},
					onEmit: only({ RequestedPick: ({ value }) => put(value) }),
				}),
		)
	)
}

/** A text field whose {{…}} are drawn as chips; what it keeps is the same text. */
const pillText = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	field: {
		readonly key: string
		readonly id: string
		readonly label: string
		readonly value: string
		readonly long: boolean
		readonly placeholder?: string | undefined
		readonly described?: string | undefined
		readonly set: (value: string, caret?: number) => M
	},
): View.Content<M> =>
	PillField(h, {
		...field,
		said: saidBy(options_.form),
		moved: (at) => options_.edit({ _tag: "MovedCaret", field: field.key, at }),
		stepped: (run, at) => options_.edit({ _tag: "SteppedCaret", field: field.key, run, at }),
	})

/** A step's text, with what it can take from the run put at its end: what a step before gave, or a field of what started it. */
const stepText = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	field: TextField,
	label: string,
	shape: "line" | "prose" | "code",
	within?: Within,
): View.Content<M> => {
	const set = (value: string, caret?: number) =>
		options_.edit({
			_tag: "SetStep",
			index: at,
			...where(within),
			field,
			value,
			...(caret === undefined ? {} : { caret }),
		})
	const text = step[field] ?? ""
	const where_ = caretKey(step.id, field)
	const put = (added: string) => {
		const made = inserted(text, caretIn(options_.form, where_), added)
		return set(made.value, made.caret)
	}
	const moved = ({ selectionStart }: { readonly selectionStart: number | null }) =>
		options_.edit({ _tag: "MovedCaret", field: where_, at: selectionStart ?? text.length })
	const id = `step-${step.id}-${field}`
	// what it fills in when it runs, read in words under it: the field keeps the {{…}} as written
	const reads = pathsIn(text).map((path) =>
		pathWords(path, (named) => drafted(options_.form, named), recordOf(options_.form.trigger)),
	)
	const described = reads.length === 0 ? undefined : `${id}-reads`
	return h.div.attrs(sx(kit.label)).children(
		h.label.attrs({ for: id }).children(label),
		shape === "code"
			? Textarea(h, { style: styles.code })
					.attrs({ id, spellcheck: "false", "aria-describedby": described })
					.value(text)
					.on("input", ({ value }) => set(value))
					.on("selectionchange", moved)
			: pillText(h, options_, {
					key: where_,
					id,
					label,
					value: text,
					placeholder:
						field === "prompt" && step.kind === "agent"
							? "Say what this automation does."
							: undefined,
					long: shape === "prose",
					described,
					set,
				}),
		described !== undefined &&
			h.p
				.attrs({ id: described, ...sx(styles.note) })
				.children(`Uses ${listed([...new Set(reads)])}.`),
		shape !== "code" && fillRow(h, options_, step, at, within, field, put),
	)
}

/** A wait's settings: a number and its unit, kept as seconds. */
const waitFields = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	within?: Within,
) => {
	const { amount, unit } = waitParts(step.seconds, step.unit)
	const set = (next: string, picked: WaitUnit) =>
		options_.edit({ _tag: "SetWait", index: at, ...where(within), amount: next, unit: picked })
	return h.div.attrs(sx(styles.row)).children(
		h.label.attrs(sx(kit.label, styles.grow)).children(
			"How long to wait",
			Input(h)
				.attrs({ inputmode: "numeric" })
				.value(amount)
				.on("input", ({ value }) => set(value, unit)),
		),
		// named for itself: a label's name would run on into its options
		Select(h)
			.attrs({ "aria-label": "Unit of waiting" })
			.on("change", ({ value }) => set(amount, WAIT_UNITS.find((each) => each === value) ?? unit))
			.children(options(h, WAIT_UNIT_WORDS, unit)),
	)
}

/** The time zones this browser knows, by name. */
const ZONES: ReadonlyArray<string> =
	typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []

/** A field's name as words: "replyTo" is "Reply to". */
const fieldWords = (name: string): string => {
	const spaced = name.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase()
	return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** What a step does in kira, as a form: the action by app, then each field it takes, by its type. */
const actFields = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	within?: Within,
): View.Children<M, never> => {
	const command = step.command ?? ""
	const fields = actFieldsOf(command)
	const set = (field: (typeof fields)[number], value: string, caret?: number) =>
		options_.edit({
			_tag: "SetActField",
			index: at,
			...where(within),
			name: field.name,
			...(field.cell === undefined ? {} : { cell: field.cell }),
			value,
			...(caret === undefined ? {} : { caret }),
		})
	const row = (field: (typeof fields)[number], plain = false) => {
		const held = fieldText(step.input, field) ?? ""
		const id = `step-${step.id}-${field.name}`
		const { cell } = field
		const label =
			cell === undefined
				? `${fieldWords(field.name)}${field.optional && !plain ? " (optional)" : ""}`
				: cellLabel(cell)
		const called = cell?.name ?? field.name
		const fromRun = held.includes("{{")
		const kind = field.kind
		const picks = field.cell?.kind === "person" ? "person" : picksOf(field)
		const things = (picks === undefined ? [] : (options_.names[picks] ?? [])).filter(
			(each) => each.stands,
		)
		const known = (value: string) =>
			picks !== undefined && things.some((each) => pickedValue(picks, each) === value)
		return h.div
			.key(`field-${field.name}`)
			.attrs(sx(kit.label))
			.children(
				h.label.attrs({ for: id }).children(label),
				picks !== undefined && kind._tag !== "List"
					? Select(h)
							.attrs({ id })
							.on("change", ({ value }) => set(field, value))
							.children(
								options(
									h,
									[
										["", field.optional ? "Not set" : "Pick one"] as const,
										...things.map((each) => [pickedValue(picks, each), each.name] as const),
										// one filled in from the run, or no longer there: kept until another is picked
										...(held === "" || known(held)
											? []
											: [[held, fromRun ? "Filled in from the run" : held] as const]),
									],
									held,
								),
							)
					: kind._tag === "Choice" || kind._tag === "Yes"
						? Select(h)
								.attrs({ id })
								.on("change", ({ value }) => set(field, value))
								.children(
									options(
										h,
										[
											["", field.optional ? "Not set" : "Pick one"] as const,
											...(kind._tag === "Yes"
												? ([
														["yes", "Yes"],
														["no", "No"],
													] as const)
												: kind.options.map(
														(each) =>
															[
																each,
																cell === undefined
																	? (choiceWords(command, kind.options)?.[each] ?? fieldWords(each))
																	: each,
															] as const,
													)),
											...(cell !== undefined && fromRun
												? [[held, "Filled in from the run"] as const]
												: []),
										],
										held,
									),
								)
						: cell !== undefined ||
							  kind._tag === "Long" ||
							  kind._tag === "Text" ||
							  kind._tag === "List"
							? pillText(h, options_, {
									key: caretKey(step.id, field.name),
									id,
									label,
									value: held,
									long: kind._tag === "Long",
									set: (value, caret) => set(field, value, caret),
								})
							: Input(h)
									.attrs({
										id,
										spellcheck: "false",
										...(kind._tag === "Number" ? { inputmode: "numeric" } : {}),
									})
									.value(held)
									.on("input", ({ value }) => set(field, value))
									.on("selectionchange", ({ selectionStart }) =>
										options_.edit({
											_tag: "MovedCaret",
											field: `${step.id}:${field.name}`,
											at: selectionStart ?? held.length,
										}),
									),
				picks !== undefined &&
					kind._tag === "List" &&
					Select(h)
						.attrs({ "aria-label": `Add to ${fieldWords(field.name).toLowerCase()}` })
						.on("change", ({ value }) =>
							value === "" ? undefined : set(field, withItem(held, value)),
						)
						.children(
							options(
								h,
								[
									["", `Add ${picks === "label" ? "a label" : "one"}…`] as const,
									...things.map((each) => [pickedValue(picks, each), each.name] as const),
								],
								"",
							),
						),
				cell !== undefined || kind._tag === "Text" || kind._tag === "Long" || kind._tag === "List"
					? fillRow(h, options_, step, at, within, called, (text) => {
							// one picked from a list is that value or the run's, never a text with both
							if (
								cell !== undefined &&
								(picks !== undefined || kind._tag === "Choice" || kind._tag === "Yes")
							) {
								return set(field, text)
							}
							const made = inserted(
								held,
								caretIn(options_.form, caretKey(step.id, field.name)),
								text,
							)
							return set(field, made.value, made.caret)
						})
					: false,
			)
	}
	const layout = messageLayout(command)
	/** a message: what it says, where it goes as one choice, then More folded */
	const messageRows = (
		rowOf: typeof row,
		laid: NonNullable<typeof layout>,
	): View.Children<M, never> => {
		const chosen = options_.form.places?.[step.id] ?? placeIn(step.input)
		const place = laid.places.find((each) => each.name === chosen)
		return [
			...laid.needed.map((each) => rowOf(each)),
			h.label
				.key("where")
				.attrs(sx(kit.label))
				.children(
					"Where",
					Select(h)
						.attrs({ "aria-label": "Where" })
						.on("change", ({ value }) =>
							options_.edit({ _tag: "ChoseWhere", index: at, ...where(within), place: value }),
						)
						.children(
							options(
								h,
								[
									["", "Pick where it is posted"] as const,
									...MESSAGE_PLACES.map((each) => [each.field, each.words] as const),
								],
								chosen ?? "",
							),
						),
				),
			place === undefined ? false : rowOf(place, true),
			h.details
				.key("more")
				.attrs(
					laid.more.some((each) => (fieldText(step.input, each) ?? "") !== "") ? { open: "" } : {},
				)
				.children(h.summary.children("More"), ...laid.more.map((each) => rowOf(each))),
		]
	}
	const into = cellsWritten(command)
	/** a row: which one to change, the table, then a field for each of its columns */
	const rowRows = (rowOf: typeof row, part: NonNullable<typeof into>): View.Children<M, never> => {
		const { table: tables = [], columns } = options_.names
		const table = rowTable(
			step.input,
			options_.form.places?.[step.id],
			columns,
			tablePicked(options_.form.trigger) ?? undefined,
		)
		const offered = tables.filter((each) => each.stands || each.id === table)
		return [
			...fields.filter((each) => each.name === "row").map((each) => rowOf(each)),
			h.label
				.key("table")
				.attrs(sx(kit.label))
				.children(
					"Table",
					Select(h)
						.attrs({ "aria-label": "Table" })
						.on("change", ({ value }) =>
							options_.edit({ _tag: "ChoseTable", index: at, ...where(within), table: value }),
						)
						.children(
							options(
								h,
								[
									["", tables.length === 0 ? "There are no tables yet" : "Pick one"] as const,
									...offered.map((each) => [each.id, each.name] as const),
									...(table === "" || offered.some((each) => each.id === table)
										? []
										: [
												[
													table,
													table.includes("{{")
														? "Filled in from the run"
														: "A table no longer here",
												] as const,
											]),
								],
								table,
							),
						),
				),
			...cellsOfColumns(columns?.get(table) ?? [], part).map((cell) => rowOf(cellField(cell))),
		]
	}
	const listed_ = CATALOG.some((each) => each.command === command)
	return [
		h.label.attrs(sx(kit.label)).children(
			"What it does in kira",
			Select(h)
				.on("change", ({ value }) =>
					options_.edit({ _tag: "SetStep", index: at, ...where(within), field: "command", value }),
				)
				.children([
					...(listed_
						? []
						: [
								h.option
									.key("held")
									.attrs({ value: command, selected: "" })
									.children(command || "Pick what it does"),
							]),
					...CATALOG_APPS.map((app) =>
						h.optgroup
							.key(app.key)
							.attrs({ label: app.name })
							.children(
								options(
									h,
									actionsOf(app.key).map((each) => [each.command, each.name] as const),
									command,
								),
							),
					),
				]),
		),
		...(fields.length === 0 ||
		fieldText(step.input, fields[0] ?? { name: "", optional: true, kind: { _tag: "Text" } }) ===
			undefined ||
		!oneRow(step.input)
			? [stepText(h, options_, step, at, "input", "What it is given, as JSON", "code", within)]
			: into !== undefined
				? rowRows(row, into)
				: layout === undefined
					? fields.map((each) => row(each))
					: messageRows(row, layout)),
	]
}

/** Said where a chat step's place would be picked, once it has a model of its own. */
const OWN_MODEL_MEANS =
	"On another model it runs in a chat of its own each time, which knows nothing of the bot's other chats."

/** What a step that asks a bot says while none of the person's bots can run it: where to make one. */
const noBotNote = <M>(h: Html.H<M>, options_: BuilderOptions<M>) =>
	options_.readingBots !== true &&
	!options_.bots.some((bot) => bot.runs && bot.kind === "bot") &&
	h.p
		.attrs({ role: "status", ...sx(styles.note) })
		.children(
			"This step asks a bot, and none of yours can run it yet. ",
			h.a.attrs({ href: options_.botsHref, ...sx(styles.link) }).children("Make a bot"),
			".",
		)

const stepFields = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	within?: Within,
) => {
	const set = (field: Extract<FormEdit, { _tag: "SetStep" }>["field"], value: string) =>
		options_.edit({ _tag: "SetStep", index: at, ...where(within), field, value })
	const ownModel = step.model ?? ""
	switch (step.kind) {
		case "agent":
			return [
				stepText(h, options_, step, at, "prompt", "What its bot is asked", "prose", within),
				noBotNote(h, options_),
				// the automation's own bot unless another of the person's is named here
				options_.bots.filter((bot) => bot.runs && bot.kind === "bot").length > 1 &&
					h.label.attrs(sx(kit.label, styles.cell)).children(
						"Done by",
						Select(h, { style: styles.fit })
							.attrs({ "aria-label": `${nameWords(step.id)}'s bot` })
							.on("change", ({ value }) => set("bot", value))
							.children(
								options(
									h,
									[
										["", "Nobody yet — pick who it runs as"] as const,
										...options_.bots
											.filter(
												(bot) => bot.runs && bot.kind === "bot" && bot.id !== options_.form.bot,
											)
											.map((bot) => [bot.id, bot.name] as const),
									],
									step.bot ?? "",
								),
							),
					),
			]
		case "chat":
			return [
				stepText(h, options_, step, at, "prompt", "What to say to the bot", "prose", within),
				noBotNote(h, options_),
				// the automation's own bot unless another of the person's is named here
				options_.bots.filter((bot) => bot.runs && bot.kind === "bot").length > 1 &&
					h.label.attrs(sx(kit.label, styles.cell)).children(
						"Said to",
						Select(h, { style: styles.fit })
							.attrs({ "aria-label": `${nameWords(step.id)}'s chat` })
							.on("change", ({ value }) => set("bot", value))
							.children(
								options(
									h,
									[
										["", "Nobody yet — pick who it runs as"] as const,
										...options_.bots
											.filter(
												(bot) => bot.runs && bot.kind === "bot" && bot.id !== options_.form.bot,
											)
											.map((bot) => [bot.id, bot.name] as const),
									],
									step.bot ?? "",
								),
							),
					),
				(options_.otherModels.length > 0 || ownModel !== "") &&
					h.label.attrs(sx(kit.label, styles.cell)).children(
						"Model",
						Select(h, { style: styles.fit })
							.attrs({ "aria-label": `${nameWords(step.id)}'s model` })
							.on("change", ({ value }) => set("model", value))
							.children(
								options(
									h,
									[
										["", "The bot's own"] as const,
										...modelChoices(options_.otherModels).map(
											({ id, name }) => [id, name] as const,
										),
										// one it can't be offered just now is still said, or a save would seem to drop it
										...(ownModel === "" ||
										modelChoices(options_.otherModels).some(({ id }) => id === ownModel)
											? []
											: [[ownModel, modelLabel(ownModel)] as const]),
									],
									ownModel,
								),
							),
					),
				ownModel === ""
					? h.label.attrs(sx(kit.label, styles.cell)).children(
							"Where",
							Select(h, { style: styles.fit })
								.attrs({ "aria-label": `${nameWords(step.id)}'s where` })
								.on("change", ({ value }) => set("runsIn", value))
								.children(
									options(
										h,
										[
											["chat", "The bot's chat with its person"] as const,
											["local", "A chat of its own for this run"] as const,
										],
										step.runsIn ?? "chat",
									),
								),
						)
					: h.p.attrs(sx(styles.note)).children(OWN_MODEL_MEANS),
			]
		case "web":
			return [
				h.div.attrs(sx(styles.row)).children(
					Select(h, { style: styles.fit })
						.attrs({ "aria-label": `${nameWords(step.id)}'s method` })
						.on("change", ({ value }) => set("method", value))
						.children(
							options(
								h,
								(["GET", "POST", "PUT", "PATCH", "DELETE"] as const).map(
									(each) => [each, each] as const,
								),
								step.method,
							),
						),
				),
				stepText(h, options_, step, at, "url", "Address", "line", within),
				WebHeadersFields(h, {
					rows: step.headers,
					of: nameWords(step.id),
					fills: [
						...itemFields(options_.form, within),
						...stepsBefore(options_.form, at, within),
						...stepFieldsBefore(options_.form, at, within),
						...startedFrom(options_),
					],
					secrets: options_.secrets,
					edit: (edit) => options_.edit({ _tag: "SetHeaders", index: at, ...where(within), edit }),
				}),
				step.method !== "GET" && stepText(h, options_, step, at, "body", "Body", "prose", within),
				// only a GET is safe to send again; one saved on another is shown, to be taken off
				(step.method === "GET" || step.retries !== undefined) &&
					h.label.attrs(sx(kit.label)).children(
						"If it fails",
						Select(h, { style: styles.fit })
							.attrs({ "aria-label": `If ${nameWords(step.id)} fails` })
							.on("change", ({ value }) =>
								options_.edit({
									_tag: "SetRetries",
									index: at,
									...where(within),
									times: value === "1" ? 1 : value === "2" ? 2 : 0,
								}),
							)
							.children(
								options(
									h,
									[
										["0", "Don't try again"],
										["1", "Try once more"],
										["2", "Try two more times"],
									],
									String(step.retries?.times ?? 0),
								),
							),
					),
				h.p.attrs(sx(styles.note)).children(ONLY_GET_AGAIN),
			]
		case "code":
			return [
				stepText(h, options_, step, at, "script", "Script, with no network", "code", within),
				step.tools.length > 0 &&
					h.p
						.attrs(sx(styles.note))
						.children(
							`It calls ${step.tools.map((each) => `${each.connection} · ${each.tool}`).join(", ")}.`,
						),
			]
		case "tool":
			return toolStepFields(h, options_, step, at, within)
		case "wait":
			return waitFields(h, options_, step, at, within)
		case "end":
			return stepText(
				h,
				options_,
				step,
				at,
				"result",
				"What the run answers (optional)",
				"line",
				within,
			)
		case "act":
			return actFields(h, options_, step, at, within)
		case "if":
			return h.p
				.attrs(sx(styles.note))
				.children(
					"A run takes the first path whose words hold; the last path, Otherwise, is taken when none does.",
				)
		case "decide":
			return stepText(h, options_, step, at, "question", "What a bot decides", "prose", within)
		case "approve":
			return stepText(h, options_, step, at, "message", "What the person is asked", "prose", within)
		case "loop":
			return [
				stepText(h, options_, step, at, "items", "The list it goes through", "line", within),
				h.p
					.attrs(sx(styles.note))
					.children(
						"One value the trigger or an earlier step gave, such as {{trigger.body.items}}. The step inside runs once for each item in it.",
					),
				h.label.attrs(sx(kit.label)).children(
					"Most items it takes",
					Input(h)
						.attrs({ inputmode: "numeric" })
						.value(step.max ?? "")
						.on("input", ({ value }) => set("max", value)),
				),
			]
		case "transform":
			return [
				stepText(
					h,
					options_,
					step,
					at,
					"template",
					"What it makes: text, or JSON",
					"prose",
					within,
				),
				h.p
					.attrs(sx(styles.note))
					.children(
						"Fill in what the run holds with {{trigger.body.title}} or {{nodes.step.output}}, and shape it after a bar: {{trigger.body.title | trim | truncate:60}}. Formatters: upper, lower, trim, truncate:N, shift:+3d, date:day, number:2, pick:a.b, default:x, map:open=Open,done=Done. A template that is JSON makes JSON.",
					),
			]
		case "filter":
			return h.p
				.attrs(sx(styles.note))
				.children(
					"A run goes on when the comparison under this step holds. When it doesn't, the run ends there as done, filtered out: not a failure, and nobody is told.",
				)
		case "parallel":
			return h.p
				.attrs(sx(styles.note))
				.children(
					"Each branch starts together and does its own steps; the run goes on after this step when every branch is over. A branch can't use a step another path uses.",
				)
		case "sub": {
			const held = step.automation ?? ""
			const problem = heldProblem(held, options_.automations)
			return [
				h.div.attrs(sx(kit.label)).children(
					h.span.children("The automation it runs"),
					AutomationPick(h, {
						key: `sub-${step.id}`,
						held,
						automations: options_.automations,
						picked: (id) => set("automation", id),
					}),
				),
				stepText(h, options_, step, at, "mapping", "Inputs (one per line)", "prose", within),
				h.p
					.attrs(sx(styles.note))
					.children(
						'For example, text = {{trigger.body.title}} or label = "billing". Leave blank to pass the original delivery.',
					),
				Checkbox(h, {
					key: `result-${step.id}`,
					checked: step.requireResult === "1",
					label: "Require an End result from the local automation",
					onToggle: (checked) => set("requireResult", checked ? "1" : ""),
				}),
				problem !== null && h.p.attrs(sx(styles.note)).children(problem),
			]
		}
	}
}

/** The line down to the next part, with a "+" on it to add a step there. */
const link = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	at: number,
	last: boolean,
	within?: Within,
) =>
	h.li
		.key(`link-${placed(within, at)}`)
		.attrs(sx(flow.joint))
		.children(
			h.span.attrs({ "aria-hidden": "true", ...sx(flow.line, flow.short) }),
			Menu(h, {
				key: `add-${placed(within, at)}`,
				props: {
					label: last
						? `Add a step at the end${listWords(within)}`
						: `Add a step before step ${numberOf(options_.form, stepsIn(options_.form, within)[at])}${listWords(within)}`,
					title: last ? "Add a step at the end" : "Add a step here",
					iconOnly: true,
					icon: "+",
					size: "sm",
					emphasis: "outline",
					// at the most, the button says why it can't add: shown to a pointer at rest, read after its name
					...(options_.nodes !== null && options_.nodes >= NODES_MOST
						? {
								disabled: true,
								hint: `It comes to ${options_.nodes} steps with the ones kira adds, and the agent service takes at most ${NODES_MOST}.`,
							}
						: {}),
					entries: stepEntries(last, isLooped(options_.form, within)),
					// by what a step does, across every app: the list is long, and walked app by app
					search: {
						placeholder: last
							? "Find a step…"
							: `Find a step before step ${numberOf(options_.form, stepsIn(options_.form, within)[at])}…`,
						empty: "No step by that name",
					},
				},
				onEmit: only({
					RequestedPick: ({ value }) => {
						const picked = stepPicked(value)
						return options_.edit({
							_tag: "AddStep",
							kind: picked?.kind ?? "agent",
							...(picked?.command === undefined ? {} : { command: picked.command }),
							...(last ? {} : { at }),
							...where(within),
						})
					},
				}),
			}),
			!last && h.span.attrs({ "aria-hidden": "true", ...sx(flow.line, flow.short) }),
		)

/** The open step's connection, when the open step is a tool step with one picked; null otherwise. */
export const openToolConnectionOf = (form: Form | null, open: string | null): string | null => {
	if (form === null || open === null) {
		return null
	}
	const found = locate(form, open)
	const step = found === undefined ? undefined : stepsIn(form, found.within)[found.index]
	return step !== undefined && step.kind === "tool" && step.connection !== ""
		? step.connection
		: null
}

/** A tool step's picked action, as the step keeps it; none when it doesn't read as one. */
const actionPicked = (step: FormStep): ToolAction | undefined =>
	step.action === undefined || step.action === "" ? undefined : actionOfText(step.action)

/** The bot the open step speaks to, when it is a chat step; null for any other, or where none is picked. */
export const openChatBotOf = (form: Form | null, open: string | null): string | null => {
	if (form === null || open === null) {
		return null
	}
	const found = locate(form, open)
	const step = found === undefined ? undefined : stepsIn(form, found.within)[found.index]
	return step?.kind === "chat" ? step.bot || form.bot || null : null
}

/** An API action's operation's name, as the select and the card say it; empty when it says none. */
const operationName = (operation: Schema.Json): string =>
	operation !== null &&
	typeof operation === "object" &&
	!Array.isArray(operation) &&
	"name" in operation &&
	typeof operation.name === "string"
		? operation.name
		: ""

/** A tool step: the connection and the action picked as one, then the action's own fields. */
const toolStepFields = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	within?: Within,
): Array<View.Content<M>> => {
	const pick = (connection: string, action: Schema.Json | null) =>
		options_.edit({
			_tag: "PickToolAction",
			index: at,
			...where(within),
			connection,
			action,
		})
	const fill = (path: string, value: string, caret?: number) =>
		options_.edit({
			_tag: "SetToolField",
			index: at,
			...where(within),
			path,
			value,
			...(caret === undefined ? {} : { caret }),
		})
	const picked = actionPicked(step)
	const connection = options_.connections.find((each) => each.id === step.connection)
	const api = connection?.kind === "api"
	const operations =
		api && options_.apiActions !== undefined && options_.apiActions !== null
			? options_.apiActions
			: []
	const fields = picked === undefined ? [] : toolFieldsOf(actionSchemaOf(picked))
	const missing = unfilledOf(step.input, fields)
	const picks = options(
		h,
		[
			["", "None yet"] as const,
			...options_.connections
				// a step runs on the workspace's working connections: a bot's own or a broken one
				// would fail the step's check before any run
				.filter(
					(each) =>
						(each.owner === undefined || each.owner === "workspace") &&
						(each.state === undefined || each.state === "working"),
				)
				.map((each) => [each.id, appNameOf(each)] as const),
		],
		step.connection,
	)
	const actions =
		connection === undefined
			? []
			: api
				? // an API app's operations, each with its effect: what a run would read, send or delete
					options(
						h,
						[
							["", "Pick one"] as const,
							...operations.map((each) => [each.name, `${each.name} — ${each.effect}`] as const),
						],
						picked !== undefined && picked._tag === "Api" ? operationName(picked.operation) : "",
					)
				: options(
						h,
						[
							["", "Pick one"] as const,
							...connection.tools.map((tool) => [tool.name, tool.name] as const),
						],
						picked !== undefined && picked._tag === "Mcp" ? picked.tool : "",
					)
	// no app of the workspace's is connected to call: the way to one, where the step is
	const none = !options_.connections.some(
		(each) =>
			(each.owner === undefined || each.owner === "workspace") &&
			(each.state === undefined || each.state === "working"),
	)
	const made: Array<View.Content<M>> = [
		h.div.attrs(sx(styles.row)).children(
			h.label.attrs(sx(kit.label, styles.grow)).children(
				"Connected app",
				Select(h, { style: styles.fit })
					.attrs({ "aria-label": "Connected app" })
					.on("change", ({ value }) => pick(value, null))
					.children(picks),
			),
			...(connection === undefined
				? []
				: [
						h.label.attrs(sx(kit.label, styles.grow)).children(
							"Action",
							Select(h, { style: styles.fit })
								.attrs({ "aria-label": "Action" })
								.on("change", ({ value }) => {
									// the message the view dispatches: an empty pick clears the action
									if (value === "") {
										return pick(step.connection, null)
									}
									const operation = operations.find((each) => each.name === value)
									// an MCP action keeps the schema the check listed for its tool, so its fields are
									// the tool's own; none where the check said none
									const tool = connection?.tools.find((each) => each.name === value)
									return pick(
										step.connection,
										operation === undefined
											? { _tag: "Mcp", tool: value, inputSchema: tool?.inputSchema ?? {} }
											: { _tag: "Api", operation },
									)
								})
								.children(actions),
						),
					]),
		),
		...(none && connection === undefined
			? [
					h.p
						.attrs({ role: "status", ...sx(styles.note) })
						.children(
							"No app is connected yet. ",
							h.a
								.attrs({ href: AppRoute.BotsConnectors.href(), ...sx(styles.link) })
								.children("Connect an app"),
							", then pick it here.",
						),
				]
			: []),
		// its actions are read as the step opens; while they are not here yet, the select is empty
		...(connection === undefined || !api || options_.apiActions !== undefined
			? []
			: [h.p.attrs(sx(styles.note)).children("Reading the app's actions…")]),
		// nothing on either side to pick: the app has nothing to call, and is connected for it here
		...(connection === undefined ||
		!(connection.tools.length === 0 && operations.length === 0) ||
		(api && options_.apiActions === undefined)
			? []
			: [
					h.p
						.attrs(sx(styles.note))
						.children(
							`${connection.server} has nothing to call yet. Connect it, and what it offers is listed here. `,
							h.a
								.attrs({ href: AppRoute.BotsConnectors.href(), ...sx(styles.link) })
								.children(
									options_.appName === undefined || options_.appName === null
										? "Connect the app"
										: `Connect ${options_.appName}`,
								),
						),
				]),
	]
	// the action's fields, said by its schema; one kira doesn't hold a schema for keeps the
	// input as it is written
	if (fields.length > 0) {
		for (const field of fields) {
			const id = `${step.id}:${field.path}`
			const held = toolInputText(step.input, field) ?? ""
			const label = `${fieldWords(field.name)}${field.required ? " *" : ""}`
			// what a step before gave can be put in any field a person types: the same pills the
			// other text fields have, not a field that takes only what is typed
			const typed = (value: string, caret?: number) => fill(field.path, value, caret)
			const put = (text: string) => {
				const made2 = inserted(held, caretIn(options_.form, caretKey(step.id, field.path)), text)
				return typed(made2.value, made2.caret)
			}
			const control: View.Content<M> =
				field.kind._tag === "Choice" || field.kind._tag === "Yes"
					? Select(h)
							.attrs({ id })
							.on("change", ({ value }) => fill(field.path, value))
							.children(
								options(
									h,
									[
										["", field.required ? "Pick one" : "Not set"] as const,
										...(field.kind._tag === "Yes"
											? ([
													["yes", "Yes"],
													["no", "No"],
												] as const)
											: field.kind.options.map((each) => [each, fieldWords(each)] as const)),
									],
									held,
								),
							)
					: field.kind._tag === "Long" || field.kind._tag === "List" || field.kind._tag === "Text"
						? pillText(h, options_, {
								key: caretKey(step.id, field.path),
								id,
								label,
								value: held,
								long: field.kind._tag === "Long",
								set: typed,
							})
						: field.kind._tag === "Json"
							? Textarea(h, { style: styles.code })
									.attrs({ id, spellcheck: "false" })
									.value(held)
									.on("input", ({ value }) => fill(field.path, value))
							: Input(h)
									.attrs({
										id,
										spellcheck: "false",
										...(field.kind._tag === "Number" ? { inputmode: "numeric" } : {}),
									})
									.value(held)
									.on("input", ({ value }) => fill(field.path, value))
			const withFill =
				field.kind._tag === "Long" || field.kind._tag === "List" || field.kind._tag === "Text"
					? h.div.children(control, fillRow(h, options_, step, at, within, field.path, put))
					: control
			made.push(
				h.div
					.attrs(sx(styles.row))
					.children(h.label.attrs(sx(kit.label)).children(label, withFill)),
			)
		}
	} else {
		made.push(
			h.label.attrs(sx(kit.label)).children(
				"Input, as JSON",
				Textarea(h, { style: styles.code })
					.attrs({ spellcheck: "false" })
					.value(step.input)
					.on("input", ({ value }) =>
						options_.edit({
							_tag: "SetStep",
							index: at,
							...where(within),
							field: "input",
							value,
						}),
					),
			),
		)
	}
	if (missing.length > 0) {
		made.push(
			h.p
				.attrs(sx(styles.note))
				.children(`Still to fill in: ${missing.map(fieldWords).join(", ")}.`),
		)
	}
	const tryStep = options_.tryStep
	if (tryStep !== undefined) {
		made.push(stepTry(h, tryStep, step, picked, fields))
	}
	return made
}

/**
 * A tool step's try: what to fill its texts from, typed over what the step itself holds, and
 * what the try came to — what the step would call, or why not. Nothing is sent.
 */
const stepTry = <M>(
	h: Html.H<M>,
	trying: NonNullable<BuilderOptions<M>["tryStep"]>,
	step: FormStep,
	picked: ToolAction | undefined,
	fields: ReadonlyArray<ToolField>,
): View.Content<M> => {
	const held = trying.state._tag === "Idle" || trying.state.step !== step.id ? null : trying.state
	const asking = held !== null && held._tag === "Asking"
	const samples = trying.samples
	const sample = (field: ToolField) => {
		const typed = samples[field.path]
		return typeof typed === "string" ? typed : (toolInputText(step.input, field) ?? "")
	}
	const made: Array<View.Content<M>> = [
		h.label.attrs(sx(kit.label)).children(
			"Try this step",
			...(fields.length > 0
				? fields.map((field) =>
						h.label
							.key(field.path)
							.attrs(sx(kit.label))
							.children(
								`Sample: ${fieldWords(field.name)}`,
								Input(h)
									.attrs({
										id: `${step.id}:try:${field.path}`,
										spellcheck: "false",
										"aria-label": `Sample ${fieldWords(field.name)} of ${nameWords(step.id)}`,
										placeholder: toolInputText(step.input, field) ?? "",
									})
									.value(sample(field))
									.on("input", ({ value }) => trying.typed(step.id, field.path, value)),
							),
					)
				: []),
			Button(h, { size: "sm", emphasis: "outline" })
				.attrs({
					disabled: asking || picked === undefined ? "" : undefined,
					"aria-busy": asking ? "true" : undefined,
				})
				.on(
					"click",
					trying.ask(
						step.id,
						samplesOf(
							fields,
							Object.fromEntries(fields.map((field) => [field.path, sample(field)])),
						),
					),
				)
				.children(asking ? "Trying…" : "Try this step"),
		),
	]
	if (held?._tag === "Tested") {
		const name = held.actionName ?? (picked?._tag === "Mcp" ? picked.tool : "its action")
		made.push(
			h.p.attrs(sx(styles.note)).children(`It would call ${name} with:`),
			h.pre
				.attrs({
					"aria-label": `What ${nameWords(step.id)} would be called with`,
					...sx(styles.said),
				})
				.children(JSON.stringify(held.arguments, null, 2)),
		)
	}
	if (held?._tag === "Refused") {
		made.push(InlineNotice(h, { tone: "danger", text: held.why }))
	}
	return h.div.attrs(sx(styles.cell)).children(made)
}
/** An action in kira, in a line of words: what it does and what it is about. */
const actSummary = (step: FormStep): string => {
	return actWords(step.command ?? "", inputOf(step.input))
}

/** What a step does, in a line: the first of what it is set to. */
const firstLine = (text: string) => text.trim().split("\n")[0] ?? ""

const stepSummary = (
	step: FormStep,
	automations: ReadonlyArray<Pickable>,
	connections: BuilderOptions<never>["connections"] = [],
): string => {
	switch (step.kind) {
		case "agent":
		case "chat":
			return firstLine(step.prompt)
		case "web":
			return `${step.method} ${step.url}`.trim()
		case "code":
			return firstLine(step.script)
		case "tool": {
			const picked = actionPicked(step)
			const connection = connections.find((each) => each.id === step.connection)
			const atName =
				connection === undefined
					? step.connection
					: withAccount(connection.server, connection.label)
			const action =
				picked === undefined
					? step.tool
					: picked._tag === "Mcp"
						? picked.tool
						: operationName(picked.operation)
			return [atName, action].filter((part) => part !== "").join(" · ")
		}
		case "wait":
			return step.seconds === "" ? "" : waitWords(step.seconds, step.unit)
		case "end":
			return firstLine(step.result)
		case "act":
			return actSummary(step)
		case "if":
			return ""
		case "decide":
			return firstLine(step.question ?? "")
		case "approve":
			return firstLine(step.message ?? "")
		case "loop":
			return firstLine(step.items ?? "")
		case "sub":
			return automations.find((each) => each.id === step.automation)?.title ?? step.automation ?? ""
		case "transform":
			return firstLine(step.template ?? "")
		case "filter":
			return ""
		case "parallel":
			return ""
	}
}

/** The mark of the app a step that does something in kira belongs to. */
const appIconOf = (step: FormStep) => {
	const action = step.kind === "act" ? catalogAction(step.command ?? "") : undefined
	return action === undefined ? undefined : APP_ICONS[action.app]
}

/** What a step that does something in kira is called on its card: its action. */
const actionOf = (step: FormStep) => catalogAction(step.command ?? "")?.name ?? STEP_UI.act.label

/** A step in a list: its tile, what it is and does, and its name, which opens its settings. */
const stepCard = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	within?: Within,
) => {
	const name = nameWords(step.id)
	const said = spokenOf(
		stepSummary(step, options_.automations, options_.connections),
		saidBy(options_.form),
	)
	const number = numberOf(options_.form, step)
	const kind = step.kind === "act" ? actionOf(step) : STEP_UI[step.kind].label
	return h.li
		.key(`step-${step.id}`)
		.attrs({
			"aria-label": `Step ${number}, ${name}`,
			...dragSortAttrs.item(step.id, step.kind === "end", zoneOf(within)),
			...sx(flow.card, options_.problem?.step === step.id && flow.cardProblem),
		})
		.children(
			FlowHead(h, {
				icon: appIconOf(step) ?? stepIcon(step.kind),
				tint: stepTint(step.kind),
				kind: [`Step ${number}`, kind],
				title: h.button
					.ref(StepCard.at(step.id))
					.attrs({
						type: "button",
						"aria-label": `Edit ${name}`,
						"aria-haspopup": "dialog",
						// the title is a grip too: pressed it opens the step, dragged it moves it
						"data-drag-grip": "",
						...sx(flow.title, styles.openStep),
					})
					.on("click", options_.onOpen(step.id))
					// Alt with the arrows moves the step up or down its list, as dragging does
					.on(
						"keydown",
						({ key, alt, shift, ctrl, meta }) =>
							alt && !shift && !ctrl && !meta && (key === "ArrowUp" || key === "ArrowDown")
								? stepsIn(options_.form, within)[at + (key === "ArrowUp" ? -1 : 1)] === undefined
									? undefined
									: options_.edit({
											_tag: "MoveStepBefore",
											step: step.id,
											// before the step above, or before the one after the step below
											before:
												stepsIn(options_.form, within)[at + (key === "ArrowUp" ? -1 : 2)]?.id ??
												null,
											zone: zoneOf(within),
										})
								: undefined,
						{ preventDefault: true },
					)
					.children(name),
			}),
			// an action with nothing written yet says only its own name, which is above
			said !== "" && said !== kind && h.p.attrs(sx(styles.summary)).children(said),
			options_.problem?.step === step.id &&
				InlineNotice(h, { tone: "danger", text: options_.problem.why }),
		)
}

/** A step's settings, beside the path: what the card says of it, written. */
const stepPanel = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	step: FormStep,
	at: number,
	within?: Within,
) => {
	const steps = stepsIn(options_.form, within)
	const name = nameWords(step.id)
	const users = usersOf(options_.form, step.id)
	const number = numberOf(options_.form, step)
	return h.div.attrs(sx(styles.panel)).children(
		h.div.attrs(sx(styles.panelTools)).children(
			Select(h, { size: "sm", style: styles.panelKind })
				.attrs({ "aria-label": `${name}'s kind` })
				.on("change", ({ value }) =>
					options_.edit({ _tag: "SetStep", index: at, ...where(within), field: "kind", value }),
				)
				.children(
					options(
						h,
						[
							...new Set<FormKind>([
								...ADDABLE.filter((kind) => !isLooped(options_.form, within) || LOOPED.has(kind)),
								step.kind,
							]),
						].map((kind) => [kind, STEP_UI[kind].label] as const),
						step.kind,
					),
				),
			at > 0 &&
				iconButton(h, {
					label: `Move ${name} up`,
					icon: "chevronDown",
					up: true,
					press: options_.edit({ _tag: "MoveStep", index: at, ...where(within), by: -1 }),
				}),
			at < steps.length - 1 &&
				iconButton(h, {
					label: `Move ${name} down`,
					icon: "chevronDown",
					press: options_.edit({ _tag: "MoveStep", index: at, ...where(within), by: 1 }),
				}),
			iconButton(h, {
				label: `Remove ${name}`,
				icon: "trash",
				press: options_.edit({ _tag: "RemoveStep", index: at, ...where(within) }),
			}),
		),
		h.label.attrs(sx(kit.label)).children(
			`Step ${number}'s name`,
			Input(h, { size: "sm" })
				.ref(StepName.at(step.id))
				.attrs({ "aria-label": `Step ${number}'s name`, spellcheck: "false" })
				.value(name)
				.on("input", ({ value }) =>
					options_.edit({ _tag: "RenameStep", index: at, ...where(within), name: value }),
				),
		),
		users.length > 0 &&
			h.p
				.attrs(sx(styles.note))
				.children(
					`${users.map((each) => nameWords(each.id)).join(", ")} ${users.length === 1 ? "takes" : "take"} what it gives: renaming it changes ${users.length === 1 ? "that step" : "those steps"} too.`,
				),
		stepFields(h, options_, step, at, within),
		options_.problem?.step === step.id &&
			InlineNotice(h, { tone: "danger", text: options_.problem.why }),
	)
}

/**
 * The steps of a list, each with a "+" before it and the paths it holds under it, and a "+" at the
 * end unless an end step ends it.
 */
const listPart = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
	within?: Within,
): View.Children<M, never> => {
	const steps = stepsIn(options_.form, within)
	const endsWithEnd = steps.at(-1)?.kind === "end"
	// a loop runs one step for each item: with one in it, there is nowhere to add another
	const full = steps.length > 0 && isLooped(options_.form, within)
	return [
		...steps.flatMap((step, place) => [
			full
				? h.li
						.key(`link-${placed(within, place)}`)
						.attrs({ "aria-hidden": "true", ...sx(flow.joint) })
						.children(h.span.attrs(sx(flow.line, flow.short)))
				: link(h, options_, place, false, within),
			stepCard(h, options_, step, place, within),
			...BranchColumns(h, {
				form: options_.form,
				step,
				fills: [
					...itemFields(options_.form, within),
					...stepsBefore(options_.form, place, within),
					...stepFieldsBefore(options_.form, place, within),
					...startedFrom(options_),
				],
				edit: options_.edit,
				list: (inside) =>
					h.ol
						.attrs({
							"aria-label": `${nameWords(step.id)}, path ${inside.branch + 1}`,
							...dragSortAttrs.zone(zoneOf(inside)),
							...sx(flow.list),
						})
						.children(listPart(h, options_, inside)),
			}),
			// where its paths come together again, said above the step they all go on to, so no path
			// looks as if it stopped
			...(joinsAgain(options_.form, step) && place < steps.length - 1
				? [joinMark(h, step, place, within)]
				: []),
		]),
		!endsWithEnd && !full && link(h, options_, steps.length, true, within),
	]
}

/** Whether a step's paths all go on to the step after it: any step that holds paths, but a filter's one. */
const joinsAgain = (form: Form, step: FormStep): boolean =>
	step.kind !== "filter" && branchesHeld(form, step.id).length > 0

/** The line down from a step's paths and "then", over the step they all continue to. */
const joinMark = <M>(h: Html.H<M>, step: FormStep, place: number, within?: Within) =>
	h.li
		.key(`then-${placed(within, place)}`)
		.attrs({ "aria-label": `After ${nameWords(step.id)}'s paths, then`, ...sx(flow.joint) })
		.children(
			h.span.attrs({ "aria-hidden": "true", ...sx(flow.line, flow.short) }),
			h.p.attrs(sx(styles.then)).children("then"),
		)

/** The path a run takes: what starts it, then each step on a line, a "+" between each two. */
const pathPart = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
): View.Content<M, QueueNeeds | SigningSecretNeeds> => {
	const found = options_.open === null ? undefined : locate(options_.form, options_.open)
	const open = found === undefined ? undefined : stepsIn(options_.form, found.within)[found.index]
	const number = numberOf(options_.form, open)
	return h.div.children(
		options_.fieldsFromRun !== undefined &&
			Button(h, { size: "sm", emphasis: "ghost" })
				.on("click", options_.fieldsFromRun)
				.children("Pick fields from the last test"),
		options_.form.moved !== undefined &&
			h.p.attrs({ role: "status", ...sx(styles.note) }).children(
				`Moved ${nameWords(options_.form.moved.step)}. `,
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", options_.edit({ _tag: "UndoMove" }))
					.children("Undo"),
			),
		// the drag is mounted on a wrapper: the kit finds its zones inside the element it is mounted on,
		// not the element itself
		h.div.onMount(options_.drag({})).children(
			h.ol
				.attrs({
					"aria-label": "What it does, in order",
					...dragSortAttrs.zone(zoneOf(undefined)),
					...sx(flow.board),
				})
				.children(triggerPart(h, options_), listPart(h, options_)),
		),
		// the draft's live count of its nodes against the most the agent service takes
		options_.nodes !== null &&
			options_.nodes >= NODES_NEAR &&
			h.p
				.attrs({ role: "status", ...sx(styles.note) })
				.children(`${options_.nodes} of ${NODES_MOST} steps used`),
		// the open step's settings, over the page's end, the path still beside them
		Sheet(h, {
			key: "step-settings",
			open: open !== undefined,
			side: "end",
			size: "md",
			title: open === undefined ? "Step" : `Step ${number}: ${nameWords(open.id)}`,
			onOpenChange: (opens) => (opens ? undefined : options_.onOpen(null)),
			children: [
				open === undefined || found === undefined
					? null
					: stepPanel(h, options_, open, found.index, found.within),
			],
		}),
	)
}

/** The fields of each run: who it acts as, what it may spend, and how it tells and paces itself. */
export const RunsPart = <M>(h: Html.H<M>, options_: RunsOptions<M>): View.Content<M> => {
	const { form } = options_
	const set = (field: "budget" | "errorLimit", value: string) =>
		options_.edit({ _tag: "Set", field, value })
	return h.fieldset.attrs(sx(styles.part)).children(
		h.legend.attrs(sx(styles.legend)).children("Each run"),
		h.div.attrs(sx(styles.runs)).children(
			h.label.attrs(sx(kit.label, styles.cell)).children(
				"Spends at most, in dollars",
				Input(h)
					.attrs({ inputmode: "decimal" })
					.value(form.budget)
					.on("input", ({ value }) => set("budget", value)),
			),
			h.label.attrs(sx(kit.label, styles.cell)).children(
				"Off after this many failed runs in a row",
				Input(h)
					.attrs({ placeholder: "3", inputmode: "numeric" })
					.value(form.errorLimit)
					.on("input", ({ value }) => set("errorLimit", value)),
			),
			TellsFields(h, {
				form,
				channels: options_.channels,
				set: (field, value) => options_.edit({ _tag: "Set", field, value }),
			}),
			PaceFields(h, {
				form,
				starts: form.trigger.kind,
				set: (field, value) => options_.edit({ _tag: "Set", field, value }),
			}),
		),
		form.budget.trim() !== "" &&
			Number(form.budget.replace(/^\$/u, "")) === 0 &&
			h.p
				.attrs(sx(styles.note))
				.children("A budget of $0 stops every run before it spends anything."),
	)
}

/** The draft as the path a run takes: what starts it, then each step on a line. */
export const Builder = <M>(
	h: Html.H<M>,
	options_: BuilderOptions<M>,
): View.Content<M, QueueNeeds | SigningSecretNeeds> => pathPart(h, options_)
