import {
	isUsableAccount,
	type OauthProvider,
	type UsableSignIn,
} from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PROVIDERS } from "@/components/provider-icons";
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
	const instance = useQuery({
		queryKey: ["instance"],
		queryFn: () => api.getInstance(),
	});
	// The page is about the methods that work now, so it waits for them.
	if (!instance.data) return null;
	const { authProviders, passwordEnabled } = instance.data;
	return (
		<>
			{passwordEnabled && <PasswordCard />}
			<OtherAccountsCard
				usable={{ ...authProviders, password: passwordEnabled }}
			/>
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

/**
 * Google and GitHub accounts to sign in with instead of a password: the ones
 * the instance offers (Email & sign-in), plus any already added so they can
 * be removed after an admin turns them off.
 */
function OtherAccountsCard({ usable }: { usable: UsableSignIn }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const dates = useSettingsDates();
	// The caller's own accounts, the password credential among them.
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
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["linked-accounts"] }),
				queryClient.invalidateQueries({ queryKey: ["users"] }),
			]);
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
	// The server refuses to remove the last way in; say so up front. An added
	// account whose provider is off isn't one, so it can always be removed.
	const waysIn =
		accounts.data?.filter((a) => isUsableAccount(a.providerId, usable))
			.length ?? 0;
	const isLastWayIn = (provider: OauthProvider) =>
		usable[provider] && waysIn <= 1;
	const rows = PROVIDERS.filter((p) => usable[p.id] || added(p.id));

	return (
		<SettingsCard
			title={t("settings.signIn.otherAccounts")}
			description={
				usable.password
					? t("settings.signIn.otherAccountsDescription")
					: t("settings.signIn.otherAccountsDescriptionPasswordOff")
			}
		>
			{accounts.isPending ? (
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
												(usable[id] ? "" : t("settings.signIn.noLongerUsable"))
											: t("settings.signIn.notAdded")}
									</span>
								</span>
								{account ? (
									<Button
										variant="outline"
										size="sm"
										disabled={isLastWayIn(id) || unlink.isPending}
										title={
											isLastWayIn(id)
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
