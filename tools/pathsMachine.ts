import { execFileSync, spawn } from "node:child_process"
import {
	appendFileSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { stripVTControlCharacters } from "node:util"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Schema } from "effect"
import { ASK_CHANGES_MOST } from "@kira/board/CodeFeed"
import type { Page } from "playwright-core"
import * as pages from "../apps/app/scenes/pages.ts"
import { browser, isRefused, SIZES } from "./Camera.ts"
import { gone, must, seen } from "./PathWalk.ts"
import { LookFailed, stagedWithDoor } from "./Stage.ts"

// The path of a person's own computer, walked whole: this checkout's connector is paired with a stage
// of its own, a coding agent with no model works in a repository made for it, and the page starts it,
// answers it, opens a terminal beside it and takes its browser over. What a yes or a no did is read from
// the files. Each step goes on from the one before, so the first that fails ends the walk.

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const OUT = join(ROOT, ".look/paths-machine")
const CONNECTOR = join(ROOT, "apps/connector/src/main.ts")
const AGENT = join(ROOT, "tools/scriptedAgent.ts")
const MACHINE = "Walk laptop"
const AGENT_NAME = "Scripted agent"

/** A terminal and an agent's browser run as whoever runs this, so they are on GitHub's runner and nowhere else. */
const ON_RUNNER = process.env["GITHUB_ACTIONS"] === "true"

/** The bun that `bun run` ran this with: what the connector is run by. */
const BUN = process.env["npm_execpath"]

/** Waits until something holds, and says what did not. */
const until = async (
	holds: () => boolean | Promise<boolean>,
	otherwise: () => string,
	within = 15_000,
) => {
	const end = performance.now() + within
	while (!(await holds())) {
		if (performance.now() > end) {
			throw new Error(otherwise())
		}
		await setTimeout(100)
	}
}

const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

/** A program this started, and all it has said. */
interface Program {
	readonly says: (words: RegExp, within?: number) => Promise<string>
	readonly type: (keys: string) => void
	/** waits until it has gone by itself: its exit status */
	readonly ended: () => Promise<number | null>
	readonly stop: () => Promise<void>
}

/** What still runs, to be stopped however the walk ends. */
const running = new Set<Program>()

const started = (
	name: string,
	command: string,
	args: ReadonlyArray<string>,
	{ cwd, env }: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
): Program => {
	const child = spawn(command, args, { cwd, env, stdio: "pipe" })
	const state = { said: "", isOver: false }
	const hears = (bytes: Buffer) => {
		const text = stripVTControlCharacters(bytes.toString("utf8"))
		state.said += text
		appendFileSync(join(OUT, `${name}.log`), text)
	}
	child.stdout.on("data", hears)
	child.stderr.on("data", hears)
	child.on("error", (error) => {
		state.said += `${error.message}\n`
		state.isOver = true
	})
	const tail = () => state.said.slice(-2000)
	const program: Program = {
		says: async (words, within = 30_000) => {
			await until(
				() => words.test(state.said) || state.isOver,
				() => `${name} did not say ${words.source}. It said:\n${tail()}`,
				within,
			)
			const found = words.exec(state.said)
			if (found === null) {
				throw new Error(`${name} ended before it said ${words.source}. It said:\n${tail()}`)
			}
			return found[1] ?? found[0]
		},
		type: (keys) => void child.stdin.write(keys),
		ended: async () => {
			await until(
				() => state.isOver,
				() => `${name} did not end. It said:\n${tail()}`,
			)
			return child.exitCode
		},
		stop: async () => {
			child.kill("SIGTERM")
			try {
				await program.ended()
			} catch (error) {
				child.kill("SIGKILL")
				throw error
			}
		},
	}
	running.add(program)
	// not its exit: what it said last may still be on its way then
	child.on("close", () => {
		state.isOver = true
		running.delete(program)
	})
	return program
}

/** What the agent says of itself, a line each (scriptedAgent.ts). */
const Noted = Schema.fromJsonString(
	Schema.Struct({
		pid: Schema.Int,
		cwd: Schema.String,
		began: Schema.optionalKey(Schema.String),
		answered: Schema.optionalKey(Schema.String),
	}),
)
const readNoted = Schema.decodeUnknownSync(Noted)

/** More places in one file than an ask carries the edits of (ASK_CHANGES_MOST). */
const MANY = Array.from({ length: ASK_CHANGES_MOST + 10 }, (_, at) => `line ${at + 1}.`)

const BEFORE = {
	"note.txt": "red",
	"left.txt": "west",
	"right.txt": "east",
	"list.txt": "bread\ntea\nmilk",
	"many.txt": MANY.join("\n"),
} as const
type File = keyof typeof BEFORE

/** A home, a repository and a sign-in of nobody's, and how the connector is run among them. */
const computer = (bun: string) => {
	const at = realpathSync(mkdtempSync(join(tmpdir(), "kira-walk-")))
	const home = join(at, "home")
	const repository = join(at, "shop")
	const config = join(at, "kira")
	const bin = join(at, "bin")
	for (const folder of [home, repository, bin]) {
		mkdirSync(folder)
	}
	symlinkSync(process.execPath, join(bin, "node"))
	symlinkSync(bun, join(bin, "bun"))
	writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = Bea\n\temail = bea@example.com\n")
	const env = {
		...process.env,
		HOME: home,
		KIRA_CONFIG_DIR: config,
		SCRIPTED_AGENT_LOG: join(OUT, "agent.log"),
		// the tools a session needs and no other. With npx beside node, a real coding agent was offered
		// first, and a session started without a pick would have fetched it
		PATH: [bin, "/usr/bin", "/bin"].join(":"),
	}
	const git = (...args: ReadonlyArray<string>) =>
		execFileSync("git", args, { cwd: repository, env, encoding: "utf8" })
	for (const [file, word] of Object.entries(BEFORE)) {
		writeFileSync(join(repository, file), `${word}\n`)
	}
	git("init", "--quiet", "--initial-branch", "main")
	git("add", ".")
	git("commit", "--quiet", "--message", "Begin")
	return {
		at,
		repository,
		config,
		env,
		connector: (name: string, ...args: ReadonlyArray<string>) =>
			started(name, bun, [CONNECTOR, ...args], { cwd: repository, env }),
	}
}
type Computer = ReturnType<typeof computer>

interface Here {
	readonly page: Page
	readonly app: string
	readonly door: string
	readonly computer: Computer
}

const notedBy = ({ env }: Computer) =>
	readFileSync(env.SCRIPTED_AGENT_LOG, "utf8")
		.trim()
		.split("\n")
		.map((line) => readNoted(line))

/** The agent's last run: who it is, where it works and how it began. */
const lastRun = (computer: Computer) => {
	const run = notedBy(computer).findLast(({ began }) => began !== undefined)
	if (run === undefined) {
		throw new Error("The agent was never started")
	}
	return run
}

const onDisk = ({ computer }: Here, file: File) =>
	readFileSync(join(lastRun(computer).cwd, file), "utf8").trim()

const holds = (here: Here, file: File, words: string, when: string) => {
	const now = onDisk(here, file)
	must(now === words, `${when}, ${file} says "${now}" on disk and not "${words}"`)
}

/** The field of this name: a plain one, or one that offers files as they are named in it. */
const field = (page: Page, label: string) => page.getByLabel(label).and(page.locator("textarea"))

const tell = async (page: Page, words: string) => {
	await field(page, "Message the agent").fill(words)
	await page.getByRole("button", { name: "Send", exact: true }).click()
}

/** The card that asks about this file. */
const card = (page: Page, file: File) =>
	page.getByRole("group", { name: `Approval for Edit ${file}`, exact: true })

const answer = (page: Page, file: File, label: "Allow once" | "Deny") =>
	card(page, file).getByRole("button", { name: label, exact: true })

/**
 * Answers a card, and waits until the agent has done what the answer it was given says: a file is read
 * then, before anything the page says of it, so a wrong answer is caught where the page hides it.
 */
const press = async ({ page, computer }: Here, file: File, label: "Allow once" | "Deny") => {
	const answers = () => notedBy(computer).filter(({ answered }) => answered === file).length
	const before = answers()
	await answer(page, file, label).click()
	await until(
		() => answers() > before,
		() => `The agent heard no answer about ${file} after ${label}`,
	)
}

/** One word for a shell. */
const quoted = (word: string) => `'${word.replaceAll("'", String.raw`'\''`)}'`

/** What `connector setup` asks, answered as a person does at a terminal: a browser and terminals, no more. */
const allowAtTheComputer = async ({ computer: { env, repository } }: Here, bun: string) => {
	const setup = started(
		"setup",
		"script",
		[
			"--quiet",
			"--return",
			"--flush",
			"--command",
			`stty cols 120 rows 40 && exec ${[bun, CONNECTOR, "setup"].map(quoted).join(" ")}`,
			"/dev/null",
		],
		{ cwd: repository, env },
	)
	await setup.says(/Browser that agents here may be given:[^]*Type yes to allow it: /u)
	setup.type("yes\r")
	await setup.says(/Allowed\. A new session on this machine can be given one/u)
	await setup.says(/Terminals from kira: off[^]*?Type on to turn them on[^:]*: /u)
	setup.type("on\r")
	await setup.says(/Turned on\./u)
	await setup.says(/Commands from your bots: off[^]*?Type on to turn them on[^:]*: /u)
	setup.type("\r")
	await setup.says(/Left off\./u)
	const status = await setup.ended()
	must(status === 0, `connector setup ended with ${status}`)
}

/** A page of this computer with one field that fills most of it, and the words its form was sent. */
const formPage = async () => {
	const words: Array<string> = []
	const server = createServer((request, response) => {
		let body = ""
		request.setEncoding("utf8").on("data", (piece: string) => {
			body += piece
		})
		request.on("end", () => {
			const word = /^word=(\w+)$/u.exec(body)?.[1]
			if (word !== undefined) {
				words.push(word)
			}
			response.setHeader("content-type", "text/html; charset=utf-8")
			response.end(
				word === undefined
					? `<!doctype html><title>One word</title><style>html { background: rgb(0, 160, 0) }
input { position: fixed; inset: 20% 10%; width: 80%; height: 60%; font-size: 4rem }</style>
<form method="post"><input name="word" aria-label="Word" autocomplete="off"></form>`
					: `<!doctype html><title>Thanks</title><p>The word was ${word}.</p>`,
			)
		})
	})
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve)
	})
	const address = server.address()
	const port = typeof address === "object" ? address?.port : undefined
	return {
		at: `http://127.0.0.1:${port}/`,
		words,
		close: () => {
			server.closeAllConnections()
			server.close()
		},
	}
}

interface Step {
	readonly name: string
	/** it opens a shell or a browser: only where that is nobody's own computer */
	readonly onRunnerOnly?: true
	readonly walk: (here: Here, bun: string) => Promise<void>
}

const STEPS: ReadonlyArray<Step> = [
	{
		name: "a computer is paired from its own page",
		walk: async ({ page, door, computer }) => {
			const added = computer.connector(
				"agent-add",
				"agent",
				"add",
				AGENT_NAME,
				"--command",
				`node ${quoted(AGENT)}`,
			)
			must((await added.ended()) === 0, "The agent was not added")
			const connector = computer.connector("connector", "connect", door, "--name", MACHINE)
			await page.goto(await connector.says(/(http:\/\/\S+\/authorize\?\S+)/u))
			await seen(page.getByRole("heading", { name: `Connect ${MACHINE} to kira as you?` }))
			await page.getByRole("button", { name: "Connect", exact: true }).click()
			await seen(page.getByText("This machine is connected to kira."))
			await connector.says(/Connected to http/u)
		},
	},
	{
		name: "a session started on the page is answered from the computer",
		walk: async ({ page, app, computer }) => {
			await page.goto(`${app}/code`, { timeout: 120_000 })
			const box = field(page, "Start a session")
			await box.waitFor({ state: "visible", timeout: 60_000 })
			await seen(page.getByText(AGENT_NAME, { exact: true }))
			await box.fill("What does the note say?")
			await page.getByRole("button", { name: "Send", exact: true }).click()
			await page
				.getByText("Hello: note.txt says red.")
				.first()
				.waitFor({ state: "visible", timeout: 60_000 })
			const { cwd } = lastRun(computer)
			must(cwd.startsWith(join(computer.config, "worktrees")), `It works in ${cwd}`)
		},
	},
	{
		name: "a change waits for its person, and Deny leaves the file",
		walk: async (here) => {
			const { page } = here
			await tell(page, "Change note.txt to green.")
			await seen(answer(page, "note.txt", "Deny"))
			await seen(answer(page, "note.txt", "Allow once"))
			holds(here, "note.txt", "red", "Before the answer")
			await press(here, "note.txt", "Deny")
			holds(here, "note.txt", "red", "After Deny")
			await seen(page.getByText("I left note.txt as it was."))
		},
	},
	{
		name: "Allow once changes the file, and only in the session's own copy",
		walk: async (here) => {
			const { page, computer } = here
			const files = page.getByRole("button", { name: "Files", exact: true })
			await files.click()
			await page.getByRole("button", { name: /^note\.txt,/u }).click()
			const text = page.getByLabel("The text of /note.txt")
			await seen(text.filter({ hasText: "red" }))
			await tell(page, "Change note.txt to blue.")
			await press(here, "note.txt", "Allow once")
			holds(here, "note.txt", "blue", "After Allow once")
			await seen(page.getByText("I changed note.txt."))
			await seen(text.filter({ hasText: "blue" }))
			await files.click()
			const own = readFileSync(join(computer.repository, "note.txt"), "utf8").trim()
			must(own === "red", `Its person's own note.txt says "${own}"`)
		},
	},
	{
		name: "two asked at once are answered in the other order, each for its own file",
		walk: async (here) => {
			const { page } = here
			await tell(page, "Change left.txt to north and right.txt to south.")
			await seen(answer(page, "left.txt", "Deny"))
			await press(here, "right.txt", "Allow once")
			holds(here, "right.txt", "south", "After its own yes")
			holds(here, "left.txt", "west", "While it still waits")
			await seen(page.getByText("I changed right.txt."))
			await press(here, "left.txt", "Deny")
			holds(here, "left.txt", "west", "After its own no")
			holds(here, "right.txt", "south", "After the other's no")
			await seen(page.getByText("I left left.txt as it was."))
		},
	},
	{
		name: "one call's two edits are both on the card before the yes, and both on disk after it",
		walk: async (here) => {
			const { page } = here
			await tell(page, "Change list.txt: bread to cake, then tea to coffee.")
			await seen(answer(page, "list.txt", "Allow once"))
			for (const word of ["bread", "cake", "tea", "coffee"]) {
				await seen(card(page, "list.txt").filter({ hasText: word }))
			}
			await seen(card(page, "list.txt").getByRole("button", { name: "Always allow", exact: true }))
			holds(here, "list.txt", "bread\ntea\nmilk", "Before the answer")
			await press(here, "list.txt", "Allow once")
			holds(here, "list.txt", "cake\ncoffee\nmilk", "After Allow once")
			await seen(page.getByText("I changed list.txt."))
		},
	},
	{
		name: "an edit said again otherwise is asked about, and written, as it was last said",
		walk: async (here) => {
			const { page } = here
			await tell(page, "Change list.txt: milk to cream, rather milk to juice.")
			await seen(answer(page, "list.txt", "Allow once"))
			await seen(card(page, "list.txt").filter({ hasText: "juice" }))
			const says = await card(page, "list.txt").innerText()
			must(!says.includes("cream"), `The card still says the edit it gave up:\n${says}`)
			await press(here, "list.txt", "Allow once")
			holds(here, "list.txt", "cake\ncoffee\njuice", "After Allow once")
		},
	},
	{
		name: "a call of more edits than the card holds says how many it leaves out, and takes a yes for once alone",
		walk: async (here) => {
			const { page } = here
			await tell(page, `Change many.txt in ${MANY.length} places.`)
			await seen(answer(page, "many.txt", "Allow once"))
			const asks = card(page, "many.txt")
			await seen(asks.filter({ hasText: "10 more changes are not shown here." }))
			await gone(asks.getByRole("button", { name: "Always allow", exact: true }))
			await press(here, "many.txt", "Allow once")
			holds(here, "many.txt", MANY.map((line) => `new ${line}`).join("\n"), "After Allow once")
		},
	},
	{
		name: "a session at its plan's limit goes on by itself when asked to, once, and not when called off",
		walk: async ({ page }) => {
			const goesOn = page.getByRole("button", { name: /^Continue (?:at|on|now)/u })
			const callsOff = page.getByRole("button", { name: "Don't continue", exact: true })
			const waits = page.getByText(/^Waits until /u).first()
			const carried = page.getByText("Carried on by itself")
			await tell(page, "Use up your plan for 20 seconds")
			await goesOn.click()
			await seen(waits)
			await callsOff.click()
			await seen(goesOn)
			await gone(waits)
			await setTimeout(25_000)
			must((await carried.count()) === 0, "It carried on though it was called off")
			await tell(page, "Use up your plan for 20 seconds")
			// the second stop's own button: one pressed before it is the first's, and the message calls that off
			await seen(page.getByText("You have reached your limit.").nth(1))
			await goesOn.click()
			await carried.waitFor({ state: "visible", timeout: 60_000 })
			await gone(callsOff)
			await setTimeout(5_000)
			must((await carried.count()) === 1, "It carried on more than once")
		},
	},
	{
		name: "a terminal opens once its owner said on at the computer, and closing it ends its shell",
		onRunnerOnly: true,
		walk: async (here, bun) => {
			const { page, computer } = here
			const panels = page.getByRole("group", { name: "Panels" })
			await panels.getByRole("button", { name: "Terminal", exact: true }).click()
			await seen(page.getByText(`Terminals from kira are off on ${MACHINE}.`))
			await allowAtTheComputer(here, bun)
			await seen(page.getByText("No terminal open"))
			await page.getByRole("button", { name: "New terminal", exact: true }).click()
			const screen = page
				.getByRole("group", { name: "Terminal 1", exact: true })
				.locator(".xterm-rows")
			await seen(screen.filter({ hasText: /[$#]/u }))
			// what is typed holds neither number: only a shell that ran it says them
			await page.keyboard.type('echo "kira $((40 + 2)) at [$$]"')
			await page.keyboard.press("Enter")
			const ran = /kira\s42\sat\s\[(\d+)\]/u
			await seen(screen.filter({ hasText: ran }))
			const shell = Number(ran.exec((await screen.textContent()) ?? "")?.[1])
			must(isAlive(shell), `No process ${shell} runs`)
			const at = readlinkSync(`/proc/${shell}/cwd`)
			must(at === lastRun(computer).cwd, `The shell is in ${at}`)
			await page
				.getByRole("group", { name: "Buttons for Terminal 1" })
				.getByRole("button", { name: "Close", exact: true })
				.click()
			await seen(page.getByText("No terminal open"))
			await until(
				() => !isAlive(shell),
				() => `The shell ${shell} still runs after its terminal was closed`,
			)
			await panels.getByRole("button", { name: "Terminal", exact: true }).click()
			await gone(page.getByText("No terminal open"))
		},
	},
	{
		name: "a connector stopped and started again goes on with the session",
		walk: async (here) => {
			const { page, computer } = here
			const before = lastRun(computer)
			const away = page.getByText(`${MACHINE} is offline.`)
			await Promise.all([...running].map((each) => each.stop()))
			await seen(away)
			await until(
				() => !isAlive(before.pid),
				() => "The agent still runs without its connector",
			)
			const connector = computer.connector("connector-again", "run")
			await connector.says(/Connected to http/u)
			await gone(away)
			await tell(page, "And what does it say now?")
			await seen(page.getByText("Here again: note.txt says blue."))
			const after = lastRun(computer)
			must(
				after.began === "session/load" && after.cwd === before.cwd,
				`It began by ${after.began} in ${after.cwd}`,
			)
		},
	},
	{
		name: "an agent's browser is watched, taken over, typed in and given back, and its profile ends with it",
		onRunnerOnly: true,
		walk: async ({ page, app, computer }) => {
			const form = await formPage()
			try {
				const profiles = join(computer.config, "browsers")
				await page.goto(`${app}/code`)
				const box = field(page, "Start a session")
				await seen(box)
				await page.getByRole("button", { name: "Change what it is given" }).click()
				await page
					.getByRole("checkbox", { name: `Give it a browser on ${MACHINE}, with nobody signed in` })
					.check()
				await box.fill(`Open ${form.at} in the browser.`)
				await page.getByRole("button", { name: "Send", exact: true }).click()
				await page
					.getByText(/Opened\..*One word/u)
					.first()
					.waitFor({ state: "visible", timeout: 90_000 })
				must(readdirSync(profiles).length === 1, "It has no profile of its own")

				await page
					.getByRole("group", { name: "Panels" })
					.getByRole("button", { name: "Browser", exact: true })
					.click()
				const watching = page.getByText("Its agent has the browser. You are watching.")
				await seen(watching)
				const shown = page.getByLabel("What the browser shows: One word")
				await seen(shown)
				await until(
					() =>
						shown.evaluate((canvas: HTMLCanvasElement) => {
							const [red = 255, green = 0] =
								canvas.getContext("2d")?.getImageData(20, 20, 1, 1).data ?? []
							return red < 60 && green > 120
						}),
					() => "The page's own colour never came on the picture",
				)

				await page.getByRole("button", { name: "Take over", exact: true }).click()
				await seen(page.getByText("You have the browser."))
				await tell(page, "Read the page in the browser.")
				await seen(page.getByText("Your person has taken this browser over"))
				await shown.click()
				await page.keyboard.type("river")
				await page.keyboard.press("Enter")
				await until(
					() => form.words.length > 0,
					() => "What was typed never reached the page",
				)
				must(form.words.join() === "river", `The page was sent ${form.words.join()}`)

				await page.getByRole("button", { name: "Give back", exact: true }).click()
				await seen(watching)
				await tell(page, "Read the page in the browser again.")
				await seen(page.getByText("The word was river."))

				await page.getByRole("button", { name: "End session", exact: true }).click()
				await page.getByRole("button", { name: "End for good", exact: true }).click()
				await until(
					() => readdirSync(profiles).length === 0,
					() => "Its profile is still on the computer after its session ended",
				)
			} finally {
				form.close()
			}
		},
	},
]

const main = Effect.gen(function* () {
	if (BUN === undefined) {
		return yield* new LookFailed({ message: "Run it as `bun run paths:machine`." })
	}
	rmSync(join(OUT, "agent.log"), { force: true })
	mkdirSync(OUT, { recursive: true })
	const at = yield* stagedWithDoor("paths_machine", [pages.issues])
	const open = yield* browser
	const machine = yield* Effect.acquireRelease(
		Effect.sync(() => computer(BUN)),
		(made) => Effect.sync(() => rmSync(made.at, { recursive: true, force: true, maxRetries: 5 })),
	)
	yield* Effect.addFinalizer(() =>
		Effect.forEach(
			[...running],
			(each) =>
				Effect.ignore(
					Effect.tryPromise({
						try: () => each.stop(),
						catch: (cause) => new LookFailed({ message: String(cause) }),
					}),
				),
			{
				concurrency: 4,
				discard: true,
			},
		),
	)
	const page = yield* Effect.promise(async () => {
		const context = await open.newContext({
			viewport: SIZES.wide,
			reducedMotion: "reduce",
			locale: "en-US",
			timezoneId: "UTC",
		})
		context.setDefaultTimeout(15_000)
		return context.newPage()
	})
	const threw: Array<string> = []
	page.on("pageerror", (error) => threw.push(error.stack ?? error.message))
	page.on("console", (line) => {
		if (isRefused(line.text())) {
			threw.push(line.text())
		}
	})
	const here: Here = { page, ...at, computer: machine }
	for (const { name, onRunnerOnly, walk } of STEPS) {
		if (onRunnerOnly === true && !ON_RUNNER) {
			yield* Console.log(
				` LEFT OUT ${name}\n   It opens a real shell or browser as whoever runs it, so it runs on GitHub's runner only.`,
			)
			continue
		}
		const began = performance.now()
		const why = yield* Effect.promise(() =>
			walk(here, BUN)
				.then(() => must(threw.length === 0, `The page threw:\n${threw.join("\n")}`))
				.then(() => null, String),
		)
		const took = `${((performance.now() - began) / 1000).toFixed(1)} s`
		yield* Console.log(`${why === null ? "  ok  " : " FAIL "} ${name} (${took})`)
		if (why !== null) {
			yield* Console.log(why)
			yield* Effect.promise(async () => {
				await page.screenshot({ path: join(OUT, "failed.png") })
				writeFileSync(join(OUT, "failed.txt"), await page.locator("body").ariaSnapshot())
			})
			return yield* new LookFailed({ message: `It failed at: ${name}` })
		}
	}
}).pipe(Effect.scoped)

NodeRuntime.runMain(
	main.pipe(
		Effect.tapError((error) => Console.log(`failed: ${error.message}`)),
		Effect.provide(NodeServices.layer),
	),
)
