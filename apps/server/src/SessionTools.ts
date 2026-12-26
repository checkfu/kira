import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Schedule from "effect/Schedule"
import type { Board } from "@kira/board/Board"
import { CheckfuError, forgets } from "./Checkfu.ts"
import type { Checkfu } from "./Checkfu.ts"
import type { SignIn } from "./ToolCredentials.ts"

// A bot's conversations on the agent service are pinned to the version of its agent they began on,
// so a tool turned off, made stricter or newly connected reaches one that is going only by being told
// to it. This keeps them level: when the bot's agent is changed, its person's sessions are given the
// agent's tools at once (those that are between turns), and before any message goes to a session that
// has not been given the latest, it is, or the message is not sent. A session mid-turn answers busy:
// the message goes into that turn, and the tools are given again before the next one.
//
// A teammate's session, and one that somebody else than the bot's person woke, is given the bot's own
// tools, and none of its person's connections: it holds the door alone, whatever the agent holds of
// them. A side question's is left alone: it keeps the tools it was
// asked with, which only read. What passes through here is names, addresses, policies and which
// credential signs in each server, never a secret.

/** How far back an agent's change is pushed to sessions on its own: a session older than this is given the tools at its next message. */
const PUSHED_BACK = 30 * 24 * 3_600_000
/** The most sessions given a change on the spot. */
const PUSHED_MOST = 50

/** Words for a person when a session could not be brought level and the message was not sent. */
export const NOT_LEVEL =
	"This conversation's tools could not be brought up to date with the bot's, so the message was not sent. Try again in a moment."

/**
 * The host with its changes carried to the sessions they concern. Everything that tells a bot's
 * agent of a change (`updateBot`) and everything that begins a turn (`message`, `carryOn` after one
 * that ended at the service's cap, `goOnWith` on a backup model) goes through it.
 */
type Host = Pick<
	Checkfu,
	"updateBot" | "message" | "carryOn" | "goOnWith" | "syncSession" | "hasRoute"
>

interface Followed {
	readonly agent: string
	readonly teammate: boolean
}

export const withSessionTools = <H extends Host>(board: Board, host: H) => {
	/** How many times an agent was changed here: a session level with an older count is behind. */
	const changed = new Map<string, number>()
	/** The count each session was last made level at. */
	const level = new Map<string, number>()

	/** Which credential signs in each server of an agent, as it was last told: an agent keeps none itself. */
	const signIns = new Map<string, ReadonlyArray<SignIn>>()

	const countOf = (agent: string) => changed.get(agent) ?? 0

	/**
	 * The agent whose tools a session follows, and whether it is a teammate's; none for a side
	 * question, which nothing here touches.
	 */
	const followedBy = (session: string) => {
		const found = board.hosted.chatOnSession(session)
		if (found === undefined || found.asideOf !== null) {
			return undefined
		}
		const bot = board.hosted.get(found.bot)
		const on = board.hosted.onHost(found.bot)
		return bot === undefined || on === null
			? undefined
			: { agent: on.agent, teammate: !found.personal }
	}

	/** Whether this release of the host can change a session at all: where not, nothing here is asked of it. */
	const canChange = host.hasRoute("POST", "/v1/sessions/{session_id}")

	/**
	 * Gives one session the agent's tools; answers whether it is level now (false: mid-turn, or the host
	 * has no such session any more). One try more at the host's own failure or a lost connection.
	 */
	const levelUp = (session: string, { agent, teammate }: Followed) =>
		Effect.gen(function* () {
			if (!(yield* canChange)) {
				return false
			}
			const asOf = countOf(agent)
			const gave = yield* host
				.syncSession(session, agent, teammate ? "teammate" : signIns.get(agent))
				.pipe(
					Effect.retry({
						times: 1,
						schedule: Schedule.spaced("500 millis"),
						while: (error) => error.status >= 500,
					}),
				)
			if (gave === "synced") {
				level.set(session, asOf)
				return true
			}
			return false
		})

	const updateBot: H["updateBot"] = (agent, bot, told) =>
		Effect.gen(function* () {
			// a message in the moments the host takes the change is already behind: counted before, and after
			changed.set(agent, countOf(agent) + 1)
			yield* host.updateBot(agent, bot, told)
			if (told !== undefined) {
				signIns.set(agent, told.signIns)
			}
			changed.set(agent, countOf(agent) + 1)
			const now = yield* Clock.currentTimeMillis
			// the ones between turns are given it now; one mid-turn is given it before its next message
			yield* Effect.forEach(
				board.hosted.sessionsOf(bot.kiraId, now - PUSHED_BACK, PUSHED_MOST),
				(session) => {
					const followed = followedBy(session)
					return followed === undefined
						? Effect.void
						: levelUp(session, followed).pipe(
								Effect.orElseSucceed(() => false),
								Effect.asVoid,
							)
				},
				{ concurrency: 4, discard: true },
			)
		})

	/** Sends what begins a session's next turn, once the session holds the agent's tools. */
	const levelled = <A>(session: string, sent: Effect.Effect<A, CheckfuError>) => {
		const own = followedBy(session)
		if (own === undefined || level.get(session) === countOf(own.agent)) {
			return sent
		}
		// behind: given the tools first. A turn is running (busy): the message joins it, and the tools
		// are given again before the next. A refusal stops the message, and says so.
		return Effect.andThen(
			levelUp(session, own).pipe(
				Effect.mapError((error) =>
					// a session or an agent the host no longer has never comes level: whoever sends says so
					forgets(error, [session, own.agent])
						? error
						: new CheckfuError({
								status: error.status,
								message: `${NOT_LEVEL} (${error.message})`,
							}),
				),
			),
			sent,
		)
	}

	const message: H["message"] = (session, ...rest) =>
		levelled(session, host.message(session, ...rest))
	const carryOn: H["carryOn"] = (session, turn) => levelled(session, host.carryOn(session, turn))
	const goOnWith: H["goOnWith"] = (session, turn, move) =>
		levelled(session, host.goOnWith(session, turn, move))

	/**
	 * A session's turn ended (the host said it idled): one that was mid-turn when its agent changed is
	 * given the tools now, so a person who turned a tool off and writes no more is not left on the old
	 * rule. Only one that is behind; a failure is for the next message to meet.
	 */
	const ended = (session: string): Effect.Effect<void> => {
		const own = followedBy(session)
		return own === undefined || level.get(session) === countOf(own.agent)
			? Effect.void
			: levelUp(session, own).pipe(
					Effect.orElseSucceed(() => false),
					Effect.asVoid,
				)
	}

	return { host: { ...host, updateBot, message, carryOn, goOnWith }, ended }
}
