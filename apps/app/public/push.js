// What runs on a device while kira is closed: it shows the notices the server sends it (WebPush.ts)
// and opens what they are about. It answers no request of the app's and keeps nothing, so the app is
// always the one last deployed.

const NOT_TAKEN = "That wasn't answered. Open kira to answer it."

const shown = async (tags) => {
	const notices = await self.registration.getNotifications()
	return notices.filter(({ tag }) => tags.includes(tag))
}

const show = ({ tag, title, body, path, answers }) =>
	self.registration.showNotification(title, {
		body,
		tag,
		// one that takes another's place is news too
		renotify: true,
		icon: "/icon-192.png",
		badge: "/icon-mark-96.png",
		data: { path, answers },
		actions:
			answers === null
				? []
				: [
						{ action: "allow", title: "Allow once" },
						{ action: "deny", title: "Deny" },
					],
	})

const told = async ({ badge, close, notice }) => {
	if (notice !== undefined) {
		await show(notice)
	}
	for (const each of await shown(close)) {
		each.close()
	}
	if ("setAppBadge" in self.navigator) {
		await (badge === 0 ? self.navigator.clearAppBadge() : self.navigator.setAppBadge(badge))
	}
}

const openAt = async (path) => {
	const [page] = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
	if (page === undefined) {
		await self.clients.openWindow(path)
		return
	}
	await page.focus()
	page.postMessage({ open: path })
}

/** Whether the board took the answer: asked as the page asks it, so it checks the same things. */
const answered = async (id, yes) => {
	try {
		const response = await fetch("/api/rpc", {
			method: "POST",
			// a sign-in that has run out is sent to the sign-in page: that is no answer
			redirect: "manual",
			headers: { "content-type": "application/ndjson" },
			body: `${JSON.stringify({
				_tag: "Request",
				id: "1",
				tag: "ApprovalAnswer",
				payload: { id, yes },
				headers: [],
			})}\n`,
		})
		const lines = response.ok ? (await response.text()).split("\n") : []
		return lines.some((line) => line !== "" && JSON.parse(line).exit?._tag === "Success")
	} catch {
		return false
	}
}

const pressed = async ({ action, notification }) => {
	const { path, answers } = notification.data
	notification.close()
	if (action === "") {
		await openAt(path)
		return
	}
	if (!(await answered(answers, action === "allow"))) {
		await show({
			tag: notification.tag,
			title: notification.title,
			body: NOT_TAKEN,
			path,
			answers: null,
		})
	}
}

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
self.addEventListener("push", (event) => event.waitUntil(told(event.data.json())))
self.addEventListener("notificationclick", (event) => event.waitUntil(pressed(event)))
