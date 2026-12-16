import { docsUrl } from "@/lib/docs";

/**
 * The user guide's Capturing agent activity page, optionally at the section on
 * connecting a computer (signing in on a machine).
 */
export function captureGuideUrl(language: string, section?: "connect"): string {
	return docsUrl(
		language,
		"guides/capturing-agents/",
		section && { en: "sign-in-on-a-machine", ja: "パソコンでサインインする" },
	);
}
