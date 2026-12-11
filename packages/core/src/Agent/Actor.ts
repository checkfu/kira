/**
 * Who did something, as the screens and the door both name them. A person by
 * their name. An agent is not a member: the person it acts for did the thing,
 * and the agent is how ("Ada via Claude Code"), like a mail sent via a phone.
 */
export interface ActorName {
	/** The member who did it: a person's name. */
	readonly name: string
	/** The agent they did it through, by what it calls itself. */
	readonly via?: string | undefined
}

export const actorText = ({ name, via }: ActorName) =>
	via === undefined ? name : `${name} via ${via}`
