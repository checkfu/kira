import { assert, describe, it } from "vitest"
import { folderIn, fromOwn, inputSaid } from "@kira/wire/ToolInput"

// what a person reads when a coding agent asks to run a call on their machine

describe("a tool call's input, said whole", () => {
	it("is the command or the path alone where that is all there is to it", () => {
		assert.strictEqual(inputSaid({ command: "ls -la", cwd: "/w", timeout: 5 }, "/w"), "ls -la")
		assert.strictEqual(inputSaid({ file_path: "/a/b.ts" }), "/a/b.ts")
		assert.strictEqual(inputSaid({ file_path: "/w/src/b.ts" }, "/w/"), "src/b.ts")
		assert.strictEqual(inputSaid({ file_path: "/w/../b.ts" }, "/w"), "../b.ts")
		assert.strictEqual(inputSaid({ file_path: "/web/b.ts" }, "/w"), "/web/b.ts")
		assert.strictEqual(inputSaid("npm test"), "npm test")
		assert.strictEqual(inputSaid({}), "")
		assert.strictEqual(inputSaid(undefined), "")
	})

	it("says the folder a command runs in where that is not the session's own", () => {
		const build = "rm -rf build"
		for (const cwd of ["/w", "/w/", ".", "./", "", null]) {
			assert.strictEqual(inputSaid({ command: build, cwd }, "/w"), build)
		}
		for (const cwd of ["/other", "/w/apps", "/w/../other", "..", "/"]) {
			assert.strictEqual(
				inputSaid({ command: build, cwd }, "/w"),
				`${build} ${JSON.stringify({ cwd })}`,
			)
		}
		// nobody knows the session's own here, so it is said
		assert.strictEqual(inputSaid({ cmd: build, cwd: "/w" }), `${build} {"cwd":"/w"}`)
	})

	it("says what else a script was given on a line of its own", () => {
		assert.strictEqual(
			inputSaid({ command: "cd build\nrm -rf old", cwd: "/srv" }, "/w"),
			'cd build\nrm -rf old\n{"cwd":"/srv"}',
		)
	})

	it("keeps whatever else the call was given", () => {
		assert.strictEqual(inputSaid({ command: "rm", args: ["-rf", "/"] }), 'rm {"args":["-rf","/"]}')
		assert.strictEqual(inputSaid({ path: "a.ts", content: "x" }), 'a.ts {"content":"x"}')
		assert.strictEqual(
			inputSaid({ url: "https://example.com", method: "DELETE" }),
			'https://example.com {"method":"DELETE"}',
		)
		// what a tool would post, not a word about the call
		assert.strictEqual(
			inputSaid({ url: "https://example.com", description: "Hi" }),
			'https://example.com {"description":"Hi"}',
		)
		assert.strictEqual(inputSaid({ command: "ls", path: "/etc" }), 'ls {"path":"/etc"}')
		assert.strictEqual(inputSaid({ command: 7, cwd: "/w" }), '{"command":7,"cwd":"/w"}')
		assert.strictEqual(inputSaid([1, 2]), "[1,2]")
	})

	it("reads a file under the session's folder from its top, and never as one elsewhere", () => {
		assert.strictEqual(fromOwn("/w/a.ts", "/w"), "a.ts")
		assert.strictEqual(fromOwn("/w//etc/x", "/w"), "etc/x")
		assert.strictEqual(fromOwn("/w///etc/x", "/w/"), "etc/x")
		assert.strictEqual(fromOwn("/w//", "/w"), "/w//")
		assert.strictEqual(fromOwn("/etc/x", "/w"), "/etc/x")
	})

	it("shows where each part of a command given in parts ends", () => {
		assert.strictEqual(inputSaid({ command: ["git", "status"] }), "git status")
		assert.strictEqual(inputSaid({ command: ["sh", "-c", "a b"] }), "sh -c 'a b'")
		assert.strictEqual(
			inputSaid({ cmd: ["echo", "it's", "", "$(x)"] }),
			String.raw`echo 'it'\''s' '' '$(x)'`,
		)
	})

	it("names the folder of a call only where it isn't the session's own", () => {
		assert.strictEqual(folderIn({ command: "ls", cwd: "/etc" }, "/w"), "/etc")
		assert.strictEqual(folderIn({ command: "ls", cwd: "/w/" }, "/w"), null)
		assert.strictEqual(folderIn({ command: "ls" }, "/w"), null)
		assert.strictEqual(folderIn("ls", "/w"), null)
	})
})
