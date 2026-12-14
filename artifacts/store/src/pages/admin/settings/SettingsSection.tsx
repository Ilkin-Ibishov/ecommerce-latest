import type { ReactNode } from "react";

/** One white settings panel with a plain heading (design D). */
export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <h2 className="text-base font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
      {children}
    </section>
  );
}
