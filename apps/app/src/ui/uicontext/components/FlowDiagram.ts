import { Component, Mount, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { SortableList } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { Button } from "./Button.ts"
import { Menu } from "./Menu.ts"
import type { MenuEntry } from "./Menu.ts"
import { sx, visuallyHidden } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	leading,
	motion,
	space,
	stroke,
	tracking,
	weight,
	state,
} from "./tokens.stylex.ts"
import { touchArea } from "./touch.stylex.ts"
import { Tone } from "./variants.ts"
import { Outcome, pendingOf, refusalOf } from "./domain/Outcome.ts"
import { Can } from "./domain/Permission.ts"
import { RunStatus } from "./domain/Run.ts"
import { FlowStepKind, handlesErrors, ROOT } from "./domain/Flow.ts"
import { AgentAvatar, AgentPicture } from "./AgentEditor.ts"
import { Tip } from "./Tip.ts"
import { SkeletonList } from "./Skeleton.ts"
import { ConfirmDialog } from "./Dialog.ts"
import { Notice } from "./domain/Notice.ts"
import { StatusBadge } from "./StatusBadge.ts"
import { Callout } from "./Callout.ts"
import { only } from "./Emit.ts"
import { countLabel, labels, localeSource } from "./Locale.ts"
import { flowDiagramLabels } from "./locale/en/flowDiagram.ts"

const { t } = labels(flowDiagramLabels)

// Flow Diagram: a workflow as a column of steps under its trigger, with paths that branch into side-by-side
// columns (stacked in a narrow pane) and loops that run their steps for each item. The layout is CSS
// flex and the connectors are borders, so there are no absolute positions and no inline styles. Each
// step is a real button that selects it; the up and down arrows move between steps. Each sequence of
// steps is an Effect UI kit SortableList: drag a step by its handle, or activate the handle and
// move it with the arrow keys (announced). "+" between steps asks to add one there, and each step's
// menu duplicates, turns off, moves or deletes it. A bar above counts the steps that need setup and
// opens the next one; zoom and folded paths keep a large workflow readable.
//
// The app owns the workflow: every change is an event; the steps come back through props.

/**
 * Whether a step is set up to run. Setup is a step's configuration, not an execution, so it has its
 * own words: ready, attention (needs setup before it can run) and error (its setup broke, such as an
 * expired account).
 */
export const FlowStepSetup = /* @__PURE__ */ Schema.Literals(["ready", "attention", "error"])
export type FlowStepSetup = typeof FlowStepSetup.Type

/** A step shows either its setup or, after a test or a run, its RunStatus. */
export const FlowStepStatus = /* @__PURE__ */ Schema.Literals([
	...FlowStepSetup.literals,
	...RunStatus.literals,
])
export type FlowStepStatus = typeof FlowStepStatus.Type

/** What can be done to one step; absent allows all. `handle` adds or removes its error handler. */
export const FlowStepAction = /* @__PURE__ */ Schema.Literals([
	"move",
	"remove",
	"duplicate",
	"disable",
	"handle",
])
export type FlowStepAction = typeof FlowStepAction.Type

export { FlowStepKind, handlesErrors, ROOT } from "./domain/Flow.ts"

export interface FlowStep {
	readonly id: string
	readonly kind: FlowStepKind
	/** "1", "3A.1"; shown before the title */
	readonly number?: string | undefined
	/** what it does: "New form response" */
	readonly title: string
	/** the app or service: "Forms", "CRM" */
	readonly app?: string | undefined
	readonly picture?: AgentPicture | undefined
	readonly status?: FlowStepStatus | undefined
	/** replaces the status's words on the badge: "Not tested" */
	readonly statusLabel?: string | undefined
	/** why it needs attention or failed: "Choose an account" */
	readonly statusText?: string | undefined
	/**
	 * What may be done to this step: leave "move" out to keep it in place (siblings may still move
	 * across its position), "remove" out to prevent removing it directly. Absent allows all.
	 */
	readonly can?: ReadonlyArray<FlowStepAction> | undefined
	/** a mark that it changed: { tone: "info", label: "Edited by the assistant" } */
	readonly badge?: { readonly tone: Tone; readonly label: string } | undefined
	/** turned off: runs pass over it */
	readonly disabled?: boolean | undefined
	/** a paths step's branches, a loop's one body, or an action's one error handler (see handlesErrors) */
	readonly paths?: ReadonlyArray<FlowPath> | undefined
}
export interface FlowPath {
	readonly id: string
	/** "Path A: Big company" */
	readonly label: string
	/** when it runs, in plain words: "Company size is more than 200" */
	readonly condition?: string | undefined
	/** whether its conditions are set up */
	readonly status?: FlowStepSetup | undefined
	readonly steps: ReadonlyArray<FlowStep>
}

export const FlowStep: Schema.Codec<FlowStep> = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	kind: FlowStepKind,
	number: Schema.optional(Schema.String),
	title: Schema.String,
	app: Schema.optional(Schema.String),
	picture: Schema.optional(AgentPicture),
	status: Schema.optional(FlowStepStatus),
	statusLabel: Schema.optional(Schema.String),
	statusText: Schema.optional(Schema.String),
	can: Schema.optional(Can(FlowStepAction.literals)),
	badge: Schema.optional(Schema.Struct({ tone: Tone, label: Schema.String })),
	disabled: Schema.optional(Schema.Boolean),
	paths: Schema.optional(Schema.Array(Schema.suspend((): Schema.Codec<FlowPath> => FlowPath))),
})
export const FlowPath: Schema.Codec<FlowPath> = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	condition: Schema.optional(Schema.String),
	status: Schema.optional(FlowStepSetup),
	steps: Schema.Array(Schema.suspend((): Schema.Codec<FlowStep> => FlowStep)),
})

export const FlowDiagramProps = /* @__PURE__ */ Schema.Struct({
	/** the workflow's id, which names it to agents */
	id: Schema.String,
	/** the workflow's name, read by screen readers and agents */
	label: Schema.String,
	/** the trigger first, then the steps; a paths step carries its branches */
	steps: Schema.Array(FlowStep),
	/** `loading` shows placeholder steps while the workflow loads */
	status: Schema.optional(Schema.Literals(["loading", "ready"])),
	/** the id of the step or path whose setup is open */
	selected: Schema.optional(Schema.NullOr(Schema.String)),
	/** what the viewer may do to the steps: add, move, remove, duplicate or turn them off */
	can: Schema.Array(Schema.Literals(["add", "move", "remove", "duplicate", "disable"])),
	/** at most this many steps in all */
	maxSteps: Schema.optional(Schema.Number),
	/** why it can't be changed, with an action that opens it for editing: "Edit workflow" */
	readOnly: Schema.optional(
		Schema.Struct({ notice: Notice, editLabel: Schema.optional(Schema.String) }),
	),
	/** the app's answer to the request in flight; the request id is the action ("add", "move", "remove") */
	outcome: Schema.optional(Schema.NullOr(Outcome)),
	/** the id agents know this canvas by; `canvas:<id>` by default */
	agentId: Schema.optional(Schema.String),
})
export type FlowDiagramProps = typeof FlowDiagramProps.Type

const Zoom = /* @__PURE__ */ Schema.Literals(["50", "75", "100"])
type Zoom = typeof Zoom.Type
const zooms = Zoom.literals
// `tip` is the step whose move handle shows its tooltip; `collapsed` lists the steps whose paths are folded
const FlowDiagramModel = /* @__PURE__ */ Schema.Struct({
	confirming: Schema.NullOr(Schema.String),
	tip: Schema.NullOr(Schema.String),
	zoom: Zoom,
	collapsed: Schema.Array(Schema.String),
})
type FlowDiagramModel = typeof FlowDiagramModel.Type

const FlowDiagramMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedStep: { step: Schema.String },
	PressedStepKey: { step: Schema.String, key: Schema.String },
	ClickedPath: { path: Schema.String },
	ClickedAdd: { path: Schema.String, index: Schema.Number },
	ClickedAddPath: { step: Schema.String },
	MovedStep: { path: Schema.String, from: Schema.Number, to: Schema.Number },
	PickedStepMenu: { step: Schema.String, value: Schema.String },
	ClickedDuplicate: { step: Schema.String },
	ClickedDisable: { step: Schema.String, disabled: Schema.Boolean },
	ClickedRemove: { step: Schema.String },
	ClickedHandler: { step: Schema.String, on: Schema.Boolean },
	ConfirmedRemove: {},
	ClickedCancelRemove: {},
	ClickedEdit: {},
	ClickedNextProblem: {},
	ClickedZoom: { zoom: Zoom },
	ClickedCollapse: { step: Schema.String, collapsed: Schema.Boolean },
	RequestedOpenHandleTip: { step: Schema.String },
	RequestedCloseHandleTip: { step: Schema.String },
})
type FlowDiagramMessage = typeof FlowDiagramMessage.Type

export const FlowDiagramEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** a step was clicked: open its setup */
	RequestedSelect: { step: Schema.String },
	/** a path's label was clicked: open its conditions */
	RequestedSelectPath: { path: Schema.String },
	/** add a step in `path` (`"root"` for the main column) at `index` */
	RequestedAdd: { path: Schema.String, index: Schema.Number },
	/** add another path to a paths step */
	RequestedAddPath: { step: Schema.String },
	/** move the step at `from` in `path` to `to` (in `"root"`, indices count the trigger) */
	RequestedMove: { path: Schema.String, from: Schema.Number, to: Schema.Number },
	/** copy a step, with its setup, right after it */
	RequestedDuplicate: { step: Schema.String },
	/** turn a step off (runs pass over it) or back on */
	RequestedDisable: { step: Schema.String, disabled: Schema.Boolean },
	/** give a step that can fail an error handler, or take it away with its steps */
	RequestedHandler: { step: Schema.String, on: Schema.Boolean },
	/** remove a step, after the person confirmed */
	RequestedRemove: { step: Schema.String },
	/** the workflow is read-only: open it for editing */
	RequestedEdit: {},
})

const allSteps = (steps: ReadonlyArray<FlowStep>): ReadonlyArray<FlowStep> =>
	steps.flatMap((s) => [s, ...(s.paths ?? []).flatMap((p) => allSteps(p.steps))])
const allPaths = (steps: ReadonlyArray<FlowStep>): ReadonlyArray<FlowPath> =>
	steps.flatMap((s) => (s.paths ?? []).flatMap((p) => [p, ...allPaths(p.steps)]))
const sequence = (p: FlowDiagramProps, path: string) =>
	path === ROOT ? p.steps : allPaths(p.steps).find((x) => x.id === path)?.steps
const stepOf = (p: FlowDiagramProps, id: string) => allSteps(p.steps).find((s) => s.id === id)
const pathOf = (p: FlowDiagramProps, id: string) => allPaths(p.steps).find((x) => x.id === id)
/** The sequence a step is in, and where. */
const placeOf = (
	p: FlowDiagramProps,
	id: string,
): { readonly path: string; readonly index: number } | undefined => {
	const root = p.steps.findIndex((s) => s.id === id)
	if (root !== -1) {
		return { path: ROOT, index: root }
	}
	for (const path of allPaths(p.steps)) {
		const index = path.steps.findIndex((s) => s.id === id)
		if (index !== -1) {
			return { path: path.id, index }
		}
	}
	return undefined
}

const stepAllows = (step: FlowStep | undefined, action: FlowStepAction) =>
	step?.can === undefined || step.can.includes(action)
const editable = (p: FlowDiagramProps) => p.readOnly === undefined && pendingOf(p.outcome) === null
const full = (p: FlowDiagramProps) =>
	p.maxSteps !== undefined && allSteps(p.steps).length >= p.maxSteps
const canAdd = (p: FlowDiagramProps) => editable(p) && p.can.includes("add") && !full(p)
const canMove = (p: FlowDiagramProps) => editable(p) && p.can.includes("move")
const hasMoveSource = (steps: ReadonlyArray<FlowStep>) =>
	steps.length > 1 && steps.some((step) => stepAllows(step, "move"))
const allowsRemoval = (step: FlowStep) => step.kind !== "trigger" && stepAllows(step, "remove")
const canRemove = (p: FlowDiagramProps, step: FlowStep | undefined) =>
	step !== undefined && allowsRemoval(step) && editable(p) && p.can.includes("remove")
const canDuplicate = (p: FlowDiagramProps, step: FlowStep | undefined) =>
	step !== undefined &&
	step.kind !== "trigger" &&
	stepAllows(step, "duplicate") &&
	canAdd(p) &&
	p.can.includes("duplicate")
const canHandle = (p: FlowDiagramProps, step: FlowStep | undefined, on: boolean) =>
	step !== undefined &&
	handlesErrors(step.kind) &&
	stepAllows(step, "handle") &&
	(on
		? canAdd(p) && (step.paths ?? []).length === 0
		: editable(p) && p.can.includes("remove") && (step.paths ?? []).length > 0)
const canDisable = (p: FlowDiagramProps, step: FlowStep | undefined) =>
	step !== undefined &&
	step.kind !== "trigger" &&
	stepAllows(step, "disable") &&
	editable(p) &&
	p.can.includes("disable")

const needsSetup = (s: FlowStep) =>
	s.disabled !== true && (s.status === "attention" || s.status === "error")
/** Steps and paths that need setup, in reading order. */
const problems = (steps: ReadonlyArray<FlowStep>): ReadonlyArray<string> =>
	steps.flatMap((s) => [
		...(needsSetup(s) ? [s.id] : []),
		...(s.disabled === true
			? []
			: (s.paths ?? []).flatMap((p) => [
					...(p.status === "attention" || p.status === "error" ? [p.id] : []),
					...problems(p.steps),
				])),
	])
/** Every step a person can reach, in reading order: the steps inside folded paths are left out. */
const visibleSteps = (
	steps: ReadonlyArray<FlowStep>,
	collapsed: ReadonlyArray<string>,
): ReadonlyArray<FlowStep> =>
	steps.flatMap((s) => [
		s,
		...(collapsed.includes(s.id)
			? []
			: (s.paths ?? []).flatMap((p) => visibleSteps(p.steps, collapsed))),
	])

const blockedDrag: Html.DragSourceOptions = { data: {}, preventDefault: "always" }

const rootOffset = (steps: ReadonlyArray<FlowStep>) => (steps[0]?.kind === "trigger" ? 1 : 0)

/** Why a move can't happen, or undefined. The trigger stays first. */
const moveProblem = (p: FlowDiagramProps, path: string, from: number, to: number) => {
	const steps = sequence(p, path)
	if (steps === undefined) {
		return `${path} isn't a sequence here.`
	}
	const first = path === ROOT ? rootOffset(steps) : 0
	if (
		!Number.isInteger(from) ||
		!Number.isInteger(to) ||
		from < first ||
		to < first ||
		from >= steps.length ||
		to >= steps.length
	) {
		return `Positions run from ${first} to ${steps.length - 1}${first === 1 ? "; the trigger stays first" : ""}.`
	}
	if (steps[from] !== undefined && !stepAllows(steps[from], "move")) {
		return "This step can't be moved."
	}
	return from === to ? "The step is already there." : undefined
}
const addProblem = (p: FlowDiagramProps, path: string, index: number) => {
	const steps = sequence(p, path)
	if (steps === undefined) {
		return `${path} isn't a sequence here.`
	}
	const first = path === ROOT ? rootOffset(steps) : 0
	return index < first || index > steps.length
		? `Add at a position from ${first} to ${steps.length}.`
		: undefined
}

const kindWords: Record<FlowStepKind, string> = {
	trigger: "Trigger",
	action: "Action",
	search: "Search",
	filter: "Filter",
	paths: "Paths",
	loop: "Loop",
	delay: "Delay",
	formatter: "Formatter",
	code: "Code",
	approval: "Approval",
	ai: "AI",
}
const statusTone: Record<FlowStepStatus, Tone> = {
	ready: "success",
	attention: "warning",
	error: "danger",
	running: "info",
	succeeded: "success",
	failed: "danger",
	skipped: "neutral",
	queued: "neutral",
	waiting: "warning",
	held: "warning",
	stopped: "neutral",
	refused: "danger",
}
const statusWords: Record<FlowStepStatus, string> = {
	ready: "Ready",
	attention: "Needs setup",
	error: "Error",
	running: "Running",
	succeeded: "Succeeded",
	failed: "Failed",
	skipped: "Skipped",
	queued: "Queued",
	waiting: "Waiting",
	held: "Held for approval",
	stopped: "Stopped",
	refused: "Refused",
}

const outline = (steps: ReadonlyArray<FlowStep>, depth: number): ReadonlyArray<string> =>
	steps.flatMap((s) => [
		`${"  ".repeat(depth)}${s.number ?? ""} ${kindWords[s.kind]}: ${s.title}${s.app === undefined ? "" : ` (${s.app})`}${s.status === undefined ? "" : ` [${s.status}]`}${s.disabled === true ? " [off]" : ""} #${s.id}`.trim(),
		...(s.paths ?? []).flatMap((p) => [
			`${"  ".repeat(depth + 1)}${p.label}${p.condition === undefined ? "" : `: ${p.condition}`}${p.status === undefined ? "" : ` [${p.status}]`} #${p.id}`,
			...outline(p.steps, depth + 2),
		]),
	])

/** Agents read the outline, select, add, move, copy, turn off and remove steps; removing needs a person's confirmation. */
const FlowDiagramAgent = Agent.contract({
	component: "FlowDiagram",
	message: FlowDiagramMessage,
	id: (props: FlowDiagramProps) => props.agentId ?? `canvas:${props.id}`,
	label: (_model: FlowDiagramModel, props: FlowDiagramProps) => props.label,
	snapshot: {
		schema: Schema.Struct({
			outline: Schema.Array(Schema.String),
			more: Schema.Number,
			needsSetup: Schema.Array(Schema.String),
			selected: Schema.NullOr(Schema.String),
			readOnly: Schema.NullOr(Schema.String),
			outcome: Schema.NullOr(Outcome),
		}),
		from: (_m: FlowDiagramModel, p: FlowDiagramProps) => {
			const lines = outline(p.steps, 0)
			return {
				outline: lines.slice(0, 40),
				more: Math.max(0, lines.length - 40),
				needsSetup: problems(p.steps),
				selected: p.selected ?? null,
				readOnly: p.readOnly?.notice.text ?? null,
				outcome: p.outcome ?? null,
			}
		},
	},
	choices: (_m: FlowDiagramModel, p: FlowDiagramProps) => [
		...allSteps(p.steps).map((s) => ({
			value: s.id,
			label: `${s.number ?? ""} ${s.title}`.trim(),
		})),
		...allPaths(p.steps).map((x) => ({ value: x.id, label: `Path: ${x.label}` })),
	],
	actions: {
		ClickedStep: {
			description: "Select a step by id to open its setup",
			check: (_m, p, message: { readonly step: string }) =>
				stepOf(p, message.step) === undefined ? `${message.step} isn't a step here.` : undefined,
		},
		ClickedPath: {
			description: "Open a path's conditions by path id",
			check: (_m, p, message: { readonly path: string }) =>
				pathOf(p, message.path) === undefined ? `${message.path} isn't a path here.` : undefined,
		},
		ClickedNextProblem: {
			description: "Open the next step that needs setup",
			enabled: (_m, p) => problems(p.steps).length > 0,
		},
		ClickedAdd: {
			description: 'Add a step in a sequence ("root" or a path id) at an index',
			enabled: (_m, p) => canAdd(p),
			check: (_m, p, message: { readonly path: string; readonly index: number }) =>
				addProblem(p, message.path, message.index),
		},
		ClickedAddPath: {
			description: "Add another path to a paths step",
			enabled: (_m, p) => canAdd(p) && allSteps(p.steps).some((s) => s.kind === "paths"),
			check: (_m, p, message: { readonly step: string }) =>
				stepOf(p, message.step)?.kind === "paths"
					? undefined
					: `${message.step} isn't a paths step.`,
		},
		MovedStep: {
			description:
				'Move a step within its sequence ("root" or a path id), from one index to another',
			enabled: (_m, p) =>
				canMove(p) &&
				(hasMoveSource(p.steps.slice(rootOffset(p.steps))) ||
					allPaths(p.steps).some((path) => hasMoveSource(path.steps))),
			check: (
				_m,
				p,
				message: { readonly path: string; readonly from: number; readonly to: number },
			) => moveProblem(p, message.path, message.from, message.to),
		},
		ClickedDuplicate: {
			description: "Copy a step, with its setup, right after it",
			enabled: (_m, p) =>
				canAdd(p) &&
				p.can.includes("duplicate") &&
				allSteps(p.steps).some((s) => canDuplicate(p, s)),
			check: (_m, p, message: { readonly step: string }) =>
				canDuplicate(p, stepOf(p, message.step))
					? undefined
					: `${message.step} can't be duplicated.`,
		},
		ClickedDisable: {
			description: "Turn a step off (runs pass over it) or back on",
			enabled: (_m, p) =>
				editable(p) && p.can.includes("disable") && allSteps(p.steps).some((s) => canDisable(p, s)),
			check: (_m, p, message: { readonly step: string }) =>
				canDisable(p, stepOf(p, message.step)) ? undefined : `${message.step} can't be turned off.`,
		},
		ClickedHandler: {
			description:
				"Give a step that can fail an error handler (on), or take it away with its steps (off)",
			enabled: (_m, p) =>
				allSteps(p.steps).some((s) => canHandle(p, s, true) || canHandle(p, s, false)),
			check: (_m, p, message: { readonly step: string; readonly on: boolean }) =>
				canHandle(p, stepOf(p, message.step), message.on)
					? undefined
					: `${message.step} can't ${message.on ? "get" : "lose"} an error handler.`,
		},
		ClickedRemove: {
			description: "Ask to remove a step by id (opens the confirmation)",
			enabled: (m, p) =>
				m.confirming === null &&
				editable(p) &&
				p.can.includes("remove") &&
				allSteps(p.steps).some(allowsRemoval),
			check: (_m, p, message: { readonly step: string }) =>
				canRemove(p, stepOf(p, message.step)) ? undefined : `${message.step} can't be removed.`,
		},
		ConfirmedRemove: {
			description: "Remove the step being confirmed. Name it as your target.",
			consequential: true,
			enabled: (m, p) => m.confirming !== null && canRemove(p, stepOf(p, m.confirming)),
			target: (m, p) => ({
				step: m.confirming,
				title: m.confirming === null ? null : (stepOf(p, m.confirming)?.title ?? null),
			}),
		},
		ClickedEdit: {
			description: "Open the read-only workflow for editing",
			enabled: (_m, p) => p.readOnly !== undefined,
		},
	},
})

/**
 * A workflow with paths can be wider than a narrow pane. The board opens on the main column, the
 * trigger in the middle, rather than on the left edge of the widest branch.
 */
const CenterBoard = /* @__PURE__ */ Mount.make("FlowDiagram.CenterBoard", {}, (node: HTMLElement) =>
	Effect.sync(() => {
		const overflow = node.scrollWidth - node.clientWidth
		if (overflow > 0) {
			node.scrollLeft = overflow / 2
		}
	}).pipe(Effect.as(Component.noop)),
)

const StepRef = /* @__PURE__ */ Html.ref("FlowDiagram.step", "button")
const silent = () => Component.noop

const coarse = "@media (pointer: coarse)"
// a pane this narrow stacks paths under each other instead of side by side
const stacked = "@container canvas (max-width: 520px)"
const styles = stylex.create({
	wrap: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		// a size container takes no width from its content, so it fills the space it's given
		inlineSize: "100%",
		minWidth: 0,
		color: color.fg,
		fontSize: font.base,
		containerType: "inline-size",
		containerName: "canvas",
	},
	// the bar above the board, on one line at every width: what needs setup, and zoom
	bar: { display: "flex", alignItems: "center", gap: space.sm, minHeight: 32 },
	barText: {
		flexGrow: 1,
		minWidth: 0,
		fontSize: font.sm,
		color: color.muted,
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
	},
	// a narrow pane shows the short summary, without the step count, so what needs setup keeps its room
	barFull: { display: { default: "inline", [stacked]: "none" } },
	barShort: { display: { default: "none", [stacked]: "inline" } },
	barWarn: { color: color.fg },
	noShrink: { flexShrink: 0 },
	zoom: {
		flexShrink: 0,
		display: "inline-flex",
		alignItems: "center",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		backgroundColor: color.panel,
		overflow: "hidden",
	},
	zoomButton: {
		minWidth: { default: `calc(${density.control} - 4px)`, [coarse]: density.control },
		height: { default: `calc(${density.control} - 4px)`, [coarse]: density.control },
		paddingInline: space.sm,
		borderWidth: 0,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: { default: color.fg, ":disabled": color.faint },
		fontFamily: "inherit",
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
		cursor: { default: "pointer", ":disabled": "default" },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	// the board: a dotted surface that scrolls both ways when a workflow is wider than the pane
	board: {
		overflow: "auto",
		overscrollBehavior: "contain",
		paddingBlock: { default: space.xxl, [stacked]: space.xl },
		paddingInline: { default: space.xl, [stacked]: space.md },
		borderRadius: corner.card,
		backgroundColor: color.app,
		backgroundImage: `radial-gradient(${color.line} 1px, transparent 1px)`,
		backgroundSize: "16px 16px",
	},
	zoom75: { zoom: 0.75 },
	zoom50: { zoom: 0.5 },
	column: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		minWidth: { default: "max-content", [stacked]: 0 },
	},
	list: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		alignSelf: { default: "auto", [stacked]: "stretch" },
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	item: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		alignSelf: { default: "auto", [stacked]: "stretch" },
	},
	moving: { opacity: state.dragged },
	// where a dragged step would land
	dropBefore: { boxShadow: `0 -3px 0 ${color.accent}` },
	dropAfter: { boxShadow: `0 3px 0 ${color.accent}` },
	card: {
		position: "relative",
		boxSizing: "border-box",
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.md,
		width: { default: 300, [stacked]: "100%" },
		maxWidth: { default: null, [stacked]: 360 },
		minHeight: 60,
		paddingBlock: space.lg,
		paddingInline: { default: space.lg, [stacked]: space.md },
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: {
			default: color.line,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.lineStrong },
		},
		backgroundColor: color.overlay,
		boxShadow: {
			default: elevation.card,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": elevation.raised },
		},
		transitionProperty: "border-color, box-shadow, opacity",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	cardSelected: {
		borderColor: {
			default: color.fg,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		boxShadow: {
			default: `0 0 0 3px ${tint.fgWash}, ${elevation.raised}`,
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": `0 0 0 3px ${tint.fgWash}, ${elevation.raised}`,
			},
		},
	},
	// a step that needs setup gets a warm edge, so problems show at a glance even zoomed out
	cardAttention: {
		borderInlineStartWidth: 3,
		borderInlineStartColor: {
			default: color.warning,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.warning },
		},
	},
	cardError: {
		borderInlineStartWidth: 3,
		borderInlineStartColor: {
			default: color.danger,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.danger },
		},
	},
	cardOff: { borderStyle: "dashed", backgroundColor: color.panel, boxShadow: "none" },
	dim: { color: color.faint },
	// the step's button covers the card, so the whole card selects it; the handle and menu sit above
	select: {
		display: "flex",
		flexDirection: "column",
		alignItems: "flex-start",
		gap: space.xxs,
		minWidth: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: "inherit",
		font: "inherit",
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus": "2px solid transparent" },
		"::after": {
			content: '""',
			position: "absolute",
			inset: 0,
			borderRadius: `calc(${corner.control} + 4px)`,
		},
		":focus-visible::after": {
			outline: `${stroke.focus} solid ${color.focusRing}`,
			outlineOffset: stroke.focusGap,
		},
	},
	kind: {
		fontSize: font.xs,
		color: color.muted,
		fontWeight: weight.medium,
		overflowWrap: "anywhere",
	},
	title: {
		fontSize: font.base,
		fontWeight: weight.semibold,
		letterSpacing: tracking.title,
		overflowWrap: "anywhere",
	},
	meta: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xs,
		marginTop: space.xxs,
	},
	statusText: { fontSize: font.xs, color: color.muted },
	tools: { position: "relative", display: "flex", alignItems: "center", gap: space.xxs },
	handle: {
		display: { default: "inline-flex", [stacked]: "none" },
		alignItems: "center",
		justifyContent: "center",
		width: { default: 28, [coarse]: density.control },
		height: { default: 28, [coarse]: density.control },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: {
			default: color.faint,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		transitionProperty: "background-color, color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		cursor: { default: "grab", ":disabled": "default" },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	handleMoving: { backgroundColor: color.accent, color: color.accentFg },
	// the line between steps, with the add button on it
	connector: {
		position: "relative",
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		width: 1,
		height: { default: 40, [coarse]: 48 },
		backgroundColor: color.lineStrong,
	},
	connectorEnd: { height: { default: 18, [coarse]: 28 } },
	connectorOff: {
		backgroundImage: `linear-gradient(${color.lineStrong} 50%, transparent 50%)`,
		backgroundSize: "1px 6px",
		backgroundColor: "transparent",
	},
	add: {
		position: "absolute",
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 22,
		height: 22,
		padding: 0,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.pill,
		backgroundColor: {
			default: color.overlay,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.accent },
		},
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.accentFg },
		},
		boxShadow: elevation.control,
		transitionProperty: "background-color, color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		// grows under a mouse, never on a tap; sinks when pressed
		transform: {
			default: "none",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "scale(1.08)" },
			":active": `scale(${motion.press})`,
		},
		fontSize: font.base,
		lineHeight: leading.solid,
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		opacity: { default: 1, ":disabled": state.disabled },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		// a touch target of 40px around the 22px circle
		"::before": { content: '""', position: "absolute", inset: `min(-9px, ${touchArea.reach})` },
	},
	// paths: side by side under a bar that joins them, or stacked in a narrow pane
	branches: {
		display: "flex",
		flexDirection: { default: "row", [stacked]: "column" },
		alignItems: { default: "flex-start", [stacked]: "stretch" },
		alignSelf: { default: "auto", [stacked]: "stretch" },
		gap: { default: 0, [stacked]: space.md },
	},
	branch: {
		position: "relative",
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		paddingInline: { default: space.lg, [stacked]: space.sm },
		paddingTop: { default: 18, [stacked]: space.sm },
		paddingBottom: { default: 0, [stacked]: space.sm },
		borderRadius: { default: 0, [stacked]: corner.card },
		borderInlineStartWidth: { default: 0, [stacked]: 2 },
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.lineStrong,
		backgroundColor: {
			default: "transparent",
			[stacked]: `color-mix(in srgb, ${color.app} 60%, transparent)`,
		},
	},
	// the bar that joins the paths, and each path’s stem down from it; gone when paths stack
	joiner: {
		position: "absolute",
		top: 0,
		insetInline: 0,
		height: 1,
		backgroundColor: color.lineStrong,
		display: { default: "block", [stacked]: "none" },
	},
	// the bar starts and ends at the outer branches' centers
	joinerFirst: { insetInlineStart: "50%" },
	joinerLast: { insetInlineEnd: "50%" },
	stem: {
		position: "absolute",
		top: 0,
		insetInlineStart: "calc(50% - 0.5px)",
		width: 1,
		height: 18,
		backgroundColor: color.lineStrong,
		display: { default: "block", [stacked]: "none" },
	},
	pathLabel: {
		display: "inline-flex",
		flexDirection: "column",
		alignItems: "center",
		gap: 1,
		maxWidth: { default: 260, [stacked]: "100%" },
		marginBottom: space.sm,
		paddingBlock: space.xxs,
		paddingInline: space.md,
		minHeight: { default: 22, [coarse]: density.control },
		justifyContent: "center",
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: {
			default: color.line,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.lineStrong },
		},
		backgroundColor: color.overlay,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		textAlign: "center",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	pathLabelSelected: {
		borderColor: {
			default: color.fg,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
	},
	pathLabelAttention: {
		borderColor: {
			default: color.warning,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.warning },
		},
	},
	pathCondition: { fontWeight: weight.regular, color: color.muted, overflowWrap: "anywhere" },
	emptyPath: { margin: 0, marginBottom: space.sm, fontSize: font.xs, color: color.faint },
	addPath: {
		alignSelf: { default: "flex-start", [stacked]: "center" },
		marginTop: { default: 18, [stacked]: 0 },
		marginInline: space.sm,
		height: { default: `calc(${density.control} - 6px)`, [coarse]: density.control },
		paddingInline: space.md,
		borderRadius: corner.pill,
		borderWidth: stroke.hairline,
		borderStyle: "dashed",
		borderColor: color.lineStrong,
		backgroundColor: {
			default: color.overlay,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		whiteSpace: "nowrap",
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		opacity: { default: 1, ":disabled": state.disabled },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	folded: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		height: { default: 26, [coarse]: density.control },
		paddingInline: space.md,
		borderRadius: corner.pill,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: {
			default: color.overlay,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	loopMark: { fontSize: font.xs, color: color.muted, marginBottom: space.xs },
	handlerMark: { color: color.danger },
	handlerLane: {
		marginBlock: space.sm,
		padding: space.sm,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.danger,
		borderRadius: corner.control,
	},
	editBar: { display: "flex", alignItems: "center", gap: space.md, flexWrap: "wrap" },
	grow: { flexGrow: 1, minWidth: 0 },
})

const zoomStyle = { "50": styles.zoom50, "75": styles.zoom75, "100": undefined } as const
const zoomLabel = (z: Zoom) => `${z}%`

const stepName = (s: FlowStep) => `${s.number === undefined ? "" : `${s.number}. `}${s.title}`

/**
 * A workflow on a board. Put it beside the step setup (Step Panel) and open the selected step there.
 *
 *   FlowDiagram(h, { props: { id, label: "Lead to CRM", steps, selected, can: ["add", "move", "remove", "duplicate", "disable"] },
 *     onEmit: { RequestedSelect: ..., RequestedAdd: ..., RequestedMove: ..., RequestedRemove: ..., ... } })
 */
export const FlowDiagram = /* @__PURE__ */ Html.component({
	name: "FlowDiagram",
	props: FlowDiagramProps,
	model: FlowDiagramModel,
	message: FlowDiagramMessage,
	events: FlowDiagramEvents,
	reads: { locale: localeSource },
	restore: (model) => ({ ...model, tip: null }),
}).make({
	init: () => ({ confirming: null, tip: null, zoom: "100", collapsed: [] }),
	subscriptions: ($) => [FlowDiagramAgent($)],
	update: ($, message: FlowDiagramMessage) => {
		const p = $.props
		const m = $.model
		const duplicate = (step: string) =>
			canDuplicate(p, stepOf(p, step)) ? $.emit(FlowDiagramEvents.RequestedDuplicate({ step })) : m
		const disable = (step: string, disabled: boolean) =>
			canDisable(p, stepOf(p, step))
				? $.emit(FlowDiagramEvents.RequestedDisable({ step, disabled }))
				: m
		const handle = (step: string, on: boolean) =>
			canHandle(p, stepOf(p, step), on)
				? $.emit(FlowDiagramEvents.RequestedHandler({ step, on }))
				: m
		const nudge = (step: string, by: number) => {
			const place = placeOf(p, step)
			if (place === undefined) {
				return m
			}
			const to = place.index + by
			return canMove(p) && moveProblem(p, place.path, place.index, to) === undefined
				? $.emit(FlowDiagramEvents.RequestedMove({ path: place.path, from: place.index, to }))
				: m
		}
		switch (message._tag) {
			case "ClickedStep":
				return stepOf(p, message.step) === undefined
					? m
					: $.emit(FlowDiagramEvents.RequestedSelect({ step: message.step }))
			case "PressedStepKey": {
				const order = visibleSteps(p.steps, m.collapsed)
				const at = order.findIndex((s) => s.id === message.step)
				if (at === -1) {
					return m
				}
				const next =
					message.key === "ArrowDown"
						? order[at + 1]
						: message.key === "ArrowUp"
							? order[at - 1]
							: message.key === "Home"
								? order[0]
								: order.at(-1)
				return next === undefined ? m : $.run(HtmlCommand.focus(StepRef.at(next.id), silent))
			}
			case "ClickedPath":
				return pathOf(p, message.path) === undefined
					? m
					: $.emit(FlowDiagramEvents.RequestedSelectPath({ path: message.path }))
			case "ClickedAdd":
				return canAdd(p) && addProblem(p, message.path, message.index) === undefined
					? $.emit(FlowDiagramEvents.RequestedAdd({ path: message.path, index: message.index }))
					: m
			case "ClickedAddPath":
				return canAdd(p) && stepOf(p, message.step)?.kind === "paths"
					? $.emit(FlowDiagramEvents.RequestedAddPath({ step: message.step }))
					: m
			case "MovedStep":
				return canMove(p) && moveProblem(p, message.path, message.from, message.to) === undefined
					? $.emit(
							FlowDiagramEvents.RequestedMove({
								path: message.path,
								from: message.from,
								to: message.to,
							}),
						)
					: m
			case "PickedStepMenu":
				switch (message.value) {
					case "duplicate":
						return duplicate(message.step)
					case "off":
						return disable(message.step, true)
					case "on":
						return disable(message.step, false)
					case "up":
						return nudge(message.step, -1)
					case "down":
						return nudge(message.step, 1)
					case "remove":
						return canRemove(p, stepOf(p, message.step))
							? $.evolve({ confirming: message.step })
							: m
					case "handler":
						return handle(message.step, true)
					case "unhandle":
						return handle(message.step, false)
					default:
						return m
				}
			case "ClickedDuplicate":
				return duplicate(message.step)
			case "ClickedDisable":
				return disable(message.step, message.disabled)
			case "ClickedHandler":
				return handle(message.step, message.on)
			case "ClickedRemove":
				return canRemove(p, stepOf(p, message.step)) ? $.evolve({ confirming: message.step }) : m
			case "ConfirmedRemove": {
				const step = m.confirming
				return step !== null && canRemove(p, stepOf(p, step))
					? $.evolve({ confirming: null }).emit(FlowDiagramEvents.RequestedRemove({ step }))
					: $.evolve({ confirming: null })
			}
			case "ClickedCancelRemove":
				return $.evolve({ confirming: null })
			case "ClickedEdit":
				return p.readOnly === undefined ? m : $.emit(FlowDiagramEvents.RequestedEdit())
			case "ClickedNextProblem": {
				const all = problems(p.steps)
				if (all.length === 0) {
					return m
				}
				// the one after the open step, so pressing again walks through them all
				const at = p.selected === undefined || p.selected === null ? -1 : all.indexOf(p.selected)
				const next = all[(at + 1) % all.length]!
				// a problem inside a folded path unfolds it
				const inside = (id: string) => {
					const paths = stepOf(p, id)?.paths ?? []
					return (
						paths.some((x) => x.id === next) ||
						allSteps(paths.flatMap((x) => x.steps)).some((s) => s.id === next) ||
						allPaths(paths.flatMap((x) => x.steps)).some((x) => x.id === next)
					)
				}
				const step = $.evolve({ collapsed: m.collapsed.filter((id) => !inside(id)) })
				return pathOf(p, next) !== undefined
					? step.emit(FlowDiagramEvents.RequestedSelectPath({ path: next }))
					: step
							.emit(FlowDiagramEvents.RequestedSelect({ step: next }))
							.run(HtmlCommand.focus(StepRef.at(next), silent))
			}
			case "ClickedZoom":
				return $.evolve({ zoom: message.zoom })
			case "ClickedCollapse":
				return $.evolve({
					collapsed: message.collapsed
						? [...m.collapsed.filter((id) => id !== message.step), message.step]
						: m.collapsed.filter((id) => id !== message.step),
				})
			case "RequestedOpenHandleTip":
				return $.evolve({ tip: message.step })
			case "RequestedCloseHandleTip":
				return m.tip === message.step ? $.evolve({ tip: null }) : m
		}
	},
	view: (h, model) => {
		const p = h.props
		if (p.status === "loading") {
			return SkeletonList(h, {
				label: t(h, "flowDiagram.loadingLabel", { label: p.label.toLowerCase() }),
				shape: "block",
			})
		}
		const adding = canAdd(p)
		const fullText =
			p.maxSteps === undefined ? undefined : `A workflow can have at most ${p.maxSteps} steps.`
		const confirming = model.confirming === null ? undefined : stepOf(p, model.confirming)
		const confirmationAllowed = canRemove(p, confirming)
		const total = allSteps(p.steps).length
		const toFix = problems(p.steps)
		const zoomAt = zooms.indexOf(model.zoom)
		type Content = View.Content<FlowDiagramMessage>

		const addButton = (
			path: string,
			index: number,
			after: string,
			end: boolean,
			plain = false,
			off = false,
		) =>
			h.div
				.attrs(sx(styles.connector, end && styles.connectorEnd, off && styles.connectorOff))
				.children(
					!plain &&
						p.can.includes("add") &&
						p.readOnly === undefined &&
						h.button
							.attrs({
								type: "button",
								"aria-label": t(h, "flowDiagram.addAStepAfter", { after }),
								title: t(h, "flowDiagram.addAStepAfter", { after }),
								...sx(styles.add),
							})
							.disabled(!adding)
							.on("click", FlowDiagramMessage.ClickedAdd({ path, index }))
							.children(h.span.attrs({ "aria-hidden": "true" }).children("+")),
				)

		const menuOf = (
			s: FlowStep,
			place: { readonly index: number; readonly length: number; readonly first: number },
		): ReadonlyArray<MenuEntry> => {
			const entries: Array<MenuEntry> = []
			if (p.can.includes("duplicate") && s.kind !== "trigger" && stepAllows(s, "duplicate")) {
				entries.push({
					_tag: "Item",
					value: "duplicate",
					label: t(h, "flowDiagram.duplicate"),
					disabled: !canDuplicate(p, s),
				})
			}
			if (p.can.includes("disable") && s.kind !== "trigger" && stepAllows(s, "disable")) {
				entries.push({
					_tag: "Item",
					value: s.disabled === true ? "on" : "off",
					label: s.disabled === true ? t(h, "flowDiagram.turnOn") : t(h, "flowDiagram.turnOff"),
					disabled: !canDisable(p, s),
				})
			}
			if (p.can.includes("move") && s.kind !== "trigger" && stepAllows(s, "move")) {
				entries.push(
					{
						_tag: "Item",
						value: "up",
						label: t(h, "flowDiagram.moveUp"),
						disabled: !canMove(p) || place.index <= place.first,
					},
					{
						_tag: "Item",
						value: "down",
						label: t(h, "flowDiagram.moveDown"),
						disabled: !canMove(p) || place.index >= place.length - 1,
					},
				)
			}
			if (handlesErrors(s.kind) && p.can.includes("add") && stepAllows(s, "handle")) {
				const has = (s.paths ?? []).length > 0
				entries.push({
					_tag: "Item",
					value: has ? "unhandle" : "handler",
					label: has ? t(h, "flowDiagram.removeErrorHandler") : t(h, "flowDiagram.addErrorHandler"),
					disabled: !canHandle(p, s, !has),
				})
			}
			if (allowsRemoval(s) && p.can.includes("remove")) {
				if (entries.length > 0) {
					entries.push({ _tag: "Separator" })
				}
				entries.push({
					_tag: "Item",
					value: "remove",
					label: t(h, "flowDiagram.delete"),
					tone: "danger",
					disabled: !canRemove(p, s),
				})
			}
			return entries
		}

		const card = (
			s: FlowStep,
			handle: Content | false,
			place: { readonly index: number; readonly length: number; readonly first: number },
		) => {
			// the card's words in the order it shows them, so voice control can say what's on screen
			const kindLine = `${s.number === undefined ? "" : `${s.number}. `}${kindWords[s.kind]}${s.app === undefined || s.app === kindWords[s.kind] ? "" : ` · ${s.app}`}`
			const shownStatus =
				s.disabled === true
					? ", Off"
					: `${s.status === undefined || s.status === "ready" ? "" : `, ${s.statusLabel ?? statusWords[s.status]}`}${s.statusText === undefined ? "" : `: ${s.statusText}`}`
			const label = `${kindLine}, ${s.title}${shownStatus}${s.disabled !== true && s.status === "ready" ? ", ready" : ""}`
			// Descendants such as images can start a native drag even on a non-draggable row.
			const surface = !stepAllows(s, "move")
				? h.div.on("dragstart", () => undefined, blockedDrag)
				: h.div
			const entries = p.readOnly === undefined ? menuOf(s, place) : []
			return surface
				.attrs(
					sx(
						styles.card,
						needsSetup(s) && (s.status === "error" ? styles.cardError : styles.cardAttention),
						(s.status === "failed" || s.status === "refused") && styles.cardError,
						s.disabled && styles.cardOff,
						p.selected === s.id && styles.cardSelected,
					),
				)
				.children(
					h.span
						.attrs(sx(s.disabled && styles.dim))
						.children(
							AgentAvatar(
								h,
								{ id: s.app ?? s.kind, name: s.app ?? kindWords[s.kind], picture: s.picture },
								"md",
							),
						),
					h.button
						.ref(StepRef.at(s.id))
						.attrs({
							type: "button",
							"aria-label": label,
							"aria-pressed": p.selected === s.id ? "true" : "false",
							...sx(styles.select),
						})
						.on("click", FlowDiagramMessage.ClickedStep({ step: s.id }))
						.on(
							"keydown",
							({ key }) =>
								key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End"
									? FlowDiagramMessage.PressedStepKey({ step: s.id, key })
									: undefined,
							{ preventDefault: true },
						)
						.children(
							h.span.attrs(sx(styles.kind, s.disabled && styles.dim)).children(kindLine),
							// word breaks between the card's lines; the flex column drops them
							" ",
							h.span.attrs(sx(styles.title, s.disabled && styles.dim)).children(s.title),
							" ",
							(s.status !== undefined || s.badge !== undefined || s.disabled === true) &&
								h.span.attrs(sx(styles.meta)).children(
									s.disabled === true &&
										StatusBadge(h, { tone: "neutral", label: t(h, "flowDiagram.off") }),
									s.disabled !== true &&
										s.status !== undefined &&
										s.status !== "ready" &&
										StatusBadge(h, {
											tone: statusTone[s.status],
											label: s.statusLabel ?? statusWords[s.status],
										}),
									s.disabled !== true && s.statusText !== undefined && " ",
									s.disabled !== true &&
										s.statusText !== undefined &&
										h.span.attrs(sx(styles.statusText)).children(s.statusText),
									s.badge !== undefined && StatusBadge(h, s.badge),
								),
						),
					h.span.attrs(sx(styles.tools)).children(
						handle,
						entries.length > 0 &&
							Menu(h, {
								key: `menu-${s.id}`,
								props: {
									label: t(h, "flowDiagram.actionsForName", { name: stepName(s) }),
									entries,
									iconOnly: true,
									emphasis: "ghost",
									size: "xs",
									align: "end",
								},
								onEmit: only({
									RequestedPick: ({ value }) =>
										FlowDiagramMessage.PickedStepMenu({ step: s.id, value }),
								}),
							}),
					),
				)
		}

		// One sequence: the steps after `offset` are sortable; each is followed by its connector and "+".
		const seq = (path: string, steps: ReadonlyArray<FlowStep>, offset: number): Content => {
			const sortableSteps = steps.slice(offset)
			const branches = (s: FlowStep): Content | false => {
				const paths = s.paths ?? []
				if (paths.length === 0) {
					return false
				}
				const count = allSteps(paths.flatMap((x) => x.steps)).length
				if (model.collapsed.includes(s.id)) {
					return h.div.attrs(sx(styles.item)).children(
						h.button
							.attrs({ type: "button", "aria-expanded": "false", ...sx(styles.folded) })
							.on("click", FlowDiagramMessage.ClickedCollapse({ step: s.id, collapsed: false }))
							.children(
								s.kind === "loop"
									? t(h, "flowDiagram.showTheLoopS", { formatCount: countLabel(h, count, "step") })
									: handlesErrors(s.kind)
										? t(h, "flowDiagram.showErrorHandler", {
												formatCount: countLabel(h, count, "step"),
											})
										: t(h, "flowDiagram.showLengthPathsFormatcount", {
												length: paths.length,
												formatCount: countLabel(h, count, "step"),
											}),
							),
					)
				}
				const canFold = count > 0
				return h.div.attrs(sx(styles.item, handlesErrors(s.kind) && styles.handlerLane)).children(
					canFold &&
						h.button
							.attrs({ type: "button", "aria-expanded": "true", ...sx(styles.folded) })
							.on("click", FlowDiagramMessage.ClickedCollapse({ step: s.id, collapsed: true }))
							.children(
								s.kind === "loop"
									? t(h, "flowDiagram.hideTheLoopS")
									: handlesErrors(s.kind)
										? t(h, "flowDiagram.hideErrorHandler")
										: t(h, "flowDiagram.hidePaths"),
							),
					canFold && h.div.attrs(sx(styles.connector, styles.connectorEnd)),
					h.div.attrs(sx(styles.branches)).children(
						...paths.map((branch, i, all) =>
							h.div
								.key(branch.id)
								.attrs(sx(styles.branch))
								.children(
									all.length > 1 &&
										h.span.attrs({
											"aria-hidden": "true",
											...sx(
												styles.joiner,
												i === 0 && styles.joinerFirst,
												i === all.length - 1 && styles.joinerLast,
											),
										}),
									h.span.attrs({ "aria-hidden": "true", ...sx(styles.stem) }),
									s.kind === "loop"
										? h.span.attrs(sx(styles.loopMark)).children(`↻ ${branch.label}`)
										: handlesErrors(s.kind)
											? h.span
													.attrs(sx(styles.loopMark, styles.handlerMark))
													.children(`⚠ ${t(h, "flowDiagram.ifItFails")}`)
											: h.button
													.attrs({
														type: "button",
														"aria-pressed": p.selected === branch.id ? "true" : "false",
														"aria-label": t(h, "flowDiagram.labelValueValueOpen", {
															label: branch.label,
															value: branch.condition === undefined ? "" : `: ${branch.condition}`,
															value2:
																branch.status === "attention" || branch.status === "error"
																	? t(h, "flowDiagram.needsSetup")
																	: "",
														}),
														...sx(
															styles.pathLabel,
															(branch.status === "attention" || branch.status === "error") &&
																styles.pathLabelAttention,
															p.selected === branch.id && styles.pathLabelSelected,
														),
													})
													.on("click", FlowDiagramMessage.ClickedPath({ path: branch.id }))
													.children(
														h.span.children(branch.label),
														// a word break between label and condition; the flex column drops it
														branch.condition !== undefined && " ",
														branch.condition !== undefined &&
															h.span.attrs(sx(styles.pathCondition)).children(branch.condition),
													),
									branch.steps.length === 0 &&
										h.p.attrs(sx(styles.emptyPath)).children(t(h, "flowDiagram.noStepsYet")),
									branch.steps.length === 0 && addButton(branch.id, 0, branch.label, true),
									branch.steps.length > 0 && seq(branch.id, branch.steps, 0),
								),
						),
						s.kind === "paths" &&
							p.can.includes("add") &&
							p.readOnly === undefined &&
							h.button
								.key("add-path")
								.attrs({
									type: "button",
									"aria-label": t(h, "flowDiagram.addAPathTo", { name: stepName(s) }),
									...sx(styles.addPath),
								})
								.disabled(!adding)
								.on("click", FlowDiagramMessage.ClickedAddPath({ step: s.id }))
								.children(t(h, "flowDiagram.path")),
					),
				)
			}
			const after = (s: FlowStep, index: number, last: boolean) =>
				handlesErrors(s.kind)
					? addButton(path, index, stepName(s), last, false, s.disabled === true)
					: addButton(
							path,
							index,
							stepName(s),
							last && (s.paths ?? []).length === 0,
							(s.paths ?? []).length > 0,
							s.disabled === true,
						)
			// an error handler sits beside the line, between its step and the next; paths and loops end it
			const tail = (s: FlowStep, index: number, last: boolean) =>
				handlesErrors(s.kind)
					? [branches(s), after(s, index, last)]
					: [after(s, index, last), branches(s)]
			return h.div.attrs(sx(styles.column)).children(
				...steps.slice(0, offset).map((s, i) =>
					h.div
						.key(s.id)
						.attrs(sx(styles.item))
						.children(
							card(s, false, { index: i, length: steps.length, first: offset }),
							...tail(s, i + 1, sortableSteps.length === 0),
						),
				),
				sortableSteps.length > 0 &&
					SortableList(h, {
						key: path,
						props: {
							items: sortableSteps.map((s) => s.id),
							disabled: !canMove(p) || !hasMoveSource(sortableSteps),
						},
						onEmit: ({ from, to }) =>
							FlowDiagramMessage.MovedStep({ path, from: from + offset, to: to + offset }),
						view: (sortable) => {
							const moving = sortable.moving
							const announce = sortable.announcement
							const announced =
								announce === undefined ? undefined : sortableSteps.find((s) => s.id === announce.id)
							return h.div.attrs(sx(styles.item)).children(
								sortable
									.list(
										h.ol.attrs({
											"aria-label":
												path === ROOT
													? t(h, "flowDiagram.stepsOfLabel", { label: p.label })
													: t(h, "flowDiagram.steps"),
										}),
									)
									.attrs(sx(styles.list))
									.children(
										...sortableSteps.map((s, i) => {
											const item = sortable.item({ element: h.li, id: s.id })
											// A locked row can still be a drop target for a sibling.
											const row = !stepAllows(s, "move") ? item.attr("draggable", "false") : item
											return row
												.attrs(
													sx(
														styles.item,
														moving?.id === s.id && styles.moving,
														moving !== undefined &&
															moving.id !== s.id &&
															moving.to === i &&
															(moving.to < moving.from ? styles.dropBefore : styles.dropAfter),
													),
												)
												.children(
													card(
														s,
														stepAllows(s, "move") &&
															p.can.includes("move") &&
															p.readOnly === undefined &&
															Tip(h, {
																key: s.id,
																open: model.tip === s.id && moving === undefined,
																text: t(h, "flowDiagram.dragOrPressTo"),
																onOpenChange: (open) =>
																	open
																		? FlowDiagramMessage.RequestedOpenHandleTip({ step: s.id })
																		: FlowDiagramMessage.RequestedCloseHandleTip({ step: s.id }),
																trigger: (tooltip) =>
																	tooltip
																		.trigger(sortable.handle({ element: h.button, id: s.id }))
																		.attrs({
																			"aria-label": t(h, "flowDiagram.moveName", {
																				name: stepName(s),
																			}),
																			...sx(
																				styles.handle,
																				moving?.id === s.id && styles.handleMoving,
																			),
																		})
																		.children(
																			h.svg
																				.attrs({
																					width: "10",
																					height: "14",
																					viewBox: "0 0 10 14",
																					"aria-hidden": "true",
																				})
																				.children(
																					...[2, 7, 12].flatMap((y) => [
																						h.circle.attrs({
																							cx: "3",
																							cy: String(y),
																							r: "1.2",
																							fill: "currentColor",
																						}),
																						h.circle.attrs({
																							cx: "7",
																							cy: String(y),
																							r: "1.2",
																							fill: "currentColor",
																						}),
																					]),
																				),
																		),
															}),
														{ index: offset + i, length: steps.length, first: offset },
													),
													...tail(s, offset + i + 1, i === sortableSteps.length - 1),
												)
										}),
									),
								sortable.status(h.div.attrs(sx(visuallyHidden))).children(
									announce === undefined || announced === undefined
										? ""
										: announce._tag === "PickedUp"
											? t(h, "flowDiagram.pickedUpNamePosition", {
													name: stepName(announced),
													position: announce.position + offset,
													count: announce.count + offset,
												})
											: announce._tag === "Moved"
												? t(h, "flowDiagram.namePositionPositionOf", {
														name: stepName(announced),
														position: announce.position + offset,
														count: announce.count + offset,
													})
												: announce._tag === "Dropped"
													? t(h, "flowDiagram.droppedNameAtPosition", {
															name: stepName(announced),
															position: announce.position + offset,
															count: announce.count + offset,
														})
													: t(h, "flowDiagram.moveCancelledNameStays", {
															name: stepName(announced),
															position: announce.position + offset,
														}),
								),
							)
						},
					}),
			)
		}

		return h.section.attrs({ "aria-label": p.label, ...sx(styles.wrap) }).children(
			p.readOnly !== undefined &&
				h.div
					.key("readonly")
					.attrs(sx(styles.editBar))
					.children(
						h.div
							.attrs(sx(styles.grow))
							.children(Callout(h, p.readOnly.notice, p.readOnly.notice.text)),
						p.readOnly.editLabel !== undefined &&
							Button(h, { size: "sm", tone: "primary" })
								.on("click", FlowDiagramMessage.ClickedEdit())
								.children(p.readOnly.editLabel),
					),
			refusalOf(p.outcome) !== null &&
				h.div.key("refusal").children(Callout(h, { tone: "danger" }, refusalOf(p.outcome) ?? "")),
			full(p) &&
				p.readOnly === undefined &&
				h.div.key("full").children(Callout(h, { tone: "neutral" }, fullText ?? "")),
			p.steps.length > 0 &&
				h.div
					.key("bar")
					.attrs(sx(styles.bar))
					.children(
						h.p
							.attrs({ role: "status", ...sx(styles.barText, toFix.length > 0 && styles.barWarn) })
							.children(
								toFix.length === 0
									? t(h, "flowDiagram.formatcountAllSetUp", {
											formatCount: countLabel(h, total, "step"),
										})
									: [
											h.span.attrs(sx(styles.barFull)).children(
												t(h, "flowDiagram.formatcountFormatcountSetup", {
													formatCount: countLabel(h, total, "step"),
													formatCount2: countLabel(h, toFix.length, "needs"),
												}),
											),
											h.span.attrs(sx(styles.barShort)).children(
												t(h, "flowDiagram.formatcountSetup", {
													formatCount: countLabel(h, toFix.length, "needs"),
												}),
											),
										],
							),
						toFix.length > 0 &&
							Button(h, { size: "sm", style: styles.noShrink })
								.on("click", FlowDiagramMessage.ClickedNextProblem())
								.children(
									toFix.length === 1 ? t(h, "flowDiagram.openIt") : t(h, "flowDiagram.openNext"),
								),
						h.div
							.attrs({ role: "group", "aria-label": t(h, "flowDiagram.zoom"), ...sx(styles.zoom) })
							.children(
								h.button
									.attrs({
										type: "button",
										"aria-label": t(h, "flowDiagram.zoomOut"),
										...sx(styles.zoomButton),
									})
									.disabled(zoomAt <= 0)
									.on(
										"click",
										FlowDiagramMessage.ClickedZoom({ zoom: zooms[Math.max(0, zoomAt - 1)]! }),
									)
									.children("−"),
								h.button
									.attrs({
										type: "button",
										"aria-label": t(h, "flowDiagram.zoomZoomlabelResetTo", {
											zoomLabel: zoomLabel(model.zoom),
										}),
										...sx(styles.zoomButton),
									})
									.on("click", FlowDiagramMessage.ClickedZoom({ zoom: "100" }))
									.children(zoomLabel(model.zoom)),
								h.button
									.attrs({
										type: "button",
										"aria-label": t(h, "flowDiagram.zoomIn"),
										...sx(styles.zoomButton),
									})
									.disabled(zoomAt >= zooms.length - 1)
									.on(
										"click",
										FlowDiagramMessage.ClickedZoom({
											zoom: zooms[Math.min(zooms.length - 1, zoomAt + 1)]!,
										}),
									)
									.children("+"),
							),
					),
			h.div
				.key("board")
				.attrs(sx(styles.board))
				.onMount(CenterBoard({}))
				.children(
					h.div.attrs(sx(zoomStyle[model.zoom])).children(
						p.steps.length === 0
							? h.div.attrs(sx(styles.column)).children(
									Button(h, { tone: "primary" })
										.disabled(!adding)
										.on("click", FlowDiagramMessage.ClickedAdd({ path: ROOT, index: 0 }))
										.children(t(h, "flowDiagram.chooseATrigger")),
								)
							: seq(ROOT, p.steps, rootOffset(p.steps)),
					),
				),
			ConfirmDialog(h, {
				open: confirming !== undefined,
				title: t(h, "flowDiagram.deleteValue", {
					value:
						confirming === undefined ? t(h, "flowDiagram.thisStep") : `“${stepName(confirming)}”`,
				}),
				description:
					confirming !== undefined && !stepAllows(confirming, "remove")
						? "This step can no longer be deleted."
						: (confirming?.paths ?? []).length > 0
							? `Its ${confirming?.kind === "loop" ? "loop" : "paths"} and every step in ${confirming?.kind === "loop" ? "it" : "them"} go too. Steps after it move up.`
							: "Its setup is lost. Steps after it move up, and fields that use its data need new values.",
				confirmLabel: t(h, "flowDiagram.delete"),
				confirmDisabled: !confirmationAllowed,
				onCancel: FlowDiagramMessage.ClickedCancelRemove(),
				onConfirm: FlowDiagramMessage.ConfirmedRemove(),
			}),
		)
	},
})

// ---------------------------------------------------------------------------
// Earlier names, kept so code written against them still builds
// ---------------------------------------------------------------------------

/** @deprecated Renamed `FlowDiagram`. */
export const WorkflowCanvas = FlowDiagram
/** @deprecated Renamed `FlowDiagramProps`. */
export const WorkflowCanvasProps = FlowDiagramProps
/** @deprecated Renamed `FlowDiagramProps`. */
export type WorkflowCanvasProps = FlowDiagramProps
/** @deprecated Renamed `FlowDiagramEvents`. */
export const WorkflowCanvasEvents = FlowDiagramEvents
/** @deprecated Renamed `FlowStep`. */
export const CanvasStep = FlowStep
/** @deprecated Renamed `FlowStep`. */
export type CanvasStep = FlowStep
/** @deprecated Renamed `FlowPath`. */
export const CanvasPath = FlowPath
/** @deprecated Renamed `FlowPath`. */
export type CanvasPath = FlowPath
/** @deprecated Renamed `FlowStepKind`. */
export const CanvasStepKind = FlowStepKind
/** @deprecated Renamed `FlowStepKind`. */
export type CanvasStepKind = FlowStepKind
/** @deprecated Renamed `FlowStepStatus`. */
export const CanvasStepStatus = FlowStepStatus
/** @deprecated Renamed `FlowStepStatus`. */
export type CanvasStepStatus = FlowStepStatus
