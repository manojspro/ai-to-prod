import { defineConfig } from "tsdown";

export default defineConfig([
	{
		entry: { index: "src/index.ts" },
		format: ["esm", "cjs"],
		platform: "neutral",
		fixedExtension: false,
		dts: true,
		sourcemap: true,
		target: "es2023",
		clean: false,
		treeshake: true,
	},
	{
		entry: { cli: "src/cli.ts" },
		format: ["esm"],
		platform: "node",
		fixedExtension: false,
		dts: false,
		sourcemap: false,
		target: "node22",
		clean: false,
		treeshake: true,
		banner: {
			js: "#!/usr/bin/env node",
		},
	},
]);
