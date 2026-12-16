import type { Instance, OauthProvider } from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
	AuthDivider,
	AuthError,
	AuthHeading,
	AuthPage,
	ProviderButtons,
	providerError,
	usableProviders,
	useProviderNames,
} from "@/components/auth-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { useDocumentTitle } from "@/lib/document-title";
import { signedOAuthQuery } from "@/lib/oauth-request";
import { publicInstanceQuery } from "@/lib/public-instance";
import { queryClient } from "@/lib/query";

/**
 * Where to go after signing in. Only a destination that resolves to this
 * origin is accepted (checked after URL parsing, which strips tabs and
 * newlines), so the parameter cannot send the user to another site.
 */
function safeRedirect(value: unknown): string | undefined {
	if (typeof value !== "string" || !value.startsWith("/")) return undefined;
	let url: URL;
	try {
		url = new URL(value, window.location.origin);
	} catch {
		return undefined;
	}
	return url.origin === window.location.origin
		? `${url.pathname}${url.search}${url.hash}`
		: undefined;
}

// Signing in to approve an OAuth client: the authorization server sent the
// browser here with its signed request. It rides along with the sign-in, whose
// response sends the browser on to the consent screen (the auth client follows
// it), so this page does not navigate itself.
const oauthBody = signedOAuthQuery ? { oauth_query: signedOAuthQuery } : {};

export const Route = createFileRoute("/login")({
	validateSearch: (
		search: Record<string, unknown>,
	): { redirect?: string; error?: string } => {
		const redirect = safeRedirect(search.redirect);
		return {
			...(redirect ? { redirect } : {}),
			// Why a Google or GitHub sign-in came back without signing in.
			...(typeof search.error === "string" ? { error: search.error } : {}),
		};
	},
	component: LoginPage,
});

function LoginPage() {
	const { t } = useTranslation();
	const instance = useQuery(publicInstanceQuery);
	// An instance nobody uses yet asks for its first admin instead.
	const firstAdmin = instance.data?.selfSignupAvailable === true;

	useDocumentTitle(
		instance.data &&
			`${firstAdmin ? t("auth.firstAdminPageTitle") : t("auth.signIn")} | ${t("app.name")}`,
	);

	return (
		<AuthPage
			greeting={
				firstAdmin
					? t("auth.welcomeToApp", { name: t("app.name") })
					: t("auth.welcomeBack")
			}
		>
			{instance.isError && <AuthError>{t("errors.generic")}</AuthError>}
			{instance.data &&
				(firstAdmin ? (
					<FirstAdminForm />
				) : (
					<SignInForm instance={instance.data} />
				))}
		</AuthPage>
	);
}

/** Opens the app once signed in with a password. */
function useOpenApp() {
	const navigate = useNavigate();
	const { redirect } = Route.useSearch();
	return async () => {
		// Drop any cached server state from a previous session on this browser so
		// the newly signed-in user never sees the prior account's data. This is the
		// authoritative point: it covers every way a prior session ended (explicit
		// sign-out, expiry redirect, cleared cookie). A Google or GitHub sign-in
		// goes through a full page load, which recreates the cache.
		queryClient.clear();
		if (signedOAuthQuery) return;
		// A same-origin path from the search (e.g. the connect approval page).
		if (redirect) await navigate({ href: redirect });
		else await navigate({ to: "/" });
	};
}

type SignInError =
	| { kind: "password" }
	| { kind: "account" }
	| { kind: "other"; message?: string };

function SignInForm({ instance }: { instance: Instance }) {
	const { t } = useTranslation();
	const { redirect, error: returned } = Route.useSearch();
	const openApp = useOpenApp();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<SignInError | null>(() => {
		const kind = providerError(returned);
		return kind && { kind };
	});
	const [busy, setBusy] = useState(false);

	const providers = usableProviders(instance);
	const names = useProviderNames(providers);
	const { passwordEnabled } = instance;
	const wrongPassword = error?.kind === "password" && passwordEnabled;

	async function signInWith(provider: OauthProvider) {
		setError(null);
		// Redirects the browser to the provider, which returns here on an error.
		const result = await authClient.signIn.social({
			provider,
			callbackURL: redirect ?? "/",
			errorCallbackURL: redirect
				? `/login?redirect=${encodeURIComponent(redirect)}`
				: "/login",
			...oauthBody,
		});
		if (result.error) setError({ kind: "other" });
	}

	async function onSubmit(event: React.FormEvent) {
		event.preventDefault();
		setBusy(true);
		setError(null);
		const result = await authClient.signIn.email({
			email,
			password,
			...oauthBody,
		});
		setBusy(false);
		if (!result.error) return openApp();
		switch (result.error.code) {
			case "INVALID_EMAIL_OR_PASSWORD":
				return setError({ kind: "password" });
			case "ACCOUNT_DISABLED":
				return setError({ kind: "account" });
			case "PASSWORD_SIGN_IN_OFF":
				// Turned off while this page was open: show what works now.
				await queryClient.invalidateQueries(publicInstanceQuery);
				return;
			default:
				setError({ kind: "other", message: result.error.message });
		}
	}

	return (
		<>
			<AuthHeading
				title={t("auth.signInTitle")}
				subtitle={
					!passwordEnabled
						? t("auth.subtitleProviders", { providers: names })
						: providers.length > 0
							? t("auth.subtitleBoth", { providers: names })
							: t("auth.subtitlePassword")
				}
			/>
			{error &&
				(error.kind === "password" ? (
					<AuthError>{t("auth.wrongPassword")}</AuthError>
				) : (
					<AuthError title={t("auth.failedTitle")}>
						{error.kind === "account"
							? t("auth.accountNotAllowed")
							: (error.message ?? t("errors.generic"))}
					</AuthError>
				))}
			<ProviderButtons
				providers={providers}
				large={!passwordEnabled}
				label={(provider) => t("auth.continueWith", { provider })}
				onSelect={signInWith}
			/>
			{passwordEnabled && (
				<>
					{providers.length > 0 && <AuthDivider>{t("auth.or")}</AuthDivider>}
					<form onSubmit={onSubmit} className="flex flex-col gap-4">
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="email">{t("auth.email")}</Label>
							<Input
								id="email"
								type="email"
								className="h-10"
								placeholder="name@example.com"
								value={email}
								onChange={(e) => setEmail(e.target.value)}
								autoComplete="email"
								aria-invalid={wrongPassword}
								required
							/>
						</div>
						<div className="flex flex-col gap-1.5">
							<div className="flex items-baseline justify-between gap-2">
								<Label htmlFor="password">{t("auth.password")}</Label>
								<Link
									to="/forgot-password"
									className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline"
								>
									{t("auth.forgotPassword")}
								</Link>
							</div>
							<Input
								id="password"
								type="password"
								className="h-10"
								value={password}
								onChange={(e) => setPassword(e.target.value)}
								autoComplete="current-password"
								aria-invalid={wrongPassword}
								required
							/>
						</div>
						<Button type="submit" className="h-10 w-full" disabled={busy}>
							{t("auth.signIn")}
						</Button>
					</form>
				</>
			)}
		</>
	);
}

/**
 * Creates the first admin of an instance with no users. Google and GitHub
 * can't be turned on before there is one, so it takes a password.
 */
function FirstAdminForm() {
	const { t, i18n } = useTranslation();
	const openApp = useOpenApp();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	async function onSubmit(event: React.FormEvent) {
		event.preventDefault();
		setBusy(true);
		setError(null);
		const result = await authClient.signUp.email(
			{ name, email, password },
			{
				headers: {
					// Seeds the starter templates in the language the admin is looking
					// at, not the raw browser default.
					"Accept-Language": i18n.resolvedLanguage ?? i18n.language,
				},
			},
		);
		setBusy(false);
		if (result.error) {
			setError(result.error.message ?? t("errors.generic"));
			return;
		}
		await openApp();
	}

	return (
		<>
			<AuthHeading
				title={t("auth.firstAdminTitle")}
				subtitle={t("auth.firstAdminSubtitle")}
			/>
			{error && <AuthError>{error}</AuthError>}
			<form onSubmit={onSubmit} className="flex flex-col gap-4">
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="name">{t("auth.name")}</Label>
					<Input
						id="name"
						className="h-10"
						value={name}
						onChange={(e) => setName(e.target.value)}
						autoComplete="name"
						required
					/>
				</div>
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="email">{t("auth.email")}</Label>
					<Input
						id="email"
						type="email"
						className="h-10"
						placeholder="name@example.com"
						value={email}
						onChange={(e) => setEmail(e.target.value)}
						autoComplete="email"
						required
					/>
				</div>
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="password">{t("auth.password")}</Label>
					<Input
						id="password"
						type="password"
						className="h-10"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
						autoComplete="new-password"
						minLength={8}
						required
					/>
					<p className="text-muted-foreground text-xs">
						{t("settings.signIn.newHint")}
					</p>
				</div>
				<Button type="submit" className="h-10 w-full" disabled={busy}>
					{t("auth.createAccount")}
				</Button>
			</form>
		</>
	);
}
