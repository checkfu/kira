import { Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { ShowText } from "./ShowText.ts"
import { Option, Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { Button, ButtonLabel } from "./Button.ts"
import { field as fieldStyles } from "./FormControls.ts"
import { Popover } from "./Popover.ts"
import { sx, liveRegion, visuallyHidden } from "./Sx.ts"
import { touchArea } from "./touch.stylex.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	font,
	leading,
	motion,
	space,
	stroke,
	tracking,
	weight,
	family,
} from "./tokens.stylex.ts"
import { direction, inlineKey } from "./Direction.ts"
import { AgentAvatar } from "./AgentEditor.ts"
import { StatusBadge } from "./StatusBadge.ts"
import { CheckboxGroup } from "./CheckboxGroup.ts"
import { StepPicker } from "./StepPicker.ts"
import { SampleEmail } from "./SampleEmail.ts"
import { pullLines, withPull } from "./domain/EmailParser.ts"
import { Outcome, pendingOf, refusalOf } from "./domain/Outcome.ts"
import {
	conditionsFromGroups,
	conditionsHold,
	conditionsOf,
	decodeConditions,
	encodeConditions,
	ruleGroups,
	ruleHolds,
	written,
} from "./domain/Conditions.ts"
import type { MapperDataType, RuleGroups } from "./domain/Conditions.ts"
import { Callout } from "./Callout.ts"
import { anchorName } from "./Anchor.ts"
import { labels, localeSource } from "./Locale.ts"
import { stepPanelLabels } from "./locale/en/stepPanel.ts"
import {
	choicesOf,
	flatRules,
	joinSegments,
	mapRules,
	renamedTo,
	ruleEdits,
	segmentsOf,
	fieldErrors,
	setupDone,
	stagesOf,
	StepPanelCapability,
	StepPanelEvents,
	StepPanelProps,
	TOKEN,
	tokenOf,
} from "./StepPanel.core.ts"
import type { MapperField, MapperChoice, Stage } from "./StepPanel.core.ts"
import type { Reader } from "./locale/labels.ts"

const english = stepPanelLabels
const { t } = labels(english)
type LabelKey = keyof typeof english

// Step Panel: one step's setup in three stages, Setup › Configure › Test, each marked done, needing
// attention or not started, with Continue at the foot. Setup chooses what the step does (from a
// searchable catalog of apps and events, or from plain lists) and the account. Configure fills its
// fields: a field mixes typed text with data from earlier steps, shown as pills with the step they
// come from, their type and a sample value; "Insert data" opens a searchable list of every earlier
// step's output. A list or yes/no field can switch to a custom value mapped from data. Filters and
// paths take rules in "and" groups joined by "or", said back in a sentence and checked against the
// sample data. Test runs the step: a trigger finds sample records to choose from, an action runs
// with the samples, and what came back is listed as data later steps can insert. A stage opens once
// the ones before it are done; Continue on the last asks the app to open the next step.
//
// The app owns the setup. Lists and switches ask at once; text asks when the person leaves the field
// (`change`), and an inserted pill asks at once, so typing never sends a command per key.

export {
	conditionOperators,
	conditionsFromGroups,
	conditionsHold,
	conditionsOf,
	encodeConditions,
	MapperCatalog,
	MapperChoice,
	MapperConditions,
	MapperData,
	MapperDataType,
	MapperField,
	MapperOperator,
	MapperRule,
	MapperTest,
	ruleGroups,
	ruleHolds,
	segmentsOf,
	StepPanelCapability,
	StepPanelEvents,
	StepPanelProps,
} from "./StepPanel.core.ts"

const StepPanelModel = /* @__PURE__ */ Schema.Struct({
	/** text the person typed, by editor id, until it's committed and the value comes back */
	drafts: Schema.Record(Schema.String, Schema.String),
	/** editors whose draft went out on `change` */
	sent: Schema.Array(Schema.String),
	/** where the caret was in each editor, as an offset into its whole value */
	carets: Schema.Record(Schema.String, Schema.Number),
	/** the editor whose data list is open */
	picking: Schema.NullOr(Schema.String),
	pickQuery: Schema.String,
	pickActive: Schema.NullOr(Schema.String),
	/** select and yes/no fields switched to a custom value */
	custom: Schema.Array(Schema.String),
	/** the catalog is open to change what the step does */
	changing: Schema.Boolean,
	/** the step's new name while it's being renamed */
	renaming: Schema.NullOr(Schema.String),
	/** the stage the person opened; null follows the work: the first stage not done */
	stage: Schema.NullOr(Schema.Literals(["setup", "configure", "test"])),
})
type StepPanelModel = typeof StepPanelModel.Type

const StepPanelMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	PickedApp: { value: Schema.String },
	PickedEvent: { value: Schema.String },
	PickedStepPicker: { app: Schema.String, event: Schema.String },
	ClickedChange: {},
	RequestedCloseStepPicker: {},
	PickedAccount: { value: Schema.String },
	ClickedConnect: {},
	ClickedReconnect: {},
	ClickedRefreshOptions: { field: Schema.String },
	/** an editor's text segment changed; `segment` counts the text runs between pills */
	TypedField: {
		field: Schema.String,
		text: Schema.String,
		caret: Schema.optional(Schema.NullOr(Schema.Number)),
		segment: Schema.optional(Schema.Number),
	},
	MovedCaret: {
		field: Schema.String,
		caret: Schema.NullOr(Schema.Number),
		segment: Schema.optional(Schema.Number),
	},
	PressedSegmentKey: {
		field: Schema.String,
		segment: Schema.Number,
		key: Schema.String,
		start: Schema.Number,
		end: Schema.Number,
	},
	CommittedField: { field: Schema.String },
	/** set and commit a field at once: a select, a switch, or an agent filling it in */
	UpdatedField: { field: Schema.String, value: Schema.String },
	InsertedData: { field: Schema.String, token: Schema.String },
	ClickedRemoveToken: { field: Schema.String, index: Schema.Number },
	ToggledDataPicker: { field: Schema.String, open: Schema.Boolean },
	UpdatedDataQuery: { query: Schema.String },
	PressedDataKey: { key: Schema.String },
	HoveredData: { token: Schema.String },
	ClickedCustom: { field: Schema.String, custom: Schema.Boolean },
	PickedMatch: { field: Schema.String, match: Schema.Literals(["all", "any"]) },
	PickedOperator: { field: Schema.String, index: Schema.Number, op: Schema.String },
	/** an "and" rule at the end of a group; the last group by default */
	ClickedAddRule: { field: Schema.String, group: Schema.optional(Schema.Number) },
	/** an "or" group with one blank rule */
	ClickedAddGroup: { field: Schema.String },
	ClickedStage: { stage: Schema.Literals(["setup", "configure", "test"]) },
	ClickedContinue: {},
	ClickedRemoveRule: { field: Schema.String, index: Schema.Number },
	PickedSample: { sample: Schema.String },
	ClickedRename: {},
	UpdatedName: { name: Schema.String },
	PressedNameKey: { key: Schema.String },
	CommittedName: {},
	ClickedTest: {},
})
type StepPanelMessage = typeof StepPanelMessage.Type

const SegmentRef = /* @__PURE__ */ Html.ref("StepPanel.segment", "textarea")
const DataSearchRef = /* @__PURE__ */ Html.ref("StepPanel.dataSearch", "input")
const DataOptionRef = /* @__PURE__ */ Html.ref("StepPanel.dataOption", "li")
const NameRef = /* @__PURE__ */ Html.ref("StepPanel.name", "input")
const silent = () => Component.noop

/** Where text run `segment` starts in the whole value. */
const offsetOf = (texts: ReadonlyArray<string>, pills: ReadonlyArray<string>, segment: number) =>
	texts.slice(0, segment).reduce((n, t, i) => n + t.length + (pills[i]?.length ?? 0), 0)
/** The text run and offset in it for a caret in the whole value; a caret inside a pill goes after it. */
const locate = (value: string, caret: number) => {
	const { texts, pills } = segmentsOf(value)
	let start = 0
	for (let i = 0; i < texts.length; i++) {
		const end = start + texts[i]!.length
		if (caret <= end) {
			return { segment: i, offset: Math.max(0, caret - start) }
		}
		const after = end + (pills[i]?.length ?? 0)
		if (caret < after) {
			return { segment: i + 1, offset: 0 }
		}
		start = after
	}
	return { segment: texts.length - 1, offset: texts.at(-1)?.length ?? 0 }
}

// An editor is one place text and pills are typed: a text field (its id), or one side of a
// condition (`field#rule#left`). Its value is read from, and written back into, its field's value.
const RULE = "#"
const editorParts = (editor: string) => {
	const [field = editor, rule, side] = editor.split(RULE)
	return rule === undefined
		? { field, rule: null, side: null }
		: { field, rule: Number(rule), side: side === "right" ? ("right" as const) : ("left" as const) }
}
const ruleEditor = (field: string, rule: number, side: "left" | "right") =>
	`${field}${RULE}${rule}${RULE}${side}`

const editable = (p: StepPanelProps) => p.readOnly === undefined
const idle = (p: StepPanelProps) => pendingOf(p.outcome) === null
const fieldOf = (p: StepPanelProps, id: string) => p.fields?.find((f) => f.id === id)
const storedOf = (p: StepPanelProps, editor: string) => {
	const { field, rule, side } = editorParts(editor)
	const f = fieldOf(p, field)
	if (f === undefined) {
		return undefined
	}
	if (rule === null) {
		return f.value
	}
	return flatRules(conditionsOf(f.value))[rule]?.[side ?? "left"]
}
const live = (m: StepPanelModel, p: StepPanelProps, editor: string) => {
	const draft = m.drafts[editor]
	const stored = storedOf(p, editor)
	return (
		draft !== undefined &&
		stored !== undefined &&
		draft !== stored &&
		(!m.sent.includes(editor) || pendingOf(p.outcome) === "field" || refusalOf(p.outcome) !== null)
	)
}
const shownOf = (m: StepPanelModel, p: StepPanelProps, editor: string) =>
	live(m, p, editor) ? (m.drafts[editor] ?? "") : (storedOf(p, editor) ?? "")
/** The field's whole value with this editor's text in it: what a RequestedField carries. */
const fieldValueWith = (m: StepPanelModel, p: StepPanelProps, editor: string, text: string) => {
	const { field, rule, side } = editorParts(editor)
	const f = fieldOf(p, field)
	if (f === undefined) {
		return undefined
	}
	if (rule === null) {
		return { field, value: text }
	}
	const groups = mapRules(ruleGroups(conditionsOf(f.value)), (r, i) => ({
		...r,
		left: i === rule && side === "left" ? text : shownOf(m, p, ruleEditor(field, i, "left")),
		right: i === rule && side === "right" ? text : shownOf(m, p, ruleEditor(field, i, "right")),
	}))
	return { field, value: encodeConditions(conditionsFromGroups(groups)) }
}
const chosen = (c: MapperChoice | undefined, value: string) => {
	const option = c?.options.find((o) => o.value === value)
	return option === undefined ? `${value} isn't offered.` : option.disabled
}
const tokens = (p: StepPanelProps) =>
	(p.data ?? []).flatMap((d) =>
		d.fields.map((f) => ({ token: tokenOf(d.step, f.path), step: d, field: f })),
	)
const tokenInfo = (p: StepPanelProps, token: string) => tokens(p).find((t) => t.token === token)
const isCustom = (m: StepPanelModel, f: MapperField) =>
	f.kind !== "conditions" &&
	f.kind !== "text" &&
	f.kind !== "long" &&
	(m.custom.includes(f.id) || f.value.includes("{{"))
const filled = (m: StepPanelModel, p: StepPanelProps, f: MapperField) => {
	if (f.kind !== "conditions") {
		return shownOf(m, p, f.id).trim() !== ""
	}
	return flatRules(conditionsOf(f.value)).some(
		(r, i) => shownOf(m, p, ruleEditor(f.id, i, "left")).trim() !== "" && r.op !== "",
	)
}
const missing = (m: StepPanelModel, p: StepPanelProps) =>
	(p.fields ?? []).filter((f) => f.required === true && !filled(m, p, f))
/** Pills whose data is gone: the step was removed, or moved after this one. */
const broken = (m: StepPanelModel, p: StepPanelProps) =>
	(p.fields ?? []).filter((f) => {
		const text = f.kind === "conditions" ? f.value : shownOf(m, p, f.id)
		return [...text.matchAll(TOKEN)].some((t) => tokenInfo(p, t[0]) === undefined)
	})
const canTest = (m: StepPanelModel, p: StepPanelProps) =>
	p.can.includes("test") &&
	editable(p) &&
	idle(p) &&
	setupDone(p) &&
	missing(m, p).length === 0 &&
	broken(m, p).length === 0

// The three stages a person works through, Setup › Configure › Test. A step without a test (a
// path's rules) has the first two. Each is done, needs attention, or hasn't started.
const stageWords: Record<Stage, string> = { setup: "Setup", configure: "Configure", test: "Test" }
const stageDone = (m: StepPanelModel, p: StepPanelProps, stage: Stage) =>
	stage === "setup"
		? setupDone(p)
		: stage === "configure"
			? setupDone(p) &&
				missing(m, p).length === 0 &&
				broken(m, p).length === 0 &&
				fieldErrors(p).length === 0
			: p.test?.status === "succeeded" && p.test.stale !== true
/** A stage opens once the stages before it are done. */
const stageOpen = (m: StepPanelModel, p: StepPanelProps, stage: Stage) => {
	const stages = stagesOf(p)
	return stages.slice(0, stages.indexOf(stage)).every((s) => stageDone(m, p, s))
}
/**
 * The stage on show: the one the person opened while it's open; otherwise Setup until it's done,
 * then Configure. Finishing setup moves on by itself, but Test waits for Continue, so filling the
 * last required field never pulls the fields away.
 */
const stageOf = (m: StepPanelModel, p: StepPanelProps): Stage => {
	const stages = stagesOf(p)
	if (m.stage !== null && stages.includes(m.stage) && stageOpen(m, p, m.stage)) {
		return m.stage
	}
	return stageDone(m, p, "setup") ? "configure" : "setup"
}
type StageMark = "done" | "attention" | "todo"
const stageMark = (m: StepPanelModel, p: StepPanelProps, stage: Stage): StageMark => {
	if (stageDone(m, p, stage)) {
		return "done"
	}
	if (stage === "setup") {
		return p.app.value !== null ? "attention" : "todo"
	}
	if (stage === "configure") {
		return stageOpen(m, p, stage) ? "attention" : "todo"
	}
	return p.test?.status === "failed" || p.test?.status === "refused" || p.test?.stale === true
		? "attention"
		: "todo"
}
const markWords: Record<StageMark, string> = {
	done: "done",
	attention: "needs attention",
	todo: "not started",
}

const withoutKey = (record: Readonly<Record<string, string>>, key: string) =>
	Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

const typeWords: Record<MapperDataType, LabelKey> = {
	text: "stepPanel.typeText",
	number: "stepPanel.typeNumber",
	date: "stepPanel.typeDate",
	boolean: "stepPanel.typeYesNo",
	list: "stepPanel.typeList",
	email: "stepPanel.typeEmail",
	url: "stepPanel.typeLink",
	object: "stepPanel.typeObject",
}
/** Data of this type fits a field expecting that type. Text fits text, email and link fields. */
const fits = (expected: MapperDataType | undefined, actual: MapperDataType | undefined) =>
	expected === undefined ||
	actual === undefined ||
	expected === actual ||
	(expected === "text" && actual !== "object" && actual !== "list") ||
	(actual === "text" && (expected === "email" || expected === "url"))
/** The value with each pill's sample in its place: what a test would send. */
const resolved = (p: StepPanelProps, value: string) =>
	value.replaceAll(TOKEN, (token) => tokenInfo(p, token)?.field.sample ?? "…")
/** The value with every pill's sample in place, or undefined when a pill has no sample. */
const sampleOf = (p: StepPanelProps, value: string) => {
	const unknown = [...value.matchAll(TOKEN)].some(
		(t) => tokenInfo(p, t[0])?.field.sample === undefined,
	)
	return unknown ? undefined : resolved(p, value)
}

const operatorTypeWords = {
	text: "stepPanel.typeText",
	number: "stepPanel.typeNumber",
	date: "stepPanel.typeDate",
	any: "stepPanel.typeAnyData",
} as const satisfies Record<string, LabelKey>

/** A conditions field's rules as shown, typed text included, as groups. */
const shownConditions = (m: StepPanelModel, p: StepPanelProps, f: MapperField) =>
	conditionsFromGroups(
		mapRules(ruleGroups(conditionsOf(f.value)), (r, i) => ({
			...r,
			left: shownOf(m, p, ruleEditor(f.id, i, "left")),
			right: shownOf(m, p, ruleEditor(f.id, i, "right")),
		})),
	)
/** One side of a rule in words: a lone pill reads as its data's name; typed text goes in quotes, numbers don't. */
const sideWords = (p: StepPanelProps, value: string, quote: boolean) => {
	const { texts, pills } = segmentsOf(value)
	if (pills.length === 1 && texts.every((t) => t.trim() === "")) {
		return tokenInfo(p, pills[0]!)?.field.label ?? "missing data"
	}
	const text = value
		.replaceAll(TOKEN, (token) => tokenInfo(p, token)?.field.label ?? "missing data")
		.trim()
	return quote && pills.length === 0 && !/^-?[\d.,]+$/u.test(text) ? `“${text}”` : text
}
/** The rules in a sentence, and whether the sample data passes them (undefined when that can't be told). */
const describeRules = (h: Reader, m: StepPanelModel, p: StepPanelProps, f: MapperField) => {
	const conditions = shownConditions(m, p, f)
	const groups = ruleGroups(conditions)
		.map((g) => g.filter(written))
		.filter((g) => g.length > 0)
	if (groups.length === 0) {
		return undefined
	}
	const ops = f.operators ?? []
	const words = groups.map((g) =>
		g
			.map((r) => {
				const op = ops.find((o) => o.value === r.op)
				return `${sideWords(p, r.left, false)} ${op?.label ?? r.op}${op?.unary === true ? "" : ` ${sideWords(p, r.right, true)}`}`
			})
			.join(" and "),
	)
	const sample = conditionsHold(conditions, (r) => {
		const left = sampleOf(p, r.left)
		const right = sampleOf(p, r.right)
		return left === undefined || right === undefined ? undefined : ruleHolds(r.op, left, right)
	})
	return { text: t(h, "stepPanel.passesWhenWords", { words: words.join(", or ") }), sample }
}
/** One written rule checked against the sample data: what the data was, and whether the rule holds. */
const sampleVerdict = (m: StepPanelModel, p: StepPanelProps, f: MapperField, index: number) => {
	const rule = flatRules(shownConditions(m, p, f))[index]
	if (rule === undefined || !written(rule) || !rule.left.includes("{{")) {
		return undefined
	}
	const left = sampleOf(p, rule.left)
	const right = sampleOf(p, rule.right)
	const holds =
		left === undefined || right === undefined ? undefined : ruleHolds(rule.op, left, right)
	return holds === undefined || left === undefined ? undefined : { holds, value: left }
}

/** The data list for an open editor: matches for the search, grouped by step. */
const dataGroups = (m: StepPanelModel, p: StepPanelProps) => {
	const words = m.pickQuery
		.toLowerCase()
		.split(/\s+/u)
		.filter((w) => w !== "")
	return (p.data ?? [])
		.map((d) => ({
			step: d,
			fields: d.fields.filter((f) => {
				const hay = `${d.label} ${f.label} ${f.path} ${f.sample ?? ""}`.toLowerCase()
				return words.every((w) => hay.includes(w))
			}),
		}))
		.filter((g) => g.fields.length > 0)
}
const dataOptions = (m: StepPanelModel, p: StepPanelProps) =>
	dataGroups(m, p).flatMap((g) => g.fields.map((f) => tokenOf(g.step.step, f.path)))
const dataActive = (m: StepPanelModel, p: StepPanelProps) => {
	const all = dataOptions(m, p)
	return all.find((t) => t === m.pickActive) ?? all[0]
}

/** Agents choose the app, event and account, set fields (tokens included), and run a test. */
const StepPanelAgent = Agent.contract({
	component: "StepPanel",
	message: StepPanelMessage,
	id: (props: StepPanelProps) => props.agentId ?? `step:${props.id}`,
	label: (_model: StepPanelModel, props: StepPanelProps) => `Step setup: ${props.title}`,
	snapshot: {
		schema: Schema.Struct({
			app: Schema.NullOr(Schema.String),
			event: Schema.NullOr(Schema.String),
			account: Schema.NullOr(Schema.String),
			fields: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					label: Schema.String,
					kind: Schema.String,
					value: Schema.String,
					required: Schema.Boolean,
					error: Schema.NullOr(Schema.String),
				}),
			),
			test: Schema.NullOr(
				Schema.Struct({
					status: Schema.NullOr(Schema.String),
					result: Schema.NullOr(Schema.String),
				}),
			),
			readOnly: Schema.NullOr(Schema.String),
			outcome: Schema.NullOr(Outcome),
			stage: Schema.String,
			stages: Schema.Array(Schema.Struct({ stage: Schema.String, mark: Schema.String })),
		}),
		from: (m: StepPanelModel, p: StepPanelProps) => ({
			app: p.app.value,
			event: p.event?.value ?? null,
			account: p.account?.value ?? null,
			fields: (p.fields ?? []).map((f) => ({
				id: f.id,
				label: f.label,
				kind: f.kind,
				value: clip(f.kind === "conditions" ? f.value : shownOf(m, p, f.id), 240),
				required: f.required === true,
				error: f.error ?? null,
			})),
			test:
				p.test === undefined
					? null
					: {
							status: p.test.status ?? null,
							result:
								p.test.error ?? (p.test.output === undefined ? null : clip(p.test.output, 300)),
						},
			readOnly: p.readOnly?.text ?? null,
			outcome: p.outcome ?? null,
			stage: stageOf(m, p),
			stages: stagesOf(p).map((stage) => ({ stage, mark: stageMark(m, p, stage) })),
		}),
	},
	choices: (_m: StepPanelModel, p: StepPanelProps) => [
		...(p.catalog?.apps ?? []).flatMap((a) =>
			a.disabled !== undefined
				? []
				: a.events.flatMap((e) =>
						e.disabled === undefined &&
						(p.catalog?.for === "trigger" ? e.kind === "trigger" : e.kind !== "trigger")
							? [{ value: `${a.id}/${e.id}`, label: `Step: ${a.name} › ${e.label}` }]
							: [],
					),
		),
		...p.app.options.flatMap((o) =>
			o.disabled === undefined ? [{ value: `app:${o.value}`, label: `App: ${o.label}` }] : [],
		),
		...(p.event?.options ?? []).flatMap((o) =>
			o.disabled === undefined ? [{ value: `event:${o.value}`, label: `Event: ${o.label}` }] : [],
		),
		...(p.account?.options ?? []).flatMap((o) =>
			o.disabled === undefined
				? [{ value: `account:${o.value}`, label: `Account: ${o.label}` }]
				: [],
		),
		...tokens(p).map((t) => ({
			value: t.token,
			label: `Data: ${t.step.label} › ${t.field.label}${t.field.sample === undefined ? "" : ` (${clip(t.field.sample, 40)})`}`,
		})),
	],
	actions: {
		PickedApp: {
			description: "Choose the app by value (see page_query)",
			enabled: (_m, p) => editable(p) && idle(p) && p.catalog === undefined,
			check: (_m, p, message: { readonly value: string }) => chosen(p.app, message.value),
		},
		PickedEvent: {
			description: "Choose the event by value",
			enabled: (_m, p) =>
				editable(p) && idle(p) && p.event !== undefined && p.catalog === undefined,
			check: (_m, p, message: { readonly value: string }) => chosen(p.event, message.value),
		},
		PickedStepPicker: {
			description:
				"Choose what the step does from the catalog, by app id and event id (choices app/event)",
			enabled: (_m, p) => editable(p) && idle(p) && p.catalog !== undefined,
			check: (_m, p, message: { readonly app: string; readonly event: string }) => {
				const app = p.catalog?.apps.find((a) => a.id === message.app)
				const event = app?.events.find((e) => e.id === message.event)
				return app === undefined || event === undefined
					? `${message.app}/${message.event} isn't offered.`
					: (app.disabled ?? event.disabled)
			},
		},
		PickedAccount: {
			description: "Choose the account by value",
			enabled: (_m, p) => editable(p) && idle(p) && p.account !== undefined,
			check: (_m, p, message: { readonly value: string }) => chosen(p.account, message.value),
		},
		ClickedConnect: {
			description: "Start connecting a new account (a person signs in)",
			enabled: (_m, p) =>
				editable(p) && idle(p) && p.account !== undefined && p.can.includes("connect"),
		},
		UpdatedField: {
			description:
				"Set a field by id. Map data with {{step.path}} tokens from page_query; a conditions field takes JSON {match, rules:[{left, op, right}]}.",
			enabled: (_m, p) => editable(p) && (p.fields ?? []).length > 0,
			check: (_m, p, message: { readonly field: string; readonly value: string }) => {
				const f = fieldOf(p, message.field)
				if (f === undefined) {
					return `${message.field} isn't a field here.`
				}
				if (f.kind === "select" && !message.value.includes("{{")) {
					return chosen({ value: null, options: f.options ?? [] }, message.value)
				}
				if (
					f.kind === "boolean" &&
					message.value !== "true" &&
					message.value !== "false" &&
					!message.value.includes("{{")
				) {
					return "Use true or false, or map data."
				}
				if (f.kind === "conditions" && Option.isNone(decodeConditions(message.value))) {
					return "Use {match: all|any, rules: [{left, op, right}]}."
				}
				if (f.kind === "choices") {
					const unknown = choicesOf(message.value).find(
						(v) => !(f.options ?? []).some((o) => o.value === v && o.disabled === undefined),
					)
					if (unknown !== undefined) {
						return `${unknown} isn't a choice here.`
					}
				}
				return undefined
			},
		},
		PickedSample: {
			description: "Choose the sample record later steps use",
			enabled: (_m, p) => editable(p) && (p.test?.samples?.options.length ?? 0) > 0,
			check: (_m, p, message: { readonly sample: string }) =>
				p.test?.samples?.options.some((o) => o.id === message.sample) === true
					? undefined
					: `${message.sample} isn't a sample here.`,
		},
		ClickedTest: {
			description: "Test the step with the data it maps",
			enabled: (m, p) => canTest(m, p),
		},
		ClickedStage: {
			description:
				"Open a stage: setup, configure or test. A stage opens once the ones before it are done.",
			check: (m, p, message: { readonly stage: Stage }) =>
				stageOpen(m, p, message.stage)
					? undefined
					: `Finish the stages before ${stageWords[message.stage]}.`,
		},
		ClickedContinue: {
			description: "Go to the next stage, or, from the last one, ask to open the next step",
			enabled: (m, p) => stageDone(m, p, stageOf(m, p)),
		},
		ClickedAddRule: {
			description: 'Add a blank "and" rule to a conditions field\'s group (the last by default)',
			enabled: (_m, p) => editable(p),
		},
		ClickedAddGroup: {
			description: 'Add an "or" group with one blank rule to a conditions field',
			enabled: (_m, p) => editable(p),
		},
	},
})

const coarse = "@media (pointer: coarse)"
const styles = stylex.create({
	wrap: {
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
		flexGrow: 1,
		maxWidth: 640,
		minWidth: 0,
		color: color.fg,
		fontSize: font.base,
	},
	titleRow: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	h: {
		margin: 0,
		flexGrow: 1,
		minWidth: 0,
		fontSize: font.lg,
		fontWeight: weight.semibold,
		letterSpacing: tracking.title,
		overflowWrap: "anywhere",
	},
	nameInput: { flexGrow: 1, minWidth: 0, fontSize: font.lg, fontWeight: weight.semibold },
	labelRow: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
		minHeight: `calc(${density.row} - 8px)`,
	},
	labelText: { fontSize: font.sm, fontWeight: weight.medium, color: color.fg },
	required: { color: color.danger, marginInlineStart: space.xxs },
	chosen: {
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.md,
		padding: space.md,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
	},
	chosenText: { display: "flex", flexDirection: "column", minWidth: 0 },
	chosenApp: { fontSize: font.xs, color: color.muted },
	chosenEvent: { fontWeight: weight.semibold, overflowWrap: "anywhere" },
	pickerBox: {
		display: "flex",
		flexDirection: "column",
		maxHeight: "min(70dvh, 720px)",
		minHeight: 0,
	},
	// the pill editor: text runs and pills flow and wrap like one field
	editor: {
		boxSizing: "border-box",
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xxs,
		minHeight: { default: 34, [coarse]: 44 },
		// on a touch screen each line of text is a whole target instead
		paddingBlock: { default: space.xs, [coarse]: 0 },
		paddingInline: space.md,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: { default: color.controlLine, ":has(:focus-visible)": color.focusRing },
		backgroundColor: color.panel,
		transitionProperty: "border-color",
		transitionDuration: motion.fast,
		cursor: "text",
		outline: {
			default: "none",
			":has(:focus-visible)": `${stroke.focus} solid ${color.focusRing}`,
		},
		outlineOffset: 0,
	},
	editorLong: { minHeight: 76, alignItems: "flex-start", alignContent: "flex-start" },
	editorInvalid: { borderColor: { default: color.danger, ":focus-within": color.danger } },
	segment: {
		boxSizing: "border-box",
		minWidth: 6,
		maxWidth: "100%",
		height: "auto",
		minHeight: { default: 22, [coarse]: density.control },
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.base, [coarse]: "1rem" },
		lineHeight: leading.body,
		resize: "none",
		overflow: "hidden",
		fieldSizing: "content",
		outline: "none",
		"::placeholder": { color: color.faint },
	},
	segmentLast: { flexGrow: 1, minWidth: 48 },
	pill: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		maxWidth: "100%",
		minWidth: 0,
		height: density.chip,
		paddingInlineStart: space.xxs,
		paddingInlineEnd: 0,
		borderRadius: corner.tag,
		backgroundColor: `color-mix(in srgb, ${color.accent} 10%, ${color.panel})`,
		boxShadow: `inset 0 0 0 1px ${tint.accentStrong}`,
		fontSize: font.sm,
		color: color.fg,
		whiteSpace: "nowrap",
	},
	pillBroken: {
		backgroundColor: `color-mix(in srgb, ${color.danger} 12%, ${color.panel})`,
		boxShadow: `inset 0 0 0 1px ${tint.dangerEdge}`,
		color: color.danger,
	},
	pillStep: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		minWidth: 16,
		height: 16,
		paddingInline: 3,
		borderRadius: `calc(${corner.tag} - 3px)`,
		backgroundColor: color.fg,
		color: color.accentFg,
		fontSize: font.xxs,
		fontWeight: weight.semibold,
		fontVariantNumeric: "tabular-nums",
	},
	pillLabel: { overflow: "hidden", textOverflow: "ellipsis", fontWeight: weight.medium },
	pillSample: { overflow: "hidden", textOverflow: "ellipsis", color: color.muted, maxWidth: 140 },
	pillRemove: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		// a chip's size, the least a pointer's target gets
		width: { default: density.chip, [coarse]: 32 },
		height: { default: density.chip, [coarse]: 32 },
		// a finger gets 44px around it
		position: { default: null, [coarse]: "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontSize: font.sm,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	insert: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		height: { default: 26, [coarse]: density.control },
		paddingInline: space.sm,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		whiteSpace: "nowrap",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	insertIcon: { fontFamily: family.mono, color: color.muted },
	linkButton: {
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		textDecoration: {
			default: "underline",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "underline" },
		},
		textUnderlineOffset: 2,
		cursor: "pointer",
		minHeight: { default: null, [coarse]: density.control },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	tools: { display: "inline-flex", alignItems: "center", gap: space.sm },
	preview: { margin: 0, fontSize: font.xs, color: color.muted, overflowWrap: "anywhere" },
	// a field and the sample email it reads: side by side where the panel is wide, else the email first
	withSample: { containerType: "inline-size", minWidth: 0 },
	withSampleGrid: {
		display: "grid",
		gap: space.md,
		alignItems: "start",
		gridTemplateColumns: {
			default: "minmax(0, 1fr)",
			"@container (min-width: 640px)": "minmax(0, 1fr) minmax(0, 1fr)",
		},
	},
	sampleFirst: { order: { default: -1, "@container (min-width: 640px)": 1 } },
	previewValue: { color: color.fg },
	// the data list, in a popover beside the field
	dataPop: {
		width: "min(92vw, 360px)",
		maxHeight: "min(60dvh, 440px)",
		padding: 0,
		display: "flex",
		flexDirection: "column",
	},
	dataSearch: {
		boxSizing: "border-box",
		width: "100%",
		height: { default: `calc(${density.control} + 6px)`, [coarse]: 44 },
		paddingInline: space.md,
		borderWidth: 0,
		borderBottomWidth: stroke.control,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.sm, [coarse]: "1rem" },
		outline: "none",
		"::placeholder": { color: color.faint },
	},
	dataList: {
		margin: 0,
		padding: space.xs,
		listStyle: "none",
		overflowY: "auto",
		overscrollBehavior: "contain",
	},
	dataGroup: { margin: 0, padding: 0, listStyle: "none" },
	dataHead: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingInline: space.sm,
		paddingTop: space.sm,
		paddingBottom: space.xs,
		fontSize: font.xs,
		fontWeight: weight.semibold,
		color: color.muted,
	},
	dataOption: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.md,
		minHeight: { default: `calc(${density.control} + 4px)`, [coarse]: 44 },
		paddingBlock: space.xs,
		paddingInline: space.sm,
		borderRadius: corner.control,
		cursor: "pointer",
		scrollMarginBlock: space.md,
	},
	dataOptionActive: { backgroundColor: color.hover },
	dataText: { display: "flex", flexDirection: "column", minWidth: 0 },
	dataLabel: { fontSize: font.sm, fontWeight: weight.medium },
	dataSample: {
		fontSize: font.xs,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	dataType: {
		paddingInline: space.sm,
		height: 18,
		display: "inline-flex",
		alignItems: "center",
		borderRadius: corner.pill,
		backgroundColor: color.selected,
		fontSize: font.xxs,
		fontWeight: weight.medium,
		color: color.muted,
		whiteSpace: "nowrap",
	},
	dataEmpty: { margin: 0, padding: space.lg, fontSize: font.sm, color: color.muted },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	warn: { margin: 0, fontSize: font.sm, color: color.warning },
	error: { margin: 0, fontSize: font.sm, color: color.danger },
	check: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		fontSize: font.sm,
		minHeight: { default: 28, [coarse]: 44 },
	},
	box: { width: 16, height: 16, margin: 0, accentColor: color.accent },
	row: { display: "flex", alignItems: "center", gap: space.md, flexWrap: "wrap" },
	reconnect: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: space.sm },
	// a condition: data, a comparison, a value; stacked when the panel is narrow
	rules: { display: "flex", flexDirection: "column", gap: space.md },
	rule: {
		display: "grid",
		gridTemplateColumns: {
			default: "minmax(0, 3fr) minmax(7rem, 2fr) minmax(0, 2fr) auto",
			"@container (max-width: 480px)": "minmax(0, 1fr) auto",
		},
		alignItems: "start",
		gap: space.sm,
		padding: { default: 0, "@container (max-width: 480px)": space.md },
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", "@container (max-width: 480px)": color.panel },
		boxShadow: {
			default: "none",
			"@container (max-width: 480px)": `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		},
	},
	ruleCell: {
		minWidth: 0,
		gridColumn: { default: "auto", "@container (max-width: 480px)": "1 / 2" },
	},
	ruleRemove: {
		gridColumn: { default: "auto", "@container (max-width: 480px)": "2 / 3" },
		gridRow: { default: "auto", "@container (max-width: 480px)": "1 / 2" },
	},
	ruleJoin: { fontSize: font.meta, fontWeight: weight.medium, color: color.faint },
	// one "or" group: its rules must all hold
	ruleGroup: {
		display: "flex",
		flexDirection: "column",
		alignItems: "stretch",
		gap: space.sm,
		minWidth: 0,
	},
	orDivider: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		"::before": {
			content: "''",
			flexGrow: 1,
			borderTopWidth: stroke.hairline,
			borderTopStyle: "dashed",
			borderTopColor: color.lineStrong,
		},
		"::after": {
			content: "''",
			flexGrow: 1,
			borderTopWidth: stroke.hairline,
			borderTopStyle: "dashed",
			borderTopColor: color.lineStrong,
		},
	},
	orAdd: {
		paddingTop: space.sm,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "dashed",
		borderTopColor: color.lineStrong,
	},
	ruleSample: {
		gridColumnStart: "1",
		gridColumnEnd: "-1",
		margin: 0,
		fontSize: font.xs,
		overflowWrap: "anywhere",
		fontVariantNumeric: "tabular-nums",
	},
	samplePass: { color: color.success },
	sampleFail: { color: color.warning },
	ruleSummary: {
		display: "grid",
		gap: space.xxs,
		padding: space.md,
		borderRadius: `calc(${corner.card} - 4px)`,
		backgroundColor: color.raised,
	},
	ruleSummaryText: {
		margin: 0,
		fontSize: font.sm,
		lineHeight: leading.body,
		overflowWrap: "anywhere",
	},
	ruleSummaryVerdict: { margin: 0, fontSize: font.sm, fontWeight: weight.medium },
	// Setup › Configure › Test
	stages: {
		display: "flex",
		alignItems: "stretch",
		gap: space.xxs,
		margin: 0,
		padding: 0,
		listStyle: "none",
		minWidth: 0,
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	stageItem: { display: "flex", alignItems: "center", gap: space.xxs, minWidth: 0 },
	stageSep: { color: color.faint, fontSize: font.sm, paddingInline: space.xxs },
	stage: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minHeight: { default: 36, [coarse]: 44 },
		paddingInline: space.sm,
		borderWidth: 0,
		borderBottomWidth: 2,
		borderBottomStyle: "solid",
		borderBottomColor: "transparent",
		marginBottom: -1,
		backgroundColor: "transparent",
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.semibold,
		cursor: "pointer",
		whiteSpace: "nowrap",
		borderStartStartRadius: corner.tag,
		borderStartEndRadius: corner.tag,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		transitionProperty: "color, border-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	stageCurrent: { color: color.fg, borderBottomColor: color.fg },
	stageLocked: {
		cursor: "not-allowed",
		color: {
			default: color.faint,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.faint },
		},
	},
	mark: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		width: 16,
		height: 16,
		borderRadius: corner.pill,
		fontSize: font.xxs,
		fontWeight: weight.bold,
		lineHeight: leading.solid,
	},
	markDone: { backgroundColor: color.success, color: color.accentFg },
	markAttention: { backgroundColor: color.caution, color: color.accentFg },
	markTodo: { boxShadow: `inset 0 0 0 1.5px ${color.lineStrong}` },
	stageBody: {
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
		minWidth: 0,
		margin: 0,
		padding: 0,
		borderWidth: 0,
	},
	// the stage's next step, full width, kept in view at the panel's foot
	footer: {
		position: "sticky",
		insetBlockEnd: 0,
		zIndex: 1,
		display: "grid",
		gap: space.xs,
		paddingBlock: space.md,
		marginTop: "auto",
		backgroundColor: color.app,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
	},
	footerButton: { width: "100%", justifyContent: "center" },
	outKey: {
		display: "inline-flex",
		alignItems: "center",
		alignSelf: "start",
		maxWidth: "100%",
		minHeight: 22,
		paddingInline: space.sm,
		borderRadius: corner.tag,
		backgroundColor: `color-mix(in srgb, ${color.accent} 8%, ${color.panel})`,
		boxShadow: `inset 0 0 0 1px ${tint.accentStrong}`,
		fontSize: font.xs,
		fontWeight: weight.medium,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	samples: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		padding: 0,
		borderWidth: 0,
	},
	sample: {
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr)",
		alignItems: "start",
		columnGap: space.md,
		padding: space.md,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: { default: color.line, ":has(:checked)": color.fg },
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		cursor: "pointer",
	},
	sampleText: { display: "flex", flexDirection: "column", minWidth: 0, fontSize: font.sm },
	sampleDetail: { fontSize: font.xs, color: color.muted, overflowWrap: "anywhere" },
	radio: { margin: 0, marginTop: 3, accentColor: color.accent },
	result: {
		display: "grid",
		gridTemplateColumns: "minmax(6rem, auto) minmax(0, 1fr)",
		gap: space.xs,
		columnGap: space.lg,
		margin: 0,
		fontSize: font.sm,
	},
	resultKey: { color: color.muted },
	resultValue: { margin: 0, overflowWrap: "anywhere", fontVariantNumeric: "tabular-nums" },
	checks: {
		display: "grid",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
		fontSize: font.sm,
	},
	caseCheck: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.md,
		rowGap: space.xxs,
	},
	checkLabel: { minWidth: 0, overflowWrap: "anywhere" },
	checkDetail: {
		gridColumnStart: "1",
		gridColumnEnd: "-1",
		color: color.muted,
		fontSize: font.xs,
		overflowWrap: "anywhere",
	},
	output: {
		margin: 0,
		marginTop: space.sm,
		maxHeight: 240,
		overflow: "auto",
		overscrollBehavior: "contain",
		padding: space.md,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		fontFamily: family.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		lineHeight: leading.body,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	summary: {
		cursor: "pointer",
		fontSize: font.sm,
		color: color.muted,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	container: { containerType: "inline-size", minWidth: 0 },
})

// a step's test is a run of that step: its status is a RunStatus, and absent until it's tested
const testTone = {
	untested: "neutral",
	queued: "neutral",
	running: "info",
	waiting: "warning",
	held: "warning",
	succeeded: "success",
	failed: "danger",
	stopped: "neutral",
	skipped: "neutral",
	refused: "danger",
} as const
const testWords = {
	untested: "Not tested",
	queued: "Testing…",
	running: "Testing…",
	waiting: "Testing…",
	held: "Test held for approval",
	succeeded: "Tested",
	failed: "Test failed",
	stopped: "Test stopped",
	skipped: "Test skipped",
	refused: "Test refused",
} as const

const focusSegment = (editor: string, value: string, caret: number) => {
	const at = locate(value, caret)
	const ref = SegmentRef.at(`${editor}:${at.segment}`)
	return [
		HtmlCommand.focus(ref, silent),
		HtmlCommand.select(ref, silent, { start: at.offset }),
	] as const
}

/**
 * One step's setup, beside the flow diagram (Flow Diagram). Key it by step id.
 *
 *   StepPanel(h, { key: step.id, props: { id, title, app, event, catalog, account, fields, data, test, can: ["test"] },
 *     onEmit: { RequestedAppEvent: ..., RequestedField: ..., RequestedTest: ..., ... } })
 */
export const StepPanel = /* @__PURE__ */ Html.component({
	name: "StepPanel",
	props: StepPanelProps,
	model: StepPanelModel,
	message: StepPanelMessage,
	events: StepPanelEvents,
	reads: { locale: localeSource, direction },
	restore: (model) => ({
		...model,
		picking: null,
		pickQuery: "",
		pickActive: null,
		renaming: null,
	}),
}).make({
	init: () => ({
		drafts: {},
		sent: [],
		carets: {},
		picking: null,
		pickQuery: "",
		pickActive: null,
		custom: [],
		changing: false,
		renaming: null,
		stage: null,
	}),
	subscriptions: ($) => [StepPanelAgent($)],
	update: ($, message: StepPanelMessage) => {
		const p = $.props
		const m = $.model
		/** Set an editor's text and ask for it at once. */
		const commitText = (editor: string, text: string, caret: number | null) => {
			const next = fieldValueWith(m, p, editor, text)
			if (next === undefined || !editable(p)) {
				return m
			}
			const step = $.evolve({
				picking: null,
				drafts: { ...m.drafts, [editor]: text },
				sent: [...m.sent.filter((x) => x !== editor), editor],
				carets: caret === null ? m.carets : { ...m.carets, [editor]: caret },
			}).emit(StepPanelEvents.RequestedField({ id: p.id, field: next.field, value: next.value }))
			if (caret === null) {
				return step
			}
			const [focus, select] = focusSegment(editor, text, caret)
			return step.run(focus).run(select)
		}
		/** Change a conditions field's rule groups and ask for them at once. */
		const setRules = (field: string, change: (groups: RuleGroups) => RuleGroups) => {
			const f = fieldOf(p, field)
			if (f === undefined || f.kind !== "conditions" || !editable(p)) {
				return m
			}
			const withDrafts = mapRules(ruleGroups(conditionsOf(f.value)), (r, i) => ({
				...r,
				left: shownOf(m, p, ruleEditor(field, i, "left")),
				right: shownOf(m, p, ruleEditor(field, i, "right")),
			}))
			const prefix = `${field}${RULE}`
			return $.evolve({
				drafts: Object.fromEntries(Object.entries(m.drafts).filter(([k]) => !k.startsWith(prefix))),
				sent: m.sent.filter((k) => !k.startsWith(prefix)),
			}).emit(
				StepPanelEvents.RequestedField({
					id: p.id,
					field,
					value: encodeConditions(conditionsFromGroups(change(withDrafts))),
				}),
			)
		}
		const insert = (editor: string, token: string) => {
			if (storedOf(p, editor) === undefined || token === "" || !editable(p)) {
				return m
			}
			const text = shownOf(m, p, editor)
			const at = Math.min(m.carets[editor] ?? text.length, text.length)
			const placed = locate(text, at)
			const { texts, pills } = segmentsOf(text)
			const start = offsetOf(texts, pills, placed.segment) + placed.offset
			const value = text.slice(0, start) + token + text.slice(start)
			return commitText(editor, value, start + token.length)
		}
		switch (message._tag) {
			case "PickedApp":
				return editable(p) && idle(p) && chosen(p.app, message.value) === undefined
					? $.emit(StepPanelEvents.RequestedApp({ id: p.id, app: message.value }))
					: m
			case "PickedEvent":
				return editable(p) && idle(p) && chosen(p.event, message.value) === undefined
					? $.emit(StepPanelEvents.RequestedEvent({ id: p.id, event: message.value }))
					: m
			case "PickedStepPicker": {
				const app = p.catalog?.apps.find((a) => a.id === message.app)
				const event = app?.events.find((e) => e.id === message.event)
				if (
					!editable(p) ||
					!idle(p) ||
					event === undefined ||
					app?.disabled !== undefined ||
					event.disabled !== undefined
				) {
					return m
				}
				return $.evolve({ changing: false, stage: null }).emit(
					StepPanelEvents.RequestedAppEvent({ id: p.id, app: message.app, event: message.event }),
				)
			}
			case "ClickedChange":
				return editable(p) && p.catalog !== undefined ? $.evolve({ changing: true }) : m
			case "RequestedCloseStepPicker":
				return $.evolve({ changing: false })
			case "PickedAccount":
				return editable(p) && idle(p) && chosen(p.account, message.value) === undefined
					? $.emit(StepPanelEvents.RequestedAccount({ id: p.id, account: message.value }))
					: m
			case "ClickedConnect":
				return editable(p) && idle(p) && p.can.includes("connect")
					? $.emit(StepPanelEvents.RequestedConnect({ id: p.id }))
					: m
			case "ClickedReconnect":
				return editable(p) &&
					idle(p) &&
					p.can.includes("connect") &&
					p.account?.value !== undefined &&
					p.account?.value !== null
					? $.emit(StepPanelEvents.RequestedConnect({ id: p.id, account: p.account.value }))
					: m
			case "ClickedRefreshOptions":
				return fieldOf(p, message.field) === undefined
					? m
					: $.emit(StepPanelEvents.RequestedOptions({ id: p.id, field: message.field }))
			case "TypedField": {
				const editor = message.field
				if (!editable(p) || storedOf(p, editor) === undefined) {
					return m
				}
				// a segment's text replaces that run in the whole value; without one, the text is the whole value
				let value = message.text
				let caret = message.caret ?? message.text.length
				if (message.segment !== undefined) {
					const { texts, pills } = segmentsOf(shownOf(m, p, editor))
					const segment = Math.min(message.segment, texts.length - 1)
					value = joinSegments(
						texts.map((t, i) => (i === segment ? message.text : t)),
						pills,
					)
					caret = offsetOf(texts, pills, segment) + (message.caret ?? message.text.length)
				}
				return $.evolve({
					drafts: { ...m.drafts, [editor]: value },
					sent: m.sent.filter((f) => f !== editor),
					carets: { ...m.carets, [editor]: caret },
				})
			}
			case "MovedCaret": {
				if (message.caret === null) {
					return m
				}
				const { texts, pills } = segmentsOf(shownOf(m, p, message.field))
				const caret =
					message.segment === undefined
						? message.caret
						: offsetOf(texts, pills, message.segment) + message.caret
				return $.evolve({ carets: { ...m.carets, [message.field]: caret } })
			}
			case "PressedSegmentKey": {
				const editor = message.field
				const text = shownOf(m, p, editor)
				const { texts, pills } = segmentsOf(text)
				const i = message.segment
				const collapsed = message.start === message.end
				if (!collapsed) {
					return m
				}
				// Backspace at a run's start, or Delete at its end, takes the pill beside it
				if (message.key === "Backspace" && message.start === 0 && i > 0) {
					const at = offsetOf(texts, pills, i) - pills[i - 1]!.length
					return commitText(
						editor,
						joinSegments(
							texts.slice(0, i - 1).concat(texts[i - 1]! + texts[i]!, texts.slice(i + 1)),
							pills.filter((_, k) => k !== i - 1),
						),
						at,
					)
				}
				if (message.key === "Delete" && message.start === texts[i]!.length && i < pills.length) {
					const at = offsetOf(texts, pills, i) + texts[i]!.length
					return commitText(
						editor,
						joinSegments(
							texts.slice(0, i).concat(texts[i]! + texts[i + 1]!, texts.slice(i + 2)),
							pills.filter((_, k) => k !== i),
						),
						at,
					)
				}
				// the arrows step over a pill into the next run
				if (message.key === "ArrowLeft" && message.start === 0 && i > 0) {
					const ref = SegmentRef.at(`${editor}:${i - 1}`)
					return $.run(HtmlCommand.focus(ref, silent)).run(
						HtmlCommand.select(ref, silent, { start: texts[i - 1]!.length }),
					)
				}
				if (
					message.key === "ArrowRight" &&
					message.start === texts[i]!.length &&
					i < pills.length
				) {
					const ref = SegmentRef.at(`${editor}:${i + 1}`)
					return $.run(HtmlCommand.focus(ref, silent)).run(
						HtmlCommand.select(ref, silent, { start: 0 }),
					)
				}
				return m
			}
			case "ClickedRemoveToken": {
				const editor = message.field
				const { texts, pills } = segmentsOf(shownOf(m, p, editor))
				const i = message.index
				if (i < 0 || i >= pills.length) {
					return m
				}
				const at = offsetOf(texts, pills, i) + texts[i]!.length
				return commitText(
					editor,
					joinSegments(
						texts.slice(0, i).concat(texts[i]! + texts[i + 1]!, texts.slice(i + 2)),
						pills.filter((_, k) => k !== i),
					),
					at,
				)
			}
			case "CommittedField": {
				const editor = message.field
				if (!editable(p) || !live(m, p, editor) || m.sent.includes(editor)) {
					return m
				}
				const next = fieldValueWith(m, p, editor, m.drafts[editor] ?? "")
				if (next === undefined) {
					return m
				}
				return $.evolve({ sent: [...m.sent, editor] }).emit(
					StepPanelEvents.RequestedField({ id: p.id, field: next.field, value: next.value }),
				)
			}
			case "UpdatedField": {
				const f = fieldOf(p, message.field)
				if (f === undefined || !editable(p)) {
					return m
				}
				return $.evolve({
					drafts:
						f.kind === "text" || f.kind === "long"
							? { ...m.drafts, [message.field]: message.value }
							: withoutKey(m.drafts, message.field),
					sent: [...m.sent.filter((x) => x !== message.field), message.field],
				}).emit(
					StepPanelEvents.RequestedField({ id: p.id, field: message.field, value: message.value }),
				)
			}
			case "InsertedData":
				return insert(message.field, message.token)
			case "ToggledDataPicker":
				if (message.open) {
					return m.picking === message.field
						? m
						: $.evolve({ picking: message.field, pickQuery: "", pickActive: null }).run(
								HtmlCommand.focus(DataSearchRef, silent),
							)
				}
				return m.picking === message.field ? $.evolve({ picking: null }) : m
			case "UpdatedDataQuery":
				return $.evolve({ pickQuery: message.query, pickActive: null })
			case "HoveredData":
				return $.evolve({ pickActive: message.token })
			case "PressedDataKey": {
				const all = dataOptions(m, p)
				const active = dataActive(m, p)
				if (message.key === "Enter") {
					return m.picking === null || active === undefined ? m : insert(m.picking, active)
				}
				if (all.length === 0) {
					return m
				}
				const at = Math.max(0, active === undefined ? -1 : all.indexOf(active))
				const next = all[(at + (message.key === "ArrowUp" ? -1 : 1) + all.length) % all.length]!
				return $.evolve({ pickActive: next }).run(
					HtmlCommand.scrollIntoView(DataOptionRef.at(next), silent, { block: "nearest" }),
				)
			}
			case "ClickedCustom": {
				const f = fieldOf(p, message.field)
				if (f === undefined || !editable(p)) {
					return m
				}
				const custom = message.custom
					? [...m.custom.filter((x) => x !== f.id), f.id]
					: m.custom.filter((x) => x !== f.id)
				// leaving a custom value: its pills don't fit a list, so the field starts empty
				return !message.custom && f.value.includes("{{")
					? $.evolve({ custom, drafts: withoutKey(m.drafts, f.id) }).emit(
							StepPanelEvents.RequestedField({ id: p.id, field: f.id, value: "" }),
						)
					: $.evolve({ custom })
			}
			case "PickedMatch":
				return setRules(message.field, (groups) => ruleEdits.match(groups, message.match))
			case "PickedOperator":
				return setRules(message.field, (groups) =>
					ruleEdits.operator(
						groups,
						message.index,
						message.op,
						fieldOf(p, message.field)?.operators ?? [],
					),
				)
			case "ClickedAddRule":
				return setRules(message.field, (groups) => ruleEdits.add(groups, message.group))
			case "ClickedAddGroup":
				return setRules(message.field, ruleEdits.group)
			case "ClickedRemoveRule":
				return setRules(message.field, (groups) => ruleEdits.remove(groups, message.index))
			case "PickedSample":
				return editable(p) && p.test?.samples?.options.some((o) => o.id === message.sample) === true
					? $.emit(StepPanelEvents.RequestedSample({ id: p.id, sample: message.sample }))
					: m
			case "ClickedRename":
				return editable(p) && p.can.includes("rename")
					? $.evolve({ renaming: p.title })
							.run(HtmlCommand.focus(NameRef, silent))
							.run(HtmlCommand.select(NameRef, silent, { start: 0, end: p.title.length }))
					: m
			case "UpdatedName":
				return m.renaming === null ? m : $.evolve({ renaming: message.name })
			case "PressedNameKey":
				if (message.key === "Escape") {
					return $.evolve({ renaming: null })
				}
				return message.key === "Enter" ? commitName() : m
			case "CommittedName":
				return commitName()
			case "ClickedTest":
				return canTest(m, p) ? $.emit(StepPanelEvents.RequestedTest({ id: p.id })) : m
			case "ClickedStage":
				return stagesOf(p).includes(message.stage) && stageOpen(m, p, message.stage)
					? $.evolve({ stage: message.stage, changing: false })
					: m
			case "ClickedContinue": {
				const stages = stagesOf(p)
				const current = stageOf(m, p)
				if (!stageDone(m, p, current)) {
					return m
				}
				const next = stages[stages.indexOf(current) + 1]
				return next === undefined
					? $.emit(StepPanelEvents.RequestedContinue({ id: p.id }))
					: $.evolve({ stage: next })
			}
		}
		function commitName() {
			if (m.renaming === null) {
				return m
			}
			const name = renamedTo(p.title, m.renaming)
			return name === null
				? $.evolve({ renaming: null })
				: $.evolve({ renaming: null }).emit(
						StepPanelEvents.RequestedRename({ id: p.id, title: name }),
					)
		}
	},
	view: (h, model) => {
		const p = h.props
		const base = `step-${p.id}`.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")
		const busy = !idle(p)
		const allTokens = tokens(p)
		const lacking = missing(model, p)
		const brokenFields = broken(model, p)
		type Msg = StepPanelMessage

		const select = (
			name: string,
			label: string,
			choice: MapperChoice,
			message: (value: string) => Msg,
		) => {
			const current = choice.options.find((o) => o.value === choice.value)
			return h.label.attrs(sx(fieldStyles.label)).children(
				h.span.attrs(sx(styles.labelText)).children(choice.label ?? label),
				h.select
					.attrs({ name: `${base}-${name}`, ...sx(fieldStyles.input) })
					.disabled(busy)
					.value(choice.value ?? "")
					.on("change", ({ value }) => message(value))
					.children(
						choice.value === null &&
							h.option
								.key("placeholder")
								.attrs({ value: "", disabled: "", selected: "" })
								.children(
									choice.placeholder ??
										t(h, "stepPanel.chooseLabel", { label: label.toLowerCase() }),
								),
						...choice.options.map((o) =>
							h.option
								.key(o.value)
								.attrs({ value: o.value })
								.disabled(o.disabled !== undefined)
								.children([o.label, o.note, o.disabled].filter((t) => t !== undefined).join(" · ")),
						),
					),
				current?.description !== undefined &&
					h.span.attrs(sx(fieldStyles.hint)).children(current.description),
			)
		}

		/** The data list for one editor, in a popover beside its "Insert data" button. */
		const dataPicker = (editor: string, label: string) => {
			const id = `${base}-data-${editor.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}`
			const open = model.picking === editor
			const groups = open ? dataGroups(model, p) : []
			const active = open ? dataActive(model, p) : undefined
			const optionId = (token: string) => `${id}-${token.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}`
			return [
				h.button
					.key(`insert-${editor}`)
					.attrs({
						type: "button",
						popovertarget: id,
						"aria-label": t(h, "stepPanel.insertDataIntoLabel", { label }),
						"aria-expanded": open ? "true" : "false",
						...sx(styles.insert, anchorName(id)),
					})
					.children(
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.insertIcon) }).children("{ }"),
						t(h, "stepPanel.insertData"),
					),
				Popover(h, {
					id,
					open,
					label: t(h, "stepPanel.dataForLabel", { label }),
					placement: "bottom-end",
					style: styles.dataPop,
					onToggle: (next) => StepPanelMessage.ToggledDataPicker({ field: editor, open: next }),
					children: open
						? [
								h.input
									.ref(DataSearchRef)
									.attrs({
										type: "search",
										role: "combobox",
										autocomplete: "off",
										"aria-label": t(h, "stepPanel.searchDataFromEarlier"),
										"aria-expanded": "true",
										"aria-controls": `${id}-list`,
										"aria-activedescendant": active === undefined ? undefined : optionId(active),
										placeholder: t(h, "stepPanel.searchEarlierSteps"),
										...sx(styles.dataSearch),
									})
									.value(model.pickQuery)
									.on("input", ({ value }) => StepPanelMessage.UpdatedDataQuery({ query: value }))
									.on(
										"keydown",
										({ key, composing }) =>
											!composing && (key === "ArrowDown" || key === "ArrowUp" || key === "Enter")
												? StepPanelMessage.PressedDataKey({ key })
												: undefined,
										{ preventDefault: true },
									),
								groups.length === 0
									? h.p.attrs(sx(styles.dataEmpty)).children(
											(p.data ?? []).length === 0
												? t(h, "stepPanel.noEarlierStepHas")
												: t(h, "stepPanel.nothingMatchesPickquery", {
														pickQuery: model.pickQuery.trim(),
													}),
										)
									: h.ul
											.attrs({
												id: `${id}-list`,
												role: "listbox",
												"aria-label": t(h, "stepPanel.data"),
												...sx(styles.dataList),
											})
											.children(
												...groups.map((g) =>
													h.li
														.key(g.step.step)
														.attrs({ role: "presentation" })
														.children(
															h.ul
																.attrs({
																	role: "group",
																	"aria-labelledby": `${id}-${g.step.step}`,
																	...sx(styles.dataGroup),
																})
																.children(
																	h.li
																		.key("head")
																		.attrs({
																			id: `${id}-${g.step.step}`,
																			role: "presentation",
																			...sx(styles.dataHead),
																		})
																		.children(
																			AgentAvatar(
																				h,
																				{
																					id: g.step.app ?? g.step.step,
																					name: g.step.app ?? g.step.label,
																					picture: g.step.picture,
																				},
																				"sm",
																			),
																			g.step.label,
																		),
																	...g.fields.map((f) => {
																		const token = tokenOf(g.step.step, f.path)
																		return h.li
																			.key(token)
																			.ref(DataOptionRef.at(token))
																			.attrs({
																				id: optionId(token),
																				role: "option",
																				"aria-selected": active === token ? "true" : "false",
																				...sx(
																					styles.dataOption,
																					active === token && styles.dataOptionActive,
																				),
																			})
																			.on("pointermove", () =>
																				active === token
																					? undefined
																					: StepPanelMessage.HoveredData({ token }),
																			)
																			.on(
																				"click",
																				StepPanelMessage.InsertedData({ field: editor, token }),
																			)
																			.children(
																				h.span
																					.attrs(sx(styles.dataText))
																					.children(
																						h.span.attrs(sx(styles.dataLabel)).children(f.label),
																						h.span
																							.attrs(sx(styles.dataSample))
																							.children(
																								f.sample === undefined
																									? t(h, "stepPanel.noSampleYet")
																									: f.sample,
																							),
																					),
																				f.type !== undefined &&
																					h.span
																						.attrs(sx(styles.dataType))
																						.children(t(h, typeWords[f.type])),
																			)
																	}),
																),
														),
												),
											),
							]
						: [],
				}),
			]
		}

		/** Text runs and pills, typed as one field. */
		const pillEditor = (
			editor: string,
			label: string,
			options: {
				readonly long: boolean
				readonly invalid: boolean
				readonly placeholder?: string | undefined
				readonly described?: string | undefined
				readonly labelledBy: string
			},
		) => {
			const value = shownOf(model, p, editor)
			const { texts, pills } = segmentsOf(value)
			return h.div
				.key(`editor-${editor}`)
				.attrs({
					role: "group",
					"aria-labelledby": options.labelledBy,
					"aria-describedby": options.described,
					...sx(
						styles.editor,
						options.long && styles.editorLong,
						options.invalid && styles.editorInvalid,
					),
				})
				.children(
					...texts.flatMap((text, i) => {
						const last = i === texts.length - 1
						const pill = pills[i]
						const info = pill === undefined ? undefined : tokenInfo(p, pill)
						const stepNumber = info?.step.label.match(/^([\w.]+)\./u)?.[1]
						return [
							h.textarea
								.key(`seg-${i}`)
								.ref(SegmentRef.at(`${editor}:${i}`))
								.attrs({
									rows: "1",
									"aria-label":
										texts.length === 1
											? label
											: t(h, "stepPanel.labelTextNOf", { label, n: i + 1, length: texts.length }),
									"aria-invalid": options.invalid ? "true" : undefined,
									"data-small-target":
										!last && text === ""
											? "a caret stop between two pills; the line's last run takes taps"
											: undefined,
									placeholder: texts.length === 1 && last ? options.placeholder : undefined,
									...sx(styles.segment, last && styles.segmentLast),
								})
								.value(text)
								.onMount(ShowText({ value: text }))
								.on("input", ({ value: next, selectionStart }) =>
									StepPanelMessage.TypedField({
										field: editor,
										text: next,
										caret: selectionStart,
										segment: i,
									}),
								)
								.on("selectionchange", ({ selectionStart }) =>
									StepPanelMessage.MovedCaret({ field: editor, caret: selectionStart, segment: i }),
								)
								.on(
									"keydown",
									({ key: pressed, selectionStart, selectionEnd, composing }) => {
										// in reading order, so Left steps back over a pill in English and forward in Arabic
										const key = inlineKey(pressed, h.reads.direction)
										return !composing &&
											selectionStart !== null &&
											((key === "Backspace" && selectionStart === 0 && i > 0) ||
												(key === "Delete" && selectionStart === text.length && i < pills.length) ||
												(key === "ArrowLeft" && selectionStart === 0 && i > 0) ||
												(key === "ArrowRight" &&
													selectionStart === text.length &&
													i < pills.length) ||
												(key === "Enter" && !options.long))
											? key === "Enter"
												? StepPanelMessage.CommittedField({ field: editor })
												: StepPanelMessage.PressedSegmentKey({
														field: editor,
														segment: i,
														key,
														start: selectionStart,
														end: selectionEnd ?? selectionStart,
													})
											: undefined
									},
									{ preventDefault: true },
								)
								.on("change", () => StepPanelMessage.CommittedField({ field: editor })),
							pill !== undefined &&
								h.span
									.key(`pill-${i}`)
									.attrs({
										title:
											info === undefined
												? t(h, "stepPanel.thisDataIsNo")
												: `${info.step.label} › ${info.field.label}${info.field.type === undefined ? "" : ` (${t(h, typeWords[info.field.type])})`}${info.field.sample === undefined ? "" : t(h, "stepPanel.sampleSample", { sample: info.field.sample })}`,
										...sx(styles.pill, info === undefined && styles.pillBroken),
									})
									.children(
										h.span
											.attrs({ "aria-hidden": "true", ...sx(styles.pillStep) })
											.children(info === undefined ? "!" : (stepNumber ?? "·")),
										h.span
											.attrs(sx(styles.pillLabel))
											.children(
												info === undefined ? t(h, "stepPanel.missingData2") : info.field.label,
											),
										info?.field.sample !== undefined &&
											h.span
												.attrs({ "aria-hidden": "true", ...sx(styles.pillSample) })
												.children(info.field.sample),
										h.button
											.attrs({
												type: "button",
												"aria-label": t(h, "stepPanel.removeValue", {
													value:
														info === undefined
															? t(h, "stepPanel.missingData")
															: t(h, "stepPanel.labelFromLabel", {
																	label: info.field.label,
																	label2: info.step.label,
																}),
												}),
												...sx(styles.pillRemove),
											})
											.on("click", StepPanelMessage.ClickedRemoveToken({ field: editor, index: i }))
											.children(h.span.attrs({ "aria-hidden": "true" }).children("×")),
									),
						]
					}),
				)
		}

		const typeProblem = (f: MapperField, value: string) => {
			if (f.type === undefined) {
				return undefined
			}
			for (const match of value.matchAll(TOKEN)) {
				const info = tokenInfo(p, match[0])
				if (info !== undefined && !fits(f.type, info.field.type)) {
					return `${info.field.label} is ${t(h, typeWords[info.field.type ?? "text"]).toLowerCase()}; ${f.label} expects ${t(h, typeWords[f.type]).toLowerCase()}. It's converted when the step runs.`
				}
			}
			return undefined
		}

		const fieldView = (f: MapperField) => {
			const id = `${base}-field-${f.id}`
			const labelId = `${id}-label`
			const value = f.kind === "conditions" ? f.value : shownOf(model, p, f.id)
			const isBroken = brokenFields.some((b) => b.id === f.id)
			const typeHint =
				f.kind === "text" || f.kind === "long" || isCustom(model, f)
					? typeProblem(f, value)
					: undefined
			const described = [
				f.hint !== undefined && `${id}-hint`,
				(f.error !== undefined || isBroken) && `${id}-error`,
				typeHint !== undefined && `${id}-type`,
			]
				.filter((x) => x !== false)
				.join(" ")
			const label = h.span
				.attrs({ id: labelId, ...sx(styles.labelText) })
				.children(
					f.label,
					f.required === true &&
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.required) }).children("*"),
					f.required && h.span.attrs(sx(visuallyHidden)).children(t(h, "stepPanel.required")),
				)
			const errorView =
				(f.error !== undefined || isBroken) &&
				h.p
					.key("error")
					.attrs({ id: `${id}-error`, ...sx(styles.error) })
					.children(f.error ?? t(h, "stepPanel.someOfThisData"))
			const hintView =
				f.hint !== undefined &&
				h.span
					.key("hint")
					.attrs({ id: `${id}-hint`, ...sx(fieldStyles.hint) })
					.children(f.hint)
			const canMap = f.mappable === true && allTokens.length > 0
			const custom = isCustom(model, f)
			const customToggle =
				canMap &&
				h.button
					.key("custom")
					.attrs({ type: "button", ...sx(styles.linkButton) })
					.on("click", StepPanelMessage.ClickedCustom({ field: f.id, custom: !custom }))
					.children(custom ? t(h, "stepPanel.chooseFromList") : t(h, "stepPanel.useCustomValue"))
			const preview =
				(f.kind === "text" || f.kind === "long" || custom) &&
				value.includes("{{") &&
				// a lone pill already shows its sample; text around pills, or several, read better resolved
				(segmentsOf(value).pills.length > 1 ||
					segmentsOf(value).texts.some((t) => t.trim() !== "")) &&
				h.p
					.key("preview")
					.attrs(sx(styles.preview))
					.children(
						t(h, "stepPanel.sample"),
						h.span.attrs(sx(styles.previewValue)).children(clip(resolved(p, value), 200)),
					)

			if (f.kind === "conditions") {
				const groups = ruleGroups(conditionsOf(f.value))
				const operators = f.operators ?? []
				const typed = operators.some((o) => o.type !== undefined)
				const total = groups.reduce((n, g) => n + g.length, 0)
				const opOptions = () =>
					typed
						? (["text", "number", "date", "any"] as const).flatMap((type) => {
								const ops = operators.filter((o) => (o.type ?? "any") === type)
								return ops.length === 0
									? []
									: [
											h.optgroup
												.key(type)
												.attrs({ label: t(h, operatorTypeWords[type]) })
												.children(
													...ops.map((o) =>
														h.option.key(o.value).attrs({ value: o.value }).children(o.label),
													),
												),
										]
							})
						: operators.map((o) =>
								h.option.key(o.value).attrs({ value: o.value }).children(o.label),
							)
				const summary = describeRules(h, model, p, f)
				let n = 0
				return h.div
					.key(f.id)
					.attrs(sx(fieldStyles.label, styles.container))
					.children(
						h.div.attrs(sx(styles.labelRow)).children(label),
						h.div
							.attrs({ role: "group", "aria-labelledby": labelId, ...sx(styles.rules) })
							.children(
								...groups.flatMap((group, g) => [
									g > 0 &&
										h.div
											.key(`or-${g}`)
											.attrs({ "aria-hidden": "true", ...sx(styles.orDivider) })
											.children(h.span.attrs(sx(styles.ruleJoin)).children(t(h, "stepPanel.or"))),
									h.div
										.key(`group-${g}`)
										.attrs({
											role: "group",
											"aria-label":
												groups.length > 1
													? t(h, "stepPanel.groupGEveryRule", { g: g + 1 })
													: t(h, "stepPanel.everyRuleMustHold"),
											...sx(styles.ruleGroup),
										})
										.children(
											...group.flatMap((rule, k) => {
												const i = n++
												const unary = operators.find((o) => o.value === rule.op)?.unary === true
												const name = `rule ${i + 1}`
												const verdict = sampleVerdict(model, p, f, i)
												return [
													k > 0 &&
														h.span
															.key(`and-${i}`)
															.attrs(sx(styles.ruleJoin))
															.children(t(h, "stepPanel.and")),
													h.div
														.key(`rule-${i}`)
														.attrs({
															role: "group",
															"aria-label": t(h, "stepPanel.ruleN", { n: i + 1 }),
															...sx(styles.rule),
														})
														.children(
															h.div.attrs(sx(styles.ruleCell)).children(
																pillEditor(ruleEditor(f.id, i, "left"), `Data to check, ${name}`, {
																	long: false,
																	invalid: false,
																	placeholder: t(h, "stepPanel.chooseData"),
																	labelledBy: labelId,
																}),
																allTokens.length > 0 &&
																	h.div
																		.attrs(sx(styles.tools))
																		.children(
																			...dataPicker(
																				ruleEditor(f.id, i, "left"),
																				`data to check, ${name}`,
																			),
																		),
															),
															h.select
																.attrs({
																	"aria-label": t(h, "stepPanel.comparisonName", { name }),
																	...sx(fieldStyles.input, styles.ruleCell),
																})
																.value(rule.op)
																.on("change", ({ value: next }) =>
																	StepPanelMessage.PickedOperator({
																		field: f.id,
																		index: i,
																		op: next,
																	}),
																)
																.children(
																	rule.op === "" &&
																		h.option
																			.key("placeholder")
																			.attrs({ value: "", disabled: "", selected: "" })
																			.children(t(h, "stepPanel.chooseAComparison")),
																	...opOptions(),
																),
															unary
																? h.span.attrs(sx(styles.ruleCell))
																: h.div.attrs(sx(styles.ruleCell)).children(
																		pillEditor(ruleEditor(f.id, i, "right"), `Value, ${name}`, {
																			long: false,
																			invalid: false,
																			placeholder: t(h, "stepPanel.typeAValue"),
																			labelledBy: labelId,
																		}),
																	),
															h.button
																.attrs({
																	type: "button",
																	"aria-label": t(h, "stepPanel.removeName", { name }),
																	...sx(styles.pillRemove, styles.ruleRemove),
																})
																.disabled(
																	total === 1 &&
																		rule.left === "" &&
																		rule.op === "" &&
																		rule.right === "",
																)
																.on(
																	"click",
																	StepPanelMessage.ClickedRemoveRule({ field: f.id, index: i }),
																)
																.children(h.span.attrs({ "aria-hidden": "true" }).children("×")),
															verdict !== undefined &&
																h.p
																	.attrs(
																		sx(
																			styles.ruleSample,
																			verdict.holds ? styles.samplePass : styles.sampleFail,
																		),
																	)
																	.children(
																		h.span
																			.attrs({ "aria-hidden": "true" })
																			.children(verdict.holds ? "✓ " : "✕ "),
																		t(h, "stepPanel.sampleValue", {
																			value:
																				verdict.value === ""
																					? t(h, "stepPanel.empty")
																					: clip(verdict.value, 60),
																		}),
																		h.span
																			.attrs(sx(visuallyHidden))
																			.children(
																				verdict.holds
																					? t(h, "stepPanel.holds")
																					: t(h, "stepPanel.doesnTHold"),
																			),
																	),
														),
												]
											}),
											h.div.key("and").children(
												Button(h, { size: "sm", emphasis: "outline" })
													.attrs({
														"aria-label":
															groups.length > 1
																? t(h, "stepPanel.addAnAndRule", { g: g + 1 })
																: t(h, "stepPanel.addAnAndRule2"),
													})
													.on("click", StepPanelMessage.ClickedAddRule({ field: f.id, group: g }))
													.children(t(h, "stepPanel.and2")),
											),
										),
								]),
								h.div
									.key("or")
									.attrs(sx(styles.orAdd))
									.children(
										Button(h, { size: "sm", emphasis: "outline" })
											.on("click", StepPanelMessage.ClickedAddGroup({ field: f.id }))
											.children(t(h, "stepPanel.addOrGroup")),
									),
							),
						h.div
							.key("summary")
							.attrs({ role: "status", ...sx(liveRegion.quiet, styles.ruleSummary) })
							.children(
								summary !== undefined
									? [
											h.p.attrs(sx(styles.ruleSummaryText)).children(summary.text),
											summary.sample !== undefined &&
												h.p
													.attrs(
														sx(
															styles.ruleSummaryVerdict,
															summary.sample ? styles.samplePass : styles.sampleFail,
														),
													)
													.children(
														summary.sample
															? t(h, "stepPanel.theSampleDataPasses")
															: t(h, "stepPanel.theSampleDataDoesn"),
													),
										]
									: null,
							),
						hintView,
						errorView,
					)
			}

			if (f.kind === "choices") {
				return h.div
					.key(f.id)
					.attrs(sx(fieldStyles.label))
					.children(
						CheckboxGroup(h, {
							id,
							legend: `${f.label}${f.required === true ? " *" : ""}`,
							...(f.hint === undefined ? {} : { description: f.hint }),
							options: (f.options ?? []).map((o) => ({
								value: o.value,
								label: o.label,
								...(o.description === undefined ? {} : { description: o.description }),
								...(o.disabled === undefined ? {} : { disabled: true }),
							})),
							value: choicesOf(f.value),
							disabled: !editable(p),
							onChange: (values) =>
								StepPanelMessage.UpdatedField({ field: f.id, value: values.join(",") }),
						}),
						errorView,
					)
			}

			if (f.kind === "boolean" && !custom) {
				return h.div
					.key(f.id)
					.attrs(sx(fieldStyles.label))
					.children(
						h.div.attrs(sx(styles.labelRow)).children(
							h.label.attrs(sx(styles.check)).children(
								h.input
									.attrs({
										type: "checkbox",
										"aria-describedby": described === "" ? undefined : described,
										...sx(styles.box),
									})
									.checked(f.value === "true")
									.on("change", ({ checked }) =>
										StepPanelMessage.UpdatedField({ field: f.id, value: String(checked) }),
									),
								label,
							),
							customToggle,
						),
						hintView,
						errorView,
					)
			}

			const control =
				f.kind === "select" && !custom
					? h.select
							.key("select")
							.attrs({
								id,
								"aria-labelledby": labelId,
								required: f.required === true ? "" : undefined,
								"aria-invalid": f.error === undefined ? undefined : "true",
								"aria-describedby": described === "" ? undefined : described,
								"aria-busy": f.optionsStatus === "loading" ? "true" : undefined,
								...sx(fieldStyles.input),
							})
							.disabled(f.optionsStatus === "loading")
							.value(f.value)
							.on("change", ({ value: next }) =>
								StepPanelMessage.UpdatedField({ field: f.id, value: next }),
							)
							.children(
								f.value === "" &&
									h.option
										.key("placeholder")
										// selected as well: a select whose only option is disabled shows blank without it
										.attrs({ value: "", disabled: "", selected: "" })
										.children(
											f.optionsStatus === "loading"
												? t(h, "stepPanel.loadingChoices")
												: (f.placeholder ?? t(h, "stepPanel.choose")),
										),
								f.value !== "" &&
									!(f.options ?? []).some((o) => o.value === f.value) &&
									h.option.key("current").attrs({ value: f.value }).children(f.value),
								...(f.options ?? []).map((o) =>
									h.option
										.key(o.value)
										.attrs({ value: o.value })
										.disabled(o.disabled !== undefined)
										.children(o.disabled === undefined ? o.label : `${o.label} · ${o.disabled}`),
								),
							)
					: pillEditor(f.id, f.label, {
							long: f.kind === "long",
							invalid: f.error !== undefined || isBroken,
							placeholder: f.placeholder,
							described: described === "" ? undefined : described,
							labelledBy: labelId,
						})

			const fieldBox = h.div
				.key(f.id)
				.attrs(sx(fieldStyles.label))
				.children(
					h.div.attrs(sx(styles.labelRow)).children(
						label,
						h.div.attrs(sx(styles.tools)).children(
							customToggle,
							f.kind === "select" &&
								!custom &&
								f.optionsStatus === "error" &&
								h.button
									.attrs({ type: "button", ...sx(styles.linkButton) })
									.on("click", StepPanelMessage.ClickedRefreshOptions({ field: f.id }))
									.children(t(h, "stepPanel.loadAgain")),
							(f.kind === "text" || f.kind === "long" || custom) &&
								f.plain !== true &&
								allTokens.length > 0 &&
								dataPicker(f.id, f.label),
						),
					),
					control,
					f.kind === "select" &&
						!custom &&
						f.optionsStatus === "error" &&
						h.p.key("options").attrs(sx(styles.error)).children(t(h, "stepPanel.couldnTLoadThe")),
					preview,
					typeHint !== undefined &&
						h.p
							.key("type")
							.attrs({ id: `${id}-type`, ...sx(styles.warn) })
							.children(typeHint),
					hintView,
					errorView,
				)
			const email = f.email
			if (email === undefined) {
				return fieldBox
			}
			return h.div
				.key(f.id)
				.attrs(sx(styles.withSample))
				.children(
					h.div.attrs(sx(styles.withSampleGrid)).children(
						fieldBox,
						h.div.attrs(sx(styles.sampleFirst)).children(
							SampleEmail(h, {
								key: `sample-${f.id}`,
								props: { ...email, marked: pullLines(value), disabled: !editable(p) },
								onEmit: {
									RequestedMark: ({ label: name, value: found }) =>
										StepPanelMessage.UpdatedField({
											field: f.id,
											value: withPull(value, name, found),
										}),
								},
							}),
						),
					),
				)
		}

		const stages = stagesOf(p)
		const current = stageOf(model, p)
		const currentDone = stageDone(model, p, current)
		const lastStage = stages.indexOf(current) === stages.length - 1
		const Mark = (mark: StageMark) =>
			h.span
				.attrs({
					"aria-hidden": "true",
					...sx(
						styles.mark,
						mark === "done"
							? styles.markDone
							: mark === "attention"
								? styles.markAttention
								: styles.markTodo,
					),
				})
				.children(mark === "done" ? "✓" : mark === "attention" ? "!" : "")

		const catalog = p.catalog
		const catalogApp = catalog?.apps.find((a) => a.id === p.app.value)
		const catalogEvent = catalogApp?.events.find((e) => e.id === p.event?.value)
		const choosing =
			catalog !== undefined &&
			(model.changing || catalogApp === undefined || catalogEvent === undefined) &&
			editable(p)
		const account = p.account
		const test = p.test
		const stuck =
			current === "setup"
				? choosing
					? "Choose what the step does to continue."
					: account !== undefined && (account.value === null || account.reconnect !== undefined)
						? "Choose a working account to continue."
						: "Finish setup to continue."
				: current === "configure"
					? lacking.length > 0
						? `Fill in ${lacking.map((f) => f.label).join(", ")} to continue.`
						: `Fix the missing data in ${brokenFields.map((f) => f.label).join(", ")} to continue.`
					: test?.status === "failed" || test?.status === "refused"
						? "Fix what the test says, then test again to continue."
						: test?.stale === true
							? "The step changed since its test. Test it again to continue."
							: "Test the step to continue."
		const continueLabel =
			lastStage &&
			test?.samples?.value !== undefined &&
			test?.samples?.value !== null &&
			current === "test"
				? "Continue with selected record"
				: "Continue"

		return h.section.attrs({ "aria-labelledby": `${base}-title`, ...sx(styles.wrap) }).children(
			h.div
				.key("title")
				.attrs(sx(styles.titleRow))
				.children(
					model.renaming === null
						? h.h3.attrs({ id: `${base}-title`, ...sx(styles.h) }).children(p.title)
						: h.input
								.ref(NameRef)
								.attrs({
									id: `${base}-title`,
									"aria-label": t(h, "stepPanel.stepName"),
									...sx(fieldStyles.input, styles.nameInput),
								})
								.value(model.renaming)
								.on("input", ({ value }) => StepPanelMessage.UpdatedName({ name: value }))
								.on(
									"keydown",
									({ key }) =>
										key === "Enter" || key === "Escape"
											? StepPanelMessage.PressedNameKey({ key })
											: undefined,
									{
										preventDefault: true,
									},
								)
								.on("blur", () => StepPanelMessage.CommittedName()),
					model.renaming === null &&
						p.can.includes("rename") &&
						editable(p) &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", StepPanelMessage.ClickedRename())
							.children(t(h, "stepPanel.rename")),
				),
			p.readOnly !== undefined &&
				h.div.key("readonly").children(Callout(h, p.readOnly, p.readOnly.text)),
			refusalOf(p.outcome) !== null &&
				h.div.key("refusal").children(Callout(h, { tone: "danger" }, refusalOf(p.outcome) ?? "")),
			h.nav
				.key("stages")
				.attrs({ "aria-label": t(h, "stepPanel.setupStages") })
				.children(
					h.ol.attrs(sx(styles.stages)).children(
						stages.map((stage, i) => {
							const open = stageOpen(model, p, stage)
							const mark = stageMark(model, p, stage)
							return h.li
								.key(stage)
								.attrs(sx(styles.stageItem))
								.children(
									i > 0 &&
										h.span.attrs({ "aria-hidden": "true", ...sx(styles.stageSep) }).children("›"),
									h.button
										.attrs({
											type: "button",
											"aria-current": stage === current ? "step" : undefined,
											"aria-disabled": open ? undefined : "true",
											"aria-label": `${stageWords[stage]}, ${markWords[mark]}`,
											...(open ? {} : { title: t(h, "stepPanel.finishTheStagesBefore") }),
											...sx(
												styles.stage,
												stage === current && styles.stageCurrent,
												!open && styles.stageLocked,
											),
										})
										.on("click", StepPanelMessage.ClickedStage({ stage }))
										.children(stageWords[stage], Mark(mark)),
								)
						}),
					),
				),
			current === "setup" &&
				h.fieldset
					.key("setup")
					.attrs(sx(styles.stageBody, styles.container))
					.disabled(!editable(p))
					.children(
						h.legend.attrs(sx(visuallyHidden)).children(t(h, "stepPanel.setup")),
						catalog === undefined
							? [
									select("app", "App", p.app, (value) => StepPanelMessage.PickedApp({ value })),
									p.event !== undefined &&
										select("event", "Event", p.event, (value) =>
											StepPanelMessage.PickedEvent({ value }),
										),
								]
							: choosing
								? h.div
										.key("picker")
										.attrs(sx(styles.pickerBox))
										.children(
											StepPicker(h, {
												key: "catalog",
												props: {
													apps: catalog.apps,
													for: catalog.for,
													...(catalog.recent === undefined ? {} : { recent: catalog.recent }),
													agentId: `${p.agentId ?? `step:${p.id}`}:picker`,
													label:
														catalog.for === "trigger"
															? t(h, "stepPanel.searchTriggers")
															: t(h, "stepPanel.searchApps"),
													autoFocus: model.changing || p.autoFocus === true,
												},
												onEmit: {
													RequestedChange: ({ app, event }) =>
														StepPanelMessage.PickedStepPicker({ app, event }),
													RequestedClose: () => StepPanelMessage.RequestedCloseStepPicker(),
												},
											}),
											model.changing &&
												catalogEvent !== undefined &&
												h.div.children(
													Button(h, { size: "sm", emphasis: "ghost" })
														.on("click", StepPanelMessage.RequestedCloseStepPicker())
														.children(t(h, "stepPanel.keepLabel", { label: catalogEvent.label })),
												),
										)
								: catalogApp !== undefined &&
									catalogEvent !== undefined &&
									h.div
										.key("chosen")
										.attrs(sx(styles.chosen))
										.children(
											AgentAvatar(
												h,
												{ id: catalogApp.id, name: catalogApp.name, picture: catalogApp.picture },
												"md",
											),
											h.span
												.attrs(sx(styles.chosenText))
												.children(
													h.span.attrs(sx(styles.chosenApp)).children(catalogApp.name),
													h.span.attrs(sx(styles.chosenEvent)).children(catalogEvent.label),
												),
											p.can.includes("change") &&
												editable(p) &&
												Button(h, { size: "sm" })
													.attrs({
														"aria-label": t(h, "stepPanel.changeNameLabel", {
															name: catalogApp.name,
															label: catalogEvent.label,
														}),
													})
													.disabled(busy)
													.on("click", StepPanelMessage.ClickedChange())
													.children(t(h, "stepPanel.change")),
										),
						account !== undefined &&
							!choosing &&
							h.div
								.key("account")
								.attrs(sx(fieldStyles.label))
								.children(
									// with no account to choose there's nothing to select: the label, why, and Connect below
									account.options.length === 0
										? h.div
												.attrs(sx(fieldStyles.label))
												.children(
													h.span
														.attrs(sx(styles.labelText))
														.children(account.label ?? t(h, "stepPanel.account")),
													h.span
														.attrs(sx(fieldStyles.hint))
														.children(
															account.placeholder ?? t(h, "stepPanel.noAccountsYetConnect"),
														),
												)
										: select("account", "Account", account, (value) =>
												StepPanelMessage.PickedAccount({ value }),
											),
									account.reconnect !== undefined &&
										h.div.attrs(sx(styles.reconnect)).children(
											Callout(h, { tone: "warning" }, account.reconnect),
											p.can.includes("connect") &&
												Button(h, { size: "sm", tone: "primary" })
													.disabled(busy)
													.on("click", StepPanelMessage.ClickedReconnect())
													.children(
														ButtonLabel(
															h,
															pendingOf(p.outcome) === "connect",
															t(h, "stepPanel.reconnect"),
															t(h, "stepPanel.reconnecting"),
														),
													),
										),
									p.can.includes("connect") &&
										account.reconnect === undefined &&
										h.div.children(
											Button(h, {
												size: "sm",
												emphasis: account.options.length === 0 ? "solid" : "ghost",
												tone: "primary",
											})
												.disabled(busy)
												.on("click", StepPanelMessage.ClickedConnect())
												.children(
													pendingOf(p.outcome) === "connect"
														? t(h, "stepPanel.connecting")
														: (account.connectLabel ??
																(account.options.length === 0
																	? t(h, "stepPanel.connectAnAccount")
																	: t(h, "stepPanel.connectAnotherAccount"))),
												),
										),
								),
					),
			current === "configure" &&
				h.fieldset
					.key("fields")
					.attrs(sx(styles.stageBody, styles.container))
					.disabled(!editable(p))
					.children(
						h.legend.attrs(sx(visuallyHidden)).children(t(h, "stepPanel.configure")),
						(p.fields ?? []).length === 0
							? h.p
									.key("none")
									.attrs(sx(styles.note))
									.children(t(h, "stepPanel.thisStepHasNothing"))
							: (p.fields ?? []).map(fieldView),
					),
			current === "test" &&
				test !== undefined &&
				h.fieldset
					.key("test")
					.attrs(sx(styles.stageBody, styles.container))
					.disabled(!editable(p))
					.children(
						h.legend.attrs(sx(visuallyHidden)).children(t(h, "stepPanel.test")),
						h.div.attrs(sx(styles.row)).children(
							StatusBadge(h, {
								tone:
									test.stale === true && test.status === "succeeded"
										? "warning"
										: testTone[test.status ?? "untested"],
								label:
									test.stale === true && test.status === "succeeded"
										? t(h, "stepPanel.changedSinceTest")
										: testWords[test.status ?? "untested"],
							}),
							p.can.includes("test") &&
								Button(h, {
									size: "sm",
									tone: "primary",
									emphasis:
										test.status === "succeeded" && test.stale !== true ? "outline" : "solid",
								})
									.attrs({
										"aria-describedby": test.note === undefined ? undefined : `${base}-test-note`,
									})
									.disabled(!canTest(model, p))
									.on("click", StepPanelMessage.ClickedTest())
									.children(
										test.status === "running" ||
											test.status === "queued" ||
											pendingOf(p.outcome) === "test"
											? t(h, "stepPanel.testing")
											: test.samples !== undefined
												? test.status === undefined
													? t(h, "stepPanel.findRecords")
													: t(h, "stepPanel.findNewRecords")
												: test.status === undefined
													? t(h, "stepPanel.testStep")
													: t(h, "stepPanel.testAgain"),
									),
						),
						test.note !== undefined &&
							h.p.attrs({ id: `${base}-test-note`, ...sx(styles.note) }).children(test.note),
						h.div
							.attrs({ role: "status", "aria-live": "polite" })
							.children(
								(test.status === "failed" || test.status === "refused") &&
									test.error !== undefined &&
									Callout(h, { tone: "danger" }, test.error),
							),
						test.samples !== undefined &&
							test.samples.options.length > 0 &&
							h.fieldset
								.key("samples")
								.attrs(sx(styles.samples))
								.children(
									h.legend.attrs(sx(styles.note)).children(t(h, "stepPanel.chooseTheRecordLater")),
									...test.samples.options.map((o) =>
										h.label
											.key(o.id)
											.attrs(sx(styles.sample))
											.children(
												h.input
													.attrs({
														type: "radio",
														name: `${base}-sample`,
														value: o.id,
														...sx(styles.radio),
													})
													.checked(test.samples?.value === o.id)
													.on("change", () => StepPanelMessage.PickedSample({ sample: o.id })),
												h.span
													.attrs(sx(styles.sampleText))
													.children(
														o.label,
														o.detail !== undefined &&
															h.span.attrs(sx(styles.sampleDetail)).children(o.detail),
													),
											),
									),
								),
						(test.fields ?? []).length > 0 &&
							h.div
								.key("returned")
								.attrs(sx(styles.stageBody))
								.children(
									h.p
										.attrs({ id: `${base}-returned`, ...sx(styles.note) })
										.children(
											test.samples === undefined
												? t(h, "stepPanel.whatTheTestReturned")
												: t(h, "stepPanel.theChosenRecordLater"),
										),
									h.dl
										.attrs({ "aria-labelledby": `${base}-returned`, ...sx(styles.result) })
										.children(
											...(test.fields ?? []).flatMap((r, i) => [
												h.dt.key(`k${i}`).attrs(sx(styles.outKey)).children(r.label),
												h.dd
													.key(`v${i}`)
													.attrs(sx(styles.resultValue))
													.children(
														r.value === ""
															? h.span
																	.attrs(sx(styles.resultKey))
																	.children(t(h, "stepPanel.empty2"))
															: r.value,
													),
											]),
										),
								),
						test.checks !== undefined &&
							test.checks.items.length > 0 &&
							h.div
								.key("checks")
								.attrs(sx(styles.stageBody))
								.children(
									h.p
										.attrs({ id: `${base}-checks`, ...sx(styles.note) })
										.children(test.checks.label),
									h.ul
										.attrs({ "aria-labelledby": `${base}-checks`, ...sx(styles.checks) })
										.children(
											...test.checks.items.map((c, i) =>
												h.li
													.key(String(i))
													.attrs(sx(styles.caseCheck))
													.children(
														h.span.attrs(sx(styles.checkLabel)).children(c.label),
														StatusBadge(h, {
															tone: c.passed ? "success" : "danger",
															label: c.passed
																? t(h, "stepPanel.checkPasses")
																: t(h, "stepPanel.checkFails"),
														}),
														c.detail !== undefined &&
															h.span.attrs(sx(styles.checkDetail)).children(c.detail),
													),
											),
										),
								),
						test.output !== undefined &&
							h.details
								.key("output")
								.children(
									h.summary
										.attrs(sx(styles.summary))
										.children(
											(test.fields ?? []).length > 0
												? t(h, "stepPanel.rawOutput")
												: t(h, "stepPanel.output"),
										),
									h.pre.attrs({ dir: "ltr", ...sx(styles.output) }).children(test.output),
								),
					),
			editable(p) &&
				!choosing &&
				h.div
					.key("footer")
					.attrs(sx(styles.footer))
					.children(
						!currentDone && h.p.attrs({ id: `${base}-stuck`, ...sx(styles.note) }).children(stuck),
						Button(h, { tone: "primary", style: styles.footerButton })
							.attrs({ "aria-describedby": currentDone ? undefined : `${base}-stuck` })
							.disabled(!currentDone)
							.on("click", StepPanelMessage.ClickedContinue())
							.children(continueLabel),
					),
		)
	},
})

// ---------------------------------------------------------------------------
// Earlier names, kept so code written against them still builds
// ---------------------------------------------------------------------------

/** @deprecated Renamed `StepPanel`. */
export const StepConfigurator = StepPanel
/** @deprecated Renamed `StepPanelProps`. */
export const StepConfiguratorProps = StepPanelProps
/** @deprecated Renamed `StepPanelProps`. */
export type StepConfiguratorProps = StepPanelProps
/** @deprecated Renamed `StepPanelEvents`. */
export const StepConfiguratorEvents = StepPanelEvents
/** @deprecated Renamed `StepPanelCapability`. */
export const StepConfiguratorCapability = StepPanelCapability
/** @deprecated Renamed `StepPanelCapability`. */
export type StepConfiguratorCapability = StepPanelCapability
