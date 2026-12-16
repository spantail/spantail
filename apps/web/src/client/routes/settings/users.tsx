import type { ManagedUser } from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRoundIcon, MailIcon, ShieldIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PersonAvatar } from "@/components/person-avatar";
import { GitHubIcon, GoogleIcon } from "@/components/provider-icons";
import {
	ConfirmDialog,
	Field,
	GridRow,
	RowMenu,
	SettingsCard,
	SettingsLink,
	SettingsList,
	StatusPill,
	useSettingsDates,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

export const Route = createFileRoute("/settings/users")({
	component: UsersPage,
});

const COLS = "minmax(0,1.3fr) minmax(0,0.9fr) minmax(0,1.2fr) 2.5rem";

function UsersPage() {
	const emailSettings = useQuery({
		queryKey: ["emailSettings"],
		queryFn: () => api.getEmailSettings(),
	});
	const oauthSettings = useQuery({
		queryKey: ["oauthSettings"],
		queryFn: () => api.getOauthSettings(),
	});
	if (!emailSettings.data || !oauthSettings.data) return null;
	const passwordOn = oauthSettings.data.passwordEnabled;
	return (
		<>
			<AddUserCard
				emailOn={emailSettings.data.emailEnabled}
				passwordOn={passwordOn}
			/>
			<InvitationsCard />
			<UsersCard passwordOn={passwordOn} />
		</>
	);
}

/**
 * With email on, an invitation lets the person pick their own name and
 * password; with it off, the account is created here and its password shown
 * once to hand over. While password sign-in is off neither has a password:
 * they join, or sign in, with Google or GitHub.
 */
function AddUserCard({
	emailOn,
	passwordOn,
}: {
	emailOn: boolean;
	passwordOn: boolean;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [email, setEmail] = useState("");
	const [name, setName] = useState("");
	const [grantAdmin, setGrantAdmin] = useState(false);
	const [grantTemplateAuthor, setGrantTemplateAuthor] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [password, setPassword] = useState<string | null>(null);

	function reset() {
		setEmail("");
		setName("");
		setGrantAdmin(false);
		setGrantTemplateAuthor(false);
		setError(null);
	}

	const create = useMutation({
		mutationFn: () =>
			api.createUser({ email, name, grantAdmin, grantTemplateAuthor }),
		onSuccess: async (created) => {
			await queryClient.invalidateQueries({ queryKey: ["users"] });
			setPassword(created.generatedPassword ?? null);
			if (!created.generatedPassword) toast.success(t("settings.users.added"));
			reset();
		},
		onError: (err: Error) => setError(err.message),
	});
	const invite = useMutation({
		mutationFn: () =>
			api.createInvitation({ email, grantAdmin, grantTemplateAuthor }),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["invitations"] });
			reset();
			toast.success(t("settings.users.invited"));
		},
		onError: (err: Error) => setError(err.message),
	});
	const pending = create.isPending || invite.isPending;

	return (
		<SettingsCard
			title={
				emailOn ? t("settings.users.inviteTitle") : t("settings.users.addTitle")
			}
			description={
				emailOn ? (
					passwordOn ? (
						t("settings.users.inviteDescription")
					) : (
						t("settings.users.inviteDescriptionPasswordOff")
					)
				) : (
					<>
						{passwordOn
							? t("settings.users.addDescription")
							: t("settings.users.addDescriptionPasswordOff")}{" "}
						<SettingsLink to="/settings/email-sign-in">
							{t("settings.pages.emailSignIn.title")}
						</SettingsLink>
					</>
				)
			}
			onSubmit={() => (emailOn ? invite.mutate() : create.mutate())}
		>
			<div className="flex flex-wrap items-end gap-3">
				<div className="min-w-56 flex-1">
					<Field id="user-email" label={t("settings.users.email")}>
						<Input
							id="user-email"
							type="email"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							required
						/>
					</Field>
				</div>
				{/* Creating an account directly needs a name; an invitee picks their own. */}
				{!emailOn && (
					<div className="min-w-44 flex-1">
						<Field id="user-name" label={t("settings.users.name")}>
							<Input
								id="user-name"
								value={name}
								onChange={(e) => setName(e.target.value)}
								required
							/>
						</Field>
					</div>
				)}
				<Button
					type="submit"
					disabled={
						!email.includes("@") || (!emailOn && !name.trim()) || pending
					}
				>
					{emailOn ? t("settings.users.invite") : t("settings.users.add")}
				</Button>
			</div>
			<div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
				<Label className="font-normal">
					<Checkbox
						checked={grantAdmin}
						onCheckedChange={(v) => setGrantAdmin(v === true)}
					/>
					{t("settings.users.grantAdmin")}
				</Label>
				<Label className="font-normal">
					<Checkbox
						checked={grantTemplateAuthor}
						onCheckedChange={(v) => setGrantTemplateAuthor(v === true)}
					/>
					{t("settings.users.grantTemplateAuthor")}
				</Label>
			</div>
			{error && <p className="text-destructive mt-2 text-sm">{error}</p>}
			<Dialog
				open={Boolean(password)}
				onOpenChange={(open) => !open && setPassword(null)}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t("settings.users.generatedTitle")}</DialogTitle>
						<DialogDescription>
							{t("settings.users.generatedDescription")}
						</DialogDescription>
					</DialogHeader>
					<div className="flex items-center gap-2">
						<code className="border-border bg-muted/40 flex-1 overflow-x-auto rounded-lg border px-3 py-2 font-mono text-sm">
							{password}
						</code>
						<Button
							variant="outline"
							size="sm"
							onClick={async () => {
								await navigator.clipboard.writeText(password ?? "");
								toast.success(t("settings.copied"));
							}}
						>
							{t("settings.copy")}
						</Button>
					</div>
					<DialogFooter>
						<Button size="sm" onClick={() => setPassword(null)}>
							{t("settings.done")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</SettingsCard>
	);
}

function InvitationsCard() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const dates = useSettingsDates();
	const invitations = useQuery({
		queryKey: ["invitations"],
		queryFn: () => api.listInvitations(),
	});
	const revoke = useMutation({
		mutationFn: (id: string) => api.revokeInvitation(id),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: ["invitations"] }),
		onError: (err: Error) => toast.error(err.message),
	});
	const rows = invitations.data ?? [];
	if (rows.length === 0) return null;
	return (
		<SettingsCard title={t("settings.users.pendingTitle")}>
			<SettingsList>
				{rows.map((invitation) => (
					<li
						key={invitation.id}
						className="flex items-center gap-3 py-2.5 text-sm"
					>
						<MailIcon className="text-muted-foreground size-[15px] shrink-0" />
						<span className="min-w-0 flex-1 truncate">{invitation.email}</span>
						<span className="text-muted-foreground text-xs">
							{t("settings.users.sentOn", {
								date: dates.date(invitation.createdAt),
							})}
						</span>
						<Button
							variant="ghost"
							size="sm"
							disabled={revoke.isPending}
							onClick={() => revoke.mutate(invitation.id)}
						>
							{t("settings.users.revokeInvite")}
						</Button>
					</li>
				))}
			</SettingsList>
		</SettingsCard>
	);
}

type Confirming = { kind: "disable" | "delete"; user: ManagedUser } | null;

function UsersCard({ passwordOn }: { passwordOn: boolean }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const users = useQuery({
		queryKey: ["users"],
		queryFn: () => api.listUsers(),
	});
	const [confirming, setConfirming] = useState<Confirming>(null);

	const update = useMutation({
		mutationFn: (vars: {
			id: string;
			patch: {
				isAdmin?: boolean;
				canManageTemplates?: boolean;
				disabled?: boolean;
			};
		}) => api.updateUser(vars.id, vars.patch),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["users"] });
			setConfirming(null);
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => toast.error(err.message),
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.deleteUser(id),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["users"] });
			setConfirming(null);
			toast.success(t("settings.users.deleted"));
		},
		onError: (err: Error) => toast.error(err.message),
	});

	const rows = users.data ?? [];
	const target = confirming?.user;
	return (
		<SettingsCard title={t("settings.users.listTitle", { count: rows.length })}>
			<SettingsList
				cols={COLS}
				labels={[
					t("settings.users.name"),
					t("settings.users.signIn"),
					t("settings.users.permissions"),
					"",
				]}
			>
				{rows.map((user) => {
					const isSelf = user.id === me.data?.user.id;
					return (
						<GridRow key={user.id} cols={COLS} muted={user.disabled}>
							<span className="flex min-w-0 items-center gap-2.5">
								<PersonAvatar
									name={user.name}
									imageUrl={user.imageUrl}
									size={26}
								/>
								<span className="min-w-0">
									<span className="block truncate font-medium">
										{user.name}
										{isSelf && (
											<span className="text-muted-foreground ml-1 font-normal">
												{t("settings.users.you")}
											</span>
										)}
									</span>
									<span className="text-muted-foreground block truncate text-xs">
										{user.email}
										{user.workspaces.length > 0 &&
											` · ${user.workspaces.map((w) => w.name).join(", ")}`}
									</span>
								</span>
							</span>
							<SignInMethods user={user} passwordOn={passwordOn} />
							<span className="flex flex-wrap gap-1.5">
								{user.disabled && (
									<StatusPill tone="off">
										{t("settings.users.disabled")}
									</StatusPill>
								)}
								{user.isAdmin && (
									<StatusPill tone="muted" icon={<ShieldIcon />}>
										{t("settings.users.admin")}
									</StatusPill>
								)}
								{/* Admins manage templates anyway, so the capability shows for others only. */}
								{!user.isAdmin && user.canManageTemplates && (
									<StatusPill tone="muted">
										{t("settings.users.templateAuthor")}
									</StatusPill>
								)}
								{!user.isAdmin &&
									!user.canManageTemplates &&
									!user.disabled && (
										<span className="text-muted-foreground text-xs">
											{t("settings.users.noPermissions")}
										</span>
									)}
							</span>
							<span className="text-right">
								{/* Your own admin role, sign-in and account stay yours. */}
								{!isSelf && (
									<RowMenu
										items={[
											{
												label: user.isAdmin
													? t("settings.users.revokeAdmin")
													: t("settings.users.makeAdmin"),
												onSelect: () =>
													update.mutate({
														id: user.id,
														patch: { isAdmin: !user.isAdmin },
													}),
											},
											!user.isAdmin && {
												label: user.canManageTemplates
													? t("settings.users.revokeTemplateAuthor")
													: t("settings.users.makeTemplateAuthor"),
												onSelect: () =>
													update.mutate({
														id: user.id,
														patch: {
															canManageTemplates: !user.canManageTemplates,
														},
													}),
											},
											"-",
											user.disabled
												? {
														label: t("settings.users.enable"),
														onSelect: () =>
															update.mutate({
																id: user.id,
																patch: { disabled: false },
															}),
													}
												: {
														label: t("settings.users.disable"),
														onSelect: () =>
															setConfirming({ kind: "disable", user }),
													},
											{
												label: t("settings.users.delete"),
												danger: true,
												onSelect: () => setConfirming({ kind: "delete", user }),
											},
										]}
									/>
								)}
							</span>
						</GridRow>
					);
				})}
			</SettingsList>
			<ConfirmDialog
				open={confirming?.kind === "disable"}
				onOpenChange={(open) => !open && setConfirming(null)}
				title={t("settings.users.disableTitle")}
				description={t("settings.users.disableDescription")}
				confirmLabel={t("settings.users.disableConfirm")}
				pending={update.isPending}
				onConfirm={() =>
					target && update.mutate({ id: target.id, patch: { disabled: true } })
				}
			/>
			<ConfirmDialog
				open={confirming?.kind === "delete"}
				onOpenChange={(open) => !open && setConfirming(null)}
				title={t("settings.users.deleteTitle")}
				description={t("settings.users.deleteDescription")}
				confirmLabel={t("settings.users.deleteConfirm")}
				pending={remove.isPending}
				onConfirm={() => target && remove.mutate(target.id)}
			/>
		</SettingsCard>
	);
}

function SignInMethods({
	user,
	passwordOn,
}: {
	user: ManagedUser;
	passwordOn: boolean;
}) {
	const { t } = useTranslation();
	const methods: Array<[string, React.ReactNode, string]> = [];
	// A stored password is no way in while password sign-in is off.
	if (passwordOn && user.hasPassword) {
		methods.push([
			"password",
			<KeyRoundIcon key="i" className="size-[13px]" />,
			t("settings.users.password"),
		]);
	}
	if (user.providers.includes("google")) {
		methods.push([
			"google",
			<GoogleIcon key="i" decorative className="size-[13px]" />,
			"Google",
		]);
	}
	if (user.providers.includes("github")) {
		methods.push([
			"github",
			<GitHubIcon key="i" decorative className="size-[13px]" />,
			"GitHub",
		]);
	}
	if (!passwordOn && methods.length === 0) {
		return (
			<span className="text-muted-foreground text-xs">
				{t("settings.users.noProvider")}
			</span>
		);
	}
	return (
		<span className="flex flex-wrap gap-1.5">
			{methods.map(([key, icon, label]) => (
				<span
					key={key}
					className="border-border text-muted-foreground inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]"
				>
					{icon}
					{label}
				</span>
			))}
		</span>
	);
}
