import { OUTPUT_MOST } from "@kira/board/AutomationOutputs"
import { acted } from "@kira/board/ActRun"
import { bodyOf } from "@kira/board/AutomationFill"
import { filtersOut, turnOf } from "@kira/board/AutomationLocal"
import type { Scope, Turn } from "@kira/board/AutomationLocal"
import { MACHINE_AWAY } from "@kira/board/BotMachines"
import { SEND_GIVE_UP } from "@kira/board/ConversationRuns"
import { retryOf, stoppedFor } from "@kira/board/Automations"
import type { Definition } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { isRecord } from "@kira/board/JsonValues"

// Runs of flows that need no agent service, driven here: the same door, gate and holds for every
// action (ActRun.ts), the same chain for a sub step (Automations.child), the same yes for an
// approval (Automations.yesFor), the same ending and counting (Automations.ended). What each step
// took and gave is in automation_step_outputs, and a pass reads its way forward from those rows
// alone, so a pass that stopped anywhere goes on from the same place.

type Json = Schema.Json
const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))

/** How often a run waiting on another automation's run is looked at, besides when that ends. */
const LOCAL_SUB_LOOK_EVERY = 60 * 60 * 1000
/** The most steps one run visits: more is a flow going round in a circle. */
const LOCAL_VISITS_MOST = 200

type Entry = ReturnType<Board["automations"]["work"]>["local"][number]

/** What a visit gave back, read from its row. */
const outputOf = (text: string | null): Json | undefined => {
	if (text === null) {
		return undefined
	}
	const read = readJson(text)
	return read._tag === "Some" ? read.value : undefined
}

/** Where a finished visit goes next, or why the run fails there. */
type Onward = { readonly to: string | null } | { readonly fails: string } | { readonly ends: true }

const onwardOf = (
	definition: Definition,
	step: string,
	row: { readonly failed: boolean; readonly output: string | null },
	scope: Scope,
): Onward => {
	const turn = turnOf(definition, step, scope)
	switch (turn._tag) {
		case "Act":
			return row.failed
				? turn.failed === null
					? { fails: `${step}: ${reasonOf(row.output)}` }
					: { to: turn.failed }
				: { to: turn.next }
		case "Go":
			return { to: turn.to }
		case "Wait":
			return { to: turn.to }
		case "Sub":
			return row.failed ? { fails: `${step}: ${reasonOf(row.output)}` } : { to: turn.to }
		case "Ask": {
			// nobody answered in time: the run fails rather than waiting for ever, as on the agent service
			if (row.failed) {
				return { fails: `${step}: ${reasonOf(row.output)}` }
			}
			const answer = outputOf(row.output)
			return isRecord(answer) && answer["answer"] === "approved"
				? { to: turn.yes }
				: { to: turn.no }
		}
		case "End":
			return { ends: true }
		case "Chat": {
			if (row.failed) {
				return { fails: `${step}: ${reasonOf(row.output)}` }
			}
			const said = outputOf(row.output)
			return isRecord(said) &&
				(said["dry"] === true || said["said"] !== undefined || said["skipped"] !== undefined)
				? { to: turn.to }
				: { fails: `${step}: ${reasonOf(row.output)}` }
		}
		case "Cannot":
			return { fails: turn.why }
	}
}

/**
 * How long what a chat step says may take to be delivered. A machine is waited for longer than the
 * agent service, and a minute past that, so its run is over first and says why in its own words.
 */
const deliveredWithin = ({ patience }: { readonly patience: number }): number =>
	patience > SEND_GIVE_UP ? patience + 60_000 : SEND_GIVE_UP

/** What a failed visit said, in words for the run's reason. */
const reasonOf = (output: string | null): string => {
	const read = outputOf(output)
	if (isRecord(read)) {
		const reason = read["reason"] ?? read["refused"] ?? read["why"]
		if (typeof reason === "string") {
			return reason
		}
	}
	return "it failed."
}

/** What a try's actions said they would do: its result, as a try on the agent service gives one. */
const wouldOf = (board: Board, entry: Entry) => {
	const used = new Set<string>()
	const previews = board.automations.outputs.list(entry.run.id).flatMap((visit) => {
		const read = outputOf(visit.output)
		if (
			isRecord(read) &&
			read["dry"] === true &&
			read["example"] !== undefined &&
			isRecord(read["would_do"])
		) {
			used.add(visit.step)
			const would: Readonly<Record<string, Json>> = read["would_do"]
			return [{ step: visit.step, would: { ...would, exampleUsed: true } }]
		}
		return isRecord(read) && read["dry"] === true && read["would_do"] !== undefined
			? [{ step: visit.step, would: read["would_do"] }]
			: []
	})

	return [
		...previews,
		...(entry.examples ?? [])
			.filter((each) => !used.has(each.step))
			.map((each) => ({ step: each.step, would: { exampleSkipped: true } })),
	]
}
export const makeLocalRunner = (board: Board) => {
	const door = makeDoor(board, true)
	const outputs = board.automations.outputs

	/** Moves one run on as far as it goes now: until it waits, or is over. */
	const advance = (entry: Entry, at: number): void => {
		const { run, definition } = entry
		switch (entry.life._tag) {
			case "StoppedBy":
			case "TurnedOff":
			case "Paused":
				board.automations.ended(run.id, "stopped", 0, at, stoppedFor(entry.life))
				return
			case "Fresh": {
				if (!board.automations.startedHere(run.id, at)) {
					return
				}
				const retried = retryOf(run)
				if (retried !== undefined) {
					// a retry goes on from the step that failed: what was done before it is not done again
					outputs.carry(retried, run.id)
				}
				break
			}
			case "Going":
				break
		}
		const delivered = entry.input === null ? null : bodyOf(entry.input)
		const given = new Map<string, Json>()
		const scope: Scope = { trigger: delivered, outputs: given }
		const visits = new Map<string, number>()
		let step: string | null = definition.start
		let waitingOn: string | null = null
		for (let guard = 0; step !== null; guard += 1) {
			if (guard > LOCAL_VISITS_MOST) {
				board.automations.ended(
					run.id,
					"failed",
					0,
					at,
					undefined,
					undefined,
					`It went through ${LOCAL_VISITS_MOST} steps: it may be going round in a circle.`,
				)
				return
			}
			const visit = (visits.get(step) ?? 0) + 1
			visits.set(step, visit)
			const here: string = step
			const turn = turnOf(definition, here, scope)
			const rowAt = () => outputs.at(run.id, here, visit)
			let row = rowAt()
			if (row === undefined) {
				outputs.begin(run.id, here, visit, at)
				row = rowAt()
			}
			if (row === undefined) {
				return
			}
			if (row.finishedAt === null) {
				// the step's turn: it ends here, or it waits and a later pass comes back to it
				if (visitStep(entry, here, visit, turn, row.output, at, scope) === "waits") {
					waitingOn = here
					break
				}
				row = rowAt()
			}
			const finished = row
			if (finished?.finishedAt === null || finished === undefined) {
				return
			}
			const out = outputOf(finished.output)
			if (out !== undefined) {
				given.set(
					here,
					run.dry && turn._tag === "Act" && isRecord(out) ? (out["example"] ?? out) : out,
				)
			}
			const onward = onwardOf(definition, here, finished, scope)
			if ("fails" in onward) {
				board.automations.ended(run.id, "failed", 0, at, undefined, undefined, onward.fails)
				return
			}
			if ("ends" in onward) {
				board.automations.ended(
					run.id,
					"done",
					0,
					at,
					undefined,
					run.dry ? wouldOf(board, entry) : undefined,
				)
				return
			}
			step = onward.to
			if (step === null) {
				board.automations.ended(
					run.id,
					"done",
					0,
					at,
					undefined,
					run.dry ? wouldOf(board, entry) : undefined,
					undefined,
					filtersOut(definition, here, scope) ? here : undefined,
				)
				return
			}
		}
		board.automations.mirrored(run.id, { waitingOn, spent: 0 }, at)
	}

	/**
	 * Whether a text is filled in with what another bot than `bot` said earlier in the run, where what
	 * that bot writes counts as from outside: it carries what it read with it. Followed through what
	 * passes words on: an action answers with a title it was given, and another automation's run with
	 * its result. `bot` itself was marked when it was asked with such words, so its own bring none.
	 */
	const saidOutside = (
		{ run, definition }: Pick<Entry, "run" | "definition">,
		given: ReadonlyMap<string, Json>,
		text: string,
		bot: string | null,
		at: number,
		seen: ReadonlySet<string> = new Set(),
	): boolean =>
		(run.outside && text.includes("trigger.")) ||
		[...given].some(([name, output]) => {
			const step = definition.steps[name]
			if (step === undefined || seen.has(name) || !text.includes(`nodes.${name}.`)) {
				return false
			}
			switch (step.kind) {
				case "chat": {
					const said = step.bot ?? definition.bot
					return said !== bot && board.bots.writesOutside(said, run.forPerson, at)
				}
				case "act":
					return saidOutside(
						{ run, definition },
						given,
						JSON.stringify(step.input),
						bot,
						at,
						new Set([...seen, name]),
					)
				case "sub": {
					const ran = isRecord(output) ? output["run"] : undefined
					const child = typeof ran === "string" ? board.automations.run(ran) : undefined
					const made =
						child === undefined
							? undefined
							: board.automations.version(child.automation, child.version)?.definition
					if (child === undefined || made === undefined) {
						return false
					}
					const gave = new Map(
						outputs.list(child.id).map((row) => [row.step, outputOf(row.output) ?? null] as const),
					)
					return [...gave.keys()].some((last) => {
						const end = made.steps[last]
						return (
							end?.kind === "end" &&
							saidOutside({ run: child, definition: made }, gave, end.result ?? "", bot, at)
						)
					})
				}
				default:
					return false
			}
		})

	/**
	 * The step at `step` takes its turn: it finishes (its row is closed) or waits. A wait is told by
	 * what the row holds; each pass looks at it again.
	 */
	const visitStep = (
		entry: Entry,
		step: string,
		visit: number,
		turn: Turn,
		held: string | null,
		at: number,
		scope: Scope,
	): "done" | "waits" => {
		const { run, definition } = entry
		const finish = (output: unknown, failed = false) => {
			outputs.finish(run.id, step, visit, at, output, failed)
			return "done" as const
		}
		switch (turn._tag) {
			case "Go":
				return finish({ to: turn.to })
			case "End":
				return finish(turn.result === null ? undefined : { result: turn.result })
			case "Cannot":
				return finish({ why: turn.why }, true)
			case "Act": {
				if (run.dry) {
					// a try says what it would do, and does nothing
					const example = entry.examples?.find((each) => each.step === step)
					const preview = {
						dry: true,
						would_do: { command: turn.command, input: turn.input },
						...(example === undefined ? {} : { example: example.result }),
					}
					if (example !== undefined && JSON.stringify(preview).length > OUTPUT_MOST) {
						return finish(
							{ reason: "The proposed action and example are too large to store together." },
							true,
						)
					}
					return finish(preview)
				}
				const acting = board.automations.actingFor(run.id, run.automation, step)
				if (acting === undefined) {
					return finish({ refused: "NotAllowedHere", reason: "This run can't act now." }, true)
				}
				const seed = [...crypto.getRandomValues(new Uint8Array(10))]
					.map((byte) => byte.toString(16).padStart(2, "0"))
					.join("")
				// the change key names the run, the step and the visit, so a pass that stopped after the
				// door answered and before the row was closed does it once
				const done = acted(
					board,
					door,
					run.id,
					acting,
					turn.input,
					`kira-${run.id}-${step}-${visit}`,
					at,
					seed,
				)
				switch (done._tag) {
					case "Done":
						return finish(done.answer)
					case "Held":
						return finish({ held: true, done: done.words })
					case "Refused":
						return finish({ refused: done.refused, reason: done.reason }, true)
				}
				return "done"
			}
			case "Wait": {
				if (run.dry) {
					return finish({ dry: true, waited: 0 })
				}
				const read = outputOf(held)
				const known = isRecord(read) ? read["until"] : undefined
				const until = typeof known === "number" ? known : at + turn.seconds * 1000
				if (typeof known !== "number") {
					outputs.hold(run.id, step, visit, { until })
				}
				return at >= until ? finish({ waited: turn.seconds }) : "waits"
			}
			case "Ask": {
				if (run.dry) {
					return finish({ dry: true, answer: "approved" })
				}
				const answer = board.automations.yesFor(
					run.id,
					{ node: step, visit, message: turn.message },
					at,
				)
				if (answer === undefined) {
					return "waits"
				}
				if (answer === "expired") {
					return finish({ reason: "nobody answered in time." }, true)
				}
				board.automations.yesSent(run.id, { node: step, visit })
				return finish({ answer })
			}
			case "Chat": {
				if (run.dry) {
					return finish({ dry: true, would_say: turn.prompt })
				}
				const read = outputOf(held)
				const known = isRecord(read) ? read["run"] : undefined
				const convo = typeof known === "string" ? board.conversationRuns.get(known) : undefined
				if (convo === undefined) {
					// first pass here: the message is queued, and its id held, so a pass that stopped
					// after queueing waits on the same run instead of queueing twice
					const bot = turn.bot ?? (definition.bot === "" ? null : definition.bot)
					if (bot === null) {
						return finish({ reason: "no bot to ask: the step and the automation name none." }, true)
					}
					const zone = definition.trigger.kind === "schedule" ? definition.trigger.timezone : "UTC"
					const asked = definition.steps[step]
					const asks = asked?.kind === "chat" ? asked.prompt : ""
					const id = board.automations.chatOfStep(
						{ ...run, outside: run.outside || saidOutside(entry, scope.outputs, asks, bot, at) },
						{
							name: step,
							visit,
							prompt: turn.prompt,
							bot,
							runsIn: turn.runsIn,
							model: turn.model,
						},
						zone,
						at,
					)
					outputs.hold(run.id, step, visit, { run: id })
					return "waits"
				}
				switch (convo.state) {
					case "due":
						// delivery gives up on its own by then; this is the same look from the step
						return at - convo.slot > deliveredWithin(convo)
							? finish({ reason: "it was not delivered in time." }, true)
							: "waits"
					case "sent":
						// delivered: however slow the bot, its answer ends this when it comes — a write
						// that wakes the run — so no clock of its own hurries it
						return "waits"
					case "answered":
						return finish({ said: convo.answer ?? "" })
					case "stopped":
						// the why the chat was told with: it stopped to ask for a yes nobody could give,
						// or kira stopped it at its limit — the real reason, not one guessed here
						return finish({ reason: convo.why ?? "it stopped short." }, true)
					default:
						// a machine asleep at the time is no failure of the automation's, which a night of them
						// would turn off: that time is skipped, unless a later step was to have the answer
						return convo.state === "skipped" && convo.why === MACHINE_AWAY && turn.to === null
							? finish({ skipped: MACHINE_AWAY })
							: finish({ reason: convo.why ?? "it could not be delivered." }, true)
				}
			}
			case "Sub": {
				const called = definition.steps[step]
				const taken = called?.kind === "sub" ? (called.mapping ?? []) : []
				const sub = board.automations.child(
					run.id,
					step,
					visit,
					at,
					undefined,
					scope,
					// whichever bot said it: its own run is asked with these words as its trigger's
					saidOutside(
						entry,
						scope.outputs,
						taken.flatMap(({ kind, value }) => (kind === "path" ? [`${value}.`] : [])).join(" "),
						null,
						at,
					),
				)
				if (sub.outcome !== "admitted") {
					return finish(
						{
							reason: `the automation it runs couldn't start: ${"why" in sub ? sub.why : sub.outcome === "off" ? "it is turned off." : "it has nothing to do."}`,
						},
						true,
					)
				}
				const child = board.automations.run(sub.run)
				if (child === undefined) {
					return finish({ run: sub.run, reason: "The child run is missing." }, true)
				}
				if (child.state !== "ended") {
					return "waits"
				}
				if (child.endedHow !== "done") {
					return finish({ run: sub.run, reason: "the automation it runs didn't finish." }, true)
				}
				if (!turn.requireResult) {
					return finish({ run: sub.run })
				}
				const last = outputs.list(sub.run).at(-1)
				const terminal =
					last === undefined
						? undefined
						: board.automations.version(child.automation, child.version)?.definition.steps[
								last.step
							]
				const value = outputOf(last?.output ?? null)
				const result = isRecord(value) ? value["result"] : undefined
				const answer = { run: sub.run, result }
				if (
					terminal?.kind !== "end" ||
					terminal.result === undefined ||
					last?.failed ||
					last === undefined ||
					last.finishedAt === null ||
					typeof result !== "string" ||
					JSON.stringify(answer).length > OUTPUT_MOST
				) {
					return finish(
						{ run: sub.run, reason: "The child did not return a complete End result." },
						true,
					)
				}
				return finish({ run: sub.run, result })
			}
		}
	}

	/**
	 * When a pass is next due: now for a run to start or go on, a run to stop (a person asked, it is
	 * turned off, or all are paused) and a step to take; for a wait, when it ends; for a yes, when it
	 * expires or is told long (an answer is a write in this workspace, which wakes the clock); for
	 * another automation's run, a look each hour, since its end is a write that wakes it too.
	 */
	const nextDue = (at: number): number | null => {
		if (board.automations.neverStart().length > 0) {
			return at
		}
		const work = board.automations.work()
		let soonest: number | null = null
		const soon = (due: number) => {
			soonest = soonest === null ? due : Math.min(soonest, due)
		}
		for (const entry of work.local) {
			const open = entry.life._tag === "Going" ? outputs.open(entry.run.id) : undefined
			if (open === undefined) {
				soon(at)
				continue
			}
			const held = outputOf(open.output)
			const step = entry.definition.steps[open.step]
			if (step?.kind === "approve") {
				soon(board.automations.yesDue(entry.run.id, at) ?? at)
			} else if (step?.kind === "sub") {
				const child = board.automations.childOf(entry.run.id, open.step, open.visit)
				soon(child === undefined || child.state === "ended" ? at : at + LOCAL_SUB_LOOK_EVERY)
			} else if (step?.kind === "chat") {
				// delivery's giving up is the one look it needs a time for: the conversation run's slot plus
				// how long delivery may take. Once it is sent, however slow the bot, nothing hurries it. Any
				// other state (answered, stopped, failed, or none queued yet) is a turn to take now: an
				// answer is a write, but a write does not ring the scheduler's one alarm
				const known = isRecord(held) ? held["run"] : undefined
				const convo = typeof known === "string" ? board.conversationRuns.get(known) : undefined
				if (convo?.state === "due") {
					soon(Math.max(convo.slot + deliveredWithin(convo), at))
				} else if (convo?.state !== "sent") {
					soon(at)
				}
			} else {
				soon(isRecord(held) && typeof held["until"] === "number" ? held["until"] : at)
			}
		}
		return soonest
	}

	const pass: Effect.Effect<void> = Effect.gen(function* () {
		const at = yield* Clock.currentTimeMillis
		for (const { run, why } of board.automations.neverStart()) {
			board.automations.ended(run, "failed", 0, at, undefined, undefined, `It can't run: ${why}`)
		}
		for (const entry of board.automations.work().local) {
			advance(entry, at)
		}
	})

	return { nextDue, pass }
}
