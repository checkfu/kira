import { Subscription } from "effect/ui"
import type { Duration } from "effect"
import { Context, Data, Effect, Schedule, Schema } from "effect"

// The agent contract: what a component tells browser agents about itself, next to its definition.
//
// A component lists `Agent.contract(...)` in its `subscriptions`. While it's mounted, its entry sits
// in the page's AgentRegistry: agents read a compact snapshot derived from its Model, and act by
// sending one of its own Messages through its own `update`, the same path a click takes. On the
// server, in tests, and in pages without an agent layer, the registry is a no-op.

/** JSON as an agent sees it. */
export type Json =
	| null
	| boolean
	| number
	| string
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json }

/** Whether a value is JSON, as an agent sends it and a tool answers it. */
export const isJson: (value: unknown) => value is Json = /* @__PURE__ */ Schema.is(Schema.Json)

/** Why an agent's action didn't happen. Returned to the agent as `{ error }`, never thrown. */
export class AgentError extends Data.TaggedError("AgentError")<{
	readonly reason:
		| "unknown-component"
		| "unknown-action"
		| "not-allowed"
		| "disabled"
		| "invalid-input"
		| "stale-target"
		| "gone"
		| "refused"
		| "timeout"
	readonly message: string
}> {}

/** One action an agent may take, as the tools describe it. */
export interface AgentAction {
	readonly name: string
	readonly description: string
	/**
	 * destructive or irreversible: the agent names its target, and a person confirms. "sometimes" when
	 * it depends on the input (deleting a row is, renaming it isn't).
	 */
	readonly consequential: boolean | "sometimes"
	/** the target names the state of what the input points at (one row), not the whole component */
	readonly targetPerInput: boolean
	/** JSON Schema for the action's input (the Message's fields, without `_tag`) */
	readonly input: Json
}

/**
 * A step that passed every check and is ready to run: what the app's policy sees before it allows it.
 * `run` checks again against the state at that moment, since a person may take a while to confirm.
 */
export interface PreparedStep {
	readonly consequential: boolean
	/** the state the step applies to, as checked against the agent's target */
	readonly target: Json | undefined
	/** the action's description, for a person to read */
	readonly description: string
	/** A confirmation title for the specific requested input, when the action has more than one use. */
	readonly confirmationTitle?: string | undefined
	/** the component's label right now */
	readonly label: string
	/** it can be undone, so a person may allow it for the session (`ActionSpec.reversible`) */
	readonly reversible: boolean
	readonly run: Effect.Effect<{ readonly before: Json; readonly after: Json }, AgentError>
}

/** A mounted component, as the registry holds it. */
export interface AgentEntry {
	readonly id: string
	readonly component: string
	readonly label: () => string
	readonly snapshot: () => Json
	readonly choices: () =>
		| ReadonlyArray<{ readonly value: string; readonly label: string }>
		| undefined
	readonly actions: () => ReadonlyArray<AgentAction>
	/** the state a consequential action applies to, for the agent to name back */
	readonly target: (action: string) => Json | undefined
	/** decodes and checks a step without running it */
	readonly prepare: (
		action: string,
		input: unknown,
		target: Json | undefined,
	) => Effect.Effect<PreparedStep, AgentError>
	/** `prepare`, then `run`, with no one asked in between */
	readonly act: (
		action: string,
		input: unknown,
		target: Json | undefined,
	) => Effect.Effect<{ readonly before: Json; readonly after: Json }, AgentError>
}

export interface AgentRegistryShape {
	readonly register: (entry: AgentEntry) => () => void
	readonly list: () => ReadonlyArray<AgentEntry>
	readonly get: (id: string) => AgentEntry | undefined
}

/** The page's mounted contracts. A no-op unless the page provides a live one (AgentPage.layer). */
export const AgentRegistry: Context.Reference<AgentRegistryShape> =
	Context.Reference<AgentRegistryShape>("@checkfu/ui/AgentRegistry", {
		defaultValue: () => ({ register: () => () => {}, list: () => [], get: () => undefined }),
	})

/**
 * A live registry. Ids should be unique on the page. When two mounted components declare the same
 * one, the later gets the first free `id#2`, `id#3`, … in mount order. Both stay on the page and
 * reachable to agents: a clash is a bug in the app's ids, never a reason to blank a component or
 * break hydration.
 *
 * A component that moves in the tree mounts again before its old self unmounts, so a clash is only
 * reported once it outlasts `settle` (a short timeout by default), and when the holder of an id
 * leaves, the next in line takes the plain id back. The suffixed id keeps working for an agent that
 * already holds it.
 */
export const makeRegistry = (
	options: {
		readonly warn?: ((message: string) => void) | undefined
		/** runs `check` once a move would have finished; the warning waits for it */
		readonly settle?: ((check: () => void) => void) | undefined
	} = {},
): AgentRegistryShape => {
	/** one mounted component: the id it has now, which changes when it takes its plain id back */
	type Slot = { id: string; entry: AgentEntry }
	const slots = new Map<string, Slot>()
	/** a suffixed id that was given its plain id back → the id it has now */
	const aliases = new Map<string, string>()
	const warned = new Set<string>()
	const warn =
		options.warn ?? ((message: string) => void Effect.runSync(Effect.logWarning(message)))
	const settle = options.settle ?? ((check: () => void) => void setTimeout(check, 100))
	const free = (id: string) => {
		if (!slots.has(id)) {
			return id
		}
		let n = 2
		while (slots.has(`${id}#${n}`) || aliases.has(`${id}#${n}`)) {
			n += 1
		}
		return `${id}#${n}`
	}
	const heirOf = (base: string) =>
		[...slots.keys()]
			.filter((id) => id.startsWith(`${base}#`))
			.sort((a, b) => Number(a.slice(base.length + 1)) - Number(b.slice(base.length + 1)))[0]
	return {
		register: (entry) => {
			const base = entry.id
			const id = free(base)
			const slot: Slot = { id, entry: id === base ? entry : { ...entry, id } }
			slots.set(id, slot)
			if (id !== base) {
				settle(() => {
					const first = slots.get(base)
					if (
						first === undefined ||
						slots.get(slot.id) !== slot ||
						slot.id === base ||
						warned.has(base)
					) {
						return
					}
					warned.add(base)
					warn(
						`Two components declare the agent id "${base}" (${first.entry.component} and ${entry.component}). ` +
							`Agents see the later one as "${slot.id}". Give each its own agentId.`,
					)
				})
			}
			return () => {
				if (slots.get(slot.id) !== slot) {
					return
				}
				slots.delete(slot.id)
				for (const [alias, to] of aliases) {
					if (to === slot.id) {
						aliases.delete(alias)
					}
				}
				if (slot.id !== base) {
					return
				}
				// the next in line takes the plain id back; its old id still reaches it
				const next = heirOf(base)
				const heir = next === undefined ? undefined : slots.get(next)
				if (next === undefined || heir === undefined) {
					return
				}
				slots.delete(next)
				heir.id = base
				heir.entry = { ...heir.entry, id: base }
				slots.set(base, heir)
				aliases.set(next, base)
			}
		},
		list: () => [...slots.values()].map((slot) => slot.entry),
		get: (id) => (slots.get(id) ?? slots.get(aliases.get(id) ?? ""))?.entry,
	}
}

type MessageSchema<Msg> = Schema.Codec<Msg, unknown> & {
	readonly cases: Record<string, { readonly fields: Schema.Struct.Fields }>
}

/**
 * A check a spec states for its own message cases: it takes the one case it names, so as a type
 * it takes none (`never`), and the agent hands it the input it decoded for that action.
 */
type Checks<Model, Props, Out> = (model: Model, props: Props, message: never) => Out

export interface ActionSpec<Model, Props> {
	readonly description: string
	/** Use the app's action label when the generic description covers several input choices. */
	readonly confirmationTitle?: Checks<Model, Props, string | undefined>
	/** hidden from agents while false */
	readonly enabled?: (model: Model, props: Props) => boolean
	/** checks the decoded input against the current state; return why it's wrong, or undefined */
	readonly check?: Checks<Model, Props, string | undefined>
	/**
	 * For async work, or a value the parent owns (a controlled component): `act` waits until this
	 * holds, up to `timeout`, so it returns only once the Model shows the change.
	 */
	readonly settled?: Checks<Model, Props, boolean>
	/**
	 * Destructive or irreversible: the agent names its target, and a person confirms. A function of the
	 * decoded input when only some inputs are (a bulk action whose "Delete" is and "Label" isn't).
	 */
	readonly consequential?: boolean | Checks<Model, Props, boolean>
	/** for consequential actions: the exact state the action applies to. The agent must name it back. */
	readonly target?: (model: Model, props: Props) => Json
	/**
	 * In place of `target`, for an action on one of many things (a row, by id): the state of the thing
	 * this input names, as the snapshot or `choices` show it. Agents see `target: "per input"`.
	 */
	readonly targetOf?: Checks<Model, Props, Json>
	/**
	 * A consequential action that can be undone (archive, which restores; a change of owner): a
	 * person may let agents do it for the rest of the session without asking. Leave it out for
	 * anything that deletes or can't be taken back: those are confirmed every time.
	 */
	readonly reversible?: boolean
}

export interface ContractSpec<Model, Props, Msg extends { readonly _tag: string }, Snapshot> {
	/** the component's name, as agents see it: "Picker" */
	readonly component: string
	readonly message: MessageSchema<Msg>
	/** stable and unique on the page, like an element id */
	readonly id: (props: Props) => string
	readonly label: (model: Model, props: Props) => string
	readonly snapshot: {
		readonly schema: Schema.Codec<Snapshot, unknown>
		readonly from: (model: Model, props: Props) => Snapshot
	}
	/** the choices inside the component, for `page_query` (a picker's options) */
	readonly choices?: (
		model: Model,
		props: Props,
	) => ReadonlyArray<{ readonly value: string; readonly label: string }>
	/** the Messages an agent may send, by tag */
	readonly actions: { readonly [Tag in Msg["_tag"]]?: ActionSpec<Model, Props> }
	/** how long `act` waits for `settled` */
	readonly timeout?: Duration.Input
}

/** A decode failure as an agent reads it: what was expected and where, without the error's wrapper. */
export const inputProblem = (issue: unknown): string => {
	const text =
		typeof issue === "object" && issue !== null && "message" in issue
			? String(issue.message)
			: String(issue)
	return `The input doesn't fit: ${text.replace(/^SchemaError\(([\s\S]*)\)$/u, "$1")}`.slice(0, 300)
}

/** A Schema as the JSON Schema a tool's `inputSchema` takes, with its definitions inline. */
export const jsonSchemaOf = (schema: Schema.Top): Json => {
	const document = Schema.toJsonSchemaDocument(Schema.toCodecJson(schema as Schema.Codec<unknown>))
	const definitions = document.definitions as Json
	return Object.keys(document.definitions).length > 0
		? { ...(document.schema as { readonly [key: string]: Json }), $defs: definitions }
		: (document.schema as Json)
}

const inputSchemaOf = (message: MessageSchema<unknown>, tag: string): Json => {
	const { _tag: _, ...fields } = message.cases[tag]?.fields ?? {}
	return jsonSchemaOf(Schema.Struct(fields))
}

/** A guard, because `Array.isArray` narrows a JSON list to `any[]`. */
const isArray = (value: Json | undefined): value is ReadonlyArray<Json> => Array.isArray(value)

const same = (a: Json | undefined, b: Json | undefined): boolean => {
	if (a === b) {
		return true
	}
	if (
		a === undefined ||
		a === null ||
		b === undefined ||
		b === null ||
		typeof a !== "object" ||
		typeof b !== "object"
	) {
		return false
	}
	if (isArray(a) || isArray(b)) {
		return (
			isArray(a) && isArray(b) && a.length === b.length && a.every((value, i) => same(value, b[i]))
		)
	}
	const right = b
	const entries = Object.entries(a)
	return (
		entries.length === Object.keys(right).length &&
		entries.every(([key, value]) => Object.hasOwn(right, key) && same(value, right[key]))
	)
}

// Every contract declared so far, by component, with its actions' names: filled as modules load,
// so an allow list can be checked against what the app's code declares.
const declared = new Map<string, ReadonlyArray<string>>()

/** The components with agent contracts in the code loaded so far, and their actions. */
export const declaredContracts = (): ReadonlyMap<string, ReadonlyArray<string>> => declared

/**
 * Declares a component's agent contract. Put the result in the component's `subscriptions`:
 * `subscriptions: ($) => [PickerAgent($)]`.
 */
export const contract = <Model, Props, Msg extends { readonly _tag: string }, Snapshot>(
	spec: ContractSpec<Model, Props, Msg, Snapshot>,
) => {
	declared.set(spec.component, Object.keys(spec.actions))
	return (current: { readonly model: Model; readonly props: Props }) => {
		type State = { readonly model: Model; readonly props: Props }
		const encodeSnapshot = Schema.encodeSync(Schema.toCodecJson(spec.snapshot.schema))
		const decodeMessage = Schema.decodeUnknownEffect(Schema.toCodecJson(spec.message))
		const id = spec.id(current.props)
		return Subscription.direct<State, Msg>(
			"agent",
			id,
			{ model: current.model, props: current.props },
			(context, controls) => {
				const latest = (): State | undefined => {
					let found: State | undefined
					controls.enter((state) => {
						found = state
					})
					return found
				}
				const snapshot = (): Json => {
					const state = latest()
					return state === undefined
						? null
						: encodeSnapshot(spec.snapshot.from(state.model, state.props))
				}
				const specOf = (action: string) =>
					(spec.actions as Record<string, ActionSpec<Model, Props> | undefined>)[action]
				const prepare = (action: string, input: unknown, target: Json | undefined) =>
					Effect.gen(function* () {
						const actionSpec = specOf(action)
						if (actionSpec === undefined) {
							return yield* new AgentError({
								reason: "unknown-action",
								message: `${spec.component} has no action ${action}.`,
							})
						}
						const fields = typeof input === "object" && input !== null ? input : {}
						const message = yield* decodeMessage({ ...fields, _tag: action }).pipe(
							Effect.mapError(
								(issue) =>
									new AgentError({ reason: "invalid-input", message: inputProblem(issue) }),
							),
						)
						// the spec's checks each name the case they are for, so they take it as what no case is
						const heard = message as never
						// Every check, against the state right now. `run` repeats them: a person may take a while
						// to confirm, and the component may change meanwhile.
						const validate = Effect.fnUntraced(function* () {
							const state = latest()
							if (state === undefined) {
								return yield* new AgentError({
									reason: "gone",
									message: `${id} is no longer on the page.`,
								})
							}
							if (
								actionSpec.enabled !== undefined &&
								!actionSpec.enabled(state.model, state.props)
							) {
								return yield* new AgentError({
									reason: "disabled",
									message: `${action} isn't available on ${id} right now.`,
								})
							}
							if (actionSpec.check !== undefined) {
								const problem = actionSpec.check(state.model, state.props, heard)
								if (problem !== undefined) {
									return yield* new AgentError({ reason: "invalid-input", message: problem })
								}
							}
							const consequential =
								typeof actionSpec.consequential === "function"
									? actionSpec.consequential(state.model, state.props, heard)
									: actionSpec.consequential === true
							const current =
								actionSpec.targetOf === undefined
									? actionSpec.target?.(state.model, state.props)
									: actionSpec.targetOf(state.model, state.props, heard)
							if (consequential && current !== undefined && !same(current, target)) {
								return yield* new AgentError({
									reason: "stale-target",
									message:
										actionSpec.targetOf === undefined
											? `${id} changed since your snapshot. Read it again and name its current state.`
											: `What your input names is now ${JSON.stringify(current).slice(0, 400)}. Pass that as the target if it's still what you mean.`,
								})
							}
							const confirmationTitle = consequential
								? actionSpec.confirmationTitle?.(state.model, state.props, heard)
								: undefined
							return { consequential, current, confirmationTitle, state }
						})
						const checked = yield* validate()
						const run = Effect.gen(function* () {
							const current = yield* validate()
							if (current.confirmationTitle !== checked.confirmationTitle) {
								return yield* new AgentError({
									reason: "stale-target",
									message: "The action changed while waiting for confirmation. Review it again.",
								})
							}
							const before = snapshot()
							let accepted = false
							controls.emit(message, () => {
								accepted = true
							})
							if (!accepted) {
								return yield* new AgentError({
									reason: "gone",
									message: `${id} is no longer on the page.`,
								})
							}
							// `update` has run. For async work, wait until the contract says it's settled.
							if (actionSpec.settled !== undefined) {
								const settled = actionSpec.settled
								yield* Effect.suspend(() => {
									const now = latest()
									return now === undefined || settled(now.model, now.props, heard)
										? Effect.void
										: Effect.fail("waiting" as const)
								}).pipe(
									Effect.retry({ schedule: Schedule.spaced("16 millis") }),
									Effect.mapError(
										() =>
											new AgentError({
												reason: "timeout",
												message: `${action} on ${id} didn't finish.`,
											}),
									),
									Effect.timeoutOrElse({
										duration: spec.timeout ?? "10 seconds",
										orElse: () =>
											Effect.fail(
												new AgentError({
													reason: "timeout",
													message: `${action} on ${id} didn't finish in time.`,
												}),
											),
									}),
								)
							}
							return { before, after: snapshot() }
						})
						const prepared: PreparedStep = {
							consequential: checked.consequential,
							target: checked.current,
							description: actionSpec.description,
							confirmationTitle: checked.confirmationTitle,
							label: spec.label(checked.state.model, checked.state.props),
							reversible: actionSpec.reversible === true,
							run,
						}
						return prepared
					})
				const entry: AgentEntry = {
					id,
					component: spec.component,
					label: () => {
						const state = latest()
						return state === undefined ? id : spec.label(state.model, state.props)
					},
					snapshot,
					choices: () => {
						const state = latest()
						return state === undefined || spec.choices === undefined
							? undefined
							: spec.choices(state.model, state.props)
					},
					actions: () => {
						const state = latest()
						if (state === undefined) {
							return []
						}
						return Object.entries(
							spec.actions as Record<string, ActionSpec<Model, Props> | undefined>,
						).flatMap(([name, action]) =>
							action === undefined ||
							(action.enabled !== undefined && !action.enabled(state.model, state.props))
								? []
								: [
										{
											name,
											description: action.description,
											consequential:
												typeof action.consequential === "function"
													? "sometimes"
													: action.consequential === true,
											targetPerInput: action.targetOf !== undefined,
											input: inputSchemaOf(spec.message as MessageSchema<unknown>, name),
										},
									],
						)
					},
					target: (action) => {
						const state = latest()
						const target = specOf(action)?.target
						return state === undefined || target === undefined
							? undefined
							: target(state.model, state.props)
					},
					prepare,
					act: (action, input, target) =>
						Effect.flatMap(prepare(action, input, target), (step) => step.run),
				}
				// A registry that misbehaves must never take the component down: people still need the
				// control, and a failed component also breaks hydration.
				try {
					return Context.get(context, AgentRegistry).register(entry)
				} catch (error) {
					Effect.runSync(
						Effect.logWarning(`${spec.component} "${id}" isn't available to agents.`, error),
					)
					return () => {}
				}
			},
		)
	}
}
