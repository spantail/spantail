// What the template editor's "Insert data" menus offer, and the Liquid each
// item puts in. Every item must render as readable text: most of the engine's
// variables are objects or lists, which print as "[object Object]" when output
// as they are (see the docs' editing-templates page for the full list).

interface DataItem {
	/** The label's key under `settings.templates.dataNames`. */
	labelKey: string;
	/** Shown beside the label. */
	code: string;
	text: string;
}

interface FilterItem {
	/** The filter's name, also its label's key under `filterNames`. */
	name: string;
	/** Added to an expression that is already there. */
	filter: string;
	/** A complete expression using the filter, without its braces. */
	expression: string;
}

const value = (labelKey: string, code: string, filter = ""): DataItem => ({
	labelKey,
	code,
	text: `{{ ${code}${filter} }}`,
});

// A list item has to start its own line and end with a blank one, wherever in
// the text the loop is put in.
const list = (
	labelKey: string,
	code: string,
	item: string,
	line: string,
): DataItem => ({
	labelKey,
	code,
	text: `{% for ${item} in ${code} %}\n- ${line}{% endfor %}\n\n`,
});

// The starting content's lists are names on one line: a report name is a
// single-line field.
const names = (code: string, fallback = ""): DataItem =>
	value(code, code, ` | map: "name" | join: ", "${fallback}`);

const PERIOD = value("period", "period.label");

// `user` is who made the report in the body, and who is making it in the
// starting content.
export const BODY_DATA: DataItem[] = [
	value("report", "report.name"),
	value("user", "user.name"),
	PERIOD,
	list(
		"entries",
		"entries",
		"entry",
		"{{ entry.entry_date | format_date }}: {{ entry.description }} ({{ entry.duration_minutes | format_duration }})",
	),
	list(
		"groups",
		"groups.by_project",
		"group",
		"{{ group.name }}: {{ group.total_minutes | format_duration }}",
	),
	value("totals", "totals.minutes", " | format_duration"),
];

/** `allProjects` is what the report says when it is not limited to some. */
export const startData = (allProjects: string): DataItem[] => [
	value("maker", "user.name"),
	PERIOD,
	names("workspaces"),
	// The engine gets only the projects and people chosen for the report, and
	// none by default.
	names("projects", ` | default: "${allProjects}"`),
	// With nobody chosen, a report covers its author's own work.
	names("users", " | default: user.name"),
];

const FORMAT_DATE: FilterItem = {
	name: "format_date",
	filter: "format_date",
	expression: "period.from | format_date",
};

// `group_by` returns objects, so it comes with what turns them into names.
const GROUP_BY = 'group_by: "project_name" | map: "key" | join: ", "';

export const BODY_FILTERS: FilterItem[] = [
	FORMAT_DATE,
	{
		name: "format_duration",
		filter: "format_duration",
		expression: "totals.minutes | format_duration",
	},
	{
		name: "sum",
		filter: 'sum: "duration_minutes"',
		expression: 'entries | sum: "duration_minutes" | format_duration',
	},
	{
		name: "group_by",
		filter: GROUP_BY,
		expression: `entries | ${GROUP_BY}`,
	},
];

export const START_FILTERS: FilterItem[] = [FORMAT_DATE];

/**
 * The text that puts a filter in at `cursor`: only the filter inside `{{ }}`
 * or a tag (`{% assign %}` takes filters), a complete expression anywhere else.
 * Empty braces have nothing to filter, so they get the expression too, without
 * a second pair of braces.
 */
export function filterText(
	{ filter, expression }: FilterItem,
	template: string,
	cursor: number,
): string {
	const before = template.slice(0, cursor);
	const open = Math.max(before.lastIndexOf("{{"), before.lastIndexOf("{%"));
	const close = Math.max(before.lastIndexOf("}}"), before.lastIndexOf("%}"));
	if (open <= close) {
		return `{{ ${expression} }}`;
	}
	const isEmpty =
		/^-?\s*$/.test(before.slice(open + 2)) &&
		/^\s*-?\}\}/.test(template.slice(cursor));
	return isEmpty ? ` ${expression} ` : ` | ${filter}`;
}
