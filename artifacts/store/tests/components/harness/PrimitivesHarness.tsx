import { useState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { Money } from "@/components/ui/money";

/**
 * Slice P primitives in one browser-side harness: state lives here (Playwright CT cannot read callback
 * arguments back), and each value is mirrored into the DOM for the spec to assert.
 */
export function PrimitivesHarness() {
  const [pay, setPay] = useState<"cash" | "card" | "debt" | null>("card");
  const [on, setOn] = useState(false);
  return (
    <div className="p-4 space-y-4">
      <button type="button">before</button>
      <SegmentedControl
        aria-label="Payment"
        size="touch"
        value={pay}
        onValueChange={setPay}
        options={[
          { value: "cash", label: "Cash" },
          { value: "card", label: "Card" },
          { value: "debt", label: "Debt" },
        ]}
      />
      <output data-testid="pay">{pay ?? "none"}</output>
      <Switch label="Allow debt" checked={on} onCheckedChange={setOn} />
      <output data-testid="on">{String(on)}</output>
      <Field label="Tendered" hint="Cash given">
        <Input size="touch" inputMode="decimal" />
      </Field>
      <Field label="Dense">
        <Input />
      </Field>
      <Money value={12.5} data-testid="money" />
    </div>
  );
}
