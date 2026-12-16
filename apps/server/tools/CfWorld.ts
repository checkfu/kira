// What the deployer's tools do with the world: leave a file in the deployment's bucket with `cf`, read
// one back, list a prefix, and ask the door. Credentials are the ones `cf` already has; nothing is read
// or printed here.
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import type { RewindWorld } from "./RewindStep.ts"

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
			execFileSync(cf, ["r2", "objects", "put", key, "--bucket-name", bucket, "--file", file], {
				stdio: ["ignore", "ignore", "inherit"],
			})
		} finally {
			rmSync(folder, { recursive: true, force: true })
		}
	},
	read: (key) =>
		Promise.resolve(
			execFileSync(cf, ["r2", "objects", "get", key, "--bucket-name", bucket, "--text"], {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "inherit"],
			}).trim(),
		),
	keys: (prefix) =>
		Promise.resolve(
			keysIn(
				execFileSync(cf, ["r2", "objects", "list", "--bucket-name", bucket, "--prefix", prefix], {
					encoding: "utf8",
					stdio: ["ignore", "pipe", "inherit"],
				}),
				prefix,
			),
		),
})

/** The rewind step's world: the bucket, and the door's `/rewind`, as a terminal has them. */
export const rewindWorld = (bucket: Bucket, door: string): RewindWorld => ({
	put: bucket.put,
	ask: async () => {
		const response = await fetch(`${door}/rewind`, { method: "POST" })
		return { status: response.status, text: await response.text() }
	},
	pause: (ms) =>
		new Promise((resolve) => {
			setTimeout(resolve, ms)
		}),
	say: (line) => void process.stdout.write(`${line}\n`),
})
