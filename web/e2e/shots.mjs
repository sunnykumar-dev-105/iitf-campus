// Targeted screenshots of deep views. Usage: node e2e/shots.mjs <outDir>
import { chromium } from "@playwright/test";
const out = process.argv[2];
const base = "http://127.0.0.1:5173";
const browser = await chromium.launch();
async function as(role, label, fn, vp = { width: 1440, height: 900 }, dark = false) {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion: "reduce", colorScheme: dark ? "dark" : "light" });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await page.getByRole("button", { name: new RegExp(`^${label}$`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await fn(page);
  await ctx.close();
}
const shot = async (page, name, full = true) => { await page.waitForLoadState("networkidle"); await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${name}.png`, fullPage: full }); };
await as("director", "Principal", async (p) => {
  await p.goto(`${base}/decisions`); await shot(p, "decisions-list", false);
  await p.getByRole("button", { name: /Last result/ }).first().click(); await shot(p, "decisions-run");
  await p.goto(`${base}/missionguard`); await shot(p, "missionguard");
  await p.goto(`${base}/projects`); await p.getByText("LED retrofit").first().click(); await shot(p, "project-detail");
});
await as("so", "Sustainability officer", async (p) => {
  await p.goto(`${base}/evidence`); await p.getByText("Sample fuel receipt").first().click(); await shot(p, "evidence-detail");
  await p.goto(`${base}/research`); await p.getByRole("button", { name: /Run experiment/ }).click(); await p.waitForTimeout(3000); await shot(p, "research-run");
  await p.goto(`${base}/environment`); await shot(p, "environment");
}, undefined, true);
await as("student", "Student", async (p) => { await p.goto(`${base}/care/new`); await shot(p, "mobile-care-new", false); await p.goto(`${base}/engage/portfolio`); await shot(p, "mobile-portfolio", false); }, { width: 390, height: 844 });
await browser.close();
console.log("done");
