import { assert, describe, it } from "@effect/vitest"
import { fileChange, hunksByPath, NOT_PUT_TOGETHER, undone, workOf } from "../src/HostWork.ts"
import type { HostRunDiff } from "../src/HostWork.ts"

// What a session on the agents' host changed, put together from what each run changed, as the
// host says it: its files over the whole session, and one file's text before the session.
// The patches are as the host writes them (a whole file for one added or removed, and a
// compared change with headers only for one changed).

const A = "/workspace/shop/src/a.ts"
const B = "/workspace/shop/src/b.ts"
const TMP = "/workspace/shop/tmp.txt"
const END = "/workspace/shop/end.txt"

/** Run 1: a.ts made, b.ts changed by a command, tmp.txt made. */
const first: HostRunDiff = {
	files: [
		{ path: A, status: "added" },
		{ path: B, status: "modified" },
		{ path: TMP, status: "added" },
	],
	file_count: 3,
	patch: [
		"--- /dev/null",
		`+++ b${A}`,
		"@@ -0,0 +1,2 @@",
		"+one",
		"+two",
		`--- a${B}\t`,
		`+++ b${B}\t`,
		"@@ -1,3 +1,3 @@",
		" x",
		"-y",
		"+Y",
		" z",
		"--- /dev/null",
		`+++ b${TMP}`,
		"@@ -0,0 +1,1 @@",
		"+scratch",
		"",
	].join("\n"),
	patch_truncated: false,
}

/** Run 2: a.ts changed again, tmp.txt removed, end.txt loses its last newline. */
const second: HostRunDiff = {
	files: [
		{ path: A, status: "modified" },
		{ path: TMP, status: "deleted" },
		{ path: END, status: "modified" },
	],
	file_count: 3,
	patch: [
		`--- a${A}`,
		`+++ b${A}`,
		"@@ -1,2 +1,3 @@",
		" one",
		"-two",
		"+2",
		"+three",
		`--- a${TMP}`,
		"+++ /dev/null",
		"@@ -1,1 +0,0 @@",
		"-scratch",
		`--- a${END}`,
		`+++ b${END}`,
		"@@ -1,2 +1,2 @@",
		" a",
		"-b",
		"+c",
		String.raw`\ No newline at end of file`,
		"",
	].join("\n"),
	patch_truncated: false,
}

describe("what a session on the host changed", () => {
	it("lists each file once over the session, and leaves out one made and removed in it", () => {
		assert.deepStrictEqual(workOf([first, second]), {
			files: [
				{ path: A, kind: "added", lines: { added: 4, removed: 1 } },
				{ path: B, kind: "changed", lines: { added: 1, removed: 1 } },
				{ path: END, kind: "changed", lines: { added: 1, removed: 1 } },
			],
			more: 0,
		})
		assert.deepStrictEqual(workOf([]), { files: [], more: 0 })
	})

	it("counts no lines where a run left a file's text out, nor for a secret's name", () => {
		const binary: HostRunDiff = {
			files: [
				{ path: "/workspace/shop/logo.png", status: "added" },
				{ path: "/workspace/shop/.env", status: "added" },
			],
			file_count: 4,
			patch: ["--- /dev/null", "+++ b/workspace/shop/.env", "@@ -0,0 +1,1 @@", "+KEY=1", ""].join(
				"\n",
			),
			patch_truncated: false,
		}
		assert.deepStrictEqual(workOf([binary]), {
			files: [
				{ path: "/workspace/shop/logo.png", kind: "added", lines: null },
				{ path: "/workspace/shop/.env", kind: "added", lines: null },
			],
			// the host listed two of four
			more: 2,
		})
	})

	it("reads a file's hunks, with where each stands and how its end stood", () => {
		const hunks = hunksByPath(second.patch)
		assert.deepStrictEqual([...hunks.keys()], [A, TMP, END])
		assert.deepStrictEqual(hunks.get(END), [
			{
				oldStart: 1,
				newStart: 1,
				newLines: 2,
				lines: [" a", "-b", "+c"],
				oldNoEol: false,
				newNoEol: true,
			},
		])
	})

	it("undoes a run's change to a file from its text after it", () => {
		const hunks = hunksByPath(second.patch)
		assert.strictEqual(undone("one\n2\nthree\n", hunks.get(A) ?? []), "one\ntwo\n")
		assert.strictEqual(undone("", hunks.get(TMP) ?? []), "scratch\n")
		assert.strictEqual(undone("a\nc", hunks.get(END) ?? []), "a\nb\n")
		// a text the hunks do not stand in
		assert.isNull(undone("something else\n", hunks.get(A) ?? []))
	})

	it("gives one file's text before the session and now, undoing its runs newest first", () => {
		const newestFirst = [second, first]
		assert.deepStrictEqual(
			fileChange(A, { encoding: "utf8", content: "one\n2\nthree\n" }, newestFirst),
			{ _tag: "Shown", before: "", after: "one\n2\nthree\n" },
		)
		assert.deepStrictEqual(fileChange(B, { encoding: "utf8", content: "x\nY\nz\n" }, newestFirst), {
			_tag: "Shown",
			before: "x\ny\nz\n",
			after: "x\nY\nz\n",
		})
		assert.deepStrictEqual(fileChange(B, { encoding: "base64", content: "AAEC" }, newestFirst), {
			_tag: "Binary",
		})
		assert.deepStrictEqual(
			fileChange(B, { encoding: "utf8", content: "changed since\n" }, newestFirst),
			{ _tag: "Failed", why: NOT_PUT_TOGETHER },
		)
		assert.strictEqual(fileChange("/workspace/shop/.env", null, newestFirst)._tag, "Hidden")
		// listed by a run, with its text left out of the diff
		const left: HostRunDiff = { ...first, patch: "" }
		assert.deepStrictEqual(fileChange(B, { encoding: "utf8", content: "x\nY\nz\n" }, [left]), {
			_tag: "TooLarge",
		})
	})
})
