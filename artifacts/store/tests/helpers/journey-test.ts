import { test as base, expect, _android, webkit, type BrowserContext, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";

/**
 * The `test` of the journey specs. In CI and locally it is Playwright's own. In the weekly real-device run
 * (.github/workflows/journeys-real-devices.yml) `LT_PLATFORM` is set and the journey's own persona (the `page` and
 * `context` fixtures) walks on a real phone in the LambdaTest cloud; the other people in the journey (the owner's desk
 * through `openAs`) stay in the runner's local Chromium. The phone reaches the runner's local stack through the
 * LambdaTest tunnel, so the run never touches the hosted test or production data.
 */
const platform = process.env.LT_PLATFORM as "android" | "ios" | undefined;

function capabilities(name: string) {
  return {
    "LT:Options": {
      platformName: platform,
      deviceName: process.env.LT_DEVICE,
      platformVersion: process.env.LT_OS_VERSION,
      isRealMobile: true,
      build: process.env.LT_BUILD ?? "Satio journeys",
      name,
      user: process.env.LT_USERNAME,
      accessKey: process.env.LT_ACCESS_KEY,
      tunnel: true,
      tunnelName: process.env.LT_TUNNEL_NAME,
      network: true,
      video: true,
      console: true,
    },
  };
}

async function openRealDevice(name: string, options: BrowserContextOptions): Promise<{ context: BrowserContext; close: () => Promise<void> }> {
  const endpoint = `wss://cdp.lambdatest.com/playwright?capabilities=${encodeURIComponent(JSON.stringify(capabilities(name)))}`;
  try {
    if (platform === "android") {
      const device = await _android.connect(endpoint);
      await device.shell("am force-stop com.android.chrome");
      const context = await device.launchBrowser(options);
      return { context, close: async () => { await context.close(); await device.close(); } };
    }
    const browser = await webkit.connect(endpoint);
    const context = await browser.newContext(options);
    return { context, close: () => browser.close() };
  } catch (err) {
    // The endpoint holds the access key; Playwright's error repeats it, so it never leaves this function.
    const why = (err instanceof Error ? err.message : String(err)).replaceAll(endpoint, "<lambdatest endpoint>");
    throw new Error(`LambdaTest ${platform} ${process.env.LT_DEVICE ?? ""}: ${why.split("\n")[0]}`);
  }
}

/** Tells LambdaTest whether the test passed, so the session list shows it. */
async function reportStatus(page: Page, passed: boolean, remark: string): Promise<void> {
  const action = { action: "setTestStatus", arguments: { status: passed ? "passed" : "failed", remark } };
  await page.evaluate(() => undefined, `lambdatest_action: ${JSON.stringify(action)}`).catch(() => undefined);
}

/** Journeys walk several people through many screens: they get two minutes, not the suite's default one. */
const journey = base.extend<{ journeyTimeout: void }>({
  journeyTimeout: [async ({}, use, testInfo) => { testInfo.setTimeout(120_000); await use(); }, { auto: true }],
});

type Remote = { context: BrowserContext; close: () => Promise<void> };

export const test: typeof journey = platform
  ? journey.extend<{ remote: Remote }>({
      remote: async ({ baseURL, contextOptions }, use, testInfo) => {
        const remote = await openRealDevice(testInfo.titlePath.slice(1).join(" › "), { ...contextOptions, baseURL });
        await use(remote);
        await remote.close();
      },
      context: async ({ remote }, use) => use(remote.context),
      page: async ({ remote }, use, testInfo) => {
        const page = await remote.context.newPage();
        await use(page);
        await reportStatus(page, testInfo.status === testInfo.expectedStatus, testInfo.error?.message?.split("\n")[0] ?? "");
      },
    })
  : journey;

export { expect };

/** Short checks of open issues inside `knownBug`, once the page around them has loaded. */
export const finding = expect.configure({ timeout: 1_000 });

/** The value a definition list (`<dl>`) gives for `term`. */
export const termValue = (scope: Locator, term: string) =>
  scope.locator("dt").filter({ hasText: new RegExp(`^${term}$`) }).locator("xpath=following-sibling::dd[1]");
