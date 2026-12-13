import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { initializeLanguage } from "@fixture/i18n";
import { modules } from "@fixture/registry";
import "@fixture/sdk";
import "@fixture/style";
import "@fixture/design";
import "@fixture/home";

const calls: { method: string; path: string }[] = [];
const writes: { method: string; path: string }[] = [];
let deleted = false;
const connection = {
  id: "synthetic-connection",
  type: "proxmox",
  name: "Fixture Proxmox",
  url: "https://proxmox.example.test",
  username: "fixture-operator",
  skipTLSVerify: false,
};
const picker = new URLSearchParams(location.search).has("picker");
let release: () => void;
const delay = new Promise<void>((resolve) => { release = resolve; });
window.integrationWidgetFixture = {
  calls, writes, fail: false, read: picker ? "fail" : "ready",
  release: () => release(),
  refresh: () => client.invalidateQueries({ queryKey: ["integration-widgets", "connections"] }),
};
window.fetch = async (input, init) => {
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const url = new URL(raw, location.href);
  const method = (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  calls.push({ method, path: url.pathname });
  if (
    url.pathname ===
      "/api/v1/module-api/integration-widgets/connections" &&
    method === "GET"
  ) {
    if (picker) await delay;
    const mode = window.integrationWidgetFixture.read;
    if (mode === "fail") return Response.json({ error: "Offline" }, { status: 503 });
    return Response.json(deleted || mode === "empty" ? [] : [connection]);
  }
  if (method === "DELETE" && url.pathname.endsWith("/connections/" + connection.id)) {
    writes.push({ method, path: url.pathname });
    deleted = true;
    return Response.json({});
  }
  if (
    url.pathname ===
      "/api/v1/module-api/integration-widgets/connections/test" &&
    method === "POST"
  )
    return Response.json({ ok: true });
  if (
    url.pathname ===
      "/api/v1/module-api/integration-widgets/connections" &&
    method === "POST"
  ) {
    writes.push({ method, path: url.pathname });
    if (window.integrationWidgetFixture.fail)
      return Response.json({ error: "Rejected" }, { status: 409 });
    connection.name = JSON.parse(String(init?.body)).name;
    return Response.json(connection);
  }
  writes.push({ method, path: url.pathname });
  return Response.json({ error: "Unexpected synthetic fixture request" }, { status: 404 });
};

await initializeLanguage(new URLSearchParams(location.search).get("lang") ?? "en");
document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") ?? "light";
document.documentElement.dataset.surface = new URLSearchParams(location.search).get("surface") ?? "solid";
const style = document.createElement("link");
style.rel = "stylesheet";
style.href = "/dist/ui/index.css";
document.head.append(style);
await new Promise<void>((resolve, reject) => {
  const script = document.createElement("script");
  script.src = "/dist/ui/index.js";
  script.onload = () => resolve();
  script.onerror = () => reject(Error("Built integration-widgets bundle failed to load"));
  document.head.append(script);
});
const definition = modules().find((module) => module.id === "integration-widgets");
const Configure = definition?.widgets?.["integration-widgets:proxmox"]?.configure;
const Settings = definition?.settings?.[0]?.component;
if (!Settings) throw Error("Integration widgets settings did not register");
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    {picker && Configure ? <Configure value={{}} onChange={() => {}} /> : <Settings />}
  </QueryClientProvider>,
);

declare global {
  interface Window {
    integrationWidgetFixture: {
      fail: boolean;
      read: "fail" | "ready" | "empty";
      release: () => void;
      refresh: () => Promise<void>;
      calls: { method: string; path: string }[];
      writes: { method: string; path: string }[];
    };
  }
}
