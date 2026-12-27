import { FileSystemAdapter, Notice, Platform, type App, type TFile } from "obsidian";
import { prepareEmbeddedCopy, type EmbedReport } from "./converter";
import type { Logger } from "../lib/logger";
import type { ImageBakerSettings } from "../settings";

interface NativeSaveDialog {
	showSaveDialog(options: {
		title: string;
		defaultPath: string;
		filters: { name: string; extensions: string[] }[];
		showOverwriteConfirmation: boolean;
	}): Promise<{ canceled: boolean; filePath?: string }>;
}

interface ElectronRemote {
	dialog?: NativeSaveDialog;
}

interface NodeFileSystem {
	realpath(path: string): Promise<string>;
	writeFile(
		path: string,
		data: string,
		options: { encoding: "utf8"; flag: "wx" },
	): Promise<void>;
}

interface NodePath {
	sep: string;
	basename(path: string): string;
	dirname(path: string): string;
	isAbsolute(path: string): boolean;
	relative(from: string, to: string): string;
	resolve(...paths: string[]): string;
}

function loadDesktopFileServices(): {
	dialog: NativeSaveDialog;
	fs: NodeFileSystem;
	path: NodePath;
} {
	// Resolve Electron/Node only after the desktop check, so mobile never
	// evaluates modules that are unavailable there.
	const runtimeRequire = require;
	let remote: ElectronRemote | undefined;
	try {
		remote = runtimeRequire("@electron/remote") as ElectronRemote;
	} catch {
		// Older Obsidian desktop builds may expose Electron's remote module.
	}
	if (!remote?.dialog?.showSaveDialog) {
		try {
			remote = (runtimeRequire("electron") as { remote?: ElectronRemote }).remote;
		} catch {
			// A missing Electron bridge is reported below with a user-facing error.
		}
	}
	if (!remote?.dialog?.showSaveDialog) {
		throw new Error("The native Save As dialog is unavailable in this Obsidian desktop build.");
	}
	return {
		dialog: remote.dialog,
		fs: runtimeRequire("node:fs/promises") as NodeFileSystem,
		path: runtimeRequire("node:path") as NodePath,
	};
}

function isInsideVault(path: NodePath, vaultPath: string, candidatePath: string): boolean {
	const relative = path.relative(vaultPath, candidatePath);
	return relative === "" ||
		(!path.isAbsolute(relative) &&
			relative !== ".." &&
			!relative.startsWith(`..${path.sep}`));
}

function isExistingFileError(error: unknown): boolean {
	return typeof error === "object" && error !== null &&
		"code" in error && error.code === "EEXIST";
}

/**
 * Saves a new, self-contained Markdown copy outside the vault. The native
 * dialog starts with only a filename, so its initial location is the OS
 * default rather than the current note's directory.
 */
export async function saveEmbeddedCopyExternally(
	app: App,
	note: TFile,
	settings: ImageBakerSettings,
	logger: Logger,
): Promise<{ filePath: string; report: EmbedReport; remaining: number } | null> {
	if (!Platform.isDesktopApp) {
		throw new Error("Saving outside the vault is available in desktop Obsidian only.");
	}
	const adapter = app.vault.adapter;
	if (!(adapter instanceof FileSystemAdapter)) {
		throw new Error("Could not verify the vault location for an external save.");
	}
	const { dialog, fs, path } = loadDesktopFileServices();
	const vaultPath = await fs.realpath(adapter.getBasePath());
	let defaultPath = `${note.basename}_embed.md`;

	while (true) {
		const selection = await dialog.showSaveDialog({
			title: "Save note with embedded images",
			defaultPath,
			filters: [{ name: "Markdown", extensions: ["md"] }],
			showOverwriteConfirmation: true,
		});
		if (selection.canceled || !selection.filePath) {
			return null;
		}

		let filePath = path.resolve(selection.filePath);
		if (!filePath.toLowerCase().endsWith(".md")) {
			filePath += ".md";
		}
		const realDirectory = await fs.realpath(path.dirname(filePath));
		filePath = path.resolve(realDirectory, path.basename(filePath));
		if (isInsideVault(path, vaultPath, filePath)) {
			throw new Error("Choose a writable destination outside this Obsidian vault. No file was written.");
		}

		const prepared = await prepareEmbeddedCopy(app, note, settings, logger);
		try {
			// Exclusive creation is the final guard against overwriting a file
			// that appeared after the native dialog was confirmed.
			await fs.writeFile(filePath, prepared.content, {
				encoding: "utf8",
				flag: "wx",
			});
		} catch (error) {
			if (!isExistingFileError(error)) {
				throw error;
			}
			new Notice(
				"That file already exists. Choose a different filename in the Save As dialog.",
				5000,
			);
			defaultPath = filePath;
			continue;
		}
		return {
			filePath,
			report: prepared.report,
			remaining: prepared.remaining,
		};
	}
}
