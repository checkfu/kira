import type { BotAtWork } from "@kira/board/AtWork"
import { Api } from "@kira/board/Api"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, PubSub, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router, UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { KiraData } from "../src/Kira.ts"
import { PointAt, Presence, Pulses } from "../src/PulseLine.ts"
import { HoldForNewChat } from "../src/bots/Chat.ts"
import { BotLibraryOf } from "../src/bots/Library.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { CodeFilesReads } from "../src/CodeFiles.ts"
import { HoldForNewSession } from "../src/CodeStartFiles.ts"
import { SaveCloud } from "../src/ProjectCloud.ts"
import {
	RemoveRepoAccess,
	RemoveSecret,
	RepoAccessOf,
	SecretsOf,
	SetRepoAccess,
	SetSecret,
} from "../src/ProjectSecrets.ts"
import { CodeAsks, CodeCommands, CodeHostSettings, CodeModels } from "../src/CodeRun.ts"
import {
	ConnectionKeyOf,
	KeepConnectionKey,
	RemoveConnectionKey,
} from "../src/bots/ConnectionKey.ts"
import { BotAsksOf } from "../src/bots/Asks.ts"
import { AnswerSetup, CodeSetupOf } from "../src/SessionSetup.ts"
import { CodeWaitingList, SendWaitingNow, TakeBackWaiting } from "../src/WaitingMessages.ts"
import { GetDoor } from "../src/settings/Door.ts"
import type { HostThing } from "../src/CodeRun.ts"
import type { TraceStep } from "@kira/board/Automations"
import { ranStep } from "@kira/board/AutomationTrace"
import type { Pointed } from "../src/PulseLine.ts"
import { AppRoute } from "../src/routes.ts"

/** The models read of a world whose agents' host is set up and does not answer. */
export const UNREACHED = "unreached"

/** The person every test world starts with: joined, and the one signed in. */
export const BEA = "bea@example.com"

/** The board a test fills before its page opens. */
export type Seeded = Board

/**
 * A whole Kira in memory for a screen under test: a real board on a real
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
 */
export const world = (
	seed: (board: Board) => void = () => {},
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
) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	seed(board)
	const moved = Effect.runSync(PubSub.unbounded<number>())
	const pulses = Layer.succeed(
		Pulses,
		// first where the pulse stands, as a socket says on opening; then each time a test says so
		Stream.concat(
			Stream.sync(() => board.pulse()),
			Stream.fromPubSub(moved),
		),
	)
	const pulse = Effect.suspend(() => PubSub.publish(moved, board.pulse()))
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
					const answers = handlers(
						board,
						PLAIN_HEADERS,
						undefined,
						(machines) => Effect.succeed(new Set(machines.filter((id) => up.includes(id)))),
						// with a host, a session waits for a run that nothing here starts: it stays starting
						models.length > 0,
						steps === null ? undefined : (run) => Effect.sync(() => steps(run).map(ranStep)),
					)
					return {
						...answers,
						...(designEdits !== null && {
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
	// in two parts: a chain's types are followed for twenty steps, and past that every test built on
	// this one loses its own
	const answered = KiraData.pipe(
		Layer.provideMerge(client),
		Layer.provideMerge(pulses),
		Layer.provideMerge(PointAt.layer.pipe(Layer.provide(presence))),
		Layer.provideMerge(presence),
		// where the door is: a deployment's own address, which a test has none of unless it says
		Layer.provideMerge(GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: door })))),
		Layer.provideMerge(
			CodeModels.toLayer(
				Effect.succeed(() =>
					// as the server answers: none where no host is set up, a failure where it did not answer
					models === UNREACHED
						? Effect.fail("The agent service did not answer.")
						: Effect.succeed(models),
				),
			),
		),
		Layer.provideMerge(
			CodeHostSettings.toLayer(
				Effect.succeed(() =>
					models.length === 0
						? Effect.fail("No host is set up.")
						: Effect.succeed({ environments: host.environments, vaults: host.vaults }),
				),
			),
		),
		// what a hosted session's turn waits on a yes for: nothing, unless a test says (it gives
		// its own CodeAsks after this layer, and the later one is the one read)
		Layer.provideMerge(
			CodeAsks.toLayer(
				Effect.succeed(() => Effect.succeed({ asks: [], owner: BEA, answerable: false })),
			),
		),
		// what waits for a session's agent: nothing, unless a test says
		Layer.provideMerge(CodeWaitingList.toLayer(Effect.succeed(() => Effect.succeed([])))),
		Layer.provideMerge(TakeBackWaiting.toLayer(Effect.succeed(() => Effect.void))),
		Layer.provideMerge(SendWaitingNow.toLayer(Effect.succeed(() => Effect.void))),
		// what makes a session's worktree ready: nothing said, unless a test says
		Layer.provideMerge(
			CodeSetupOf.toLayer(
				Effect.succeed(() => Effect.succeed({ state: null, asked: null, yours: false })),
			),
		),
		Layer.provideMerge(AnswerSetup.toLayer(Effect.succeed(() => Effect.void))),
	)
	const layer = answered.pipe(
		// sending to a session, ending it, starting it again, as the app wires them
		Layer.provideMerge(CodeCommands.pipe(Layer.provide(client))),
		// what a bot's run waits on a yes for: nothing, unless a test says
		Layer.provideMerge(BotAsksOf.toLayer(Effect.succeed(() => Effect.succeed({ asks: [] })))),
		// a connection's key is read of the server, which a test has none of: as where no host is set up
		Layer.provideMerge(
			ConnectionKeyOf.toLayer(Effect.succeed(() => Effect.fail("No host is set up."))),
		),
		Layer.provideMerge(KeepConnectionKey.layer),
		Layer.provideMerge(RemoveConnectionKey.layer),
		// files sent ahead of a new chat: there is no server here, so it fails if asked
		Layer.provideMerge(HoldForNewChat.layer),
		// as the app's own services.ts gives them, asked of a server there is none of here: files sent
		// ahead of a new session, a project's cloud environment and its secrets, a session's files and its browser
		Layer.provideMerge(
			Layer.mergeAll(
				HoldForNewSession.layer,
				SaveCloud.layer,
				RepoAccessOf.layer,
				SecretsOf.layer,
				SetRepoAccess.layer,
				RemoveRepoAccess.layer,
				SetSecret.layer,
				RemoveSecret.layer,
				AnswerBotAsk.layer,
				BrowserLink.layer,
				CodeFilesReads,
				BotLibraryOf.layer,
			),
		),
		Layer.provide(SecureRandom.layerWebCrypto),
		// what goes round the board (uploads, a terminal's line, telling a session) has no server
		// here: it fails if asked
		Layer.provideMerge(FetchHttpClient.layer),
		Layer.provideMerge(TestHost.layer()),
		// a record drawn as a link opens by following it, as in the browser
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)
	const points = (id: string, point: Pointed) => PubSub.publish(pointed, { here: id, ...point })
	const work = (said: BotAtWork) => PubSub.publish(worked, said)
	return { board, layer, pulse, here, points, sent, nudge, work, seated }
}

/**
 * The message of a test's stage. A page test draws its page in a small component of its
 * own, inside what the shell gives every page (the words, the clock, the toasts), written
 * out in the test: a shared helper would hide from the compiler which services the page
 * needs, and the point of a stage is that it knows. See IssuesPage.test.ts.
 */
export const StageMessage = UiSchema.TaggedEnum({ Noop: {} })
