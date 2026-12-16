import type { DateRangePreset, ReportTemplate } from "@spantail/core";
import { dateRangePresetSchema } from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeftIcon, CodeIcon, FileTextIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
	ConfirmDialog,
	Field,
	GridRow,
	RowMenu,
	SettingsCard,
	SettingsList,
	StatusPill,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { docsUrl } from "@/lib/docs";
import {
	BODY_DATA,
	BODY_FILTERS,
	filterText,
	START_FILTERS,
	startData,
} from "@/lib/template-insert";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/settings/templates")({
	component: TemplatesPage,
});

// Sentinel for the "not set" option: a Radix SelectItem cannot use an empty
// string value, and null is the wire/draft representation of an unset default.
const DATE_RANGE_NONE = "__none__";
const COLS = "minmax(0,1fr) 8rem 6.5rem 2.5rem";

interface TemplateDraft {
	name: string;
	description: string;
	body: string;
	nameTemplate: string;
	noteTemplate: string;
	defaultDateRange: DateRangePreset | null;
}

const EMPTY_DRAFT: TemplateDraft = {
	name: "",
	description: "",
	body: "",
	nameTemplate: "",
	noteTemplate: "",
	defaultDateRange: null,
};

function draftFrom(template: ReportTemplate): TemplateDraft {
	return {
		name: template.name,
		description: template.description ?? "",
		body: template.body,
		nameTemplate: template.nameTemplate ?? "",
		noteTemplate: template.noteTemplate ?? "",
		defaultDateRange: template.defaultDateRange,
	};
}

/** Its saved shape: empty optional text is no value. */
function inputFrom(draft: TemplateDraft) {
	const orNull = (value: string) => (value.trim() === "" ? null : value);
	return {
		name: draft.name.trim(),
		description: orNull(draft.description),
		body: draft.body,
		nameTemplate: orNull(draft.nameTemplate),
		noteTemplate: orNull(draft.noteTemplate),
		defaultDateRange: draft.defaultDateRange,
	};
}

function createInput(draft: TemplateDraft) {
	const input = inputFrom(draft);
	return {
		...input,
		description: input.description ?? undefined,
		nameTemplate: input.nameTemplate ?? undefined,
		noteTemplate: input.noteTemplate ?? undefined,
	};
}

// The list and the editor are two views of one page: the editor is not a
// dialog, because the body needs room.
function TemplatesPage() {
	// `undefined` = the list, `null` = a new template, a template = editing it.
	const [editing, setEditing] = useState<ReportTemplate | null | undefined>();
	if (editing !== undefined) {
		return (
			<TemplateEditor
				key={editing?.id ?? "new"}
				template={editing}
				onClose={() => setEditing(undefined)}
			/>
		);
	}
	return (
		<TemplateList
			onCreate={() => setEditing(null)}
			onEdit={(template) => setEditing(template)}
		/>
	);
}

function periodLabel(
	t: (key: string) => string,
	range: DateRangePreset | null,
): string {
	return range
		? t(`reports.range.${range}`)
		: t("settings.templates.periodNone");
}

function TemplateList({
	onCreate,
	onEdit,
}: {
	onCreate: () => void;
	onEdit: (template: ReportTemplate) => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [deleting, setDeleting] = useState<ReportTemplate | null>(null);
	const templates = useQuery({
		queryKey: ["report-templates"],
		queryFn: () => api.listReportTemplates(),
	});
	const invalidate = () =>
		queryClient.invalidateQueries({ queryKey: ["report-templates"] });
	const onError = (err: Error) => toast.error(err.message);

	const duplicate = useMutation({
		mutationFn: (template: ReportTemplate) =>
			api.createReportTemplate(
				createInput({
					...draftFrom(template),
					name: t("settings.templates.copyName", { name: template.name }),
				}),
			),
		onSuccess: invalidate,
		onError,
	});
	const setEnabled = useMutation({
		mutationFn: (v: { id: string; enabled: boolean }) =>
			api.updateReportTemplateState(v.id, { enabled: v.enabled }),
		onSuccess: invalidate,
		onError,
	});
	const makeDefault = useMutation({
		mutationFn: (id: string) => api.setDefaultReportTemplate(id),
		onSuccess: async () => {
			await invalidate();
			toast.success(t("settings.saved"));
		},
		onError,
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.deleteReportTemplate(id),
		onSuccess: async () => {
			await invalidate();
			setDeleting(null);
			toast.success(t("settings.templates.deleted"));
		},
		onError,
	});

	const rows = templates.data ?? [];
	return (
		<SettingsCard
			title={t("settings.templates.title")}
			description={t("settings.templates.description")}
			action={
				<Button size="sm" onClick={onCreate}>
					<PlusIcon />
					{t("settings.templates.new")}
				</Button>
			}
		>
			<SettingsList
				cols={COLS}
				labels={[
					t("settings.templates.template"),
					t("settings.templates.defaultPeriod"),
					t("settings.templates.status"),
					"",
				]}
			>
				{rows.map((template) => (
					<GridRow key={template.id} cols={COLS} muted={!template.enabled}>
						<span className="flex min-w-0 items-center gap-2 font-medium">
							<FileTextIcon className="text-muted-foreground size-[15px] shrink-0" />
							<button
								type="button"
								onClick={() => onEdit(template)}
								className="truncate hover:underline"
							>
								{template.name}
							</button>
							{template.isDefault && (
								<StatusPill tone="muted">
									{t("settings.templates.default")}
								</StatusPill>
							)}
						</span>
						<span className="text-muted-foreground">
							{periodLabel(t, template.defaultDateRange)}
						</span>
						<span>
							{template.enabled ? (
								<StatusPill tone="ok">
									{t("settings.templates.inUse")}
								</StatusPill>
							) : (
								<StatusPill tone="off">
									{t("settings.templates.hidden")}
								</StatusPill>
							)}
						</span>
						<span className="text-right">
							<RowMenu
								items={[
									{
										label: t("settings.templates.edit"),
										onSelect: () => onEdit(template),
									},
									{
										label: t("settings.templates.duplicate"),
										onSelect: () => duplicate.mutate(template),
									},
									!template.isDefault &&
										template.enabled && {
											label: t("settings.templates.makeDefault"),
											onSelect: () => makeDefault.mutate(template.id),
										},
									!template.isDefault && {
										label: template.enabled
											? t("settings.templates.hide")
											: t("settings.templates.useAgain"),
										onSelect: () =>
											setEnabled.mutate({
												id: template.id,
												enabled: !template.enabled,
											}),
									},
									"-",
									{
										label: t("settings.templates.delete"),
										danger: true,
										disabled: template.isDefault,
										hint: t("settings.templates.defaultFirst"),
										onSelect: () => setDeleting(template),
									},
								]}
							/>
						</span>
					</GridRow>
				))}
			</SettingsList>
			<ConfirmDialog
				open={Boolean(deleting)}
				onOpenChange={(open) => !open && setDeleting(null)}
				title={t("settings.templates.deleteTitle", { name: deleting?.name })}
				description={t("settings.templates.deleteDescription")}
				confirmLabel={t("settings.templates.deleteConfirm")}
				pending={remove.isPending}
				onConfirm={() => deleting && remove.mutate(deleting.id)}
			/>
		</SettingsCard>
	);
}

type TextField = "body" | "nameTemplate" | "noteTemplate";
/** What to put in, given the field's value and where its cursor is. */
type InsertText = (value: string, cursor: number) => string;

function TemplateEditor({
	template,
	onClose,
}: {
	template: ReportTemplate | null;
	onClose: () => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const initial = template ? draftFrom(template) : EMPTY_DRAFT;
	const [draft, setDraft] = useState<TemplateDraft>(initial);
	const [error, setError] = useState<string | null>(null);
	const refs = {
		body: useRef<HTMLTextAreaElement>(null),
		nameTemplate: useRef<HTMLInputElement>(null),
		noteTemplate: useRef<HTMLTextAreaElement>(null),
	};
	// Puts the cursor after what was inserted, once the menu has closed: until
	// then the menu takes the focus back.
	const restoreCursor = useRef<(() => void) | null>(null);
	const startItems = startData(t("reports.filter.allProjects"));
	const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

	const mutation = useMutation({
		mutationFn: () =>
			template
				? api.updateReportTemplate(template.id, inputFrom(draft))
				: api.createReportTemplate(createInput(draft)),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["report-templates"] });
			toast.success(t("settings.saved"));
			onClose();
		},
		onError: (err: Error) => setError(err.message),
	});

	/** Puts an item's text at the field's cursor, replacing any selection. */
	function insert(field: TextField, textAt: InsertText) {
		const el = refs[field].current;
		const value = draft[field];
		const start = el?.selectionStart ?? value.length;
		const end = el?.selectionEnd ?? value.length;
		const text = textAt(value, start);
		setDraft({
			...draft,
			[field]: value.slice(0, start) + text + value.slice(end),
		});
		restoreCursor.current = () => {
			el?.focus();
			el?.setSelectionRange(start + text.length, start + text.length);
		};
	}

	function onMenuClosed() {
		restoreCursor.current?.();
		restoreCursor.current = null;
	}

	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(e) => {
				e.preventDefault();
				mutation.mutate();
			}}
		>
			<button
				type="button"
				onClick={onClose}
				className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1.5 text-sm"
			>
				<ArrowLeftIcon className="size-3.5" />
				{t("settings.templates.back")}
			</button>
			<SettingsCard
				title={
					template
						? t("settings.templates.editTitle")
						: t("settings.templates.newTitle")
				}
			>
				<div className="grid max-w-md gap-4">
					<Field id="tpl-name" label={t("settings.templates.name")}>
						<Input
							id="tpl-name"
							autoFocus={!template}
							value={draft.name}
							onChange={(e) => setDraft({ ...draft, name: e.target.value })}
						/>
					</Field>
					<Field
						id="tpl-description"
						label={t("settings.templates.descriptionLabel")}
					>
						<Input
							id="tpl-description"
							value={draft.description}
							onChange={(e) =>
								setDraft({ ...draft, description: e.target.value })
							}
						/>
					</Field>
				</div>
			</SettingsCard>
			<SettingsCard
				title={t("settings.templates.body")}
				description={
					<>
						{t("settings.templates.bodyDescription", { braces: "{{ }}" })}{" "}
						<DocsLink>{t("settings.learnMore")}</DocsLink>
					</>
				}
			>
				<div className="flex flex-col gap-1.5">
					<FieldHead
						htmlFor="tpl-body"
						label={t("settings.templates.template")}
						data={BODY_DATA}
						filters={BODY_FILTERS}
						onPick={(textAt) => insert("body", textAt)}
						onClosed={onMenuClosed}
					/>
					<Textarea
						id="tpl-body"
						ref={refs.body}
						rows={16}
						spellCheck={false}
						className="min-h-80 font-mono text-[13px] leading-relaxed"
						value={draft.body}
						onChange={(e) => setDraft({ ...draft, body: e.target.value })}
					/>
				</div>
			</SettingsCard>
			<SettingsCard
				title={t("settings.templates.start")}
				description={t("settings.templates.startDescription")}
			>
				<div className="grid gap-5">
					<div className="flex flex-col gap-1.5">
						<FieldHead
							htmlFor="tpl-name-template"
							label={t("settings.templates.reportName")}
							data={startItems}
							filters={START_FILTERS}
							onPick={(textAt) => insert("nameTemplate", textAt)}
							onClosed={onMenuClosed}
						/>
						<Input
							id="tpl-name-template"
							ref={refs.nameTemplate}
							className="font-mono text-[13px]"
							placeholder={t("settings.templates.reportNamePlaceholder", {
								example: "{{ period.label }}",
							})}
							value={draft.nameTemplate}
							onChange={(e) =>
								setDraft({ ...draft, nameTemplate: e.target.value })
							}
						/>
					</div>
					<div className="flex flex-col gap-1.5">
						<FieldHead
							htmlFor="tpl-note-template"
							label={t("settings.templates.note")}
							data={startItems}
							filters={START_FILTERS}
							onPick={(textAt) => insert("noteTemplate", textAt)}
							onClosed={onMenuClosed}
						/>
						<Textarea
							id="tpl-note-template"
							ref={refs.noteTemplate}
							rows={3}
							className="font-mono text-[13px]"
							value={draft.noteTemplate}
							onChange={(e) =>
								setDraft({ ...draft, noteTemplate: e.target.value })
							}
						/>
					</div>
					<Field id="tpl-period" label={t("settings.templates.period")}>
						<Select
							value={draft.defaultDateRange ?? DATE_RANGE_NONE}
							onValueChange={(value) =>
								setDraft({
									...draft,
									defaultDateRange:
										value === DATE_RANGE_NONE
											? null
											: (value as DateRangePreset),
								})
							}
						>
							<SelectTrigger id="tpl-period" className="w-full max-w-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={DATE_RANGE_NONE}>
									{t("settings.templates.periodNone")}
								</SelectItem>
								{dateRangePresetSchema.options.map((preset) => (
									<SelectItem key={preset} value={preset}>
										{t(`reports.range.${preset}`)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</Field>
				</div>
			</SettingsCard>
			<div className="border-border bg-background/95 sticky bottom-4 flex items-center justify-end gap-3 rounded-xl border px-4 py-3 shadow-sm backdrop-blur">
				{error ? (
					<span className="text-destructive mr-auto text-xs">{error}</span>
				) : (
					dirty && (
						<span className="text-muted-foreground mr-auto text-xs">
							{t("settings.save.unsaved")}
						</span>
					)
				)}
				<Button type="button" variant="ghost" size="sm" onClick={onClose}>
					{t("settings.cancel")}
				</Button>
				<Button
					type="submit"
					size="sm"
					disabled={
						!draft.name.trim() ||
						!draft.body.trim() ||
						(template !== null && !dirty) ||
						mutation.isPending
					}
				>
					{template ? t("settings.save.save") : t("settings.createAction")}
				</Button>
			</div>
		</form>
	);
}

function DocsLink({
	children,
	className,
}: {
	children: React.ReactNode;
	className?: string;
}) {
	const { i18n } = useTranslation();
	return (
		<a
			href={docsUrl(i18n.language, "admin/editing-templates/", {
				en: "variables",
				ja: "変数",
			})}
			target="_blank"
			rel="noreferrer"
			className={cn(
				"text-foreground font-medium underline decoration-foreground/20 underline-offset-4",
				className,
			)}
		>
			{children}
		</a>
	);
}

/** A field's label, with the menu that puts report data in at the cursor. */
function FieldHead({
	htmlFor,
	label,
	data,
	filters,
	onPick,
	onClosed,
}: {
	htmlFor: string;
	label: string;
	data: typeof BODY_DATA;
	filters: typeof BODY_FILTERS;
	onPick: (textAt: InsertText) => void;
	onClosed: () => void;
}) {
	const { t } = useTranslation();
	return (
		<div className="flex items-end justify-between gap-2">
			<Label htmlFor={htmlFor}>{label}</Label>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button type="button" variant="ghost" size="sm">
						<CodeIcon />
						{t("settings.templates.insert")}
					</Button>
				</DropdownMenuTrigger>
				{/* Returning focus to the trigger would move the cursor out of the field. */}
				<DropdownMenuContent
					align="end"
					className="w-80"
					onCloseAutoFocus={(e) => {
						e.preventDefault();
						onClosed();
					}}
				>
					<DropdownMenuLabel className="text-muted-foreground text-xs">
						{t("settings.templates.data")}
					</DropdownMenuLabel>
					{data.map(({ labelKey, code, text }) => (
						<DropdownMenuItem
							key={labelKey}
							className="justify-between gap-4"
							onSelect={() => onPick(() => text)}
						>
							<span>{t(`settings.templates.dataNames.${labelKey}`)}</span>
							<code className="text-muted-foreground font-mono text-xs">
								{code}
							</code>
						</DropdownMenuItem>
					))}
					<DropdownMenuSeparator />
					<DropdownMenuLabel className="text-muted-foreground text-xs">
						{t("settings.templates.filters")}
					</DropdownMenuLabel>
					{filters.map((filter) => (
						<DropdownMenuItem
							key={filter.name}
							className="justify-between gap-4"
							onSelect={() =>
								onPick((value, cursor) => filterText(filter, value, cursor))
							}
						>
							<span>{t(`settings.templates.filterNames.${filter.name}`)}</span>
							<code className="text-muted-foreground font-mono text-xs">
								| {filter.name}
							</code>
						</DropdownMenuItem>
					))}
					<DropdownMenuSeparator />
					<div className="px-2 py-1.5 text-xs">
						<DocsLink>{t("settings.templates.allData")}</DocsLink>
					</div>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
