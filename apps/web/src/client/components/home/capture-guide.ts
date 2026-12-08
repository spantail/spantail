/**
 * The user guide's Capturing agent activity page, optionally at the section on
 * connecting a computer (signing in on a machine).
 */
export function captureGuideUrl(language: string, section?: "connect"): string {
	const ja = language.startsWith("ja");
	const page = ja
		? "https://docs.spantail.com/ja/guides/capturing-agents/"
		: "https://docs.spantail.com/guides/capturing-agents/";
	if (!section) return page;
	return `${page}#${ja ? "マシンでサインインする" : "sign-in-on-a-machine"}`;
}
