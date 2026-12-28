import { Schema } from "effect"
import { engineOf } from "./BotEngine.ts"
import { BotId } from "./Bots.ts"
import { MachineId } from "./Machines.ts"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { BotProgramRuns, isSameTool, ProgramId, ServerTools } from "./ToolServers.ts"
import type {
	GivenProgram,
	NewBotProgram,
	OwnProgram,
	ServerTool,
	ServerTried,
} from "./ToolServers.ts"
import { personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

// The programs a person gives a bot of theirs that runs on their own machine (BotMachines.ts), for its
// tools. Nothing here can start one, and no bot can offer one: kira names a program to its person's own
// machine alone, which runs it once they said yes there to that very command (the connector's Agreed.ts).
// A program never changes, so another command is another program, and another yes. Its secrets are named
// by the variables of the machine that hold them, and never come here. The bot has the tools its person
// confirmed of those it listed there, and what they say is words from outside, always.

/** How many programs one bot is given. */
export const PROGRAMS_MOST = 10

export const BotProgram = Schema.Struct({
	id: ProgramId,
	bot: BotId,
	machine: MachineId,
	...BotProgramRuns.fields,
	/** the tools from a successful check, until its person confirms their choice */
	found: Schema.NullOr(ServerTools),
	/** why it could not be used when it was last checked */
	why: Schema.NullOr(Schema.String),
	/** the tools its person confirmed, which its bot has */
	tools: ServerTools,
})
export type BotProgram = typeof BotProgram.Type

const Row = Schema.Struct({
	id: ProgramId,
	bot: BotId,
	machine: MachineId,
	program: Schema.fromJsonString(BotProgramRuns),
	found: Schema.NullOr(Schema.fromJsonString(ServerTools)),
	why: Schema.NullOr(Schema.String),
	tools: Schema.fromJsonString(ServerTools),
	/** what its bot is called now */
	called: Schema.String,
})
/** The programs that stand: on the machine their bot runs on now, which is its person's still. */
const FROM = `SELECT p.id, p.bot, p.machine, p.program, p.found, p.why, p.tools, h.name AS called
	FROM bot_programs p JOIN hosted_bots h ON h.bot = p.bot JOIN bots b ON b.id = p.bot
	JOIN machines m ON m.id = p.machine
	WHERE p.removed_at IS NULL AND m.revoked_at IS NULL AND m.owner = b.owner AND b.connected = 1
		AND json_extract(h.engine, '$.machine') = p.machine`

const shown = ({ program, called: _, ...row }: typeof Row.Type): BotProgram => ({
	...row,
	...program,
})
const own = ({ id, program }: typeof Row.Type): OwnProgram => ({
	id,
	server: { _tag: "Program", ...program },
})

/** A program, and the machine it is on. */
interface ProgramThere {
	readonly machine: string
	readonly program: OwnProgram
}

const areSame = (some: ReadonlyArray<ServerTool>, others: ReadonlyArray<ServerTool>): boolean =>
	some.length === others.length &&
	some.every((one) => others.some((other) => isSameTool(one, other)))

/** Why a program has none of the tools its person confirmed: until it is checked again. */
const SHARED_SINCE =
	"You confirmed its tools before this bot was shared, and others could change what the bot is told since. Check it, and tick the ones it may have."

/** What a bot's person confirmed of its programs is theirs to confirm again: others may change what it is told now. */
export const confirmAgain = (sql: Sql, bot: string): void =>
	sql.run(
		"UPDATE bot_programs SET tools = '[]', found = NULL, why = ? WHERE bot = ? AND removed_at IS NULL AND tools <> '[]'",
		SHARED_SINCE,
		bot,
	)

/** Whether a bot has a program, wherever it runs now, whose tools its person has yet to confirm. */
export const hasUnconfirmed = (sql: Sql, bot: string): boolean =>
	any(
		sql,
		`SELECT 1 FROM bot_programs p JOIN machines m ON m.id = p.machine
		WHERE p.bot = ? AND p.removed_at IS NULL AND p.tools = '[]' AND m.revoked_at IS NULL`,
		bot,
	)

const unsetWords = (names: ReadonlyArray<string>): string =>
	`${names.join(", ")} ${names.length === 1 ? "is" : "are"} not set on that machine, so it was not started. Set ${
		names.length === 1 ? "it" : "them"
	} there in the terminal you start the connector from, start the connector again, then check again.`

/** Why a program that was checked can't be used, for its person; null when it listed its tools. */
const whyNot = (tried: ServerTried): string | null => {
	switch (tried._tag) {
		case "Lists":
			return tried.tools.length === 0
				? "It started and lists no tools, so there is nothing to give the bot. If its command is wrong, remove it and add it again."
				: null
		case "NotAllowed":
			return "It is not allowed on that machine yet. Run `bun connector setup` there, read what it would run, and type yes. Then check again."
		case "Unset":
			return unsetWords(tried.variables)
		case "Failed":
			return `It could not be used there. ${tried.detail}`
	}
}

export const makeBotPrograms = (
	sql: Sql,
	/** marks a bot's day as one that read words from outside, and why (Bots.ts) */
	mark: (bot: string, at: number, why: string) => void,
) => {
	/** Its confirmed tools are taken away: a conversation that is open may still hold what they said. */
	const emptied = (bot: string, at: number): void =>
		mark(bot, at, "words from outside, of a program on its person's machine")
	const of = (bot: string): ReadonlyArray<typeof Row.Type> =>
		rows(sql, Row, `${FROM} AND p.bot = ? ORDER BY p.created_at, p.id`, bot)

	/** Refuses all but the bot's own person, asking for themself: a program is theirs alone, to read too. */
	const theirs = (bot: string, actor: Actor): void => {
		personOnly("ChangeBot", actor)
		if (
			!any(
				sql,
				"SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot WHERE h.bot = ? AND b.owner = ? AND b.connected = 1",
				bot,
				emailOf(personFor(actor)),
			)
		) {
			throw refusal("NotFound")
		}
	}

	/** One its person may change. */
	const get = (id: string, actor: Actor): typeof Row.Type => {
		const [found] = rows(sql, Row, `${FROM} AND p.id = ?`, id)
		if (found === undefined) {
			throw refusal("NotFound", "There is no such program.")
		}
		theirs(found.bot, actor)
		return found
	}

	return {
		/** A bot's programs on the machine it runs on now, for its own person. */
		list: (bot: string, actor: Actor): ReadonlyArray<BotProgram> => {
			theirs(bot, actor)
			return of(bot).map(shown)
		},

		/** One of them as its machine is told of it, and which machine, for its person to have it checked. */
		toCheck: (id: string, actor: Actor): ProgramThere => {
			const found = get(id, actor)
			return { machine: found.machine, program: own(found) }
		},

		/** Its person gives a bot a program, on the machine the bot runs on now. The same one asked twice is one. */
		add: (asked: NewBotProgram, actor: Actor): BotProgram =>
			sql.atomically(() => {
				const { id, bot, machine: expected, ...program } = asked
				theirs(bot, actor)
				const machine = engineOf(
					rows(
						sql,
						Schema.Struct({ engine: Schema.NullOr(Schema.String) }),
						"SELECT engine FROM hosted_bots WHERE bot = ?",
						bot,
					)[0]?.engine ?? null,
				)?.machine
				if (expected !== undefined && machine !== expected) {
					throw refusal(
						"Changed",
						"This bot now runs somewhere else. Check where it runs before adding the program.",
					)
				}
				if (any(sql, "SELECT 1 FROM bot_programs WHERE id = ?", id)) {
					const kept = get(id, actor)
					if (kept.bot !== bot || JSON.stringify(kept.program) !== JSON.stringify(program)) {
						throw refusal("IdTaken")
					}
					return shown(kept)
				}
				if (machine === undefined) {
					throw refusal(
						"BadInput",
						"Only a bot that runs on a machine of yours can use a program there. Pick where it runs first.",
					)
				}
				const held = of(bot)
				if (held.length >= PROGRAMS_MOST) {
					throw refusal("TooMany", `A bot has at most ${PROGRAMS_MOST} programs. Remove one first.`)
				}
				if (held.some((one) => one.program.name === program.name)) {
					throw refusal("BadInput", `This bot has a program called ${program.name} already.`)
				}
				sql.run(
					"INSERT INTO bot_programs (id, bot, machine, program, tools, created_at) VALUES (?, ?, ?, ?, '[]', ?)",
					id,
					bot,
					machine,
					JSON.stringify(program),
					actor.at,
				)
				return shown(get(id, actor))
			}),

		/** What checking it on its machine came to. What was confirmed stands until its person confirms anew. */
		tried: (id: string, result: ServerTried, actor: Actor): BotProgram =>
			sql.atomically(() => {
				get(id, actor)
				const why = whyNot(result)
				const found = result._tag === "Lists" && why === null ? result.tools : null
				sql.run(
					"UPDATE bot_programs SET found = ?, why = ? WHERE id = ?",
					found === null ? null : JSON.stringify(found),
					why,
					id,
				)
				return shown(get(id, actor))
			}),

		/** Its person confirms tools it listed, in the words they read: those, and no others, are the bot's. */
		confirm: (id: string, tools: ReadonlyArray<ServerTool>, actor: Actor): BotProgram =>
			sql.atomically(() => {
				const kept = get(id, actor)
				// sent again, it is confirmed already
				if (kept.found === null && areSame(tools, kept.tools)) {
					return shown(kept)
				}
				if (!tools.every((tool) => kept.found?.some((found) => isSameTool(tool, found)) === true)) {
					throw refusal("Changed", "Its tools changed since you looked: read them again.")
				}
				if (kept.tools.length > 0 && tools.length === 0) {
					emptied(kept.bot, actor.at)
				}
				sql.run(
					"UPDATE bot_programs SET found = NULL, tools = ? WHERE id = ?",
					JSON.stringify(tools),
					id,
				)
				return shown(get(id, actor))
			}),

		/** Its person takes it away, and with it its tools. Answers the machine it was on; null where it was gone. */
		remove: (id: string, bot: string, actor: Actor): string | null =>
			sql.atomically(() => {
				theirs(bot, actor)
				const [kept] = rows(
					sql,
					Schema.Struct({ machine: MachineId, had: Flag }),
					"SELECT machine, tools <> '[]' AS had FROM bot_programs WHERE id = ? AND bot = ? AND removed_at IS NULL",
					id,
					bot,
				)
				if (kept === undefined) {
					return null
				}
				if (kept.had === 1) {
					emptied(bot, actor.at)
				}
				// the row stays, without the command: a conversation that held its tools may hold words from outside
				sql.run(
					"UPDATE bot_programs SET removed_at = ?, program = '{}', found = NULL, why = NULL, tools = '[]' WHERE id = ?",
					actor.at,
					id,
				)
				return kept.machine
			}),

		/** What a bot's conversations on its machine are given: the programs with tools confirmed. */
		givenTo: (bot: string): ReadonlyArray<GivenProgram> =>
			of(bot).flatMap((row) => (row.tools.length > 0 ? [{ ...own(row), tools: row.tools }] : [])),

		/** Every program of the bots that run on this machine, for its owner to allow there. */
		onMachine: (machine: string): ReadonlyArray<OwnProgram & { readonly bot: string }> =>
			rows(sql, Row, `${FROM} AND p.machine = ? ORDER BY p.created_at, p.id`, machine).map(
				(row) => ({ ...own(row), bot: row.called }),
			),
	}
}
