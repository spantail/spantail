import type { Instance, OauthProvider } from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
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
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { useDocumentTitle } from "@/lib/document-title";
import { publicInstanceQuery } from "@/lib/public-instance";

export const Route = createFileRoute("/invite/$token")({
	// Why joining with Google or GitHub came back without joining.
	validateSearch: (search: Record<string, unknown>): { error?: string } =>
		typeof search.error === "string" ? { error: search.error } : {},
	component: InvitePage,
});

function InvitePage() {
	const { t } = useTranslation();
	const { token } = Route.useParams();
	const preview = useQuery({
		queryKey: ["invitation", token],
		queryFn: () => api.getInvitation(token),
		retry: false,
	});
	const instance = useQuery(publicInstanceQuery);

	useDocumentTitle(`${t("invite.pageTitle")} | ${t("app.name")}`);

	return (
		<AuthPage greeting={t("invite.welcome")}>
			<AuthHeading title={t("invite.title")} />
			{preview.isError ? (
				<>
					<AuthError>{t("invite.invalid")}</AuthError>
					<Button asChild variant="outline" className="h-10 w-full">
						<Link to="/login">{t("invite.toSignIn")}</Link>
					</Button>
				</>
			) : instance.isError ? (
				<AuthError>{t("errors.generic")}</AuthError>
			) : preview.data && instance.data ? (
				<InviteForm
					token={token}
					email={preview.data.email}
					instance={instance.data}
				/>
			) : (
				<p className="text-muted-foreground text-sm">{t("app.loading")}</p>
			)}
		</AuthPage>
	);
}

type InviteError = { kind: "account" } | { kind: "other"; message?: string };

function InviteForm({
	token,
	email,
	instance,
}: {
	token: string;
	email: string;
	instance: Instance;
}) {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const { error: returned } = Route.useSearch();
	const [name, setName] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<InviteError | null>(() => {
		const kind = providerError(returned);
		return kind && { kind };
	});
	const [busy, setBusy] = useState(false);

	const providers = usableProviders(instance);
	const names = useProviderNames(providers);
	const { passwordEnabled } = instance;

	async function joinWith(provider: OauthProvider) {
		setError(null);
		// The server takes the invitation when the chosen account's email matches
		// it; otherwise the provider returns here with the error.
		const result = await authClient.signIn.social({
			provider,
			callbackURL: "/",
			errorCallbackURL: `/invite/${token}`,
		});
		if (result.error) setError({ kind: "other" });
	}

	async function onSubmit(event: React.FormEvent) {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			await api.acceptInvitation(token, { name, password });
			// The account now exists; sign in and land on the app.
			const result = await authClient.signIn.email({ email, password });
			await navigate({ to: result.error ? "/login" : "/" });
		} catch (err) {
			setError({
				kind: "other",
				message: err instanceof Error ? err.message : undefined,
			});
			setBusy(false);
		}
	}

	return (
		<>
			{error &&
				(error.kind === "account" ? (
					<AuthError title={t("invite.differentAccountTitle")}>
						{t("invite.differentAccount", { email })}
					</AuthError>
				) : (
					<AuthError>{error.message ?? t("errors.generic")}</AuthError>
				))}
			<div className="border-border bg-muted/40 rounded-lg border px-3.5 py-3">
				<p className="text-muted-foreground text-xs">
					{t("invite.invitedEmail")}
				</p>
				<p className="mt-0.5 flex items-center gap-2 text-sm font-medium">
					<MailIcon className="text-muted-foreground size-3.5 shrink-0" />
					<span className="min-w-0 break-all">{email}</span>
				</p>
				<p className="text-muted-foreground mt-2 text-xs">
					{providers.length === 0
						? t("invite.hintPassword")
						: passwordEnabled
							? t("invite.hintBoth", { providers: names })
							: t("invite.hintProviders", { providers: names })}
				</p>
			</div>
			<ProviderButtons
				providers={providers}
				large={!passwordEnabled}
				label={(provider) => t("invite.joinWith", { provider })}
				onSelect={joinWith}
			/>
			{passwordEnabled && (
				<>
					{providers.length > 0 && (
						<AuthDivider>{t("invite.orPassword")}</AuthDivider>
					)}
					<form onSubmit={onSubmit} className="flex flex-col gap-4">
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="invite-name">{t("auth.name")}</Label>
							<Input
								id="invite-name"
								className="h-10"
								value={name}
								onChange={(e) => setName(e.target.value)}
								autoComplete="name"
								required
							/>
						</div>
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="invite-password">{t("auth.password")}</Label>
							<Input
								id="invite-password"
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
							{t("invite.join")}
						</Button>
					</form>
				</>
			)}
		</>
	);
}
