// Builds the Mac app: the window and menu bar (apps/desktop) with the connector inside, as an app and
// as the one file a person installs.
//
//	 bun tools/desktop-build.ts            # dist/desktop/Kira.app and Kira.dmg, for this Mac's processor
//
// It is signed for this Mac alone unless KIRA_SIGN_AS names a Developer ID certificate in the keychain.
// A copy for other people needs that, and Apple's notarization after it: this does not do the second.
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import path from "node:path"
import process from "node:process"

const root = path.join(import.meta.dirname, "..")
const desktop = path.join(root, "apps/desktop")
const dist = path.join(root, "dist/desktop")
const app = path.join(dist, "Kira.app")
const contents = path.join(app, "Contents")

const run = (command: string, ...args: ReadonlyArray<string>): string => {
	const done = spawnSync(command, args, { cwd: root, encoding: "utf8" })
	if (done.status !== 0) {
		process.stderr.write(`${command} ${args.join(" ")}\n${done.stdout}${done.stderr}\n`)
		return process.exit(1)
	}
	return done.stdout.trim()
}

if (process.platform !== "darwin") {
	process.stderr.write("The Mac app is built on a Mac.\n")
	process.exit(1)
}

rmSync(dist, { recursive: true, force: true })
mkdirSync(path.join(contents, "MacOS"), { recursive: true })
mkdirSync(path.join(contents, "Resources"))

run("bun", "tools/connector-build.ts")
const swift = ["build", "-c", "release", "--package-path", desktop, "--product", "Kira"]
run("swift", ...swift)
cpSync(
	path.join(run("swift", ...swift, "--show-bin-path"), "Kira"),
	path.join(contents, "MacOS/Kira"),
)
cpSync(
	path.join(root, `dist/kira-connector-darwin-${process.arch}`),
	path.join(contents, "MacOS/kira-connector"),
)
cpSync(path.join(desktop, "Info.plist"), path.join(contents, "Info.plist"))

const icons = path.join(dist, "Kira.iconset")
mkdirSync(icons)
const icon = path.join(root, "apps/app/public/icon-512.png")
for (const size of [16, 32, 128, 256, 512]) {
	run(
		"sips",
		"-z",
		`${size}`,
		`${size}`,
		icon,
		"--out",
		path.join(icons, `icon_${size}x${size}.png`),
	)
	if (size < 512) {
		const twice = path.join(icons, `icon_${size}x${size}@2x.png`)
		run("sips", "-z", `${size * 2}`, `${size * 2}`, icon, "--out", twice)
	}
}
run("iconutil", "-c", "icns", icons, "-o", path.join(contents, "Resources/Kira.icns"))
rmSync(icons, { recursive: true })

const as = process.env["KIRA_SIGN_AS"] ?? "-"
const sign = [
	"--force",
	"--options",
	"runtime",
	"--sign",
	as,
	as === "-" ? "--timestamp=none" : "--timestamp",
]
const entitled = (what: string) => ["--entitlements", path.join(desktop, `${what}.entitlements`)]
// what is inside first: the app's signature covers it
run("codesign", ...sign, ...entitled("Connector"), path.join(contents, "MacOS/kira-connector"))
run("codesign", ...sign, ...entitled("App"), app)
run("codesign", "--verify", "--deep", "--strict", app)

const disk = path.join(dist, "disk")
mkdirSync(disk)
run("cp", "-R", app, disk)
symlinkSync("/Applications", path.join(disk, "Applications"))
run(
	"hdiutil",
	"create",
	"-volname",
	"kira",
	"-srcfolder",
	disk,
	"-format",
	"UDZO",
	"-ov",
	path.join(dist, "Kira.dmg"),
)
rmSync(disk, { recursive: true })

process.stdout.write(
	`done: dist/desktop/Kira.app and Kira.dmg, ${as === "-" ? "signed for this Mac alone" : `signed as ${as}`}\n`,
)
