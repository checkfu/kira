import assert from "node:assert/strict"
import { test } from "node:test"
import { isStoreOf } from "./Stage.ts"

await test("a stage's stores are its own, and not those of one whose name begins as its does", () => {
	const store = "kira-kiraserver-look-code-5q3drjptyx3avoog-Workspace"
	assert.ok(isStoreOf("look_code", store))
	assert.ok(isStoreOf("look_code", "kira-app-look-code-gepz7jngk3wkk4kk"))
	assert.ok(!isStoreOf("look_code", "kira-kiraserver-look-code-project-5q3drjptyx3avoog-Workspace"))
	assert.ok(!isStoreOf("code", "kira-kiraserver-barcode-5q3drjptyx3avoog-Workspace"))
	assert.ok(!isStoreOf("look", store))
})
