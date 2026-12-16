import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		projects: [
			"./vitest.server.config.ts",
			"./vitest.client.config.ts",
			{
				test: {
					name: "unit",
					environment: "node",
					include: [
						"src/{core,sdk,templates}/**/*.test.ts",
						"seed/**/*.test.ts",
					],
				},
			},
		],
	},
});
