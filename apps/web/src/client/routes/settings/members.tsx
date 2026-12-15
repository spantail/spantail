import type { WorkspaceMember, WorkspaceRole } from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PersonAvatar } from "@/components/person-avatar";
import {
	CardNote,
	ConfirmDialog,
	Field,
	GridRow,
	RowMenu,
	SettingsCard,
	SettingsLink,
	SettingsList,
	StatusPill,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { useSettingsWorkspace } from "@/lib/settings-workspace";

export const Route = createFileRoute("/settings/members")({
	component: MembersPage,
});

const COLS = "minmax(0,1fr) minmax(0,1fr) 7rem 2.5rem";

function MembersPage() {
	const { selected, readOnly } = useSettingsWorkspace();
	if (!selected) return null;
	return (
		<div key={selected.id} className="flex flex-col gap-5">
			{!readOnly && <AddMemberCard workspaceId={selected.id} />}
			<MembersCard workspaceId={selected.id} />
		</div>
	);
}

/** Adds someone who already has an account here; roles are member or admin. */
function AddMemberCard({ workspaceId }: { workspaceId: string }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const { isAdmin } = useSettingsWorkspace();
	const [email, setEmail] = useState("");
	const [role, setRole] = useState<Exclude<WorkspaceRole, "owner">>("member");
	const [error, setError] = useState<string | null>(null);

	const add = useMutation({
		mutationFn: () => api.addMember(workspaceId, { email, role }),
		onSuccess: async () => {
			await queryClient.invalidateQueries({
				queryKey: ["members", workspaceId],
			});
			setEmail("");
			setError(null);
			toast.success(t("settings.members.added"));
		},
		onError: (err: Error) => setError(err.message),
	});

	return (
		<SettingsCard
			title={t("settings.members.addTitle")}
			description={t("settings.members.addDescription")}
			onSubmit={() => add.mutate()}
		>
			<div className="flex flex-wrap items-end gap-3">
				<div className="min-w-56 flex-1">
					<Field id="mem-email" label={t("settings.members.email")}>
						<Input
							id="mem-email"
							type="email"
							placeholder={t("settings.members.emailPlaceholder")}
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							required
						/>
					</Field>
				</div>
				<Field id="mem-role" label={t("settings.members.role")}>
					<Select
						value={role}
						onValueChange={(v) => setRole(v as Exclude<WorkspaceRole, "owner">)}
					>
						<SelectTrigger id="mem-role" className="w-32">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="member">{t("roles.member")}</SelectItem>
							<SelectItem value="admin">{t("roles.admin")}</SelectItem>
						</SelectContent>
					</Select>
				</Field>
				<Button type="submit" disabled={!email.includes("@") || add.isPending}>
					{t("settings.members.add")}
				</Button>
			</div>
			{error && <p className="text-destructive mt-2 text-sm">{error}</p>}
			<CardNote>
				{isAdmin ? (
					<>
						{t("settings.members.inviteNoteBefore")}
						<SettingsLink to="/settings/users">
							{t("settings.pages.users.title")}
						</SettingsLink>
						{t("settings.members.inviteNoteAfter")}
					</>
				) : (
					t("settings.members.inviteNote")
				)}
			</CardNote>
		</SettingsCard>
	);
}

/** The workspace's people and their roles. Roles are shown, not changed here. */
function MembersCard({ workspaceId }: { workspaceId: string }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const { readOnly } = useSettingsWorkspace();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const myId = me.data?.user.id;
	const [removing, setRemoving] = useState<WorkspaceMember | null>(null);

	const members = useQuery({
		queryKey: ["members", workspaceId],
		queryFn: () => api.listMembers(workspaceId),
	});
	const remove = useMutation({
		mutationFn: (userId: string) => api.removeMember(workspaceId, userId),
		onSuccess: async () => {
			await queryClient.invalidateQueries({
				queryKey: ["members", workspaceId],
			});
			setRemoving(null);
			toast.success(t("settings.members.removed"));
		},
		onError: (err: Error) => toast.error(err.message),
	});

	const rows = members.data ?? [];
	return (
		<SettingsCard
			title={t("settings.members.listTitle", { count: rows.length })}
		>
			<SettingsList
				cols={COLS}
				labels={[
					t("settings.members.name"),
					t("settings.members.email"),
					t("settings.members.role"),
					"",
				]}
			>
				{rows.map((member) => (
					<GridRow key={member.userId} cols={COLS}>
						<span className="flex min-w-0 items-center gap-2.5">
							<PersonAvatar
								name={member.name}
								imageUrl={member.imageUrl}
								size={26}
							/>
							<span className="truncate font-medium">{member.name}</span>
							{member.userId === myId && (
								<span className="text-muted-foreground shrink-0 text-xs">
									{t("settings.members.you")}
								</span>
							)}
						</span>
						<span className="text-muted-foreground min-w-0 truncate">
							{member.email}
						</span>
						<span>
							<StatusPill tone="muted">{t(`roles.${member.role}`)}</StatusPill>
						</span>
						<span className="text-right">
							{!readOnly &&
								member.role !== "owner" &&
								member.userId !== myId && (
									<RowMenu
										items={[
											{
												label: t("settings.members.remove"),
												danger: true,
												onSelect: () => setRemoving(member),
											},
										]}
									/>
								)}
						</span>
					</GridRow>
				))}
			</SettingsList>
			<ConfirmDialog
				open={Boolean(removing)}
				onOpenChange={(open) => !open && setRemoving(null)}
				title={t("settings.members.removeTitle", { name: removing?.name })}
				description={t("settings.members.removeDescription")}
				confirmLabel={t("settings.members.removeConfirm")}
				pending={remove.isPending}
				onConfirm={() => removing && remove.mutate(removing.userId)}
			/>
		</SettingsCard>
	);
}
