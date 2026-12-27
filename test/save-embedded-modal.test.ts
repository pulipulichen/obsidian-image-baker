import type { PluginManifest } from "obsidian";
import { beforeEach, describe, expect, it } from "vitest";
import ImageBakerPlugin from "../src/main";
import { SaveEmbeddedModal } from "../src/ui/save-embedded-modal";
import { FakeApp, flushPromises, sampleBytes } from "./helpers";
import { Notice as MockNotice, Setting as MockSetting, type Modal as MockModal } from "./mocks/obsidian";

const manifest = { id: "image-baker", name: "Image Baker" } as unknown as PluginManifest;

describe("SaveEmbeddedModal", () => {
	let app: FakeApp;
	let plugin: ImageBakerPlugin;

	beforeEach(async () => {
		MockNotice.reset();
		MockSetting.reset();
		app = new FakeApp();
		plugin = new ImageBakerPlugin(app.asApp(), manifest);
		await plugin.loadSettings();
	});

	it("defaults to source folder and filename, then permits another folder and name", async () => {
		app.vault.addBinary("notes/a.png", sampleBytes(32));
		const note = app.vault.addNote("notes/Report.md", "![[a.png]]");
		app.vault.addNote("exports/other.md", "");
		const modal = new SaveEmbeddedModal(app.asApp(), plugin, note);
		modal.open();
		const folder = MockSetting.instances.find((s) => s.name === "Save to folder")?.dropdowns[0];
		const filename = MockSetting.instances.find((s) => s.name === "Filename")?.texts[0];
		expect(folder?.value).toBe("notes");
		expect(filename?.value).toBe("Report_embed.md");
		await folder?.__change("exports");
		await filename?.__change("Copy.md");
		const mock = modal as unknown as MockModal;
		mock.contentEl.findAll("button")[0]?.onclick?.({});
		await flushPromises();
		expect(mock.closed).toBe(true);
		expect(app.vault.contents.get("exports/Copy.md")).toContain("data:image/png;base64,");
		expect(app.vault.contents.get(note.path)).toBe("![[a.png]]");
		expect(app.vault.binaries.has("notes/a.png")).toBe(true);
	});

	it("keeps the dialog open on collisions, permits retry, and warns of missing images", async () => {
		const note = app.vault.addNote("Report.md", "![[missing.png]]");
		app.vault.addNote("Report_embed.md", "existing");
		const modal = new SaveEmbeddedModal(app.asApp(), plugin, note);
		modal.open();
		const mock = modal as unknown as MockModal;
		const save = mock.contentEl.findAll("button")[0];
		save?.onclick?.({});
		await flushPromises();
		expect(mock.closed).toBe(false);
		expect(mock.contentEl.findAll("p").map((p) => p.text).join(" ")).toContain("already exists");
		expect(app.vault.contents.get("Report_embed.md")).toBe("existing");
		await MockSetting.instances.find((s) => s.name === "Filename")?.texts[0]?.__change("Retry.md");
		save?.onclick?.({});
		await flushPromises();
		expect(mock.closed).toBe(true);
		expect(MockNotice.messages.join(" ")).toContain("Warning");
		expect(app.vault.contents.get("Retry.md")).toBe("![[missing.png]]");
	});
});
