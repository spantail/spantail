import type { OauthProvider } from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { GitHubIcon, GoogleIcon } from "@/components/provider-icons";
import {
	CardNote,
	Field,
	RowIcon,
	SaveRow,
	SettingsCard,
	SettingsLink,
	SettingsList,
	useSettingsDates,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/settings/sign-in")({
	component: SignInPage,
});

function SignInPage() {
	return (
		<>
			<PasswordCard />
			<OtherAccountsCard />
		</>
	);
}

const EMPTY_PASSWORDS = { current: "", next: "", again: "" };

function PasswordCard() {
	const { t } = useTranslation();
	const [form, setForm] = useState(EMPTY_PASSWORDS);
	const [error, setError] = useState<string | null>(null);
	const dirty = Boolean(form.current || form.next || form.again);
	const mismatch = form.again.length > 0 && form.again !== form.next;

	const change = useMutation({
		mutationFn: async () => {
			const result = await authClient.changePassword({
				currentPassword: form.current,
				newPassword: form.next,
				// Other sessions keep the old credential; revoke them so a changed
				// password also locks out devices the user no longer trusts.
				revokeOtherSessions: true,
			});
			if (result.error) {
				throw new Error(result.error.message ?? t("errors.generic"));
			}
		},
		onSuccess: () => {
			toast.success(t("settings.saved"));
			setForm(EMPTY_PASSWORDS);
			setError(null);
		},
		onError: (err: Error) => setError(err.message),
	});

	return (
		<SettingsCard
			title={t("settings.signIn.password")}
			description={t("settings.signIn.passwordDescription")}
			onSubmit={() => {
				if (form.next !== form.again) {
					setError(t("settings.password.mismatch"));
					return;
				}
				change.mutate();
			}}
			footer={
				<SaveRow
					dirty={dirty}
					pending={change.isPending}
					error={error}
					label={t("settings.signIn.changePassword")}
					onDiscard={() => {
						setForm(EMPTY_PASSWORDS);
						setError(null);
					}}
				/>
			}
		>
			<div className="grid max-w-sm gap-4">
				<Field id="current-password" label={t("settings.signIn.current")}>
					<Input
						id="current-password"
						type="password"
						autoComplete="current-password"
						required
						value={form.current}
						onChange={(e) => setForm({ ...form, current: e.target.value })}
					/>
				</Field>
				<Field
					id="new-password"
					label={t("settings.password.new")}
					hint={t("settings.signIn.newHint")}
				>
					<Input
						id="new-password"
						type="password"
						autoComplete="new-password"
						minLength={8}
						required
						value={form.next}
						onChange={(e) => setForm({ ...form, next: e.target.value })}
					/>
				</Field>
				<Field
					id="confirm-password"
					label={t("settings.password.confirm")}
					error={mismatch ? t("settings.password.mismatch") : null}
				>
					<Input
						id="confirm-password"
						type="password"
						autoComplete="new-password"
						minLength={8}
						required
						aria-invalid={mismatch}
						value={form.again}
						onChange={(e) => setForm({ ...form, again: e.target.value })}
					/>
				</Field>
			</div>
		</SettingsCard>
	);
}

// Where the OAuth provider returns after adding an account: back to this page
// so the freshly added account shows at once.
const linkCallbackPath = "/settings/sign-in";

const PROVIDERS: {
	id: OauthProvider;
	name: string;
	Icon: React.ComponentType<{ className?: string }>;
}[] = [
	{ id: "google", name: "Google", Icon: GoogleIcon },
	{ id: "github", name: "GitHub", Icon: GitHubIcon },
];

/**
 * Google and GitHub accounts to sign in with instead of a password: the ones
 * the instance offers (Email & sign-in), plus any already added so they can
 * be removed after an admin turns them off.
 */
function OtherAccountsCard() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const dates = useSettingsDates();
	const instance = useQuery({
		queryKey: ["instance"],
		queryFn: () => api.getInstance(),
	});
	// The caller's own accounts. Includes the password credential, so its
	// length also tells when removing the last sign-in method is blocked.
	const accounts = useQuery({
		queryKey: ["linked-accounts"],
		queryFn: async () => {
			const result = await authClient.listAccounts();
			if (result.error) {
				throw new Error(result.error.message ?? t("errors.generic"));
			}
			return result.data;
		},
	});

	const unlink = useMutation({
		mutationFn: async (accountId: string) => {
			const result = await authClient.unlinkAccount({ accountId });
			if (result.error) {
				throw new Error(result.error.message ?? t("errors.generic"));
			}
		},
		onSuccess: async () => {
			toast.success(t("settings.saved"));
			await queryClient.invalidateQueries({ queryKey: ["linked-accounts"] });
		},
		onError: (err: Error) => toast.error(err.message),
	});

	async function add(provider: OauthProvider) {
		const result = await authClient.linkSocial({
			provider,
			callbackURL: `${window.location.origin}${linkCallbackPath}`,
		});
		if (result.error) {
			toast.error(result.error.message ?? t("errors.generic"));
		}
		// On success the browser goes to the provider; nothing else to do.
	}

	const added = (provider: OauthProvider) =>
		accounts.data?.find((account) => account.providerId === provider);
	// Better Auth refuses to remove the last sign-in method; say so up front.
	const isLastAccount = (accounts.data?.length ?? 0) <= 1;
	const usable = (provider: OauthProvider) =>
		instance.data?.authProviders[provider] === true;
	const rows = PROVIDERS.filter((p) => usable(p.id) || added(p.id));

	return (
		<SettingsCard
			title={t("settings.signIn.otherAccounts")}
			description={t("settings.signIn.otherAccountsDescription")}
		>
			{accounts.isPending || instance.isPending ? (
				<p className="text-muted-foreground text-sm">{t("app.loading")}</p>
			) : rows.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					{t("settings.signIn.noOtherAccounts")}
				</p>
			) : (
				<SettingsList>
					{rows.map(({ id, name, Icon }) => {
						const account = added(id);
						return (
							<li key={id} className="flex items-center gap-3 py-3">
								<RowIcon>
									<Icon />
								</RowIcon>
								<span className="min-w-0 flex-1">
									<span className="block text-sm font-medium">{name}</span>
									<span className="text-muted-foreground block text-xs">
										{account
											? t("settings.addedOn", {
													date: dates.date(
														new Date(account.createdAt).toISOString(),
													),
												}) +
												(usable(id) ? "" : t("settings.signIn.noLongerUsable"))
											: t("settings.signIn.notAdded")}
									</span>
								</span>
								{account ? (
									<Button
										variant="outline"
										size="sm"
										disabled={isLastAccount || unlink.isPending}
										title={
											isLastAccount
												? t("settings.signIn.lastAccount")
												: undefined
										}
										onClick={() => unlink.mutate(account.id)}
									>
										{t("settings.signIn.remove")}
									</Button>
								) : (
									<Button variant="outline" size="sm" onClick={() => add(id)}>
										{t("settings.signIn.add")}
									</Button>
								)}
							</li>
						);
					})}
				</SettingsList>
			)}
			<CardNote>
				{t("settings.signIn.githubNoteBefore")}
				<SettingsLink to="/settings/github-account">
					{t("settings.pages.githubAccount.title")}
				</SettingsLink>
				{t("settings.signIn.githubNoteAfter")}
			</CardNote>
		</SettingsCard>
	);
}
