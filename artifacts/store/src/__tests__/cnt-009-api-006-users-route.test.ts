// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k }) }));

import { userErrorKey } from "@/components/admin/user-error-key";
import { UserRoleControl } from "@/components/admin/UserRoleControl";
import messages from "@/lib/i18n/messages";

afterEach(() => cleanup());

describe("CNT-009: UserRoleControl error keys and admin demotion protection UI", () => {
  it("translates cannot_demote_admin across locales and disables role select for another admin", () => {
    const otherAdminId = "22222222-2222-4222-8222-222222222222";
    const actorId = "11111111-1111-4111-8111-111111111111";

    expect(userErrorKey("cannot_demote_admin")).toBe("Admin.Users.error.cannot_demote_admin");
    for (const loc of ["az", "en", "ru"] as const) {
      expect(messages[loc].Admin.Users.error.cannot_demote_admin).toBeTruthy();
    }

    render(
      React.createElement(UserRoleControl, {
        userId: otherAdminId,
        role: "admin",
        callerId: actorId,
        saving: false,
        onChangeRole: vi.fn(),
      }),
    );
    const select = screen.getByLabelText("Admin.Users.changeRole") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
  });
});
