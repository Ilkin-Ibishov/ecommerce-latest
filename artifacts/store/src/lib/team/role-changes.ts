import type { Permission } from "@workspace/common";
import {
  EDITOR_MODULES, SENSITIVE_KEYS, moduleLevel, type EditorModule, type ModuleLevel,
} from "@/lib/team/permission-catalog";

/**
 * #542 (S20): the changes that saving a role makes, in the owner's words: a section that moves between "does not
 * see", "views" and "manages", or a sensitive action that turns on or off. The confirmation for a role with members
 * lists these lines beside the members' names.
 */
export type RoleChangeLine =
  | { kind: "level"; module: EditorModule; from: ModuleLevel; to: ModuleLevel }
  | { kind: "on" | "off"; key: Permission };

export function roleChangeLines(before: readonly Permission[], after: readonly Permission[]): RoleChangeLine[] {
  const lines: RoleChangeLine[] = [];
  for (const module of EDITOR_MODULES) {
    const from = moduleLevel(before, module);
    const to = moduleLevel(after, module);
    if (from !== to) lines.push({ kind: "level", module, from, to });
  }
  for (const key of SENSITIVE_KEYS) {
    const was = before.includes(key);
    const is = after.includes(key);
    if (was !== is) lines.push({ kind: is ? "on" : "off", key });
  }
  return lines;
}

/** A line that takes something away (red in the dialog). */
export function isLoss(line: RoleChangeLine): boolean {
  return line.kind === "off" || (line.kind === "level" && line.to < line.from);
}
