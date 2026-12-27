import { describe, expect, it } from "vitest";
import { saveEmbeddedCopy } from "../src/core/converter";
import { Logger } from "../src/lib/logger";
import { normalizeSettings } from "../src/settings";
import { FakeApp, sampleBytes } from "./helpers";

describe("saveEmbeddedCopy", () => {
	const settings = normalizeSettings({ deleteSourceFiles: true, maxEmbedFileSizeKB: 1 });
	const logger = new Logger("test");

	it("embeds local images in another folder without touching source or existing Base64", async () => {
		const app = new FakeApp();
		const existing = "![old.png](data:image/png;base64,AQID)";
		const source = `![[photo.png]]\n${existing}`;
		const note = app.vault.addNote("notes/Report.md", source);
		const bytes = sampleBytes(32);
		app.vault.addBinary("notes/photo.png", bytes);
		app.vault.addNote("exports/other.md", "");
		const result = await saveEmbeddedCopy(app.asApp(), note, "exports", "Report_embed.md", settings, logger);
		expect(result.file.path).toBe("exports/Report_embed.md");
		expect(result.report.embedded).toBe(1);
		expect(result.remaining).toBe(0);
		expect(app.vault.contents.get(result.file.path)).toContain(existing);
		expect(app.vault.contents.get(result.file.path)).toContain("![notes/photo.png](data:image/png;base64,");
		expect(app.vault.contents.get(note.path)).toBe(source);
		expect(app.vault.binaries.get("notes/photo.png")).toEqual(bytes);
		expect(app.trashed).toEqual([]);
	});

	it("reports unconverted links and rejects a collision without modifying files", async () => {
		const app = new FakeApp();
		const source = "![[large.png]] ![[missing.png]] ![remote](https://example.com/photo.png) ![unsupported](x.tiff)";
		const note = app.vault.addNote("Report.md", source);
		app.vault.addBinary("large.png", sampleBytes(2048));
		const result = await saveEmbeddedCopy(app.asApp(), note, "/", "Report_embed.md", settings, logger);
		expect(result.remaining).toBe(4);
		expect(result.report.skipped).toBe(1);
		expect(result.report.failures).toHaveLength(1);
		expect(app.vault.contents.get(result.file.path)).toBe(source);
		await expect(saveEmbeddedCopy(app.asApp(), note, "/", "Report_embed.md", settings, logger)).rejects.toThrow("already exists");
		await expect(saveEmbeddedCopy(app.asApp(), note, "/", "Report.md", settings, logger)).rejects.toThrow("already exists");
		expect(app.vault.contents.get(note.path)).toBe(source);
	});
});
