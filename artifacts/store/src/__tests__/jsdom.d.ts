/**
 * The part of jsdom's API that landing-render.test.ts uses. jsdom ships no types and @types/jsdom is not installed,
 * so without this the test file cannot be type-checked (#474). Add a member here only when a test uses it.
 */
declare module "jsdom" {
  export interface ConstructorOptions {
    runScripts?: "dangerously" | "outside-only";
    url?: string;
  }
  export class JSDOM {
    constructor(html?: string, options?: ConstructorOptions);
    readonly window: Window & typeof globalThis;
  }
}
