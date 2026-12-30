import { assert, describe, it } from "@effect/vitest"
import { PATCH_MOST } from "@kira/board/MachineWords"
import { fileChange, NOT_PUT_TOGETHER, textBefore, workOf } from "../src/HostWork.ts"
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

	// SEEN on a fresh stage: a session that changed nothing showed '28 files +819', the clone's .git
	it("never lists git's own files: they are nobody's change", () => {
		const cloned: HostRunDiff = {
			files: [
				{ path: "/workspace/Hello-World/.git/HEAD", status: "added" },
				{ path: "/workspace/Hello-World/.git/hooks/pre-commit.sample", status: "added" },
				{ path: "/workspace/Hello-World/.gitignore", status: "added" },
				{ path: "/workspace/Hello-World/README", status: "added" },
			],
			file_count: 4,
			patch: "",
			patch_truncated: false,
		}
		assert.deepStrictEqual(
			workOf([cloned]).files.map((file) => file.path),
			["/workspace/Hello-World/.gitignore", "/workspace/Hello-World/README"],
		)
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

	it("undoes a run's change to a file from its text after it, however its end stood", () => {
		const one = (path: string, now: string | null) =>
			fileChange(path, now === null ? null : { encoding: "utf8", content: now }, [second])
		assert.deepStrictEqual(one(A, "one\n2\nthree\n"), {
			_tag: "Shown",
			before: "one\ntwo\n",
			after: "one\n2\nthree\n",
		})
		// a file the run made and the session took away again
		assert.deepStrictEqual(one(TMP, null), { _tag: "Shown", before: "scratch\n", after: "" })
		// a file whose last line the run left with no end of line
		assert.deepStrictEqual(one(END, "a\nc"), { _tag: "Shown", before: "a\nb\n", after: "a\nc" })
		// a text the hunks do not stand in
		assert.deepStrictEqual(one(A, "something else\n"), { _tag: "Failed", why: NOT_PUT_TOGETHER })
	})

	it("keeps the lines between hunks and the old file's missing final newline", () => {
		const patch = [
			"@@ -2 +2,2 @@",
			"-old",
			"+new1",
			"+new2",
			"@@ -4 +4,0 @@",
			"-removed",
			"@@ -6 +6 @@",
			"-end",
			String.raw`\ No newline at end of file`,
			"+last",
		].join("\n")
		assert.strictEqual(
			textBefore("x\nnew1\nnew2\ny\nz\nlast\n", patch),
			"x\nold\ny\nremoved\nz\nend",
		)
		assert.isNull(textBefore("x\nnew1\nnew2\ny\nz\nchanged\n", patch))
	})

	it("does not show or count a deletion cut off before the last two lines", () => {
		const patch = "@@ -1,3 +0,0 @@\n-first\n"
		const cut: HostRunDiff = {
			files: [{ path: TMP, status: "deleted" }],
			file_count: 1,
			patch: `--- a${TMP}\n+++ /dev/null\n${patch}`,
			patch_truncated: true,
		}
		assert.deepStrictEqual(fileChange(TMP, null, [cut]), { _tag: "Failed", why: NOT_PUT_TOGETHER })
		assert.deepStrictEqual(workOf([cut]).files, [{ path: TMP, kind: "removed", lines: null }])
		assert.isNull(textBefore("", patch))
	})

	it("discards every count for the incomplete file and keeps the next file readable", () => {
		const cut: HostRunDiff = {
			files: [
				{ path: A, status: "modified" },
				{ path: B, status: "modified" },
			],
			file_count: 2,
			patch: [
				`--- a${A}`,
				`+++ b${A}`,
				"@@ -1 +1 @@",
				"-one",
				"+ONE",
				"@@ -3,2 +3,2 @@",
				"-three",
				"+THREE",
				`--- a${B}`,
				`+++ b${B}`,
				"@@ -1,2 +1,2 @@",
				// This pair belongs to the hunk, even though it names another listed file.
				`--- a${A}`,
				`+++ b${A}`,
				" end",
			].join("\n"),
			patch_truncated: false,
		}
		assert.deepStrictEqual(workOf([cut]).files, [
			{ path: A, kind: "changed", lines: null },
			{ path: B, kind: "changed", lines: { added: 1, removed: 1 } },
		])
		const after = `++ b${A}\nend\n`
		assert.deepStrictEqual(fileChange(B, { encoding: "utf8", content: after }, [cut]), {
			_tag: "Shown",
			before: `-- a${A}\nend\n`,
			after,
		})
	})

	it("checks the new count even if the lines it did get match the current file", () => {
		assert.isNull(textBefore("new\nsecond\n", "@@ -1 +1,2 @@\n-old\n+new"))
		assert.strictEqual(
			textBefore("++ new\nmiddle\nb\n", "@@ -1 +1 @@\n--- old\n+++ new\n@@ -3 +3 @@\n-a\n+b"),
			"-- old\nmiddle\na\n",
		)
	})

	it("restores a large deletion up to the file preview limit", () => {
		const deleted = (lines: number) =>
			fileChange(TMP, null, [
				{
					files: [{ path: TMP, status: "deleted" }],
					file_count: 1,
					patch: `--- a${TMP}\n+++ /dev/null\n@@ -1,${lines} +0,0 @@\n${"-\n".repeat(lines)}`,
					patch_truncated: false,
				},
			])
		assert.deepStrictEqual(deleted(150_000), {
			_tag: "Shown",
			before: "\n".repeat(150_000),
			after: "",
		})
		assert.deepStrictEqual(deleted(PATCH_MOST + 1), { _tag: "TooLarge" })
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
