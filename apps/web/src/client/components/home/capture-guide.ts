import { docsUrl } from "@/lib/docs";

/**
 * The user guide's Capturing agent activity page, optionally at the section on
 * signing in on a device.
 */
export function captureGuideUrl(language: string, section?: "connect"): string {
	return docsUrl(
		language,
		"guides/capturing-agents/",
		section && { en: "sign-in-on-a-device", ja: "パソコンでサインインする" },
	);
}
