import fs from "node:fs";
import path from "node:path";
import { auditCode } from "../core/engine.js";
import { isScannableFile } from "./fs-scanner.js";

export interface HookResponse {
  readonly continue: true;
  readonly systemMessage?: string;
}

interface ExtractedToolPayload {
  readonly filePath?: string;
  readonly content?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function pickString(
  obj: Record<string, unknown> | null,
  keys: readonly string[],
): string | undefined {
  if (obj === null) {
    return undefined;
  }
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.length > 0) {
      return val;
    }
  }
  return undefined;
}

export function extractHookPayload(rawStdin: string): ExtractedToolPayload {
  if (rawStdin.trim().length === 0) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawStdin);
  } catch {
    return {};
  }

  const root = asRecord(parsed);
  if (root === null) {
    return {};
  }

  const toolCall = asRecord(root.toolCall);
  const args =
    asRecord(toolCall?.args) ??
    asRecord(root.tool_input) ??
    asRecord(root.input) ??
    root;

  const filePath = pickString(args, [
    "Path",
    "TargetFile",
    "target_file",
    "file_path",
    "filePath",
    "path",
  ]);

  const content = pickString(args, [
    "Content",
    "CodeContent",
    "content",
    "Replacement",
    "new_string",
    "ReplacementContent",
  ]);

  return {
    ...(filePath !== undefined ? { filePath } : {}),
    ...(content !== undefined ? { content } : {}),
  };
}

export function processHookInput(
  rawStdin: string,
  cwd: string = process.cwd(),
): HookResponse {
  const { filePath, content } = extractHookPayload(rawStdin);
  if (filePath === undefined || !isScannableFile(filePath)) {
    return { continue: true };
  }

  let source = content;
  const absPath = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(cwd, filePath);
  if (fs.existsSync(absPath)) {
    try {
      source = fs.readFileSync(absPath, "utf8");
    } catch {
      // Fall back to inline tool content if disk read fails
    }
  }

  if (source === undefined || source.length === 0) {
    return { continue: true };
  }

  const report = auditCode(source, filePath, {
    includeProjectChecks: false,
    minSeverity: "critical",
    ignoreTestFiles: true,
  });

  if (report.findings.length === 0) {
    return { continue: true };
  }

  const bullets = report.findings
    .slice(0, 5)
    .map(
      (f) =>
        `- [${f.id}] ${f.file}:${f.line} — ${f.title}. Fix: ${f.fixRecipe}`,
    )
    .join("\n");

  return {
    continue: true,
    systemMessage: `VibeToProd detected ${report.findings.length} CRITICAL production blocker(s) in ${filePath}:\n${bullets}`,
  };
}
