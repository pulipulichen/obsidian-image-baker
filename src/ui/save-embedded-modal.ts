import { Modal, Notice, Setting, TFolder, type App, type TFile } from "obsidian";
import { formatEmbedReport, saveEmbeddedCopy } from "../core/converter";
import type ImageBakerPlugin from "../main";

export class SaveEmbeddedModal extends Modal {
	private folder: string;
	private filename: string;
	private running = false;

	constructor(app: App, private readonly plugin: ImageBakerPlugin, private readonly note: TFile) {
		super(app);
		this.folder = note.parent?.path ?? "/";
		this.filename = `${note.basename}_embed.md`;
	}

	override onOpen(): void {
		this.titleEl.setText("Save note with embedded images");
		const { contentEl } = this;
		contentEl.empty();
		new Setting(contentEl)
			.setName("Save to folder")
			.addDropdown((dropdown) => {
				dropdown.addOption("/", "/ (Vault root)");
				const folders = this.app.vault.getAllLoadedFiles()
					.filter((file): file is TFolder => file instanceof TFolder && file.path !== "/")
					.sort((a, b) => a.path.localeCompare(b.path));
				for (const folder of folders) {
					dropdown.addOption(folder.path, folder.path);
				}
				dropdown.setValue(this.folder).onChange((value) => { this.folder = value; });
			});
		new Setting(contentEl)
			.setName("Filename")
			.addText((text) => text.setValue(this.filename).onChange((value) => { this.filename = value; }));
		contentEl.createEl("p", { text: "The original note and all attachments will remain unchanged." });
		const status = contentEl.createEl("p");
		const buttons = contentEl.createEl("div", { cls: "modal-button-container" });
		const save = buttons.createEl("button", { text: "Save", cls: "mod-cta" });
		const cancel = buttons.createEl("button", { text: "Cancel" });
		cancel.onclick = () => this.close();
		save.onclick = () => {
			if (this.running) return;
			this.running = true;
			save.disabled = true;
			cancel.disabled = true;
			status.setText("Embedding images...");
			void this.save().then(() => this.close()).catch((error: unknown) => {
				status.setText(error instanceof Error ? error.message : String(error));
			}).finally(() => {
				this.running = false;
				save.disabled = false;
				cancel.disabled = false;
			});
		};
	}

	private async save(): Promise<void> {
		const { file, report, remaining } = await saveEmbeddedCopy(
			this.app, this.note, this.folder, this.filename, this.plugin.settings, this.plugin.logger,
		);
		const summary = `Saved "${file.path}". ${formatEmbedReport(report)}`;
		if (remaining > 0 || report.skipped > 0 || report.failures.length > 0) {
			new Notice(`${summary} Warning: ${remaining} image or other embed link(s) remain unchanged (unsupported, external, missing or too large). Verify links in the new folder. ${report.failures.join("; ")}`, 0);
		} else {
			new Notice(summary);
		}
	}
}
