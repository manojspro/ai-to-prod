import { runCli } from "./cli/run.js";

const exitCode = runCli(process.argv.slice(2));
process.exitCode = exitCode;
