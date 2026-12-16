import type { Instance, OauthProvider } from "@spantail/core";
import { TriangleAlertIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PROVIDERS } from "@/components/provider-icons";
import { SpantailMark } from "@/components/spantail-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// The building blocks of the pages people see before they are signed in: the
// sign-in page, the first-admin page, and an invitation.

function Lockup({ className }: { className?: string }) {
	const { t } = useTranslation();
	return (
		<div className={cn("flex items-center gap-2.5", className)}>
			<SpantailMark size={32} />
			<span className="font-heading text-[22px] font-bold tracking-tight">
				{t("app.name")}
			</span>
		</div>
	);
}

/**
 * The layout: on wide screens a fixed dark brand panel with a greeting beside
 * the form; on narrow ones the form alone under the logo.
 */
export function AuthPage({
	greeting,
	children,
}: {
	greeting: string;
	children: React.ReactNode;
}) {
	const { t } = useTranslation();
	return (
		<div className="flex min-h-svh">
			<aside className="hidden w-[46%] max-w-[640px] shrink-0 flex-col justify-between bg-[#20262d] px-14 py-12 text-[#f4f7fa] lg:flex">
				<Lockup />
				<div className="max-w-md">
					{/* A greeting, not the page heading: the form's title is the h1. */}
					<p className="font-heading text-4xl font-semibold tracking-tight">
						{greeting}
					</p>
					{/* whitespace-pre-line keeps the Japanese tagline's line break at
					  the phrase boundary. */}
					<p className="mt-4 text-lg leading-relaxed whitespace-pre-line text-white/70">
						{t("app.tagline")}
					</p>
				</div>
				<p className="text-sm text-white/50">© {t("app.name")}</p>
			</aside>
			<main className="flex min-w-0 flex-1 flex-col items-center justify-center px-6 py-12">
				<div className="flex w-full max-w-[380px] flex-col gap-6">
					<Lockup className="mb-2 lg:hidden" />
					{children}
				</div>
			</main>
		</div>
	);
}

export function AuthHeading({
	title,
	subtitle,
}: {
	title: string;
	subtitle?: string;
}) {
	return (
		<div>
			<h1 className="font-heading text-2xl font-semibold tracking-tight">
				{title}
			</h1>
			{subtitle && (
				<p className="text-muted-foreground mt-2 text-sm">{subtitle}</p>
			)}
		</div>
	);
}

/** The one place an error shows: under the heading, above what you act on. */
export function AuthError({
	title,
	children,
}: {
	title?: string;
	children: React.ReactNode;
}) {
	return (
		<div
			role="alert"
			className="border-destructive/30 bg-destructive/10 text-destructive flex gap-2.5 rounded-lg border px-3.5 py-3 text-sm"
		>
			<TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
			<div>
				{title && <p className="font-medium">{title}</p>}
				<p className={cn(title && "mt-0.5")}>{children}</p>
			</div>
		</div>
	);
}

/** The Google and GitHub sign-ins that work now, in the order they show. */
export function usableProviders(instance: Instance) {
	return PROVIDERS.filter(({ id }) => instance.authProviders[id]);
}

/** Their names in a sentence: "Google or GitHub". */
export function useProviderNames(providers: typeof PROVIDERS): string {
	const { t } = useTranslation();
	return providers.map(({ name }) => name).join(t("auth.providerOr"));
}

/**
 * One button per provider. Alone on the page (`large`) they are bigger, so a
 * single one doesn't look lost.
 */
export function ProviderButtons({
	providers,
	large,
	label,
	onSelect,
}: {
	providers: typeof PROVIDERS;
	large: boolean;
	label: (name: string) => string;
	onSelect: (provider: OauthProvider) => void;
}) {
	if (providers.length === 0) return null;
	return (
		<div className={cn("flex flex-col", large ? "gap-3" : "gap-2.5")}>
			{providers.map(({ id, name, Icon }) => (
				<Button
					key={id}
					type="button"
					variant="outline"
					className={cn("w-full gap-2.5", large ? "h-12 text-[15px]" : "h-10")}
					onClick={() => onSelect(id)}
				>
					<Icon className={large ? "size-5" : "size-[18px]"} decorative />
					{label(name)}
				</Button>
			))}
		</div>
	);
}

export function AuthDivider({ children }: { children: React.ReactNode }) {
	return (
		<div className="text-muted-foreground flex items-center gap-3 text-xs">
			<span className="bg-border h-px flex-1" />
			{children}
			<span className="bg-border h-px flex-1" />
		</div>
	);
}

// What the callback returns when the chosen account has no place here: not
// invited, disabled, or an email the provider hasn't verified.
const ACCOUNT_ERRORS = new Set([
	"SIGN_IN_NOT_ALLOWED",
	"ACCOUNT_DISABLED",
	"account_not_linked",
	"email_not_found",
]);

/**
 * Reads the `error` a provider sign-in came back with: the account can't be
 * used, or something else failed. Cancelling at the provider is no error.
 */
export function providerError(
	code: string | undefined,
): "account" | "other" | null {
	if (!code || code === "access_denied") return null;
	return ACCOUNT_ERRORS.has(code) ? "account" : "other";
}
