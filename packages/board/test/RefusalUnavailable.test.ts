import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { assert, describe, it } from "vitest"

// The door tells an agent that Unavailable means "try the same call again", and a page retries it.
// So only a condition that passes may be refused with it. Each file below holds the sites that are
// such conditions: a thing still starting, a host or a machine that can't be reached just now, a
// bot that is answering. A lasting one (no agent service, an ended session) is NotAllowedHere.
// A new site is added here only once it is a passing condition.

const SITES = {
	// a bot that isn't ready, or is still answering
	"packages/board/src/BotGroups.ts": 2,
	"packages/board/src/BotHandoffs.ts": 1,
	"packages/board/src/BotAsks.ts": 1,
	// a bot to be retired that is in the middle of something
	"packages/board/src/BotSiblings.ts": 1,
	// a bot whose monthly limit is being set
	"packages/board/src/BotPictures.ts": 1,
	// a side question of a conversation still starting
	"packages/board/src/HostedBots.ts": 1,
	// another backup is being read
	"packages/board/src/BackupLines.ts": 2,
	// a machine not connected just now, a session still starting
	"packages/board/src/CodeScriptRuns.ts": 1,
	"packages/board/src/CodeSessions.ts": 1,
	// the board could not be read just now
	"packages/board/src/DataTables.ts": 1,
	"packages/board/src/Handlers.ts": 5,
	// the agent service could not be reached just now
	"packages/board/src/DoorModels.ts": 1,
	"packages/board/src/DoorRead.ts": 1,
	"packages/board/src/DoorRunTalk.ts": 1,
	"packages/board/src/DoorAsked.ts": 1,
	"apps/server/src/Workspace.ts": 3,
	// a machine that is away, or did not answer in time
	"apps/server/src/MachineRoutes.ts": 2,
	"apps/server/src/AutomationRunner.ts": 1,
	// a machine that is away, or did not answer in time, as a bot's program there was checked
	"apps/server/src/MachineRoutes.ts": 2,
	// no page or browser drew a design just now, or it drew all it may this minute
	"apps/server/src/Looks.ts": 4,
	"apps/server/src/LookBrowser.ts": 1,
	"apps/server/src/DoorTools.ts": 2,
} satisfies Record<string, number>

const root = join(import.meta.dirname, "..", "..", "..")

const sourceFiles = (dir: string): ReadonlyArray<string> =>
	readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory()
			? sourceFiles(join(dir, entry.name))
			: entry.name.endsWith(".ts")
				? [join(dir, entry.name)]
				: [],
	)

describe("refusals with the tag Unavailable", () => {
	it("are the passing conditions listed here, and no other", () => {
		const found: Record<string, number> = {}
		for (const file of [...sourceFiles("packages/board/src"), ...sourceFiles("apps/server/src")]) {
			const count = readFileSync(join(root, file), "utf8").match(/refusal\(\s*"Unavailable"/gu)
			if (count !== null) {
				found[file] = count.length
			}
		}
		assert.deepStrictEqual(found, SITES)
	})
})
