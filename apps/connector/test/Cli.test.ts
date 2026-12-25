import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { tmpdir } from "node:os"
import { runCli } from "../src/Cli.ts"

const DOOR = "https://door.example.com"
const DIR = tmpdir()

/** What these words come to: what was asked for, and whether they were taken. */
const typed = (...words: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const asked: Array<unknown> = []
		const did = (...what: ReadonlyArray<unknown>) => Effect.sync(() => void asked.push(what))
		const exit = yield* Effect.exit(
			runCli({
				connect: (address, name, going) => did("connect", address, name, going),
				run: (going) => did("run", going),
				folder: (project, folder) => did("folder", project, folder),
				setup: did("setup"),
				agents: did("agents"),
				agentAdd: (agent) => did("agent add", agent),
				mcp: (address, name) => did("mcp", address, name),
				browser: did("browser"),
				program: did("program"),
				key: (address) => did("key", address),
				bots: (json) => did("bots", json),
				say: (said) => did("say", said),
				wait: (chat, after, json) => did("wait", chat, after, json),
				sessionStart: (start) => did("start", start),
				sessionSay: (said) => did("tell", said),
				sessionStop: (session, json) => did("stop", session, json),
				sessions: (json) => did("sessions", json),
				sessionShow: (session, follow, json) => did("show", session, follow, json),
			})(words),
		)
		return { asked, taken: Exit.isSuccess(exit) }
	}).pipe(Effect.provide(NodeServices.layer))

describe("what is typed after bun connector", () => {
	it.effect("takes the flags before or after the address", () =>
		Effect.gen(function* () {
			const going = { dir: DIR }
			const flags = ["--dir", DIR, "--name", "Studio"]
			const wanted = { asked: [["connect", DOOR, "Studio", going]], taken: true }
			assert.deepStrictEqual(yield* typed("connect", DOOR, ...flags), wanted)
			assert.deepStrictEqual(yield* typed("connect", ...flags, DOOR), wanted)
			assert.deepStrictEqual(yield* typed("run"), {
				asked: [["run", { dir: null }]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("folder", "Web app", "~/code/web"), {
				asked: [["folder", "Web app", "~/code/web"]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("mcp", DOOR), {
				asked: [["mcp", DOOR, null]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("setup"), { asked: [["setup"]], taken: true })
		}),
	)

	it.effect("takes the bot commands, and never a key among its words", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* typed("key", DOOR), { asked: [["key", DOOR]], taken: true })
			assert.deepStrictEqual(yield* typed("key", DOOR, "ksk_typed"), { asked: [], taken: false })
			assert.deepStrictEqual(yield* typed("bot", "list", "--json"), {
				asked: [["bots", true]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("bot", "say", "Max", "Is main green?"), {
				asked: [["say", { to: "Max", message: "Is main green?", json: false, once: null }]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("bot", "wait", "chat_1", "--after", "4"), {
				asked: [["wait", "chat_1", "4", false]],
				taken: true,
			})
		}),
	)

	it.effect(
		"takes an agent with what is set for it, a value to be asked for by its name alone",
		() =>
			Effect.gen(function* () {
				const set = ["--set", "CLAUDE_CONFIG_DIR=~/.claude-work", "--set", "EXTRA=a=b"]
				assert.deepStrictEqual(
					yield* typed("agent", "add", "Work", "--like", "claude", ...set, "--ask", "MADE_UP_KEY"),
					{
						asked: [
							[
								"agent add",
								{
									name: "Work",
									runs: { _tag: "Like", id: "claude" },
									env: [
										["CLAUDE_CONFIG_DIR", "~/.claude-work"],
										["EXTRA", "a=b"],
									],
									asks: ["MADE_UP_KEY"],
								},
							],
						],
						taken: true,
					},
				)
				assert.deepStrictEqual(yield* typed("agent", "list"), { asked: [["agents"]], taken: true })
				for (const words of [
					[],
					["--like", "claude", "--command", "claude --acp"],
					["--like", "claude", "--set", "NO_VALUE"],
					["--like", "claude", "--set", "A=1", "--ask", "A"],
				]) {
					assert.deepStrictEqual(
						yield* typed("agent", "add", "Work", ...words),
						{ asked: [], taken: false },
						words.join(" "),
					)
				}
			}),
	)

	it.effect("takes the session commands, and refuses places that do not go together", () =>
		Effect.gen(function* () {
			const nothing = { title: null, project: null, dir: null, issue: null, once: null }
			const start = { ...nothing, prompt: "Tidy up", from: null, json: false }
			for (const [words, wanted] of [
				[[], { ...start, place: { _tag: "Unsaid" } }],
				[
					["--tool", "claude"],
					{ ...start, place: { _tag: "Machine", name: null, tool: "claude" } },
				],
				[
					["--host", "--model", "big", "--pull", "7"],
					{ ...start, place: { _tag: "Host", model: "big" }, from: { kind: "pull", number: 7 } },
				],
			] as const) {
				assert.deepStrictEqual(yield* typed("session", "start", "Tidy up", ...words), {
					asked: [["start", wanted]],
					taken: true,
				})
			}
			for (const words of [
				["--host", "--tool", "claude"],
				["--model", "big"],
				["--branch", "next", "--pull", "7"],
			]) {
				assert.deepStrictEqual(
					yield* typed("session", "start", "Tidy up", ...words),
					{ asked: [], taken: false },
					words.join(" "),
				)
			}
			assert.deepStrictEqual(yield* typed("session", "show", "code_1"), {
				asked: [["show", "code_1", false, false]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("session", "show", "code_1", "--follow"), {
				asked: [["show", "code_1", true, false]],
				taken: true,
			})
		}),
	)

	it.effect("does nothing for what is misspelled, missing or not there", () =>
		Effect.gen(function* () {
			for (const words of [
				["run", "--dri", DIR],
				["run", "--dir"],
				["run", "--dir", `${DIR}/not-here-at-all`],
				["connect", "--dir", DIR],
				["connect", DOOR, "--name", "--dir", DIR],
				["folder", "Web app"],
				["conect", DOOR],
			]) {
				const { asked, taken } = yield* typed(...words)
				assert.deepStrictEqual({ asked, taken }, { asked: [], taken: false }, words.join(" "))
			}
		}),
	)

	it.effect("says its help and its version, and does nothing else", () =>
		Effect.gen(function* () {
			for (const words of [["--help"], ["connect", "--help"], ["--version"]]) {
				assert.deepStrictEqual(yield* typed(...words), { asked: [], taken: true })
			}
		}),
	)
})
