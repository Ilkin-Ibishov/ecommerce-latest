import { describe, expect, it } from "vitest";
import { todayLabel } from "@/pages/admin/dashboard/TodayHeader";

describe("todayLabel", () => {
  it("formats day and month in Azerbaijani without weekday or ICU M12 fallback", () => {
    const date = new Date(2026, 11, 16); // 16 December 2026
    expect(todayLabel("az", date)).toBe("16 dekabr");
  });

  it("formats all Azerbaijani months in lowercase", () => {
    const expected = [
      "1 yanvar",
      "2 fevral",
      "3 mart",
      "4 aprel",
      "5 may",
      "6 iyun",
      "7 iyul",
      "8 avqust",
      "9 sentyabr",
      "10 oktyabr",
      "11 noyabr",
      "12 dekabr",
    ];
    expected.forEach((label, month) => {
      expect(todayLabel("az", new Date(2026, month, month + 1))).toBe(label);
    });
  });

  it("formats day and month without weekday for ru and en", () => {
    const date = new Date(2026, 11, 16);
    expect(todayLabel("ru", date)).toBe("16 декабря");
    expect(todayLabel("en", date)).toBe("December 16");
  });
});
