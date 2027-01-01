// #85: types for two-speed.mjs (its tests are TypeScript: apps/web/src/repo/twoSpeed85.test.ts).
export type Kind = "docs" | "version" | "code";
export interface Need {
  result: string;
  outputs?: Record<string, string>;
}
export const STATUS_CONTEXT: string;
export const NIGHTLY_LABEL: string;
export function classify(paths: string[], versionOnly: (path: string) => boolean): Kind;
export function diffKind(x: {
  event: string;
  base: string | undefined;
  paths: string[];
  versionOnly: (path: string) => boolean;
}): Kind;
export function onlyVersionChanged(before: string, after: string): boolean;
export function lanes(x: { event: string; draft: boolean; kind: string }): {
  full: boolean;
  look: boolean;
  reason: string;
};
export function gateState(x: { event: string; draft: boolean; needs: Record<string, Need> }): {
  state: "success" | "pending" | "failure";
  description: string;
};
export type NightlyAction =
  | { kind: "create"; title: string; body: string }
  | { kind: "comment"; issue: number; body: string }
  | { kind: "none" };
export function nightlyAction(x: {
  needs: Record<string, Need>;
  openIssue: number | null;
  sha: string;
  runUrl: string;
}): NightlyAction & { body?: string; title?: string };
export function staleCacheFiles(files: string[], keep: Set<string>): string[];
