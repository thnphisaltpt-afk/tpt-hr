import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { releasesFrom } from "@/services/updater";

describe("in-app update", () => {
  const src = readFileSync("src/lib/version.ts", "utf8");
  it("lists the releases newer than the running version, newest first", () => {
    const all = releasesFrom(src, "80.4");
    expect(all.at(-1)!.version).toBe("80.5");
    expect(all.every((r) => r.title.length > 0)).toBe(true);
  });
  it("nothing when already on the newest", () => {
    const top = /version:\s*"([^"]+)"/.exec(src)![1];
    expect(releasesFrom(src, top)).toEqual([]);
  });
});
