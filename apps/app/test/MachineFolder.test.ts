import { assert, describe, it } from "vitest"
import { FAULTS, PATH_WORDS } from "../src/MachineFolder.ts"

// KIR-754: why a machine could not keep a folder or a clone, word for word, where a person starts
// a session or names a project's folder

describe("why a machine could not use a folder or a repository", () => {
	it("says which, in words that name the next step", () => {
		assert.deepStrictEqual(FAULTS, {
			missing: "There is no such folder on this machine.",
			no_repository: "That folder is not in a git repository.",
			clone_failed: "This machine could not clone that repository.",
			no_access:
				"This machine could not open that repository. The address may be wrong, or the repository is private and git here has no sign-in for it.",
			other_repo: "That folder is for another repo.",
			not_kept:
				"This machine could not read or write the file it keeps this in (folders.json or agents.json, beside its sign-in). Nothing was changed.",
			bot_here: "This bot still runs on this machine. Nothing was deleted.",
			not_deleted:
				"This machine could not delete all of that folder. Delete what is left there yourself, or try again.",
		})
		assert.strictEqual(PATH_WORDS, "A folder starts with / or ~/.")
	})
})
