import type { Me } from "@spantail/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PersonAvatar } from "@/components/person-avatar";
import { Field, SettingsCard } from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import {
	Command,
	CommandEmpty,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/settings/profile")({
	component: ProfilePage,
});

function ProfilePage() {
	return (
		<>
			<YouCard />
			<DisplayCard />
			<TimezoneCard />
		</>
	);
}

// Avatars are normalized client-side to a small square so storage and transfer
// stay tiny regardless of the source image.
const AVATAR_SIZE = 256;

/** Center-crops to a square and re-encodes as a 256px WebP for upload. */
async function toAvatarBlob(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	try {
		const canvas = document.createElement("canvas");
		canvas.width = AVATAR_SIZE;
		canvas.height = AVATAR_SIZE;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("canvas unsupported");
		const side = Math.min(bitmap.width, bitmap.height);
		const sx = (bitmap.width - side) / 2;
		const sy = (bitmap.height - side) / 2;
		ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
		return await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob(
				(blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))),
				"image/webp",
				0.85,
			);
		});
	} finally {
		bitmap.close();
	}
}

/** Who you are: your picture (yours to change), name and email. */
function YouCard() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const inputRef = useRef<HTMLInputElement>(null);
	const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => api.me() });

	const uploadMutation = useMutation({
		mutationFn: async (file: File) =>
			api.updateAvatar(await toAvatarBlob(file)),
		onSuccess: (updated) => {
			queryClient.setQueryData<Me>(["me"], updated);
			void queryClient.invalidateQueries({ queryKey: ["me"] });
			toast.success(t("settings.saved"));
		},
		onError: () => toast.error(t("settings.profile.photoError")),
	});
	const removeMutation = useMutation({
		mutationFn: () => api.removeAvatar(),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["me"] });
			toast.success(t("settings.profile.photoRemoved"));
		},
		onError: () => toast.error(t("errors.generic")),
	});
	const busy = uploadMutation.isPending || removeMutation.isPending;
	const user = me?.user;

	function onPick(event: React.ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		// Allow re-selecting the same file later by clearing the input.
		event.target.value = "";
		if (!file) return;
		if (!file.type.startsWith("image/")) {
			toast.error(t("settings.profile.photoError"));
			return;
		}
		uploadMutation.mutate(file);
	}

	return (
		<SettingsCard title={t("settings.profile.you")}>
			<div className="flex flex-wrap items-center gap-4">
				<PersonAvatar
					name={user?.name ?? "?"}
					imageUrl={user?.imageUrl}
					size={56}
				/>
				<div className="min-w-0 flex-1">
					<p className="truncate font-medium">{user?.name}</p>
					<p className="text-muted-foreground truncate text-sm">
						{user?.email}
					</p>
				</div>
				<div className="flex gap-2">
					{user?.imageUrl && (
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => removeMutation.mutate()}
						>
							{t("settings.profile.photoRemove")}
						</Button>
					)}
					<Button
						variant="outline"
						size="sm"
						disabled={busy}
						onClick={() => inputRef.current?.click()}
					>
						{t("settings.profile.photoUpload")}
					</Button>
				</div>
				<input
					ref={inputRef}
					type="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					className="hidden"
					onChange={onPick}
				/>
			</div>
			<p className="text-muted-foreground mt-3 text-xs">
				{t("settings.profile.photoHint")}
			</p>
		</SettingsCard>
	);
}

// Language names are shown in their own script regardless of the active locale,
// so they are constants rather than translated strings.
const LANGUAGES = [
	{ value: "ja", label: "日本語" },
	{ value: "en", label: "English" },
];

// Swatch colours for the theme preview tiles. Inline so each tile renders its
// own palette regardless of the active theme. The system tile splits into both.
const LIGHT = { bg: "#ffffff", fg: "#18181b", line: "#e4e4e7" } as const;
const DARK = { bg: "#18181b", fg: "#fafafa", line: "#3f3f46" } as const;

const THEMES = [
	{ id: "system", labelKey: "settings.profile.themeSystem", split: true },
	{ id: "light", labelKey: "settings.profile.themeLight", ...LIGHT },
	{ id: "dark", labelKey: "settings.profile.themeDark", ...DARK },
] as const;

// The bottom-anchored bars of a swatch tile (or one half of the system tile).
function SwatchBars({
	bg,
	fg,
	className,
}: {
	bg: string;
	fg: string;
	className?: string;
}) {
	return (
		<div
			className={cn("flex h-full items-end gap-1.5 p-2", className)}
			style={{ background: bg }}
		>
			<div
				className="h-2 flex-1 rounded-full"
				style={{ background: fg, opacity: 0.85 }}
			/>
			<div
				className="h-2 w-4 rounded-full"
				style={{ background: fg, opacity: 0.35 }}
			/>
		</div>
	);
}

/** Language and theme: kept in this browser only, applied at once. */
function DisplayCard() {
	const { t, i18n } = useTranslation();
	const { theme, setTheme } = useTheme();
	// next-themes resolves the stored theme only after mount; render a stable
	// value until then to avoid a hydration/control mismatch.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);

	return (
		<SettingsCard
			title={t("settings.profile.display")}
			description={t("settings.profile.displayDescription")}
		>
			<div className="flex flex-col gap-5">
				<Field id="language-select" label={t("settings.profile.language")}>
					<Select
						value={i18n.language.startsWith("ja") ? "ja" : "en"}
						onValueChange={(value) => {
							void i18n.changeLanguage(value);
							toast.success(i18n.getFixedT(value)("settings.saved"));
						}}
					>
						<SelectTrigger id="language-select" className="w-full max-w-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{LANGUAGES.map((lang) => (
								<SelectItem key={lang.value} value={lang.value}>
									{lang.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</Field>
				<div className="flex flex-col gap-1.5">
					<span className="text-sm font-medium">
						{t("settings.profile.theme")}
					</span>
					<div className="grid max-w-md grid-cols-3 gap-3">
						{THEMES.map((option) => {
							const selected = mounted && theme === option.id;
							return (
								<button
									key={option.id}
									type="button"
									aria-pressed={selected}
									onClick={() => {
										setTheme(option.id);
										toast.success(t("settings.saved"));
									}}
									className={cn(
										"flex flex-col gap-2 rounded-lg border p-2 text-left text-sm transition-colors",
										selected
											? "border-foreground ring-foreground ring-1"
											: "border-border hover:bg-accent",
									)}
								>
									{"split" in option ? (
										<div className="border-border flex h-12 overflow-hidden rounded-md border">
											<SwatchBars
												className="flex-1"
												bg={LIGHT.bg}
												fg={LIGHT.fg}
											/>
											<SwatchBars
												className="flex-1"
												bg={DARK.bg}
												fg={DARK.fg}
											/>
										</div>
									) : (
										<div
											className="h-12 overflow-hidden rounded-md"
											style={{ border: `1px solid ${option.line}` }}
										>
											<SwatchBars bg={option.bg} fg={option.fg} />
										</div>
									)}
									<span className="flex items-center justify-between gap-1">
										{t(option.labelKey)}
										{selected && <CheckIcon className="size-3.5 shrink-0" />}
									</span>
								</button>
							);
						})}
					</div>
				</div>
			</div>
		</SettingsCard>
	);
}

/** Every IANA time zone the browser knows, UTC first. */
function allTimezones(): string[] {
	const zones = Intl.supportedValuesOf("timeZone");
	return zones.includes("UTC") ? zones : ["UTC", ...zones];
}

/** A zone's offset from UTC today, e.g. "UTC+9" or "UTC−5". */
function utcOffset(zone: string): string {
	try {
		const name = new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			timeZoneName: "shortOffset",
		})
			.formatToParts(new Date())
			.find((part) => part.type === "timeZoneName")?.value;
		if (!name || name === "GMT") return "UTC";
		return name.replace("GMT", "UTC").replace("-", "−");
	} catch {
		return "";
	}
}

/**
 * Timezone is per-user, server-persisted state (unlike language and theme,
 * which are browser-local) because the server computes local dates on
 * ingest. Choosing a zone saves it at once; unset means UTC.
 */
function TimezoneCard() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const value = me.data?.user.timezone ?? "UTC";
	const [open, setOpen] = useState(false);
	const zones = useMemo(
		() => allTimezones().map((zone) => ({ zone, offset: utcOffset(zone) })),
		[],
	);

	const mutation = useMutation({
		mutationFn: (timezone: string) =>
			api.updateAccountPreferences({ timezone }),
		onSuccess: (updated) => {
			queryClient.setQueryData<Me>(["me"], updated);
			void queryClient.invalidateQueries({ queryKey: ["me"] });
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => toast.error(err.message),
	});

	return (
		<SettingsCard
			title={t("settings.profile.timezone")}
			description={t("settings.profile.timezoneDescription")}
		>
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger asChild>
					<Button
						variant="outline"
						role="combobox"
						aria-expanded={open}
						aria-label={t("settings.profile.timezone")}
						disabled={!me.data || mutation.isPending}
						className="h-9 w-full max-w-sm justify-between font-normal"
					>
						<span className="truncate">
							{value}
							<span className="text-muted-foreground ml-2">
								{utcOffset(value)}
							</span>
						</span>
						<ChevronsUpDownIcon className="text-muted-foreground size-3.5" />
					</Button>
				</PopoverTrigger>
				<PopoverContent
					align="start"
					className="w-(--radix-popover-trigger-width) p-0"
				>
					<Command>
						<CommandInput placeholder={t("settings.profile.timezoneSearch")} />
						<CommandList className="max-h-64">
							<CommandEmpty>{t("settings.profile.timezoneNone")}</CommandEmpty>
							{zones.map(({ zone, offset }) => (
								<CommandItem
									key={zone}
									value={`${zone} ${offset}`}
									onSelect={() => {
										setOpen(false);
										if (zone !== value) mutation.mutate(zone);
									}}
									className={cn(
										"justify-between",
										zone === value && "font-medium",
									)}
								>
									<span className="truncate">{zone}</span>
									<span className="text-muted-foreground shrink-0 text-xs tabular-nums">
										{offset}
									</span>
								</CommandItem>
							))}
						</CommandList>
					</Command>
				</PopoverContent>
			</Popover>
		</SettingsCard>
	);
}
