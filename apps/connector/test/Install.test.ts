import { assert, describe, it } from "@effect/vitest"
import { CONNECTOR, INSTALL_CONNECTOR, UPDATE_CONNECTOR } from "@kira/wire/ConnectorInstall"
import * as Effect from "effect/Effect"
import { execFile, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

// What the one line on the Machines page does to a computer: install.sh itself, in a home folder of
// the test's own, with a release served here. No real release, repository or herdr-core is fetched.

const SCRIPT = join(import.meta.dirname, "..", "install.sh")
const NAMES = ["macos-arm64", "macos-x64", "linux-arm64", "linux-x64"].map(
	(each) => `kira-connector-${each}.gz`,
)

/** A program in a folder the script looks in, which writes down how it was called. */
const program = (folder: string, name: string, does = "") => {
	writeFileSync(join(folder, name), `#!/bin/sh\necho "${name} $*" >> "$HOME/called"\n${does}\n`)
	chmodSync(join(folder, name), 0o755)
}

const computer = () => {
	const home = mkdtempSync(join(tmpdir(), "kira-install-"))
	const folder = join(home, "programs")
	mkdirSync(folder)
	program(folder, "herdr-core")
	const at = join(home, ".kira", "bin", "kira-connector")
	return {
		home,
		folder,
		installed: () => (existsSync(at) ? readFileSync(at, "utf8") : null),
		called: () =>
			existsSync(join(home, "called")) ? readFileSync(join(home, "called"), "utf8") : "",
	}
}

/** A release of this version: each kind of computer's file, and their checksums. */
const release = (version: string, damaged = false) => {
	const file = gzipSync(`#!/bin/sh\necho "kira-connector v${version}"\n`)
	const sum = createHash("sha256").update(file).digest("hex")
	const sums = NAMES.map((name) => `${sum}  ${name}\n`).join("")
	return (name: string) =>
		name === "kira-connector.sha256"
			? sums
			: NAMES.includes(name)
				? damaged
					? file.subarray(0, 20)
					: file
				: null
}

/** Runs the script as `curl … | sh` does, against what `serves` answers by a file's name. */
const install = (
	{ home, folder }: ReturnType<typeof computer>,
	serves: (name: string) => string | Uint8Array | null,
) =>
	Effect.acquireUseRelease(
		Effect.callback<ReturnType<typeof createServer>>((resume) => {
			const server = createServer((request, response) => {
				const body = serves((request.url ?? "").slice(1))
				response.writeHead(body === null ? 404 : 200)
				response.end(body ?? "Not found")
			})
			server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)))
		}),
		(server) =>
			Effect.callback<{ readonly done: boolean; readonly said: string }>((resume) => {
				const address = server.address()
				const port = typeof address === "object" ? address?.port : undefined
				const shell = execFile(
					"sh",
					[],
					{
						env: {
							HOME: home,
							PATH: `${folder}:/usr/bin:/bin:/usr/sbin:/sbin`,
							KIRA_RELEASE_URL: `http://127.0.0.1:${port}`,
						},
					},
					(error, out, err) => resume(Effect.succeed({ done: error === null, said: out + err })),
				)
				shell.stdin?.end(readFileSync(SCRIPT))
			}),
		(server) => Effect.sync(() => server.close()),
	)

describe("installing the connector", () => {
	it("is the script and the place the pages show", () => {
		assert.isTrue(INSTALL_CONNECTOR.includes("/main/apps/connector/install.sh"))
		assert.strictEqual(CONNECTOR, "~/.kira/bin/kira-connector")
	})

	it("runs the whole script to update, and fails when it can't be fetched", () => {
		const mine = computer()
		const update = () =>
			spawnSync("sh", ["-c", UPDATE_CONNECTOR], {
				encoding: "utf8",
				env: { HOME: mine.home, PATH: `${mine.folder}:/usr/bin:/bin` },
			})
		program(mine.folder, "curl", "exit 22")
		assert.notStrictEqual(update().status, 0)
		program(mine.folder, "curl", "echo 'exit 3'")
		assert.strictEqual(update().status, 3)
	})

	it.live("fetches the newest release, and the next one in its place", () =>
		Effect.gen(function* () {
			const mine = computer()
			const first = yield* install(mine, release("1.0.0"))
			assert.deepStrictEqual(first, {
				done: true,
				said: `Installed kira-connector v1.0.0 in ${mine.home}/.kira/bin.\n`,
			})
			const second = yield* install(mine, release("1.1.0"))
			assert.include(second.said, "v1.1.0")
			assert.deepStrictEqual(readdirSync(join(mine.home, ".kira", "bin")), ["kira-connector"])
		}),
	)

	it.live("keeps the one that is there when the next is damaged", () =>
		Effect.gen(function* () {
			const mine = computer()
			yield* install(mine, release("1.0.0"))
			const before = mine.installed()
			const { done, said } = yield* install(mine, release("1.1.0", true))
			assert.isFalse(done)
			assert.include(said, "the download is damaged")
			assert.strictEqual(mine.installed(), before)
		}),
	)

	it.live("runs it from a copy of the repository while there is no release", () =>
		Effect.gen(function* () {
			const mine = computer()
			const without = yield* install(mine, () => null)
			assert.isFalse(without.done)
			assert.include(without.said, "Bun")
			assert.isNull(mine.installed())

			program(
				mine.folder,
				"git",
				'[ "$1" != clone ] || { for last; do :; done; mkdir -p "$last/.git"; }',
			)
			program(mine.folder, "bun")
			const { done, said } = yield* install(mine, () => null)
			assert.isTrue(done, said)
			assert.include(
				mine.called(),
				`git clone -q --depth 1 https://github.com/checkfu/kira ${mine.home}/.kira/connector\nbun install --frozen-lockfile --ignore-scripts --filter @kira/connector --omit dev\n`,
			)
			// and what is typed after it reaches the connector as it was typed
			assert.include(
				mine.installed(),
				`exec bun "${mine.home}/.kira/connector/apps/connector/src/main.ts" "$@"`,
			)
			const again = yield* install(mine, () => null)
			assert.isTrue(again.done, again.said)
			assert.include(mine.called(), `git -C ${mine.home}/.kira/connector pull -q --ff-only`)
		}),
	)
})
