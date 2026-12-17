// The week's escaped failures: what got past the checks and had to be put right, or was merged
// without being seen. Run from the repository's root:
//
//   bun run escaped                      the last four weeks of main
//   bun run escaped --weeks 8            as many weeks as asked
//   bun run escaped --errors groups.json counts the error groups that opened again too
//
// `groups.json` is a list of error groups as kira lists them (each with `opened`: how many times it
// opened). The report ends with the title of the issue to file for the class that escaped most,
// named by the layer that should catch it: a type, a lint rule, a test, or a look in a browser.

import * as Schema from "effect/Schema"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"

/** A commit on main, as the log says it. */
export interface Commit {
	readonly sha: string
	/** when it was committed, in seconds */
	readonly at: number
	readonly subject: string
	readonly body: string
}

/** The layer that should have caught a failure. */
export type Layer = "type" | "lint" | "format" | "test" | "look"

/** One way a failure escaped, and what would have caught it. */
export interface Escape {
	readonly layer: Layer
	readonly what: string
}

const REPAIR_SUBJECT =
	/^(?:revert\b|fix main\b|fix(?:es)? (?:the )?(?:types?|lint|format|build|check)\b)/iu
const REPAIR_WORDS = /(?:turned main red|main (?:was|is|went) red|fix(?:ing)? forward)/iu
const NOT_SEEN = /not (?:been )?seen in a browser/iu

/** Whether a commit puts right what an earlier one broke on main, by its words. */
export const isRepair = (commit: Commit): boolean =>
	REPAIR_SUBJECT.test(commit.subject) || REPAIR_WORDS.test(`${commit.subject}\n${commit.body}`)

/** Whether a commit says it was merged without a look in a browser. */
export const isUnseen = (commit: Commit): boolean =>
	NOT_SEEN.test(`${commit.subject}\n${commit.body}`)

/** The layer that should have caught what a repair put right: the first that its words name. */
export const layerOf = (commit: Commit): Layer => {
	const words = `${commit.subject}\n${commit.body}`
	if (/\b(?:types?|typecheck|type check|TS\d{4})\b/iu.test(words)) {
		return "type"
	}
	if (/\b(?:lint|oxlint)\b/iu.test(words)) {
		return "lint"
	}
	if (/\b(?:format|oxfmt)\b/iu.test(words)) {
		return "format"
	}
	return "test"
}

/** An ISO week as "2026-W51", by the commit's UTC day. */
export const weekOf = (seconds: number): string => {
	const day = new Date(seconds * 1000)
	const thursday = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()))
	// the week belongs to the year of its Thursday
	thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7))
	const first = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1))
	const number = Math.ceil(((thursday.getTime() - first.getTime()) / 86_400_000 + 1) / 7)
	return `${thursday.getUTCFullYear()}-W${String(number).padStart(2, "0")}`
}

/** What the log holds: `git log --format=%H%x1f%ct%x1f%s%x1f%b%x1e`. */
export const LOG_FORMAT = "%H%x1f%ct%x1f%s%x1f%b%x1e"

export const parseLog = (text: string): ReadonlyArray<Commit> =>
	text.split("\u001E").flatMap((record) => {
		const [sha, at, subject, body] = record.replace(/^\n/u, "").split("\u001F")
		return sha === undefined || sha === "" || at === undefined || Number.isNaN(Number(at))
			? []
			: [{ sha, at: Number(at), subject: subject ?? "", body: body ?? "" }]
	})

/** How many of each kind escaped in a week. */
export interface Week {
	readonly week: string
	readonly commits: number
	readonly repairs: ReadonlyArray<Commit & { readonly layer: Layer }>
	readonly unseen: ReadonlyArray<Commit>
}

/** Commits by week, the latest first. */
export const weeksOf = (commits: ReadonlyArray<Commit>): ReadonlyArray<Week> => {
	const named = new Map<string, Array<Commit>>()
	for (const commit of commits) {
		const week = weekOf(commit.at)
		named.set(week, [...(named.get(week) ?? []), commit])
	}
	return [...named.entries()]
		.toSorted(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
		.map(([week, these]) => ({
			week,
			commits: these.length,
			repairs: these.filter(isRepair).map((commit) => ({ ...commit, layer: layerOf(commit) })),
			unseen: these.filter(isUnseen),
		}))
}

/** How many error groups opened again, from a list of groups. */
export const reopenedOf = (groups: ReadonlyArray<{ readonly opened: number }>): number =>
	groups.filter((group) => group.opened > 1).length

/** The class that escaped most over these weeks, and the issue to file for it. */
export const topClass = (
	weeks: ReadonlyArray<Week>,
	reopened: number | null,
): { readonly layer: Layer; readonly count: number; readonly title: string } | undefined => {
	const counts = new Map<Layer, number>()
	const add = (layer: Layer, by: number) => counts.set(layer, (counts.get(layer) ?? 0) + by)
	for (const week of weeks) {
		for (const repair of week.repairs) {
			add(repair.layer, 1)
		}
		add("look", week.unseen.length)
	}
	// a group that opened again is a failure a test would have held
	add("test", reopened ?? 0)
	const [top] = [...counts.entries()]
		.filter(([, count]) => count > 0)
		.toSorted(([, a], [, b]) => b - a)
	if (top === undefined) {
		return undefined
	}
	const [layer, count] = top
	const WHAT: Readonly<Record<Layer, string>> = {
		type: "failures put right on main were of a kind a type should catch",
		lint: "failures put right on main were of a kind a lint rule should catch",
		format: "failures put right on main were of a kind the format check should catch",
		test: "failures escaped that a test should have caught",
		look: "changes were merged without being seen in a browser: a look should catch them",
	}
	return { layer, count, title: `${layer}: ${count} ${WHAT[layer]}` }
}

export const report = (
	weeks: ReadonlyArray<Week>,
	reopened: number | null,
	repository = "main",
): string => {
	const top = topClass(weeks, reopened)
	return [
		`# Escaped failures on ${repository}`,
		"",
		"| Week | Commits | Repairs | Not seen in a browser |",
		"| --- | ---: | ---: | ---: |",
		...weeks.map(
			(week) =>
				`| ${week.week} | ${week.commits} | ${week.repairs.length} | ${week.unseen.length} |`,
		),
		"",
		reopened === null
			? "Error groups that opened again: not counted (give `--errors groups.json`)."
			: `Error groups that opened again: ${reopened}.`,
		"",
		top === undefined
			? "Nothing escaped in these weeks."
			: `The class that escaped most is caught by a ${top.layer}. Issue to file: ${top.title}`,
		"",
	].join("\n")
}

/** A list of error groups, as kira's answer holds them. */
const readGroups = Schema.decodeSync(
	Schema.fromJsonString(Schema.Array(Schema.Struct({ opened: Schema.Finite }))),
)

const main = () => {
	const args = process.argv.slice(2)
	const at = (flag: string) => args.indexOf(flag)
	const weeksAsked = at("--weeks") === -1 ? 4 : Number(args[at("--weeks") + 1])
	const errorsFile = at("--errors") === -1 ? undefined : args[at("--errors") + 1]
	if (!Number.isInteger(weeksAsked) || weeksAsked < 1) {
		throw new Error("--weeks takes a whole number of weeks, 1 or more")
	}
	const since = `${weeksAsked * 7} days ago`
	const log = execFileSync(
		"git",
		["log", "origin/main", `--since=${since}`, `--format=${LOG_FORMAT}`],
		{ encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
	)
	const weeks = weeksOf(parseLog(log)).slice(0, weeksAsked)
	const reopened =
		errorsFile === undefined ? null : reopenedOf(readGroups(readFileSync(errorsFile, "utf8")))
	process.stdout.write(report(weeks, reopened))
}

if (import.meta.main) {
	main()
}
