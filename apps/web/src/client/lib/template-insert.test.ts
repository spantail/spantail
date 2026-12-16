import { type ReportContextInput, renderReport } from "@spantail/core";
import { describe, expect, it } from "vitest";
import en from "@/i18n/en.json";
import ja from "@/i18n/ja.json";
import {
	BODY_DATA,
	BODY_FILTERS,
	filterText,
	START_FILTERS,
	startData,
} from "./template-insert";

const entry = (id: string, projectId: string, minutes: number) => ({
	id,
	workspaceId: "ws1",
	projectId,
	userId: "u1",
	entryDate: "2026-05-25",
	durationMinutes: minutes,
	description: `Work ${id}`,
	note: null,
	tags: [],
});

const BODY: ReportContextInput = {
	report: { name: "Team weekly", note: null },
	user: { name: "Alice" },
	period: { from: "2026-05-25", to: "2026-05-31", preset: null },
	timezone: "UTC",
	locale: "en",
	generatedAt: new Date("2026-06-01T09:00:00Z"),
	workspaces: [
		{ id: "ws1", slug: "acme", name: "Acme" },
		{ id: "ws2", slug: "labs", name: "Labs" },
	],
	projects: [
		{ id: "p1", slug: "spantail", name: "Spantail", workspaceId: "ws1" },
		{ id: "p2", slug: "website", name: "Website", workspaceId: "ws1" },
	],
	users: [
		{ id: "u1", name: "Alice" },
		{ id: "u2", name: "Bob" },
	],
	entries: [entry("e1", "p1", 90), entry("e2", "p2", 45)],
	agentSessions: [],
};

// A report's starting content renders before it has a name or any entries,
// and gets only the projects and people chosen for the report.
const START: ReportContextInput = {
	...BODY,
	report: { name: "", note: null },
	entries: [],
};

// The New report dialog's default: nothing is chosen, which leaves every
// workspace in and no projects or people.
const START_DEFAULT: ReportContextInput = { ...START, projects: [], users: [] };

async function renderReadable(template: string, context: ReportContextInput) {
	const output = await renderReport(template, context);
	expect(output.trim()).not.toBe("");
	expect(output).not.toContain("[object Object]");
	expect(output).not.toMatch(/\{\{|\}\}|\{%|%\}|\|/);
	return output;
}

/** Puts a filter in where `template` has a `^`. */
function insertFilter(
	item: (typeof BODY_FILTERS)[number],
	template: string,
): string {
	const cursor = template.indexOf("^");
	const value = template.replace("^", "");
	return (
		value.slice(0, cursor) +
		filterText(item, value, cursor) +
		value.slice(cursor)
	);
}

const CATALOGS = { en, ja };
const start = (locale: keyof typeof CATALOGS) => ({
	data: startData(CATALOGS[locale].reports.filter.allProjects),
	filters: START_FILTERS,
	catalog: CATALOGS[locale],
	singleLine: true,
});
const body = (locale: keyof typeof CATALOGS) => ({
	data: BODY_DATA,
	filters: BODY_FILTERS,
	catalog: CATALOGS[locale],
	singleLine: false,
});
const MENUS = [
	{ menu: "body (en)", ...body("en"), context: BODY },
	{ menu: "body (ja)", ...body("ja"), context: { ...BODY, locale: "ja" } },
	{ menu: "start (en)", ...start("en"), context: START },
	{ menu: "start (ja)", ...start("ja"), context: { ...START, locale: "ja" } },
	{
		menu: "start, nothing chosen (en)",
		...start("en"),
		context: START_DEFAULT,
	},
	{
		menu: "start, nothing chosen (ja)",
		...start("ja"),
		context: { ...START_DEFAULT, locale: "ja" },
	},
];

describe.each(MENUS)(
	"the $menu menu",
	({ data, filters, context, catalog, singleLine }) => {
		it.each(data)("inserts readable $labelKey", async ({ text, code }) => {
			const output = await renderReadable(text, context);
			expect(text).toContain(code);
			if (singleLine) expect(output).not.toContain("\n");
		});

		it.each(filters)("inserts $name outside braces", async (item) => {
			for (const template of [
				"^",
				"Before ^ after",
				"{{ user.name }}^",
				"{% assign x = 1 %}^",
			]) {
				await renderReadable(insertFilter(item, template), context);
			}
			expect(insertFilter(item, "^")).toContain(`| ${item.name}`);
		});

		it.each(filters)("inserts $name inside braces", async (item) => {
			// The data its own expression filters.
			const [source] = item.expression.split(" |");
			for (const template of [`{{ ${source}^ }}`, `{{ ${source} ^}}`]) {
				const inserted = insertFilter(item, template);
				expect(inserted).toBe(template.replace("^", ` | ${item.filter}`));
				await renderReadable(inserted, context);
			}
			for (const template of ["{{^}}", "{{ ^ }}", "{{- ^ -}}"]) {
				await renderReadable(insertFilter(item, template), context);
			}
		});

		it.each(filters)("inserts $name inside an assign tag", async (item) => {
			const [source] = item.expression.split(" |");
			const template = `{% assign x = ${source}^ %}{{ x }}`;
			const inserted = insertFilter(item, template);
			expect(inserted).toBe(template.replace("^", ` | ${item.filter}`));
			await renderReadable(inserted, context);
		});

		it("has a label for every item", () => {
			const labels = catalog.settings.templates;
			for (const { labelKey } of data) {
				expect(labels.dataNames).toHaveProperty(labelKey);
			}
			for (const { name } of filters) {
				expect(labels.filterNames).toHaveProperty(name);
			}
		});
	},
);

it.each(BODY_DATA.filter(({ text }) => text.startsWith("{% for")))(
	"lists $labelKey one by one wherever it is put in",
	async ({ text }) => {
		const output = await renderReport(`Before ${text}After`, BODY);
		expect(output).toMatch(/^Before \n- .+\n- .+\n\nAfter$/);
	},
);
