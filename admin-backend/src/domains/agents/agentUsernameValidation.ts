import { normalizePlayerUsername, playerUsernameProblem } from '@src/domains/users/playerUsername.js';

/**
 * Agent usernames, two rules.
 *
 * A NEW agent's (validateNewAgentUsername; owner, 2026-11-18) is the player's: small letters and digits only, no
 * spaces, no underscore, 3 to 50 characters, stored trimmed and in small letters. createAgent and the create
 * form's availability check use it.
 *
 * An account that already exists (validateAgentUsername, below) keeps the older format: lowercase letters, digits
 * and underscore. Many agents carry an underscore, and setAgentCredentials re-keys an agent under the name it
 * has; the new rule there would refuse it.
 */
export function validateNewAgentUsername(username: unknown): {
	valid: boolean;
	message?: string;
	normalized?: string;
} {
	const normalized = normalizePlayerUsername(username);
	const problem = playerUsernameProblem(normalized);
	return problem ? { valid: false, message: problem } : { valid: true, normalized };
}

/** The format of an existing agent's username: lowercase letters, digits, underscore. See the note above. */
export const AGENT_USERNAME_REGEX = /^[a-z0-9_]+$/;
export const AGENT_USERNAME_MIN_LENGTH = 3;
export const AGENT_USERNAME_MAX_LENGTH = 50;

export const AGENT_USERNAME_FORMAT_MESSAGE =
	'Username can only contain lowercase letters, numbers, and underscore. No spaces, uppercase, or special characters.';

export function validateAgentUsername(username: string): {
	valid: boolean;
	message?: string;
	normalized?: string;
} {
	if (!username || typeof username !== 'string') {
		return { valid: false, message: 'Username is required' };
	}
	const trimmed = username.trim();
	if (trimmed.length < AGENT_USERNAME_MIN_LENGTH) {
		return {
			valid: false,
			message: `Username must be at least ${AGENT_USERNAME_MIN_LENGTH} characters`,
		};
	}
	if (trimmed.length > AGENT_USERNAME_MAX_LENGTH) {
		return {
			valid: false,
			message: `Username must be at most ${AGENT_USERNAME_MAX_LENGTH} characters`,
		};
	}
	if (!AGENT_USERNAME_REGEX.test(trimmed)) {
		return {
			valid: false,
			message: AGENT_USERNAME_FORMAT_MESSAGE,
		};
	}
	return {
		valid: true,
		normalized: trimmed.toLowerCase(),
	};
}
