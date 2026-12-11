import type { ApproveCredentialInput } from "@spantail/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
	ConsentForm,
	ConsentSubject,
	requestedConsentScopes,
} from "@/components/consent-form";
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
import { authClient } from "@/lib/auth-client";
import { useDocumentTitle } from "@/lib/document-title";

/**
 * The verification page of the device authorization grant: a script app an
 * instance admin registered shows a code (and this page's URL, with the code
 * as `user_code`), and the person enters it, signs in, and approves the app
 * on the same consent form as any other OAuth client. It is separate from
 * `/connect`, where a machine signs in to send agent activity.
 */
export const Route = createFileRoute("/device")({
	validateSearch: (search: Record<string, unknown>): { user_code?: string } =>
		typeof search.user_code === "string" ? { user_code: search.user_code } : {},
	beforeLoad: async ({ location }) => {
		const { data } = await authClient.getSession();
		if (!data) {
			throw redirect({ to: "/login", search: { redirect: location.href } });
		}
	},
	component: DevicePage,
});

function DevicePage() {
	const { t } = useTranslation();
	const { user_code: userCode } = Route.useSearch();
	const navigate = Route.useNavigate();

	useDocumentTitle(`${t("consent.title")} | ${t("app.name")}`);

	return (
		<div className="flex min-h-svh flex-col items-center justify-center gap-6 p-4">
			<SpantailMark size={44} />
			<Card className="w-full max-w-sm">
				<CardHeader>
					<CardTitle className="font-heading text-xl">
						{t("consent.title")}
					</CardTitle>
					<CardDescription>{t("consent.description")}</CardDescription>
				</CardHeader>
				<CardContent>
					{userCode ? (
						<ApproveDevice key={userCode} userCode={userCode} />
					) : (
						<EnterCode
							onSubmit={(value) =>
								navigate({ search: { user_code: value.trim() } })
							}
						/>
					)}
				</CardContent>
			</Card>
		</div>
	);
}

function EnterCode({ onSubmit }: { onSubmit: (code: string) => void }) {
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
				<Label htmlFor="device-code">{t("device.codeLabel")}</Label>
				<Input
					id="device-code"
					value={value}
					onChange={(e) => setValue(e.target.value)}
					autoComplete="off"
					className="font-mono tracking-widest uppercase"
					required
				/>
			</div>
			<Button type="submit">{t("device.continueAction")}</Button>
		</form>
	);
}

function ApproveDevice({ userCode }: { userCode: string }) {
	const { t } = useTranslation();
	const navigate = Route.useNavigate();
	// Opening the code while signed in claims it for this person; only they
	// then see which app asks and for what.
	const request = useQuery({
		queryKey: ["device-authorization", userCode],
		queryFn: async () => {
			const { data, error } = await authClient.device({
				query: { user_code: userCode },
			});
			if (error) throw new Error(error.error_description);
			return data;
		},
		retry: false,
	});
	const clientId = request.data?.client_id ?? "";
	const client = useQuery({
		queryKey: ["oauth-client", clientId],
		queryFn: async () => {
			const { data, error } = await authClient.oauth2.publicClient({
				query: { client_id: clientId },
			});
			if (error) throw new Error(error.message);
			return data;
		},
		enabled: clientId !== "",
		retry: false,
	});
	const decide = useMutation({
		mutationFn: async (approval: ApproveCredentialInput | null) => {
			const requested = (request.data?.scope ?? "").split(" ");
			// The person may approve fewer scopes than the app asked for, and
			// chooses its access (Spantail's hook on the provider's approve
			// endpoint reads `scope` and `access`).
			const { error } = approval
				? await authClient.$fetch("/device/approve", {
						method: "POST",
						body: {
							userCode,
							scope: [
								...approval.scopes,
								...(requested.includes("offline_access")
									? ["offline_access"]
									: []),
							].join(" "),
							access: approval.access,
						},
					})
				: await authClient.device.deny({ userCode });
			if (error) throw new Error(error.message);
		},
	});

	if (decide.isSuccess) {
		return (
			<p className="text-sm">
				{decide.variables ? t("device.approved") : t("device.denied")}
			</p>
		);
	}
	if (request.isPending || (clientId !== "" && client.isPending)) {
		return <p className="text-muted-foreground text-sm">{t("app.loading")}</p>;
	}
	if (
		request.isError ||
		client.isError ||
		clientId === "" ||
		request.data?.status !== "pending"
	) {
		return (
			<div className="flex flex-col gap-4">
				<p className="text-destructive text-sm">{t("device.invalidCode")}</p>
				<Button variant="outline" onClick={() => navigate({ search: {} })}>
					{t("device.retryAction")}
				</Button>
			</div>
		);
	}

	return (
		<ConsentForm
			subject={
				<ConsentSubject
					name={client.data?.client_name ?? clientId}
					host={null}
				/>
			}
			scopes={requestedConsentScopes(request.data.scope)}
			deciding={decide.isPending}
			failed={decide.isError}
			onDecide={(approval) => decide.mutate(approval)}
		/>
	);
}
