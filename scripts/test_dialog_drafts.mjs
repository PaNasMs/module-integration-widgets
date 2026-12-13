import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const frontend = resolve(
  process.env.FRONTEND_PACKAGE ?? resolve(root, "../../frontend/package.json"),
);
const frontendRoot = dirname(frontend);
const require = createRequire(frontend);
const { chromium, expect } = require("@playwright/test");
const { createServer } = await import(pathToFileURL(require.resolve("vite")).href);
const { default: react } = await import(
  pathToFileURL(require.resolve("@vitejs/plugin-react")).href,
);
const { default: tailwind } = await import(
  pathToFileURL(require.resolve("@tailwindcss/vite")).href,
);
const aliases = Object.entries({
  "@fixture/sdk": "src/app/module-sdk.ts",
  "@fixture/registry": "src/app/module-registry.ts",
  "@fixture/i18n": "src/i18n/index.ts",
  "@fixture/style": "src/style.css",
  "@fixture/design": "src/design-system.css",
  "@fixture/home": "src/home/components.css",
}).map(([find, path]) => ({ find, replacement: resolve(frontendRoot, path) }));
for (const name of ["react/jsx-runtime", "react-dom/client", "react", "@tanstack/react-query"])
  aliases.push({
    find: new RegExp("^" + name + "$"),
    replacement: require.resolve(name),
  });
const server = await createServer({
  configFile: false,
  root,
  plugins: [react(), tailwind()],
  resolve: { alias: aliases },
  server: {
    host: "127.0.0.1",
    port: 15187,
    strictPort: true,
    fs: { allow: [root, frontendRoot] },
  },
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/opt/google/chrome/chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const errors = [];

try {
  for (const lang of ["en", "ru", "uk"]) {
    const t = JSON.parse(await readFile(resolve(root, "frontend/locales/" + lang + ".json"), "utf8"));
    const page = await browser.newPage({ viewport: { width: 320, height: 900 } });
    await page.goto("http://127.0.0.1:15187/tests/dialog-drafts.html?picker&lang=" + lang);
    const select = page.getByRole("combobox");
    const empty = page.getByText(t.noConnections);
    const retry = page.getByRole("button", { name: t.retry });
    await expect(page.getByText(t.readLoading)).toBeVisible();
    await expect(select).toBeDisabled();
    await expect(empty).toHaveCount(0);
    await page.evaluate(() => window.integrationWidgetFixture.release());
    await expect(retry).toBeVisible();
    await expect(empty).toHaveCount(0);
    await page.evaluate(() => { window.integrationWidgetFixture.read = "ready"; });
    await retry.press("Enter");
    await expect(select).toBeEnabled();
    await expect(select).toContainText("Fixture Proxmox");
    const refresh = (read) => page.evaluate((mode) => {
      const fixture = window.integrationWidgetFixture;
      fixture.read = mode;
      return fixture.refresh();
    }, read);
    await refresh("fail");
    await expect(select).toBeDisabled();
    await expect(select).toContainText("Fixture Proxmox");
    await expect(empty).toHaveCount(0);
    await refresh("empty");
    await expect(empty).toBeVisible();
    await page.close();
  }
  for (const width of [320, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(`http://127.0.0.1:15187/tests/dialog-drafts.html?theme=light&surface=solid`);
    await expect(page.getByRole("heading", { name: "Connections", exact: true })).toBeVisible();
    const edits = page.getByRole("button", { name: "Edit connection", exact: true });
    await expect(edits).toHaveCount(1);

    await edits.click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Name")).toHaveValue("Fixture Proxmox");
    await expect(dialog.getByLabel("Service URL")).toHaveValue("https://proxmox.example.test");
    await dialog.locator(".modal-footer").getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Discard unsaved changes?", exact: true })).toHaveCount(0);

    await edits.click();
    dialog = page.getByRole("dialog");
    const secret = dialog.getByLabel("Token or password");
    await secret.fill("synthetic-widget-secret");
    await dialog.locator(".modal-footer").getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Discard unsaved changes?", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Keep editing", exact: true }).click();
    await expect(secret).toHaveValue("synthetic-widget-secret");
    await dialog.locator(".modal-footer").getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Discard changes", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await edits.click();
    dialog = page.getByRole("dialog");
    const revertedSecret = dialog.getByLabel("Token or password");
    await revertedSecret.fill("synthetic-widget-secret");
    await revertedSecret.fill("");
    await dialog.locator(".modal-footer").getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Discard unsaved changes?", exact: true })).toHaveCount(0);

    assert.deepEqual(await page.evaluate(() => window.integrationWidgetFixture.writes), []);
    await page.close();
  }
  for (const lang of ["en", "ru", "uk"]) {
    const t = JSON.parse(await readFile(resolve(root, "frontend/locales/" + lang + ".json"), "utf8"));
    for (const theme of ["light", "dark"]) for (const surface of ["solid", "glass"]) {
      const page = await browser.newPage({ viewport: { width: theme === "light" ? 1440 : 320, height: 900 } });
      await page.goto("http://127.0.0.1:15187/tests/dialog-drafts.html?" + new URLSearchParams({ lang, theme, surface }));
      page.setDefaultTimeout(5000);
      const toasts = [];
      await page.exposeFunction("recordToast", (message) => toasts.push(message));
      await page.evaluate(() => window.addEventListener("panasms:toast", (e) => window.recordToast(e.detail)));
      const dialog = page.getByRole("dialog");
      const button = (name) => page.getByRole("button", { name, exact: true });
      await expect(button(t.delete)).toBeVisible();
      const labels = await page.evaluate(() => {
        const tr = window.PaNasMsSDK.i18n.translator("integration-widgets");
        return [1, 2, 5, 21].map(count => tr("moreVolumes", { count }));
      });
      expect(labels).toEqual({
        en: ["+1 more volume", "+2 more volumes", "+5 more volumes", "+21 more volumes"],
        ru: ["+1 том", "+2 тома", "+5 томов", "+21 том"],
        uk: ["+1 том", "+2 томи", "+5 томів", "+21 том"],
      }[lang]);
      await button(t.delete).press("Enter");
      const cancel = dialog.locator(".modal-footer").getByRole("button", {name:t.cancel,exact:true});
      await expect(cancel).toBeFocused();
      await expect(dialog.getByRole("heading")).toContainText("Fixture Proxmox");
      await expect(dialog.locator("button.danger")).toContainText("Fixture Proxmox");
      await cancel.press("Enter");
      await expect(dialog).toHaveCount(0);
      assert.deepEqual(await page.evaluate(() => window.integrationWidgetFixture.writes), []);
      await expect(button(t.delete)).toBeFocused();
      await button(t.editConnection).press("Enter");
      await dialog.getByLabel(t.name,{exact:true}).fill("Renamed Proxmox");
      await page.evaluate(() => window.integrationWidgetFixture.fail = true);
      await button(t.save).press("Enter");
      await expect(dialog).toContainText("Rejected");
      assert.deepEqual(toasts, []);
      await page.evaluate(() => window.integrationWidgetFixture.fail = false);
      await button(t.save).press("Enter");
      await expect(dialog).toHaveCount(0);
      await expect(page.locator(".integration-connection strong")).toHaveText("Renamed Proxmox");
      await expect.poll(() => toasts.length).toBe(1);
      assert.ok(toasts[0].includes("Renamed Proxmox"));
      await expect(button(t.editConnection)).toBeFocused();
      await button(t.delete).press("Enter");
      await dialog.locator("button.danger").press("Enter");
      await expect(dialog).toHaveCount(0);
      await expect(page.locator(".integration-connection")).toHaveCount(0);
      await expect(button(t.addConnection)).toBeFocused();
      await page.close();
    }
  }
  assert.deepEqual(errors, []);
  console.log("PASS built integration-widgets bundle: pristine reconnect, secret-only dirty footer Cancel, Keep editing, clean reversion, no writes; 320px and 1440px");
} finally {
  await browser.close();
  await server.close();
}
