import { describe, expect, it } from "vitest";
import { speakable } from "@/components/manual/reader";

describe("read-aloud text", () => {
  it("spells document codes, turns arrows and dots into words and drops quotes and emoji", () => {
    expect(speakable("เปิด REQ-2026-0012 แล้วกด “จ่ายวัสดุ” 📖")).toBe("เปิด อาร์ อี คิว 2026 12 แล้วกด จ่ายวัสดุ");
    expect(speakable("ตั้งค่าระบบ → ข้อมูลบริษัท · โลโก้")).toBe("ตั้งค่าระบบ แล้วไปที่ ข้อมูลบริษัท, โลโก้");
    expect(speakable("JPG / PNG")).toBe("JPG หรือ PNG");
  });
});
