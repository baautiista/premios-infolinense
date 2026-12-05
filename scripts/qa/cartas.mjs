// QA visual de la revelación de ganadores con cartas 3D.
// Requiere: node scripts/dev-server.mjs --demo-ganadores=20
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const base = process.argv[2] ?? "http://localhost:8787";
await mkdir("screenshots", { recursive: true });
const b = await chromium.launch();
const errors = [];
for (const [name, viewport] of [["movil", { width: 390, height: 844 }], ["pc", { width: 1366, height: 900 }]]) {
  const page = await b.newPage({ viewport, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`${name} console: ${m.text()}`));
  await page.goto(base + "/ganadores", { waitUntil: "networkidle" });
  await page.screenshot({ path: `screenshots/${name}-0-con-aviso-cookies.png` });
  await page.getByRole("button", { name: "Rechazar" }).click();
  await page.screenshot({ path: `screenshots/${name}-1-cuenta-atras.png` });
  // Sin recargar: al llegar a cero aparece el botón
  await page.getByRole("button", { name: "Conocer a los ganadores" }).waitFor({ timeout: 90_000 });
  await page.screenshot({ path: `screenshots/${name}-2-portada.png` });
  await page.getByRole("button", { name: "Conocer a los ganadores" }).click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: `screenshots/${name}-3-repartiendo.png` });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: `screenshots/${name}-4-boca-abajo.png` });
  await page.getByRole("button", { name: "Descubrir al ganador" }).click();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `screenshots/${name}-5-girando.png` });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `screenshots/${name}-6-revelado.png`, fullPage: true });
  await page.getByRole("button", { name: /Siguiente premio/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `screenshots/${name}-7-siguiente.png` });
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.screenshot({ path: `screenshots/${name}-8-portada-web.png` });
  await page.close();
}
// Demostración pública con datos inventados
{
  const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  page.on("pageerror", (e) => errors.push(`demo: ${e.message}`));
  await page.goto(base + "/ganadores?demo=1", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: "screenshots/demo-1-cuenta-atras.png" });
  await page.getByRole("button", { name: "Conocer a los ganadores" }).waitFor({ timeout: 40_000 });
  await page.getByRole("button", { name: "Conocer a los ganadores" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Descubrir al ganador" }).click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "screenshots/demo-2-revelado.png", fullPage: true });
  await page.close();
}
await b.close();
console.log(errors.length ? errors.join("\n") : "Sin errores en consola");
if (errors.length) process.exitCode = 1;
