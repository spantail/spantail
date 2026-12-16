import {
	type ApproveCredentialInput,
	normalizeConnectUserCode,
	TOKEN_SCOPES,
} from "@spantail/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { LaptopIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { ConsentForm } from "@/components/consent-form";
import { SpantailMark } from "@/components/spantail-mark";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { useDocumentTitle } from "@/lib/document-title";

// The approval page for connecting a machine: a standalone consent screen
// outside the workspace shell. The terminal opens it with ?code=XXXX-XXXX.
export const Route = createFileRoute("/connect")({
	validateSearch: (search: Record<string, unknown>): { code?: string } =>
		typeof search.code === "string" ? { code: search.code } : {},
	beforeLoad: async ({ location }) => {
		const { data } = await authClient.getSession();
		if (!data) {
			throw redirect({ to: "/login", search: { redirect: location.href } });
		}
	},
	component: ConnectPage,
});

function ConnectPage() {
	const { t } = useTranslation();
	const { code } = Route.useSearch();
	const navigate = Route.useNavigate();
	const userCode = code ? normalizeConnectUserCode(code) : null;

	useDocumentTitle(`${t("connect.title")} | ${t("app.name")}`);

	return (
		<div className="flex min-h-svh flex-col items-center justify-center gap-6 p-4">
			<SpantailMark size={44} />
			<Card className="w-full max-w-sm">
				{userCode ? (
					<ApproveRequest key={userCode} userCode={userCode} />
				) : (
					<CardBody described>
						<EnterCode
							invalid={code !== undefined}
							onSubmit={(value) => navigate({ search: { code: value } })}
						/>
					</CardBody>
				)}
			</Card>
		</div>
	);
}

/**
 * The card's title and content. The description asks for a decision, so only
 * the states that still need one are `described`.
 */
function CardBody({
	described = false,
	children,
}: {
	described?: boolean;
	children: ReactNode;
}) {
	const { t } = useTranslation();
	return (
		<>
			<CardHeader>
				<CardTitle className="font-heading text-xl">
					{t("connect.title")}
				</CardTitle>
				{described && (
					<CardDescription>{t("connect.description")}</CardDescription>
				)}
			</CardHeader>
			<CardContent>{children}</CardContent>
		</>
	);
}

function EnterCode({
	invalid,
	onSubmit,
}: {
	invalid: boolean;
	onSubmit: (code: string) => void;
}) {
	const { t } = useTranslation();
	const [value, setValue] = useState("");
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={(e) => {
				e.preventDefault();
				onSubmit(value);
			}}
		>
			<div className="flex flex-col gap-2">
				<Label htmlFor="connect-code">{t("connect.codeLabel")}</Label>
				<Input
					id="connect-code"
					value={value}
					onChange={(e) => setValue(e.target.value)}
					placeholder="XXXX-XXXX"
					autoComplete="off"
					className="font-mono tracking-widest uppercase"
					required
				/>
			</div>
			{invalid && (
				<p className="text-destructive text-sm">{t("connect.invalidCode")}</p>
			)}
			<Button type="submit">{t("connect.continueAction")}</Button>
		</form>
	);
}

function ApproveRequest({ userCode }: { userCode: string }) {
	const { t } = useTranslation();
	const request = useQuery({
		queryKey: ["connect-request", userCode],
		queryFn: () => api.getConnectRequest(userCode),
		retry: false,
	});
	// `admin` is offered (never ticked) to someone it gives more to: an
	// instance admin or a workspace admin.
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const decide = useMutation({
		mutationFn: (approval: ApproveCredentialInput | null) =>
			approval
				? api.approveConnectRequest(userCode, approval)
				: api.denyConnectRequest(userCode),
	});

	if (decide.isSuccess) {
		return (
			<CardBody>
				<p className="text-sm">
					{decide.variables ? t("connect.approved") : t("connect.denied")}
				</p>
			</CardBody>
		);
	}
	if (request.isPending || me.isPending) {
		return (
			<CardBody>
				<p className="text-muted-foreground text-sm">{t("app.loading")}</p>
			</CardBody>
		);
	}
	if (request.isError || me.isError) {
		return (
			<CardBody>
				<p className="text-destructive text-sm">{t("connect.notFound")}</p>
			</CardBody>
		);
	}
	const offersAdmin =
		me.data.user.isAdmin ||
		me.data.memberships.some((m) => m.role === "owner" || m.role === "admin");

	return (
		<CardBody described>
			<ConsentForm
				subject={
					<div className="flex flex-col gap-3">
						<div className="bg-muted flex items-center gap-3 rounded-md p-3">
							<LaptopIcon className="text-muted-foreground size-5 shrink-0" />
							<div className="min-w-0">
								<p className="truncate text-sm font-medium">
									{request.data.machineName}
								</p>
								<p className="text-muted-foreground font-mono text-xs tracking-widest">
									{request.data.userCode}
								</p>
							</div>
						</div>
						<p className="text-sm">{t("connect.grantActivity")}</p>
						<p className="text-sm">{t("connect.grantCli")}</p>
					</div>
				}
				scopes={offersAdmin ? TOKEN_SCOPES : ["read", "write"]}
				deciding={decide.isPending}
				failed={decide.isError}
				hint={t("connect.confirmHint")}
				onDecide={(approval) => decide.mutate(approval)}
			/>
		</CardBody>
	);
}
