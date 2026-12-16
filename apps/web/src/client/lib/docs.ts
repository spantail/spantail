// Switched to https://docs.spantail.com at the v2.0 release (docs/releasing.md).
const DOCS_ORIGIN = "https://docs-v2.spantail.com";

/** A section of a docs page; Japanese pages slug their headings in Japanese. */
export interface DocsAnchor {
	en: string;
	ja: string;
}

/**
 * A page of the user docs (`path` like "guides/reports/") in the reader's
 * language, optionally at one of its sections.
 */
export function docsUrl(
	language: string,
	path: string,
	anchor?: DocsAnchor,
): string {
	const ja = language.startsWith("ja");
	const url = `${DOCS_ORIGIN}/${ja ? "ja/" : ""}${path}`;
	return anchor ? `${url}#${ja ? anchor.ja : anchor.en}` : url;
}
