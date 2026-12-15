import type {
	EmailSettings,
	OauthSettings,
	UpdateOauthSettingsInput,
} from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { GitHubIcon, GoogleIcon } from "@/components/provider-icons";
import {
	Field,
	SaveRow,
	SettingsCard,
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
	// Forms start from the saved settings, so they wait for them.
	if (!email.data || !oauth.data) return null;
	return (
		<>
			<EmailCard saved={email.data} />
			<SignInMethodsCard saved={oauth.data} />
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
function EmailCard({ saved }: { saved: EmailSettings }) {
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
						{t("settings.emailSignIn.sendHint")}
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

function SignInMethodsCard({ saved }: { saved: OauthSettings }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const savedDomains = saved.googleAllowedDomains.join("\n");
	const [domains, setDomains] = useState(savedDomains);

	const mutation = useMutation({
		mutationFn: (input: UpdateOauthSettingsInput) =>
			api.updateOauthSettings(input),
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["oauthSettings"] }),
				queryClient.invalidateQueries({ queryKey: ["instance"] }),
			]);
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => toast.error(err.message),
	});

	const providers = [
		{
			key: "google" as const,
			label: "Google",
			icon: <GoogleIcon decorative className="size-4" />,
			field: "googleOAuthEnabled" as const,
		},
		{
			key: "github" as const,
			label: "GitHub",
			icon: <GitHubIcon decorative className="size-4" />,
			field: "githubOAuthEnabled" as const,
		},
	];
	const googleOn = saved.google.configured && saved.google.enabled;

	return (
		<SettingsCard
			title={t("settings.emailSignIn.methods")}
			description={t("settings.emailSignIn.methodsDescription")}
		>
			<SettingsList>
				<li className="flex items-center gap-3 py-3">
					<span className="border-border text-muted-foreground flex size-8 items-center justify-center rounded-lg border">
						<KeyRoundIcon className="size-4" />
					</span>
					<span className="flex-1 text-sm font-medium">
						{t("settings.emailSignIn.password")}
					</span>
					<StatusWord status="on" />
				</li>
				{providers.map((p) => {
					const status = saved[p.key];
					return (
						<li key={p.key} className="flex items-center gap-3 py-3">
							<span className="border-border flex size-8 items-center justify-center rounded-lg border">
								{p.icon}
							</span>
							<span className="min-w-0 flex-1">
								<span className="block text-sm font-medium">{p.label}</span>
								{!status.configured && (
									<span className="text-muted-foreground block text-xs">
										{t("settings.emailSignIn.notConfigured")}
									</span>
								)}
							</span>
							<StatusWord
								status={
									!status.configured ? "setup" : status.enabled ? "on" : "off"
								}
							/>
							<Switch
								checked={status.enabled}
								aria-label={p.label}
								// An unconfigured provider can't be turned on; one left on
								// after its credentials were removed can still be turned off.
								disabled={
									mutation.isPending || (!status.configured && !status.enabled)
								}
								onCheckedChange={(v) => mutation.mutate({ [p.field]: v })}
							/>
						</li>
					);
				})}
			</SettingsList>
			{googleOn && (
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
					<div className="mt-3">
						<SaveRow
							dirty={domains !== savedDomains}
							pending={mutation.isPending}
							onDiscard={() => setDomains(savedDomains)}
						/>
					</div>
				</form>
			)}
		</SettingsCard>
	);
}
