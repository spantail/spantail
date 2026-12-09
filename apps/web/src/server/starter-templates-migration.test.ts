import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { catalogTemplatesForLocale } from "@spantail/templates";
import { beforeEach, expect, it } from "vitest";

// Migration 0031 moves the starter templates' agent-activity section to the
// V2 report fields: a starter nobody edited gets the catalog's current body,
// an edited one is left as it is.
const MIGRATION = "0031_starter_templates_v2_agent_activity.sql";
const migration = () => {
	const found = env.TEST_MIGRATIONS.find((m) => m.name === MIGRATION);
	if (!found) throw new Error(`missing ${MIGRATION}`);
	return found;
};

beforeEach(async () => {
	await reset();
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < MIGRATION),
	);
});

/** The body the migration replaces for a template id, in either locale. */
function previousBodies(id: string): string[] {
	return migration()
		.queries.filter((q) => q.includes(`WHERE \`id\` = '${id}'`))
		.map((q) => {
			const match = /AND `body` = '([\s\S]*)';?\s*$/.exec(q);
			if (!match?.[1]) throw new Error(`no previous body for ${id}`);
			return match[1].replaceAll("''", "'");
		});
}

async function insert(id: string, body: string) {
	await env.DB.prepare(
		"INSERT INTO report_templates (id, name, body) VALUES (?, ?, ?)",
	)
		.bind(id, id, body)
		.run();
}

async function bodyOf(id: string): Promise<string | undefined> {
	return (
		(await env.DB.prepare("SELECT body FROM report_templates WHERE id = ?")
			.bind(id)
			.first<{ body: string }>()) ?? undefined
	)?.body;
}

it("updates unedited starters to the catalog and keeps edited ones", async () => {
	const [dailyEn] = previousBodies("daily");
	const [, monthlyJa] = previousBodies("monthly");
	if (!dailyEn || !monthlyJa) throw new Error("expected en and ja bodies");
	await insert("daily", dailyEn);
	await insert("monthly", monthlyJa);
	const edited = `${previousBodies("weekly")[0]}\nMy own line.`;
	await insert("weekly", edited);

	await applyD1Migrations(env.DB, [migration()]);

	const catalog = (locale: "en" | "ja", key: string) =>
		catalogTemplatesForLocale(locale).find((t) => t.key === key)?.body;
	expect(await bodyOf("daily")).toBe(catalog("en", "daily"));
	expect(await bodyOf("monthly")).toBe(catalog("ja", "monthly"));
	expect(await bodyOf("weekly")).toBe(edited);
});
