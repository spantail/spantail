import {
	type EmailSettings,
	type ManagedUser,
	type OauthProvider,
	type OauthSettings,
	passwordlessBlock,
	type UpdateOauthSettingsInput,
} from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PROVIDERS } from "@/components/provider-icons";
import {
	ConfirmDialog,
	Field,
	SaveRow,
	SettingsCard,
	SettingsLink,
	SettingsList,
	StatusPill,
} from "@/components/settings-kit";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";

export const Route = createFileRoute("/settings/email-sign-in")({
	component: EmailSignInPage,
});

function EmailSignInPage() {
	const email = useQuery({
		queryKey: ["emailSettings"],
		queryFn: () => api.getEmailSettings(),
	});
	const oauth = useQuery({
		queryKey: ["oauthSettings"],
		queryFn: () => api.getOauthSettings(),
	});
	// Who signs in how: whether I can go without a password, and who else will.
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const users = useQuery({
		queryKey: ["users"],
		queryFn: () => api.listUsers(),
	});
	const myId = me.data?.user.id;
	// Forms start from the saved settings, so they wait for them.
	if (!email.data || !oauth.data || !me.data || !users.data) return null;
	return (
		<>
			<EmailCard saved={email.data} passwordOn={oauth.data.passwordEnabled} />
			<SignInMethodsCard
				saved={oauth.data}
				linked={users.data.find((user) => user.id === myId)?.providers ?? []}
				users={users.data}
			/>
		</>
	);
}

type Status = "on" | "setup" | "off";

/** A feature's state in one word: on, needs setup, or off. */
function StatusWord({ status }: { status: Status }) {
	const { t } = useTranslation();
	if (status === "on") {
		return <StatusPill tone="ok">{t("settings.emailSignIn.on")}</StatusPill>;
	}
	if (status === "setup") {
		return (
			<StatusPill tone="warn" icon={<TriangleAlertIcon />}>
				{t("settings.emailSignIn.needsSetup")}
			</StatusPill>
		);
	}
	return <StatusPill tone="off">{t("settings.emailSignIn.off")}</StatusPill>;
}

/**
 * Email delivery. The switch applies at once, except that turning it on
 * needs a sender address: until one is saved the card shows "Needs setup" and
 * the save sends both.
 */
function EmailCard({
	saved,
	passwordOn,
}: {
	saved: EmailSettings;
	passwordOn: boolean;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [on, setOn] = useState(saved.emailEnabled);
	const [from, setFrom] = useState(saved.emailFromAddress ?? "");
	const [name, setName] = useState(saved.emailFromName ?? "");
	const [error, setError] = useState<string | null>(null);

	const mutation = useMutation({
		mutationFn: (input: Parameters<typeof api.updateEmailSettings>[0]) =>
			api.updateEmailSettings(input),
		onSuccess: async () => {
			setError(null);
			await queryClient.invalidateQueries({ queryKey: ["emailSettings"] });
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => setError(err.message),
	});

	// From what is saved, never from what is being typed.
	const status: Status = !on
		? "off"
		: saved.emailEnabled && saved.emailFromAddress
			? "on"
			: "setup";
	const dirty =
		from !== (saved.emailFromAddress ?? "") ||
		name !== (saved.emailFromName ?? "") ||
		on !== saved.emailEnabled;

	function toggle(next: boolean) {
		setOn(next);
		setError(null);
		if (!next) {
			mutation.mutate({ emailEnabled: false });
		} else if (saved.emailFromAddress) {
			mutation.mutate({ emailEnabled: true });
		}
	}

	return (
		<SettingsCard
			title={t("settings.emailSignIn.email")}
			description={t("settings.emailSignIn.emailDescription")}
			action={<StatusWord status={status} />}
			onSubmit={() =>
				mutation.mutate({
					emailEnabled: on,
					emailFromAddress: from.trim() || null,
					emailFromName: name.trim() || null,
				})
			}
			footer={
				on && (
					<SaveRow
						dirty={dirty}
						pending={mutation.isPending}
						error={error}
						onDiscard={() => {
							setFrom(saved.emailFromAddress ?? "");
							setName(saved.emailFromName ?? "");
							setOn(saved.emailEnabled);
							setError(null);
						}}
					/>
				)
			}
		>
			<div className="flex items-start justify-between gap-6">
				<div>
					<p className="text-sm font-medium">
						{t("settings.emailSignIn.send")}
					</p>
					<p className="text-muted-foreground mt-0.5 text-sm">
						{passwordOn
							? t("settings.emailSignIn.sendHint")
							: t("settings.emailSignIn.sendHintPasswordOff")}
					</p>
				</div>
				<Switch
					checked={on}
					aria-label={t("settings.emailSignIn.send")}
					disabled={mutation.isPending}
					onCheckedChange={toggle}
				/>
			</div>
			{on && (
				<div className="mt-5 grid max-w-md gap-4">
					{status === "setup" && (
						<p className="flex items-center gap-1.5 text-sm text-amber-800 dark:text-amber-300">
							<TriangleAlertIcon className="size-3.5" />
							{t("settings.emailSignIn.setupNote")}
						</p>
					)}
					<Field id="mail-from" label={t("settings.email.fromAddress")}>
						<Input
							id="mail-from"
							type="email"
							placeholder="noreply@example.com"
							value={from}
							onChange={(e) => setFrom(e.target.value)}
						/>
					</Field>
					<Field id="mail-name" label={t("settings.emailSignIn.fromName")}>
						<Input
							id="mail-name"
							placeholder="Spantail"
							value={name}
							onChange={(e) => setName(e.target.value)}
						/>
					</Field>
				</div>
			)}
			{!on && error && <p className="text-destructive mt-3 text-sm">{error}</p>}
		</SettingsCard>
	);
}

// Free-form textarea (newline/comma separated) <-> string[] for the allowlist.
function parseDomains(text: string): string[] {
	return text
		.split(/[\n,]/)
		.map((d) => d.trim())
		.filter(Boolean);
}

const ROWS = [
	...PROVIDERS.map(({ id, name, Icon }) => ({
		id,
		name,
		icon: <Icon decorative className="size-4" />,
	})),
	{
		id: "password" as const,
		name: null,
		icon: <KeyRoundIcon className="text-muted-foreground size-4" />,
	},
];

/**
 * How people sign in: Google, GitHub, and a password, each with a switch. A
 * switch that would lock someone out is disabled with its reason in the row;
 * the server refuses the same changes.
 */
function SignInMethodsCard({
	saved,
	linked,
	users,
}: {
	saved: OauthSettings;
	/** The providers added to the admin's own account. */
	linked: OauthProvider[];
	users: ManagedUser[];
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const savedDomains = saved.googleAllowedDomains.join("\n");
	const [domains, setDomains] = useState(savedDomains);
	const [confirming, setConfirming] = useState(false);

	const mutation = useMutation({
		mutationFn: (input: UpdateOauthSettingsInput) =>
			api.updateOauthSettings(input),
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["oauthSettings"] }),
				queryClient.invalidateQueries({ queryKey: ["instance"] }),
			]);
			setConfirming(false);
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => toast.error(err.message),
	});

	const usable = {
		google: saved.google.configured && saved.google.enabled,
		github: saved.github.configured && saved.github.enabled,
	};

	/** Why a switch can't be turned off now, or null when it can. */
	function lockOf(id: OauthProvider | "password"): React.ReactNode {
		if (id === "password") {
			if (!saved.passwordEnabled) return null;
			const block = passwordlessBlock(usable, linked);
			if (block === "no_provider") {
				return t("settings.emailSignIn.lockNoProvider");
			}
			return (
				block && (
					<>
						{t("settings.emailSignIn.lockNotLinkedBefore")}
						<SettingsLink to="/settings/sign-in">
							{t("settings.emailSignIn.lockNotLinkedLink")}
						</SettingsLink>
						{t("settings.emailSignIn.lockNotLinkedAfter")}
					</>
				)
			);
		}
		if (saved.passwordEnabled || !usable[id]) return null;
		const block = passwordlessBlock({ ...usable, [id]: false }, linked);
		return (
			block &&
			(block === "no_provider"
				? t("settings.emailSignIn.lockLastProvider")
				: t("settings.emailSignIn.lockOwnProvider"))
		);
	}

	function onToggle(id: OauthProvider | "password", on: boolean) {
		if (id === "google") mutation.mutate({ googleOAuthEnabled: on });
		else if (id === "github") mutation.mutate({ githubOAuthEnabled: on });
		else if (on) mutation.mutate({ passwordEnabled: true });
		else setConfirming(true);
	}

	// Active users who will have to switch to Google or GitHub.
	const passwordOnly = users.filter(
		(user) =>
			!user.disabled &&
			user.hasPassword &&
			!user.providers.some((provider) => usable[provider]),
	).length;

	return (
		<SettingsCard
			title={t("settings.emailSignIn.methods")}
			description={t("settings.emailSignIn.methodsDescription")}
		>
			<SettingsList>
				{ROWS.map(({ id, name, icon }) => {
					const { enabled, configured } =
						id === "password"
							? { enabled: saved.passwordEnabled, configured: true }
							: saved[id];
					const label = name ?? t("settings.emailSignIn.password");
					const lock = lockOf(id);
					return (
						<li key={id} className="flex items-center gap-3 py-3">
							<span className="border-border flex size-8 shrink-0 items-center justify-center rounded-lg border">
								{icon}
							</span>
							<span className="min-w-0 flex-1">
								<span className="block text-sm font-medium">{label}</span>
								{!configured && (
									<span className="text-muted-foreground block text-xs">
										{t("settings.emailSignIn.notConfigured")}
									</span>
								)}
								{lock && (
									<span className="text-muted-foreground block text-xs">
										{lock}
									</span>
								)}
							</span>
							<StatusWord
								status={!configured ? "setup" : enabled ? "on" : "off"}
							/>
							<Switch
								checked={enabled}
								aria-label={label}
								// An unconfigured provider can't be turned on; one left on
								// after its credentials were removed can still be turned off.
								disabled={
									mutation.isPending ||
									(!configured && !enabled) ||
									lock !== null
								}
								onCheckedChange={(on) => onToggle(id, on)}
							/>
						</li>
					);
				})}
			</SettingsList>
			{usable.google && (
				<form
					className="border-border mt-4 max-w-md border-t pt-4"
					onSubmit={(e) => {
						e.preventDefault();
						mutation.mutate({ googleAllowedDomains: parseDomains(domains) });
					}}
				>
					<Field
						id="g-domains"
						label={t("settings.emailSignIn.domains")}
						hint={t("settings.emailSignIn.domainsHint")}
					>
						<Textarea
							id="g-domains"
							rows={3}
							className="font-mono"
							placeholder={"example.com\nexample.org"}
							value={domains}
							onChange={(e) => setDomains(e.target.value)}
						/>
					</Field>
					{/* Here, not in a card footer: it saves the domains only. */}
					<div className="mt-3 flex items-center justify-end gap-3">
						<SaveRow
							dirty={domains !== savedDomains}
							pending={mutation.isPending}
							onDiscard={() => setDomains(savedDomains)}
						/>
					</div>
				</form>
			)}
			<ConfirmDialog
				open={confirming}
				onOpenChange={setConfirming}
				title={t("settings.emailSignIn.passwordOffTitle")}
				description={t("settings.emailSignIn.passwordOffDescription", {
					count: passwordOnly,
				})}
				confirmLabel={t("settings.emailSignIn.passwordOffConfirm")}
				pending={mutation.isPending}
				onConfirm={() => mutation.mutate({ passwordEnabled: false })}
			/>
		</SettingsCard>
	);
}
