import type { PhaseConfig, TaskConfig } from "./schema";

// How a task's story spreads over the days someone worked on it. Everything a
// screen shows about that work — the entry, its issue and pull requests, the
// sessions run for it — reads from the same step, so it tells one story.

/** One work entry's place in its task. */
export interface Step {
	task: TaskConfig;
	did: string;
	note: string | null;
	tags: string[];
	/** What an agent was asked for at this step. */
	ask: string | null;
	/** How far the task is at this step, 0 to 1. */
	progress: number;
	/** The task's last step, when it was finished. */
	finishes: boolean;
}

// The last task of a list is still in progress: this much of it is done.
const IN_PROGRESS_SHARE = 0.5;

// Which phases a task short on days goes through first; the rest fill in as
// there are more days. Positions in the dataset's `phases`, which are listed in
// the order they happen.
const PHASE_PRIORITY = [5, 1, 2, 4, 0, 3];

export function fillText(text: string, values: Record<string, string>): string {
	const filled = text.replace(/\{(\w+)\}/g, (whole, key) => {
		const value = values[key];
		if (value === undefined) throw new Error(`unknown placeholder ${whole}`);
		return value;
	});
	return filled.charAt(0).toUpperCase() + filled.slice(1);
}

type StepText = Pick<Step, "did" | "note" | "tags" | "ask">;

/**
 * A task's steps over `count` entries: its own work in order, with the common
 * phases for the days that does not cover — tests midway, the rest after it.
 */
function stepsOf(
	task: TaskConfig,
	phases: PhaseConfig[],
	count: number,
): StepText[] {
	const own = task.work.map(
		(work, i): StepText => ({
			did: work.did,
			note: work.note,
			tags: task.tags,
			ask:
				task.asks[Math.floor((i * task.asks.length) / task.work.length)] ??
				null,
		}),
	);
	if (count <= own.length) return own.slice(0, count);
	const chosen = PHASE_PRIORITY.slice(0, count - own.length).sort(
		(a, b) => a - b,
	);
	const common = chosen.flatMap((at): StepText[] => {
		const phase = phases[at];
		if (!phase) return [];
		return [
			{
				did: fillText(phase.did, { topic: task.topic }),
				note: null,
				tags: [phase.tag],
				ask: fillText(phase.ask, { topic: task.topic }),
			},
		];
	});
	if (own.length + common.length < count)
		throw new Error(
			`"${task.topic}" has ${own.length + common.length} steps for ${count} entries: add a task`,
		);
	const tests = chosen[0] === 0 ? common.splice(0, 1) : [];
	const midway = Math.ceil(own.length / 2);
	return [...own.slice(0, midway), ...tests, ...own.slice(midway), ...common];
}

/**
 * Spreads a person's tasks in a project over the entries they logged on it,
 * oldest first. Counted from the last entry, so today's story is the same on
 * whatever weekday the dataset is seeded.
 */
export function tellStories(
	tasks: TaskConfig[],
	phases: PhaseConfig[],
	entryCount: number,
): Step[] {
	const perTask = entryCount / (tasks.length - 1 + IN_PROGRESS_SHARE);
	return tasks.flatMap((task, i): Step[] => {
		const fromEnd = tasks.length - 1 - i;
		const start =
			fromEnd === tasks.length - 1
				? 0
				: entryCount - Math.round(perTask * (fromEnd + IN_PROGRESS_SHARE));
		const end =
			fromEnd === 0
				? entryCount
				: entryCount - Math.round(perTask * (fromEnd - 1 + IN_PROGRESS_SHARE));
		const count = end - start;
		const inProgress = fromEnd === 0;
		const length = inProgress
			? Math.min(
					Math.round(count / IN_PROGRESS_SHARE),
					task.work.length + phases.length,
				)
			: count;
		return stepsOf(task, phases, length)
			.slice(0, count)
			.map((step, at) => ({
				...step,
				task,
				progress: (at + 1) / (length + 1),
				finishes: !inProgress && at === count - 1,
			}));
	});
}

/** The pull request a task is on at a step; null before the first one. */
export function pullAt(task: TaskConfig, progress: number): number | null {
	if (task.pulls.length === 0 || progress < 0.2) return null;
	return task.pulls.length > 1 && progress < 0.55 ? 0 : task.pulls.length - 1;
}
