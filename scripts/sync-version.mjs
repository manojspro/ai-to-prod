import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const pkg = JSON.parse(
	fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
const version = pkg.version;

if (typeof version !== "string" || version.length === 0) {
	throw new Error("Missing valid version in package.json");
}

function updateJsonVersion(relPath, updater) {
	const absPath = path.join(root, relPath);
	const data = JSON.parse(fs.readFileSync(absPath, "utf8"));
	updater(data, version);
	fs.writeFileSync(absPath, `${JSON.stringify(data, null, "\t")}\n`, "utf8");
}

function updateTsConst(relPath, constName) {
	const absPath = path.join(root, relPath);
	const current = fs.readFileSync(absPath, "utf8");
	const regex = new RegExp(`(export const ${constName} = ")([^"]+)(";)`);
	if (!regex.test(current)) {
		throw new Error(`Could not find ${constName} in ${relPath}`);
	}
	const updated = current.replace(regex, `$1${version}$3`);
	fs.writeFileSync(absPath, updated, "utf8");
}

updateTsConst("src/index.ts", "VERSION");
updateTsConst("src/core/engine.ts", "CORE_VERSION");

for (const manifest of [
	".antigravity-plugin/plugin.json",
	".claude-plugin/plugin.json",
	".cursor-plugin/plugin.json",
	".codex-plugin/plugin.json",
	"gemini-extension.json",
]) {
	updateJsonVersion(manifest, (data, v) => {
		data.version = v;
	});
}

updateJsonVersion(".claude-plugin/marketplace.json", (data, v) => {
	if (data.metadata && typeof data.metadata === "object") {
		data.metadata.version = v;
	}
	if (Array.isArray(data.plugins)) {
		for (const plugin of data.plugins) {
			if (plugin && typeof plugin === "object") {
				plugin.version = v;
			}
		}
	}
});

console.log(`Synced all manifests and version constants to v${version}`);
