import * as Schema from "effect/Schema"
import { FilePatch, SessionWork } from "./MachineWords.ts"

/**
 * The turns of a machine session's agent: its worktree is kept as it was before each, on the
 * machine, so its owner can read one on its own and put the files back to before it. They ask its
 * machine, and kira passes the words on and keeps none of them.
 *
 * Schemas only, as MachineWords is, so the connector takes them without taking the board.
 */

/** Which checkpoint: its number in its session, counted from 1. */
export const TurnNumber = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 99_999_999 }))

/** The files of a worktree as git names them all together: the same name, the same files. */
export const FilesName = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40,64}$/u))

/** A moment the files were kept as they were: before a turn, or before its owner put files back. */
export const Turn = Schema.Struct({
	number: TurnNumber,
	/** in milliseconds */
	at: Schema.Int,
	why: Schema.Literals(["turn", "put_back"]),
	/** of a turn: the place in the session's events of the message it began with */
	said: Schema.optionalKey(Schema.Int),
})
export type Turn = typeof Turn.Type

/** The most turns a machine says it keeps. */
const TURNS_MOST = 100
export const Turns = Schema.Struct({
	/** the last first */
	turns: Schema.Array(Turn).check(Schema.isMaxLength(TURNS_MOST)),
	/** a new session can be made there from one of them; a connector from before that says nothing */
	forks: Schema.optionalKey(Schema.Literal(true)),
})

/** What is asked of a machine about a session's turns. */
export const TurnWant = Schema.Union([
	Schema.TaggedStruct("List", {}),
	/** what changed from this checkpoint to the next, or to now after the last */
	Schema.TaggedStruct("Read", { turn: TurnNumber }),
	/** one file of that */
	Schema.TaggedStruct("File", {
		turn: TurnNumber,
		path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
	}),
	/** what would change if the files were put back to before it */
	Schema.TaggedStruct("Look", { turn: TurnNumber }),
	/** its owner said yes to what `Look` showed: refused if the files are not `now` any more */
	Schema.TaggedStruct("PutBack", { turn: TurnNumber, now: FilesName }),
])
export type TurnWant = typeof TurnWant.Type

/**
 * Why not:
 * - `no_worktree`: the session has none on that machine now.
 * - `gone`: that checkpoint is not kept any more.
 * - `working`: something runs in the worktree, or waits on an answer in the middle of it.
 * - `changed`: the files changed since its owner was shown what would change.
 * - `in_the_way`: a file git ignores stands where one would go.
 * - `failed`: git could not do it.
 */
export const NoTurn = Schema.Literals([
	"no_worktree",
	"gone",
	"working",
	"changed",
	"in_the_way",
	"failed",
])
export type NoTurn = typeof NoTurn.Type

/** What a machine answers, each to the want of its kind; or why not. */
export const TurnTold = Schema.Union([
	Schema.TaggedStruct("List", Turns.fields),
	Schema.TaggedStruct("Read", { work: SessionWork }),
	Schema.TaggedStruct("File", { patch: FilePatch }),
	/** what would change, and the files that was read from */
	Schema.TaggedStruct("Look", { work: SessionWork, now: FilesName }),
	/**
	 * done: these files changed. How they were is `kept` as a checkpoint of its own, so putting that
	 * back while they are still `now` undoes it.
	 */
	Schema.TaggedStruct("PutBack", { work: SessionWork, kept: TurnNumber, now: FilesName }),
	/**
	 * `left`: the repositories of a session with several whose files were changed all the same, and
	 * could not be brought back to how they were. With none, nothing was done.
	 */
	Schema.TaggedStruct("Not", {
		why: NoTurn,
		left: Schema.optionalKey(Schema.Array(Schema.String)),
	}),
])
export type TurnTold = typeof TurnTold.Type
