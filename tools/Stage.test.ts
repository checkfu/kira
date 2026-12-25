import assert from "node:assert/strict"
import { test } from "node:test"
import { isStoreOf, marked } from "./Stage.ts"

await test("a stage's stores are its own, and not those of one whose name begins as its does", () => {
	const store = "kira-kiraserver-look-code-5q3drjptyx3avoog-Workspace"
	assert.ok(isStoreOf("look_code", store))
	assert.ok(isStoreOf("look_code", "kira-app-look-code-gepz7jngk3wkk4kk"))
	assert.ok(!isStoreOf("look_code", "kira-kiraserver-look-code-project-5q3drjptyx3avoog-Workspace"))
	assert.ok(!isStoreOf("code", "kira-kiraserver-barcode-5q3drjptyx3avoog-Workspace"))
	assert.ok(!isStoreOf("look", store))
})

await test("a line that says something failed is found by one word, and no other line is", () => {
	const failed = [
		'[06:29:14.586] INFO: [KiraServer] {"cause":"RequestParseError","message":"broke","level":"ERROR"}',
		"[06:29:14.586] ERROR: [App] could not be built",
		"[06:29:14.586] INFO: [KiraServer] Uncaught TypeError: x is not a function",
		"The stage stopped after it came up.",
	]
	for (const line of failed) {
		assert.equal(marked(line), `FAILED ${line}`)
	}
	const well = [
		'[06:29:14.586] INFO: [KiraServer] {"message":"an ERROR was mended","level":"INFO"}',
		"[06:10:35.593] WARN: [As] Port 1337 is in use by another process; serving on 1355 instead.",
	]
	for (const line of well) {
		assert.equal(marked(line), line)
	}
})
