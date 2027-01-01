/**
 * #943 A7: pages that are one form (a new or edited product, a new order or return, a role, a shop page). On a phone they
 * hide the bottom menu, so the form's own Save bar sits at the bottom and a stray tap can't leave the form.
 */
const FORM_ROUTES: readonly RegExp[] = [
  /^\/admin\/products\/new\/?$/,
  /^\/admin\/products\/[^/]+\/edit\/?$/,
  /^\/admin\/orders\/new\/?$/,
  /^\/admin\/returns\/new\/?$/,
  /^\/admin\/team\/roles\/[^/]+\/?$/,
  /^\/admin\/pages\/[^/]+\/edit\/?$/,
];

export function isFormRoute(location: string): boolean {
  const path = location.split(/[?#]/)[0];
  return FORM_ROUTES.some((re) => re.test(path));
}
