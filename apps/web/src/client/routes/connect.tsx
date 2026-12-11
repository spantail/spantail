import { normalizeConnectUserCode } from "@spantail/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { LaptopIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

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
				<CardHeader>
					<CardTitle className="font-heading text-xl">
						{t("connect.title")}
					</CardTitle>
					<CardDescription>{t("connect.description")}</CardDescription>
				</CardHeader>
				<CardContent>
					{userCode ? (
						<ApproveRequest key={userCode} userCode={userCode} />
					) : (
						<EnterCode
							invalid={code !== undefined}
							onSubmit={(value) => navigate({ search: { code: value } })}
						/>
					)}
				</CardContent>
			</Card>
		</div>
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
	const decide = useMutation({
		mutationFn: (approve: boolean) =>
			approve
				? api.approveConnectRequest(userCode)
				: api.denyConnectRequest(userCode),
	});

	if (decide.isSuccess) {
		return (
			<p className="text-sm">
				{decide.variables ? t("connect.approved") : t("connect.denied")}
			</p>
		);
	}
	if (request.isPending) {
		return <p className="text-muted-foreground text-sm">{t("app.loading")}</p>;
	}
	if (request.isError || decide.isError) {
		return <p className="text-destructive text-sm">{t("connect.notFound")}</p>;
	}

	return (
		<div className="flex flex-col gap-4">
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
			<div className="text-sm">
				<p>{t("connect.grantsTitle")}</p>
				<ul className="text-muted-foreground mt-1 list-disc space-y-1 pl-5">
					<li>{t("connect.grantActivity")}</li>
					<li>{t("connect.grantCli")}</li>
				</ul>
			</div>
			<p className="text-muted-foreground text-sm">
				{t("connect.confirmHint")}
			</p>
			<div className="flex gap-2">
				<Button
					className="flex-1"
					disabled={decide.isPending}
					onClick={() => decide.mutate(true)}
				>
					{t("connect.approveAction")}
				</Button>
				<Button
					variant="outline"
					className="flex-1"
					disabled={decide.isPending}
					onClick={() => decide.mutate(false)}
				>
					{t("connect.denyAction")}
				</Button>
			</div>
		</div>
	);
}
