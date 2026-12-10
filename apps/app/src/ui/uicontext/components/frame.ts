import type { AccountMenuItem, AccountWorkspace } from "./AccountMenu.core.ts"
import type { IconName } from "./icons/paths.ts"

// An app's places, as its frame lists them: the browser's sidebar and the phone's drawer and tab bar
// draw the same links, printed from the same routes.

export interface FrameLink {
	readonly id: string
	readonly label: string
	/** a printed route */
	readonly href: string
	readonly icon?: IconName | undefined
	/** a colored dot in place of the icon (a channel, a project) */
	readonly dot?: string | undefined
	readonly count?: number | undefined
	/** a short figure in the count's place, such as what was spent: "$12.40" */
	readonly value?: string | undefined
}

export interface FrameSection {
	/** names the section in a person's sidebar layout; its label when left out */
	readonly id?: string | undefined
	/** shown above the links; leave it out for the top group */
	readonly label?: string | undefined
	readonly items: ReadonlyArray<FrameLink>
	/** true: the group sits at the foot of the sidebar, above the account */
	readonly end?: boolean | undefined
	/** rows the sidebar holds while `items` is still empty because it loads, so the groups below don't move */
	readonly loading?: number | undefined
}

/**
 * Who's signed in. With `items` or `signOut` the row opens the account menu: the items (Settings,
 * Help), then Sign out.
 */
export interface FrameAccount<M> {
	readonly name: string
	readonly meta: string
	/** a stable id, for the avatar's color; the name by default */
	readonly id?: string | undefined
	readonly email?: string | undefined
	/** the menu's entries above Sign out; one with an `href` is a link */
	readonly items?: ReadonlyArray<AccountMenuItem> | undefined
	/** what Sign out sends; without it the menu has no Sign out */
	readonly signOut?: M | undefined
	/** what choosing an item sends, links included */
	readonly picked?: ((id: string) => M | undefined) | undefined
	/**
	 * the workspace the person is in. With it the browser's sidebar opens with the workspace menu (its
	 * mark and name, then who is signed in, `workspaces`, `items` and Sign out) in place of the brand,
	 * and the foot keeps no account row; a phone's drawer shows it at the foot
	 */
	readonly workspace?: AccountWorkspace | undefined
	/** workspaces to switch to, the current one among them */
	readonly workspaces?: ReadonlyArray<AccountWorkspace> | undefined
	/** what switching to another workspace sends */
	readonly switched?: ((id: string) => M | undefined) | undefined
}


/** The sidebar's create button: "New issue", the message it sends and the key that does the same. */
export interface FrameCreate<M> {
	readonly label: string
	readonly pressed: M
	/** one key, as `Kbd` writes it: "c" */
	readonly key?: string | undefined
}
