import type { BotAtWork } from "@kira/board/AtWork"
import { Api } from "@kira/board/Api"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import type { HandlerOptions } from "@kira/board/Handlers"
import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import type { Sql } from "@kira/board/Sql"
import { Effect, Layer, PubSub, Stream } from "effect"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router, UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { PointAt, Presence, Pulses, heard } from "../src/PulseLine.ts"
import type { Moved, Pointed } from "../src/PulseLine.ts"
import { CodeHostFailed } from "@kira/wire/CodeApi"
import { BackupModels, CodeAsks, CodeHostSettings, CodeModels } from "../src/CodeRun.ts"
import { ConnectionKeyOf } from "../src/bots/ConnectionKey.ts"
import { SecretsOf } from "../src/ProjectSecrets.ts"
import { KeptFilesOf } from "../src/bots/LibraryReads.ts"
import { BotAsksOf, ReadBotAsks } from "../src/bots/Asks.ts"
import { GroupOf, GroupsOf } from "../src/bots/GroupCalls.ts"
import { CodeWaitingList, SendWaitingNow, TakeBackWaiting } from "../src/WaitingMessages.ts"
import { CodeRunOf } from "../src/SessionRun.ts"
import { GetDoor } from "../src/settings/Door.ts"
import type { HostThing } from "../src/CodeRun.ts"
import type { TraceStep } from "@kira/board/Automations"
import { ranStep } from "@kira/board/AutomationTrace"
import { AppRoute } from "../src/routes.ts"
import { askedOver } from "../src/services.ts"

/** The models read of a world whose agents' host is set up and does not answer. */
export const UNREACHED = "unreached"

/** The person every test world starts with: joined, and the one signed in. */
export const BEA = "bea@example.com"

/** The board a test fills before its page opens, with its database for what no call of its own makes. */
export type Seeded = Board
/** Bea, whose page a test looks at, is a member; Ada owns the workspace. */
export const beaIsMember = (board: Board) => {
	const ada = "ada@example.com"
	board.people.invite(ada, person(BEA, 1))
	board.people.join(ada, "Ada", person(ada, 1))
	board.people.setRole(ada, "owner", person(BEA, 1))
	board.people.setRole(BEA, "member", person(ada, 1))
}

/** Has a session on a machine be one from when they ran in a terminal: none starts so now. */
export const inTerminal = (sql: Sql, id: string) =>
	sql.run("UPDATE code_sessions SET harness = 'codex' WHERE id = ?", id)

/** One message of a session's run, as its feed has it. */
const spoken = (seq: number, type: string, text: string): CodeEvent => ({
	seq,
	id: `event_${seq}`,
	type,
	at: "2026-12-01T09:00:00.000Z",
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})

/**
 * A whole kira in memory for a screen under test: a real board on a real
 * database, answered by the real handlers, reached through the app's own
 * client as Bea. Nothing is mocked, so a screen that passes here asks the
 * board for what the board gives.
 *
 * Nothing pushes here, so a change made behind a page's back (straight on `board`, or by
 * another page on the same world) reaches a page only when the test runs `pulse`: it says
 * where the board's pulse stands, as the workspace's socket does. The stage must draw
 * `LiveIssues`, which is what listens, and the screens read a moment after a pulse, so the
 * test runs on `TestClock`: `yield* pulse`, `yield* TestHost.settle`, then
 * `yield* TestClock.adjust("2 seconds")`. See IssuesPage.test.ts.
 *
 * A page's own steps (`click`, `type`, `expect`, and its making) settle before and after, so an
 * explicit `TestHost.settle` is for what is not one: a pulse, a clock moved, a message sent to
 * `page.root`, or a board changed or read directly after any of those.
 */
export const world = (
	seed: (board: Board, sql: Sql) => void = () => {},
	/**
	 * The models the agents' host can run. None, as here by default, is a workspace with no host
	 * set up; UNREACHED is one set up that did not answer, so the read fails.
	 */
	models: ReadonlyArray<string> | typeof UNREACHED = [],
	/** What the host has for a project to pick, where there is one. */
	host: {
		readonly environments: ReadonlyArray<HostThing>
		readonly vaults: ReadonlyArray<HostThing>
	} = { environments: [], vaults: [] },
	/** The public door's address, where the app knows it. */
	door: string | null = null,
	/** The machines whose line is up. The board does not know: a line is held outside it, so a test says. */
	up: ReadonlyArray<string> = [],
	/** A host run's steps as the host has them now, where the test holds a host to read. */
	steps:
		| ((
				checkfuRun: string,
		  ) => ReadonlyArray<Pick<TraceStep, "step"> & Partial<Omit<TraceStep, "step">>>)
		| null = null,
	/**
	 * What a design's edit waits for before the board takes it: a test holds the answer back to
	 * see the screen while it waits. Nothing by default: the edit is taken at once.
	 */
	designEdits: Effect.Effect<void> | null = null,
	/** What a whiteboard's change waits for before the board takes it, as `designEdits` is for a design. */
	whiteboardChanges: Effect.Effect<void> | null = null,
	/**
	 * What an archive or restore of a channel, a doc, a table or a message, or an automation's turning on or
	 * off, waits for before the board takes it: a test holds the answer back to see the page while
	 * it waits, or fails it to see the page refused. Nothing by default: it is taken at once.
	 */
	archives: Effect.Effect<void, Refused> | null = null,
	/** What a read of the workspace's labels waits for before the board answers it, as `designEdits`. */
	labelReads: Effect.Effect<void> | null = null,
	/** What a new doc waits for before the board makes it, as `designEdits`: a test presses again meanwhile. */
	docCreates: Effect.Effect<void> | null = null,
	/** What a write of a table's cells waits for before the board takes it, as `designEdits`: a test writes again meanwhile. */
	cellWrites: Effect.Effect<void> | null = null,
	/** What a new row waits for before the board makes it, as `designEdits`: a test types meanwhile. */
	rowAdds: Effect.Effect<void> | null = null,
	/** What a step's try resolves to, where a test holds the agents' host; null, as where there is none. */
	testStep: HandlerOptions["testStep"] | null = null,
	/** What the host holds for an API app, by its catalogue entry; null, as where there is none. */
	catalogActions: HandlerOptions["catalogActions"] | null = null,
) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(BEA, "Bea", person(BEA, 1))
	seed(board, sql)
	const moved = Effect.runSync(PubSub.unbounded<number | Moved>())
	const pulses = Layer.succeed(
		Pulses,
		// first where the pulse stands, as a socket says on opening; then each time a test says so
		Stream.concat(
			Stream.sync(() => board.pulse()),
			Stream.fromPubSub(moved),
		).pipe(heard),
	)
	const pulse = Effect.suspend(() => PubSub.publish(moved, board.moved() ?? board.pulse()))
	// who is here has no socket in a test: the test says who the workspace would say is on a record
	const told = Effect.runSync(
		PubSub.unbounded<{ readonly here: string; readonly people: ReadonlyArray<string> }>(),
	)
	// where the others point, as the test says; what this page points at is kept for the test to read
	const pointed = Effect.runSync(PubSub.unbounded<Pointed & { readonly here: string }>())
	const sent: Array<{ readonly here: string; readonly at: unknown }> = []
	// a thread's nudge, as the workspace would send it to the pages on its home: when the test says
	const nudged = Effect.runSync(PubSub.unbounded<string>())
	// a look an agent asks of this page, as the workspace would ask: when the test says
	const looked = Effect.runSync(
		PubSub.unbounded<{ readonly here: string; readonly look: string }>(),
	)
	// a bot at work on a record, as the workspace would say it: when the test says
	const worked = Effect.runSync(PubSub.unbounded<BotAtWork>())
	const seated: Array<string> = []
	const presence = Layer.succeed(Presence, {
		front: () => Effect.void,
		point: (id: string, at: unknown) =>
			Effect.sync(() => {
				sent.push({ here: id, at })
			}),
		points: (id: string) =>
			Stream.fromPubSub(pointed).pipe(
				Stream.filter((each) => each.here === id),
				Stream.map(({ from, tab, at }): Pointed => ({ from, tab, at })),
			),
		on: (id: string) =>
			Stream.fromPubSub(told).pipe(
				Stream.filter((each) => each.here === id),
				Stream.map((each) => each.people),
				Stream.onStart(Effect.sync(() => seated.push(id))),
			),
		looks: (id: string) =>
			Stream.fromPubSub(looked).pipe(
				Stream.filter((each) => each.here === id),
				Stream.map(({ look }) => look),
			),
		works: (id: string) =>
			Stream.fromPubSub(worked).pipe(Stream.filter((each) => each.here === id)),
		nudges: (id: string) =>
			Stream.fromPubSub(nudged).pipe(
				Stream.filter((each) => each === id),
				Stream.map(() => undefined),
			),
	})
	const nudge = (home: string) => PubSub.publish(nudged, home)
	const here = (id: string, people: ReadonlyArray<string>) =>
		PubSub.publish(told, { here: id, people })
	const client = Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(
			served(
				Effect.sync(() => {
					const answers = handlers(board, PLAIN_HEADERS, {
						linesUp: (machines) =>
							Effect.succeed(new Set(machines.filter((id) => up.includes(id)))),
						// with a host, a session waits for a run that nothing here starts: it stays starting
						hosted: models.length > 0,
						// what goes on from a session: any machine takes it up, and its run said this one thing
						goingOn: {
							takesUp: () => Effect.succeed(true),
							opens: () => Effect.succeed(true),
							saidIn: () =>
								Effect.succeed([
									spoken(1, "user.message", "Fix the login bug"),
									spoken(2, "agent.message", "Half of it is done."),
								]),
						},
						...(steps === null
							? {}
							: { stepsOf: (run: string) => Effect.sync(() => steps(run).map(ranStep)) }),
						...(testStep !== null && { testStep }),
						...(catalogActions !== null && { catalogActions }),
					})
					return {
						...answers,
						...(designEdits !== null && {
							DesignGet: (...args: Parameters<typeof answers.DesignGet>) =>
								Effect.andThen(designEdits, answers.DesignGet(...args)),
							DesignEdit: (...args: Parameters<typeof answers.DesignEdit>) =>
								Effect.andThen(designEdits, answers.DesignEdit(...args)),
						}),
						...(archives !== null && {
							ChannelEdit: (...args: Parameters<typeof answers.ChannelEdit>) =>
								args[0].field === "archived"
									? Effect.andThen(archives, answers.ChannelEdit(...args))
									: answers.ChannelEdit(...args),
							DocEdit: (...args: Parameters<typeof answers.DocEdit>) =>
								args[0].field === "archived"
									? Effect.andThen(archives, answers.DocEdit(...args))
									: answers.DocEdit(...args),
							TableEdit: (...args: Parameters<typeof answers.TableEdit>) =>
								args[0].field === "archived"
									? Effect.andThen(archives, answers.TableEdit(...args))
									: answers.TableEdit(...args),
							// a message's Retract or Restore is its archive
							MessageEdit: (...args: Parameters<typeof answers.MessageEdit>) =>
								args[0].field === "archived"
									? Effect.andThen(archives, answers.MessageEdit(...args))
									: answers.MessageEdit(...args),
							AutomationTurnOn: (...args: Parameters<typeof answers.AutomationTurnOn>) =>
								Effect.andThen(archives, answers.AutomationTurnOn(...args)),
							AutomationTurnOff: (...args: Parameters<typeof answers.AutomationTurnOff>) =>
								Effect.andThen(archives, answers.AutomationTurnOff(...args)),
						}),
						...(cellWrites !== null && {
							RowCells: (...args: Parameters<typeof answers.RowCells>) =>
								Effect.andThen(cellWrites, answers.RowCells(...args)),
						}),
						...(rowAdds !== null && {
							RowAdd: (...args: Parameters<typeof answers.RowAdd>) =>
								Effect.andThen(rowAdds, answers.RowAdd(...args)),
						}),
						...(docCreates !== null && {
							DocCreate: (...args: Parameters<typeof answers.DocCreate>) =>
								Effect.andThen(docCreates, answers.DocCreate(...args)),
						}),
						...(labelReads !== null && {
							Labels: (...args: Parameters<typeof answers.Labels>) =>
								Effect.andThen(labelReads, answers.Labels(...args)),
						}),
						...(whiteboardChanges !== null && {
							WhiteboardChange: (...args: Parameters<typeof answers.WhiteboardChange>) =>
								Effect.andThen(whiteboardChanges, answers.WhiteboardChange(...args)),
						}),
					}
				}),
			),
		),
	)
	// what a test says in place of what the browser is told: who is here, where the door is, and what
	// the agents' host answers. Nothing waits and nothing is asked, unless a test gives its own after
	const said = Layer.mergeAll(
		client,
		pulses,
		presence,
		PointAt.layer.pipe(Layer.provide(presence)),
		// a deployment's own address, which a test has none of unless it says
		GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: door }))),
		CodeModels.toLayer(
			Effect.succeed(() =>
				// as the server answers: none where no host is set up, a failure where it did not answer
				models === UNREACHED
					? Effect.fail(new CodeHostFailed({ error: "The agent service did not answer." }))
					: Effect.succeed(models),
			),
		),
		BackupModels.toLayer(
			Effect.succeed(({ model }) =>
				models === UNREACHED
					? Effect.fail(new CodeHostFailed({ error: "The agent service did not answer." }))
					: Effect.succeed(models.filter((each) => each !== (model ?? models[0]))),
			),
		),
		CodeHostSettings.toLayer(
			Effect.succeed(() =>
				models.length === 0
					? Effect.fail("No host is set up.")
					: Effect.succeed({ environments: host.environments, vaults: host.vaults }),
			),
		),
		CodeAsks.toLayer(
			Effect.succeed(() => Effect.succeed({ asks: [], owner: BEA, answerable: false })),
		),
		CodeWaitingList.toLayer(Effect.succeed(() => Effect.succeed([]))),
		TakeBackWaiting.toLayer(Effect.succeed(() => Effect.void)),
		CodeRunOf.toLayer(
			Effect.succeed(() =>
				Effect.succeed({ script: null, run: null, instead: null, yours: true, away: false }),
			),
		),
		SendWaitingNow.toLayer(Effect.succeed(() => Effect.void)),
		BotAsksOf.toLayer(Effect.succeed(() => Effect.succeed({ asks: [] }))),
		ReadBotAsks.toLayer(Effect.succeed(() => Effect.succeed({ asks: [] }))),
		// the person's groups, as the board lists them
		GroupsOf.toLayer(
			Effect.succeed(() => Effect.succeed({ groups: board.botGroups.list(person(BEA, 9)) })),
		),
		GroupOf.toLayer(
			Effect.succeed(({ id }) => Effect.sync(() => board.botGroups.view(id, person(BEA, 9)))),
		),
		KeptFilesOf.toLayer(Effect.succeed(() => Effect.succeed({ made: false, files: [] }))),
		// a project's or a bot's secrets: none
		SecretsOf.toLayer(Effect.succeed(() => Effect.succeed({ secrets: [] }))),
		// as where no host is set up
		ConnectionKeyOf.toLayer(
			Effect.succeed(() => Effect.fail(new CodeHostFailed({ error: "No host is set up." }))),
		),
	)
	const layer = said.pipe(
		// every other service is the app's own, so one the app gains is here too. What they ask of the
		// server fails if asked: there is none here
		Layer.provideMerge(askedOver(client)),
		// a record drawn as a link opens by following it, as in the browser
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
		// beneath all of the above: what a layer beside the host runs, settle does not wait for
		Layer.provideMerge(TestHost.layer()),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)
	const points = (id: string, point: Pointed) => PubSub.publish(pointed, { here: id, ...point })
	const work = (said: BotAtWork) => PubSub.publish(worked, said)
	return { board, sql, layer, pulse, here, points, sent, nudge, work, seated }
}

/**
 * The message of a test's stage. A page test draws its page in a small component of its
 * own, inside what the shell gives every page (the words, the clock, the toasts), written
 * out in the test: a shared helper would hide from the compiler which services the page
 * needs, and the point of a stage is that it knows. See IssuesPage.test.ts.
 */
export const StageMessage = UiSchema.TaggedEnum({ Noop: {} })
