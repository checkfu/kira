// Does a prose rule change what an agent produces? Each task is a merged pull request: its parent
// commit, the issue as it was written, and the pull request's own tests. A task is run twice, with
// the rule in the agent's prompt and without it, and each result is scored the same way:
//
//   bun tools/ablate/ablate.ts prepare <task> <rule> with|without   a checkout at the task's parent,
//                                                                   and PROMPT.md for the agent
//   bun tools/ablate/ablate.ts score <task> <rule> with|without     what the agent left, measured
//                                                                   (--checks runs the lint and types here)
//   bun tools/ablate/ablate.ts set <task> <rule> with|without lint=pass types=fail   what CI said
//   bun tools/ablate/ablate.ts table                                 every result, and a call on each rule
//
// A rule is a file in tools/ablate/rules. What is measured: whether the files the agent changed pass
// the format check, the lint and the type check on the first try (the errors the parent already had
// are not the agent's); how large the change is, apart from tests; and whether the pull request's own
// tests pass over the agent's work.

import * as Schema from "effect/Schema"
import { execFileSync, spawnSync } from "node:child_process"
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"
import { dirname, join, resolve } from "node:path"

export interface Task {
	readonly id: string
	readonly parent: string
	readonly merged: string
	readonly pullRequest: number
	/** the issue as it was written: what the agent is asked to do */
	readonly issue: string
	/** the pull request's own tests, as paths from the root */
	readonly tests: ReadonlyArray<string>
}

export type Arm = "with" | "without"

/** What is kept of one run. */
export interface Result {
	readonly task: string
	readonly rule: string
	readonly arm: Arm
	/** the files the agent changed or added */
	readonly files: ReadonlyArray<string>
	readonly format: boolean
	/** null where it was not run here: the app's type check does not fit on a working machine, CI reads it */
	readonly lint: boolean | null
	readonly types: boolean | null
	/** whether the three above all passed on the first try; null while one is not known */
	readonly checks: boolean | null
	/** lines added and removed in what is not a test */
	readonly diff: number
	/** lines added and removed in tests */
	readonly testLines: number
	/** the pull request's tests, run over the agent's work */
	readonly testsPassed: boolean
	readonly testsRun: number
	readonly testsFailed: number
}

const HERE = dirname(new URL(import.meta.url).pathname)
export const ROOT = resolve(HERE, "../..")
export const RULES = join(HERE, "rules")

const TaskSchema = Schema.Struct({
	id: Schema.String,
	parent: Schema.String,
	merged: Schema.String,
	pullRequest: Schema.Finite,
	issue: Schema.String,
	tests: Schema.Array(Schema.String),
})

const readTaskList = Schema.decodeSync(Schema.fromJsonString(Schema.Array(TaskSchema)))

export const readTasks = (text: string): ReadonlyArray<Task> => readTaskList(text)

/** What the agent is told: the issue, how to work, and the rule where the run has one. */
export const promptOf = (task: Task, rule: string | null): string =>
	[
		`You are working in a checkout of the kira repository (Bun, Node 24, Effect, Cloudflare Workers), at the commit before a change was made. Do this issue.`,
		"",
		"## Issue",
		"",
		task.issue,
		"",
		"## How to work",
		"",
		"- Work only in this directory. Leave your change in the working tree: do not commit, do not push, do not change history.",
		"- Run the nearest test files while you work (`bun x vitest run <file>` from the package's folder), not the whole suite.",
		"- When you are done, reply with a short summary of what you changed.",
		...(rule === null ? [] : ["", rule.trim()]),
		"",
	].join("\n")

/** Lines added and removed, from `git diff --numstat`, apart from tests and for tests alone. */
export const sizeOf = (numstat: string) => {
	let diff = 0
	let testLines = 0
	for (const line of numstat.split("\n")) {
		const [added, removed, path] = line.split("\t")
		if (path === undefined || added === "-" || removed === "-") {
			continue
		}
		const lines = Number(added) + Number(removed)
		if (/(^|\/)test\//u.test(path) || /\.test\.ts$/u.test(path)) {
			testLines += lines
		} else {
			diff += lines
		}
	}
	return { diff, testLines }
}

/** The error lines of a tool's output that name one of these files. */
export const errorsIn = (output: string, files: ReadonlyArray<string>): ReadonlyArray<string> =>
	output
		.split("\n")
		.filter((line) => files.some((file) => line.includes(file)) && /error|warning/iu.test(line))

/** Which project a file is checked with: its package or app folder, or the root. */
export const projectOf = (file: string): string => {
	const [top, name] = file.split("/")
	return (top === "apps" || top === "packages") && name !== undefined ? `${top}/${name}` : "."
}

const mean = (values: ReadonlyArray<number>) =>
	values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length

export interface Verdict {
	readonly call: "keep" | "delete" | "undecided"
	readonly why: string
}

/**
 * A call on a rule from what was measured: kept when runs with it did better on a check or the tests
 * than runs without it and were no larger than a third more; deleted when they did no better; and
 * undecided below two tasks, because one task shows nothing.
 */
export const verdict = (results: ReadonlyArray<Result>, rule: string): Verdict => {
	const of = (arm: Arm) => results.filter((result) => result.rule === rule && result.arm === arm)
	const withRule = of("with")
	const without = of("without")
	const tasks = new Set(withRule.map((result) => result.task))
	if (tasks.size < 2 || without.length < tasks.size) {
		return {
			call: "undecided",
			why: `${tasks.size} task(s) with a pair of runs: two are the least`,
		}
	}
	const rate = (list: ReadonlyArray<Result>, pick: (result: Result) => boolean | null) =>
		mean(list.flatMap((result) => (pick(result) === null ? [] : [pick(result) ? 1 : 0])))
	const better =
		rate(withRule, (result) => result.checks) > rate(without, (result) => result.checks) ||
		rate(withRule, (result) => result.testsPassed) > rate(without, (result) => result.testsPassed)
	const larger =
		mean(withRule.map((result) => result.diff)) > mean(without.map((result) => result.diff)) * 1.33
	return better && !larger
		? { call: "keep", why: "runs with it passed more checks or tests, and were not much larger" }
		: better
			? { call: "delete", why: "runs with it did better but were over a third larger" }
			: { call: "delete", why: "runs with it did no better on the checks or the tests" }
}

const yes = (value: boolean | null) => (value === null ? "?" : value ? "yes" : "no")

export const table = (results: ReadonlyArray<Result>): string => {
	const rules = [...new Set(results.map((result) => result.rule))]
	return [
		"| Task | Rule | Run | Checks first try | Format | Lint | Types | Diff (lines) | Test lines | Own tests |",
		"| --- | --- | --- | --- | --- | --- | --- | ---: | ---: | --- |",
		...results.map(
			(result) =>
				`| ${result.task} | ${result.rule} | ${result.arm} | ${yes(result.checks)} | ${yes(result.format)} | ${yes(result.lint)} | ${yes(result.types)} | ${result.diff} | ${result.testLines} | ${result.testsPassed ? "pass" : `fail (${result.testsFailed}/${result.testsRun})`} |`,
		),
		"",
		...rules.map((rule) => {
			const call = verdict(results, rule)
			return `Rule \`${rule}\`: **${call.call}**: ${call.why}.`
		}),
		"",
	].join("\n")
}

const sh = (
	command: string,
	args: ReadonlyArray<string>,
	cwd: string,
	env: NodeJS.ProcessEnv = process.env,
) => spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env })

const WORK = join(ROOT, "..", "kira-ablate")
const where = (task: string, rule: string, arm: Arm) => join(WORK, `${task}--${rule}--${arm}`)
const RESULTS = join(HERE, "results")

const tasksFile = () => readTasks(readFileSync(join(HERE, "tasks.json"), "utf8"))
const taskNamed = (id: string) => {
	const found = tasksFile().find((task) => task.id === id)
	if (found === undefined) {
		throw new Error(
			`no task ${id}: ${tasksFile()
				.map((task) => task.id)
				.join(", ")}`,
		)
	}
	return found
}

/** A checkout of the task's parent, with this checkout's installed packages beside it, and the agent's prompt. */
const prepare = (id: string, rule: string, arm: Arm) => {
	const task = taskNamed(id)
	const dir = where(id, rule, arm)
	mkdirSync(WORK, { recursive: true })
	execFileSync("git", ["worktree", "add", "--detach", dir, task.parent], {
		cwd: ROOT,
		stdio: "inherit",
	})
	// installed once, shared by every checkout
	for (const base of [
		".",
		...["apps", "packages"].flatMap((top) =>
			readdirSync(join(ROOT, top)).map((name) => `${top}/${name}`),
		),
	]) {
		const modules = join(ROOT, base, "node_modules")
		if (existsSync(modules) && !existsSync(join(dir, base, "node_modules"))) {
			symlinkSync(modules, join(dir, base, "node_modules"))
			// a link is not matched by the ignore of a folder: keep it out of what is pushed
			appendFileSync(
				resolve(
					execFileSync("git", ["rev-parse", "--git-path", "info/exclude"], {
						cwd: dir,
						encoding: "utf8",
					}).trim(),
				),
				`${base === "." ? "" : `${base}/`}node_modules\n`,
			)
		}
	}
	// the rules a checkout carries of its own are not in either run: the rule is the one thing that differs
	const own = ["AGENTS.md", "CLAUDE.md"].filter((name) => existsSync(join(dir, name)))
	if (own.length > 0) {
		execFileSync("git", ["rm", "-q", ...own], { cwd: dir })
		execFileSync(
			"git",
			[
				"-c",
				"user.name=ablate",
				"-c",
				"user.email=ablate@example.invalid",
				"commit",
				"-q",
				"--no-verify",
				"-m",
				"the checkout without its own rules",
			],
			{ cwd: dir },
		)
	}
	const text = arm === "with" ? readFileSync(join(RULES, `${rule}.md`), "utf8") : null
	writeFileSync(join(dir, "PROMPT.md"), promptOf(task, text))
	say(dir)
}

const changedFiles = (dir: string): ReadonlyArray<string> =>
	[
		...sh("git", ["diff", "--name-only"], dir).stdout.split("\n"),
		...sh("git", ["ls-files", "--others", "--exclude-standard"], dir).stdout.split("\n"),
	].filter((file) => file !== "" && file !== "PROMPT.md" && !file.endsWith("node_modules"))

const ResultSchema = Schema.Struct({
	task: Schema.String,
	rule: Schema.String,
	arm: Schema.Literals(["with", "without"]),
	files: Schema.Array(Schema.String),
	format: Schema.Boolean,
	lint: Schema.NullOr(Schema.Boolean),
	types: Schema.NullOr(Schema.Boolean),
	checks: Schema.NullOr(Schema.Boolean),
	diff: Schema.Finite,
	testLines: Schema.Finite,
	testsPassed: Schema.Boolean,
	testsRun: Schema.Finite,
	testsFailed: Schema.Finite,
})

const readResult = Schema.decodeSync(Schema.fromJsonString(ResultSchema))

const say = (text: string) => process.stdout.write(`${text}\n`)

const results = (): ReadonlyArray<Result> =>
	existsSync(RESULTS)
		? readdirSync(RESULTS)
				.filter((name) => name.endsWith(".json"))
				.toSorted()
				.map((name) => readResult(readFileSync(join(RESULTS, name), "utf8")))
		: []

const score = (id: string, rule: string, arm: Arm, local: boolean): Result => {
	const task = taskNamed(id)
	const dir = where(id, rule, arm)
	const files = changedFiles(dir)
	const code = files.filter((file) => /\.(ts|json)$/u.test(file))
	const size = sizeOf(sh("git", ["diff", "--numstat"], dir).stdout)
	const format = sh("bunx", ["oxfmt", "--check", ...code], dir)
	// the lint and the type check only where asked: the app's type check does not fit on a working
	// machine, so for it they are read from CI and written with `set`
	const lint = local
		? sh("bunx", ["effect-tsgo", "oxlint", "--type-aware", "--deny-warnings", ...code], dir)
		: undefined
	const typeErrors = local
		? [...new Set(code.map(projectOf))].flatMap((project) =>
				errorsIn(sh("bunx", ["effect-tsgo", "tsc", "--noEmit", "-p", project], dir).stdout, code),
			)
		: undefined
	// the pull request's own tests, over what the agent left
	for (const test of task.tests) {
		mkdirSync(dirname(join(dir, test)), { recursive: true })
		writeFileSync(
			join(dir, test),
			execFileSync("git", ["show", `${task.merged}:${test}`], { cwd: ROOT, encoding: "utf8" }),
		)
	}
	const packageDir = join(dir, ...new Set(task.tests.map((test) => projectOf(test))).values())
	const tests = sh(
		"bunx",
		[
			"vitest",
			"run",
			"--maxWorkers=2",
			...task.tests.map((test) => test.split("/").slice(2).join("/")),
		],
		packageDir,
	)
	const out = `${tests.stdout}\n${tests.stderr}`
	const run = Number(/Tests\s+(?:\d+ failed \| )?(\d+) passed/u.exec(out)?.[1] ?? 0)
	const failed = Number(/Tests\s+(\d+) failed/u.exec(out)?.[1] ?? 0)
	const result: Result = {
		task: id,
		rule,
		arm,
		files,
		format: format.status === 0,
		lint:
			lint === undefined
				? null
				: errorsIn(`${lint.stdout}\n${lint.stderr}`, code).length === 0 && lint.status !== null,
		types: typeErrors === undefined ? null : typeErrors.length === 0,
		checks: null,
		...size,
		testsPassed: tests.status === 0 && failed === 0,
		testsRun: run + failed,
		testsFailed: failed,
	}
	return keep(withChecks(result))
}

/** Whether the three checks all passed: known once each is, and no when any failed. */
export const withChecks = (result: Result): Result => {
	const { format, lint, types } = result
	const checks =
		format === false || lint === false || types === false
			? false
			: lint === null || types === null
				? null
				: true
	return { ...result, checks }
}

const keep = (result: Result): Result => {
	mkdirSync(RESULTS, { recursive: true })
	writeFileSync(
		join(RESULTS, `${result.task}--${result.rule}--${result.arm}.json`),
		`${JSON.stringify(result, null, "\t")}\n`,
	)
	return result
}

/** What CI said of a run's files, written onto its result. */
const set = (id: string, rule: string, arm: Arm, said: ReadonlyArray<string>): Result => {
	const old = results().find((one) => one.task === id && one.rule === rule && one.arm === arm)
	if (old === undefined) {
		throw new Error(`no result for ${id} ${rule} ${arm}: score it first`)
	}
	const value = (name: string) => {
		const found = said.find((each) => each.startsWith(`${name}=`))
		return found === undefined ? undefined : found === `${name}=pass`
	}
	return keep(
		withChecks({ ...old, lint: value("lint") ?? old.lint, types: value("types") ?? old.types }),
	)
}

if (import.meta.main) {
	const [command, id, rule, arm, ...rest] = process.argv.slice(2)
	const armed = arm === "with" || arm === "without" ? arm : undefined
	if (command === "prepare" && id !== undefined && rule !== undefined && armed !== undefined) {
		prepare(id, rule, armed)
	} else if (command === "score" && id !== undefined && rule !== undefined && armed !== undefined) {
		say(JSON.stringify(score(id, rule, armed, rest.includes("--checks")), null, 2))
	} else if (command === "set" && id !== undefined && rule !== undefined && armed !== undefined) {
		say(JSON.stringify(set(id, rule, armed, rest), null, 2))
	} else if (command === "table") {
		process.stdout.write(table(results()))
	} else {
		say(
			[
				"bun tools/ablate/ablate.ts prepare <task> <rule> with|without",
				"bun tools/ablate/ablate.ts score <task> <rule> with|without [--checks]",
				"bun tools/ablate/ablate.ts set <task> <rule> with|without lint=pass|fail types=pass|fail",
				"bun tools/ablate/ablate.ts table",
			].join("\n"),
		)
		process.exitCode = 1
	}
}
