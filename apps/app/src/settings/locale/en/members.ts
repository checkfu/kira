export const membersLabels = {
	"settings.members.title": "Members",
	"settings.members.lede": "Invite people to this workspace and see who is in it.",
	"settings.members.ledeLooking": "Who is in this workspace, and what each of them is.",
	"settings.members.what": "the people",
	"settings.members.empty": "No one has joined yet.",
	"settings.members.viewer": "Viewer",
	"settings.members.member": "Member",
	"settings.members.admin": "Admin",
	"settings.members.owner": "Owner",
	"settings.members.roleOf": "Role of {name}",
	"settings.members.roles":
		"A viewer reads what a member can and changes nothing. A member does all the work there is. An admin runs the workspace.",
	"settings.members.whoNeeds":
		"People on the Cloudflare account kira runs on join without an invitation. Anyone else needs one.",
	"settings.members.onlyOwners":
		"Only an admin can invite or remove people, add model keys, connect GitHub, import, or delete for good. Make someone an admin below to share that.",
	"settings.members.invite": "Invite",
	"settings.members.inviteSomeone": "Invite someone",
	"settings.members.email": "Email to invite",
	"settings.members.inviteRole": "Role to invite them as",
	"settings.members.already": "They are already a member.",
	"settings.members.invited": "Invited",
	"settings.members.someone": "someone",
	"settings.members.invitedBy": "{role}, invited by {name}",
	"settings.members.invitedByWhen": "{role}, invited by {name} {when}",
	// kira sends no email: an invitation is taken up by signing in at this workspace as the address invited
	"settings.members.inviteNext":
		"kira sends no email. Send them this workspace's address; they join by signing in there with the email invited, within 7 days.",
	"settings.members.copy": "Copy invite link",
	"settings.members.copied": "Invite link copied",
	"settings.members.withdraw": "Withdraw",
	"settings.members.withdrawNamed": "Withdraw the invite for {email}",
	"settings.members.changes": "What they changed",
	"settings.members.changesNamed": "What {name} changed in the last day, to look over or put back",
	"settings.members.you": "you",
	"settings.members.lower": "Make {name} a viewer?",
	"settings.members.lowerHint":
		"They can read what a member can and change nothing. Their agents and machines are disconnected, the coding sessions they have running stop, and their tasks, watches and automations turn off; you are asked to take over the automations. Issues assigned to them stay theirs. Made a member again, they connect and turn on each one themself.",
	"settings.members.makeViewer": "Make viewer",
	"settings.members.remove": "Remove",
	"settings.members.removeNamed": "Remove {name}",
	"settings.members.removeAsk": "Remove this member?",
	"settings.members.removeAskNamed": "Remove {name}?",
	"settings.members.removeHint":
		"Their bots and machines are disconnected, their issues are unassigned, their projects are left without a lead and the invitations they sent are withdrawn. The removal itself can't be undone: invite them again to bring them back. The changes it makes are yours in history, each to put back on its own, but for these: their automations' secrets are deleted at once, and what their bots can sign in to, the files bots kept for them and those their own bots kept, after 30 days unless they are back by then.",
	"settings.members.left": "Left, with sign-ins still kept",
	"settings.members.signInsUntil": "What their bots can sign in to is deleted on {when}",
	"settings.members.endSignIns": "Delete now",
	"settings.members.endSignInsNamed": "Delete the sign-ins of {name}'s bots now",
	"settings.members.endSignInsAsk": "Delete the sign-ins of {name}'s bots?",
	"settings.members.endSignInsHint":
		"Their bots' connections end, and every key and password kept for those bots is deleted. This can't be undone. If {name} comes back, they sign in to each again.",
	"settings.members.stopsOne":
		"{title} runs as them and turns off. It stays off until someone takes it over with a bot of their own.",
	"settings.members.stops":
		"{count} automations run as them and turn off: {titles}. Each stays off until someone takes it over with a bot of their own.",
	"settings.members.linksSome": "Any public link they made stays open to anyone who has it.",
	"settings.members.linksOne": "1 public link they made stays open to anyone who has it.",
	"settings.members.links": "{count} public links they made stay open to anyone who has them.",
	"settings.members.linksWhere": "See them in Workspace settings",
	"settings.members.heir": "Ask to take them over",
} as const
