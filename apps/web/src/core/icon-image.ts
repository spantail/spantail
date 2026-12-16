// Upload constraints for an icon image — a workspace logo or a project icon —
// shared by the API boundary, the upload UI, and tests. Icons are stored in R2
// and served through the Worker; SVG is intentionally excluded to avoid
// same-origin stored-XSS via the served image URL.
export const ICON_IMAGE_MAX_BYTES = 1024 * 1024; // 1 MB
export const ICON_IMAGE_MIME_TYPES = [
	"image/png",
	"image/jpeg",
	"image/webp",
] as const;
export type IconImageMimeType = (typeof ICON_IMAGE_MIME_TYPES)[number];

export function isIconImageMimeType(value: string): value is IconImageMimeType {
	return (ICON_IMAGE_MIME_TYPES as readonly string[]).includes(value);
}
