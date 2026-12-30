// What the deployer's tools do with the world: leave a file in the deployment's bucket with `cf`, read
// one back, list a prefix, and ask the door. Credentials are the ones `cf` already has; nothing is read
// or printed here.
import { execFileSync } from "node:child_process"
import type { ExecFileSyncOptions } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import { Data, Predicate } from "effect"
import type { RewindWorld } from "./RewindStep.ts"

/** What stopped a tool, in the words its deployer is told. */
class Stopped extends Data.TaggedError("Stopped")<{
	readonly message: string
	readonly cause: unknown
}> {}

/** Runs `cf`, which says for itself why it refused; answers what it printed. */
export const runCf = (
	cf: string,
	args: ReadonlyArray<string>,
	stdio: ExecFileSyncOptions["stdio"],
): string => {
	try {
		return String(execFileSync(cf, [...args], { stdio, maxBuffer: Infinity }) ?? "")
	} catch (error) {
		throw new Stopped({
			message:
				Predicate.hasProperty(error, "code") && error.code === "ENOENT"
					? `There is no cf command at ${cf}. Install it, or say where it is with --cf.`
					: `cf stopped at "${args.slice(0, 3).join(" ")}". Nothing after that was done.`,
			cause: error,
		})
	}
}

/** Asks the door for this: the status of its answer, and what it said. */
export const askDoor = async (door: string, path: string, method: "POST" | "HEAD" = "POST") => {
	const response = await fetch(`${door}${path}`, { method, redirect: "error" }).catch(
		(error: unknown) => {
			throw new Stopped({
				message: `Nothing answered at ${door}. Look at the address, then run this again.`,
				cause: error,
			})
		},
	)
	return { status: response.status, text: await response.text() }
}

const isStopped = (error: unknown): error is Stopped => Predicate.isTagged(error, "Stopped")

/** A tool's work, or false once what stopped it is said. */
export const orStopped = (work: () => Promise<boolean>): Promise<boolean> =>
	work().catch((error: unknown) => {
		if (!isStopped(error)) {
			throw error
		}
		process.stderr.write(`${error.message}\n`)
		return false
	})

/** A bucket's reads and writes, as `cf` does them. */
export interface Bucket {
	readonly put: (key: string, text: string) => Promise<void>
	readonly read: (key: string) => Promise<string>
	/** Every key under the prefix. */
	readonly keys: (prefix: string) => Promise<ReadonlyArray<string>>
}

/** The keys named in `cf r2 objects list`'s answer, whatever shape it prints them in. */
export const keysIn = (output: string, prefix: string): ReadonlyArray<string> => [
	...new Set(
		output.match(new RegExp(`${prefix.replaceAll("/", String.raw`\/`)}[0-9A-Za-z._-]+`, "gu")) ??
			[],
	),
]

export const cfBucket = (cf: string, bucket: string): Bucket => ({
	put: async (key, text) => {
		const folder = mkdtempSync(join(tmpdir(), "rewind-"))
		try {
			const file = join(folder, "ask.json")
			writeFileSync(file, text)
			runCf(
				cf,
				["r2", "objects", "put", key, "--bucket-name", bucket, "--file", file],
				["ignore", "ignore", "inherit"],
			)
		} finally {
			rmSync(folder, { recursive: true, force: true })
		}
	},
	// asked inside the promise, so that a refusal is the promise's own
	read: async (key) =>
		runCf(
			cf,
			["r2", "objects", "get", key, "--bucket-name", bucket, "--text"],
			["ignore", "pipe", "inherit"],
		).trim(),
	keys: async (prefix) =>
		keysIn(
			runCf(
				cf,
				["r2", "objects", "list", "--bucket-name", bucket, "--prefix", prefix],
				["ignore", "pipe", "inherit"],
			),
			prefix,
		),
})

/** The rewind step's world: the bucket, and the door's `/rewind`, as a terminal has them. */
export const rewindWorld = (bucket: Bucket, door: string): RewindWorld => ({
	put: bucket.put,
	ask: () => askDoor(door, "/rewind"),
	pause: (ms) =>
		new Promise((resolve) => {
			setTimeout(resolve, ms)
		}),
	say: (line) => void process.stdout.write(`${line}\n`),
})
