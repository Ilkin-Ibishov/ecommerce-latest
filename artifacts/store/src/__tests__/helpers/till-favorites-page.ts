import React from "react";
import { render, fireEvent, screen, within } from "@testing-library/react";
import CounterPage from "@/pages/admin/CounterPage";
import { access, resetApi, type ProductId } from "./till-favorites-api";

// The till page as the favourites tests use it (#578), with the Azerbaijani texts.
export const SELLER = ["counter.view", "counter.manage"];
export const EDITOR = [...SELLER, "products.view", "products.manage"];
export const FIVE: ProductId[] = ["sam", "kagiz", "saat", "aciqca", "sabun"];
export const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Barkod və ya məhsul adı" });
export const section = () => screen.findByRole("region", { name: "Favoritlər" });
export const names = async () => within(await section()).getAllByRole("listitem").map((li) => li.textContent);
export const cart = () => screen.queryAllByLabelText<HTMLInputElement>("Miqdar"); // one per line of the cart
// As a browser does it: the button takes focus on mousedown unless the page prevents it.
export const tap = (el: HTMLElement) => {
  if (fireEvent.mouseDown(el)) el.focus();
  fireEvent.mouseUp(el);
  fireEvent.click(el);
};
export const tapFavorite = async (name: RegExp) => tap(within(await section()).getByRole("button", { name }));
/** TILL-1: once the receipt has a line, the favourites are a list of the left menu (rail and strip draw the same entries). */
export const tapFavoriteInMenu = async (name: RegExp) => {
  const [menu] = await screen.findAllByRole("group", { name: "Məhsul siyahıları" });
  tap(within(menu).getByRole("button", { name: "Favoritlər" }));
  tap(within(await screen.findByRole("region", { name: "Favoritlər" })).getByRole("button", { name }));
};
export const open = (favorites: ProductId[], keys = EDITOR, before = () => {}) => {
  resetApi(favorites);
  before();
  access.keys = keys;
  render(React.createElement(CounterPage));
};
export const openDialog = async () => {
  tap(await screen.findByRole("button", { name: "Favoritləri düzəlt" }));
  return within(await screen.findByRole("dialog", { name: "Favoritlər" }));
};
