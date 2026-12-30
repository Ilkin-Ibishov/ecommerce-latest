import { fireEvent, waitFor, screen, within } from "@testing-library/react";
import { expect } from "vitest";

// The till page in tests, driven as the seller does it: products to scan, and one cart line's quantity and discount.
// The page runs with the Azerbaijani texts, so the names below are the az dictionary's.
const item = (id: string, title: string, price: number, over: object = {}) => ({
  variant_id: id, sku: id, title, image: null, options: [], price, on_hand: 50, available: 50, reserved_quantity: 0,
  pack_quantity: 1, reservations: [], box_parts: null, ...over,
});
export const stock: Record<string, object> = {
  vaza: item("v1", "Vaza", 100), sam: item("v2", "Şam", 10),
  qutu: item("v3", "Yeni il qutusu", 65, { box_parts: [{ title: "Şam", quantity: 1 }] }),
};
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
export const lines = () => screen.queryAllByRole("listitem").filter((li) => within(li).queryByLabelText("Miqdar") !== null);
export const lineOf = (title: string) => lines().find((li) => li.textContent!.includes(title))!;
export const scan = async (code: string) => {
  const box = screen.getByRole("textbox", { name: "Barkod və ya məhsul adı" }) as HTMLInputElement;
  fireEvent.change(box, { target: { value: code } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(box.value).toBe(""));
  // The new line can be on the page before its effects have run. One of them resets the quantity field, so on a busy
  // machine it wiped the quantity a test typed next. A state change makes React run the waiting effects first.
  fireEvent.change(box, { target: { value: "-" } });
  fireEvent.change(box, { target: { value: "" } });
};
export const open = (title: string) => {
  // "Endirim" before a discount, or the chip that says it ("Endirim 10% · −3.00 AZN").
  const opener = within(lineOf(title)).queryByRole("button", { name: /^Endirim(?!i)/ });
  if (opener) fireEvent.click(opener);
};
export const field = (title: string) => within(lineOf(title)).getByRole("textbox", { name: "Endirim" }) as HTMLInputElement;
export const unit = (title: string) => within(lineOf(title)).getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true")?.textContent;
// Types a discount and leaves the control, as Enter does.
export const discount = (title: string, value: string, unit: "%" | "AZN" = "%") => {
  open(title);
  fireEvent.change(field(title), { target: { value } });
  if (unit === "AZN") fireEvent.click(within(lineOf(title)).getByRole("radio", { name: "AZN" }));
  else fireEvent.blur(field(title));
};
export const setQuantity = (title: string, q: number) => {
  const input = within(lineOf(title)).getByLabelText("Miqdar");
  fireEvent.change(input, { target: { value: String(q) } });
  fireEvent.blur(input);
};
export const complete = () => screen.getByRole("button", { name: "Tamamla" }) as HTMLButtonElement;

/** Answers the till's own requests; a posted sale goes to `onSale`. */
export const tillApi = (zeroAllowed: () => boolean, onSale: (body: string) => Response) =>
  async (url: string, init?: { method?: string; body?: string }): Promise<Response> => {
    if (url.endsWith("/counter/lookup")) return json({ items: [stock[JSON.parse(init!.body as string).q]] });
    if (url.includes("/counter/settings")) return json({ allow_zero_price_sale: zeroAllowed() });
    if (url.endsWith("/withdraw")) return json({ status: "voided" });
    if (url.endsWith("/counter/sales") && init?.method === "POST") return onSale(init.body!);
    return json({ items: [] });
  };
