// Test de bout en bout (Playwright, Chromium headless, écran 412 × 780 du Galaxy A36).
// Lancer : npm run build && npm run e2e   (sert dist/ en local sur le port 4173, en HTTPS auto-signé).
// Un faux micro joue, à la demande, des accords grattés avec de vraies notes de guitare (voir fakeMic.js).
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.resolve(__dirname, "../..");
const OUT = process.env.E2E_OUT || path.join(ROOT, "tests/e2e/out");
const URL = "https://localhost:4173/?test";
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};

// Doigtés (MIDI joués, corde grave → aiguë), copiés de src/theory/voicings.ts pour les accords du test.
const VOICINGS = {
  G: [43, 47, 50, 55, 59, 67], // 320003
  D: [50, 57, 62, 66], // xx0232
  Em: [40, 47, 52, 55, 59, 64], // 022000
  C: [48, 52, 55, 60, 64], // x32010
  Am: [45, 52, 57, 60, 64], // x02210
};
function readWav(file) {
  const b = fs.readFileSync(file);
  let o = 12;
  while (o < b.length - 8) {
    const id = b.toString("ascii", o, o + 4);
    const size = b.readUInt32LE(o + 4);
    if (id === "data") return Array.from({ length: size / 2 }, (_, i) => b.readInt16LE(o + 8 + i * 2) / 32768);
    o += 8 + size + (size & 1);
  }
  throw new Error(file);
}
function strum(midis) {
  const out = new Float32Array(Math.round(1.6 * 22050));
  midis.forEach((m, k) => {
    const s = readWav(path.join(ROOT, "tests/fixtures/notes", `m${m}.wav`));
    const at = Math.round(k * 0.012 * 22050);
    for (let i = 0; i + at < out.length && i < s.length; i++) out[i + at] += s[i] * 0.8;
  });
  const peak = out.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
  return Array.from(out, (v) => v / peak);
}
const CHORDS = Object.fromEntries(Object.entries(VOICINGS).map(([k, v]) => [k, strum(v)]));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = spawn("npx", ["vite", "preview", "--port", "4173", "--strictPort"], { cwd: ROOT, stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--ignore-certificate-errors"] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
    await ctx.addInitScript((c) => (window.__chords = c), CHORDS);
    await ctx.addInitScript({ path: path.join(__dirname, "fakeMic.js") });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(URL);
    const txt = async (sel) => (await page.textContent(sel)).trim();
    check(/v0\.\d+\.\d+\s*\d\d\/\d\d\/\d{4}/.test(await txt("[data-testid=version]")), `version affichée : ${await txt("[data-testid=version]")}`);
    await page.screenshot({ path: path.join(OUT, "1-accueil-vide.png") });

    const layout = async (label, lastSel) => {
      const r = await page.evaluate((lastSel) => {
        const small = [...document.querySelectorAll("button, .safe-thumb, input")]
          .filter((e) => e.offsetParent !== null && !e.classList.contains("safe-thumb") && !e.classList.contains("capture-chord"))
          .map((e) => e.getBoundingClientRect())
          .filter((b) => b.height < 36 || b.width < 36).length;
        return { last: document.querySelector(lastSel).getBoundingClientRect().bottom, overflow: document.documentElement.scrollWidth > innerWidth, small };
      }, lastSel);
      check(r.last <= 780, `${label} : bas de ${lastSel} à ${Math.round(r.last)} px (≤ 780)`);
      check(!r.overflow, `${label} : pas de débordement horizontal`);
      check(r.small === 0, `${label} : cibles tactiles assez grandes (${r.small} trop petite(s))`);
    };

    // --- Capture : G D Em C joués au faux micro ---
    await page.click("[data-testid=new]");
    await page.waitForFunction(() => /Grattez l’accord 1/.test(document.querySelector("[data-testid=status]").textContent), null, { timeout: 10000 });
    await layout("capture", ".actions");
    const rects = () =>
      page.evaluate(() => [".strip", ".capture", ".actions", ".capture-alts"].map((s) => JSON.stringify(document.querySelector(s).getBoundingClientRect())));
    const before = await rects();
    const play = async (name, expected = name) => {
      await page.evaluate((n) => window.__strum(n), name);
      await page.waitForFunction(
        (e) => document.querySelector("[data-testid=proposal]").textContent.trim() === e && !document.querySelector("[data-testid=validate]").disabled,
        expected,
        { timeout: 6000 },
      ).catch(() => {});
      const got = await txt("[data-testid=proposal]");
      const ms = await page.evaluate(() => window.__ks?.ms);
      check(got === expected, `accord gratté ${name} : proposé « ${got} » (analyse ${ms} ms)`);
      return got;
    };
    await play("G");
    check(JSON.stringify(await rects()) === JSON.stringify(before), "rien ne bouge quand une proposition arrive");
    await page.screenshot({ path: path.join(OUT, "2-capture-proposition.png") });
    await page.click("[data-testid=validate]");
    await play("D");
    await page.click("[data-testid=validate]");
    await play("Em");
    await page.click("[data-testid=validate]");
    // Mauvais accord joué (Am) : correction par le choix manuel vers C.
    await play("Am");
    await page.click(".capture-alts .pill:last-child");
    await page.screenshot({ path: path.join(OUT, "3-choix-manuel.png") });
    await page.click(".picker .seg-btn:first-child"); // Majeur (le choix s'ouvre sur mineur, comme Am)
    await page.click("[data-testid=pick-C]");
    check((await txt("[data-testid=proposal]")) === "C", "choix manuel : C remplace Am");
    await page.click("[data-testid=validate]");
    check((await txt("[data-testid=strip]")).replace(/\s+/g, "") === "GDEmC", `accords validés : ${await txt("[data-testid=strip]")}`);
    await page.screenshot({ path: path.join(OUT, "4-capture-4-accords.png") });
    await page.click("[data-testid=finish]");

    // --- Transposition ---
    await page.waitForSelector("[data-testid=transposed]");
    const names = async (sel) => (await page.$$eval(`${sel} .chip`, (es) => es.map((e) => e.textContent.trim()))).join(" ");
    check((await names("[data-testid=original]")) === "G D Em C", `original : ${await names("[data-testid=original]")}`);
    await page.click("[data-testid=up]");
    check((await names("[data-testid=transposed]")) === "Ab Eb Fm Db", `+1 : ${await names("[data-testid=transposed]")} (tonalité ${await txt("[data-testid=key]")})`);
    await page.click("[data-testid=up]");
    await page.click("[data-testid=up]");
    check((await names("[data-testid=transposed]")) === "Bb F Gm Eb", `+3 : ${await names("[data-testid=transposed]")}`);
    check((await names("[data-testid=original]")) === "G D Em C", "l'original reste affiché, inchangé");
    check((await page.$$(".dg svg")).length === 4, "4 diagrammes de doigtés");
    await layout("transposition", ".shift");
    await page.screenshot({ path: path.join(OUT, "5-transposition.png"), fullPage: true });
    // Curseur : glisser la pastille vers la gauche.
    const thumb = await page.$(".safe-thumb");
    const tb = await thumb.boundingBox();
    const track = await page.$(".safe-slider");
    const kb = await track.boundingBox();
    await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
    await page.mouse.down();
    await page.mouse.move(kb.x + kb.width * 0.25, tb.y + tb.height / 2, { steps: 8 });
    await page.mouse.up();
    const sh = await txt("[data-testid=shift]");
    check(/^−6/.test(sh), `curseur glissé au quart : ${sh}`);
    check((await names("[data-testid=transposed]")) === "Db Ab Bbm Gb", `−6 : ${await names("[data-testid=transposed]")}`);

    // --- Persistance et retour Android ---
    await page.goBack();
    await page.waitForSelector("[data-testid=new]");
    await page.reload();
    await page.waitForSelector(".lib-item");
    check(/G D Em C/.test(await txt(".lib-item")) && /−6/.test(await txt(".lib-item")), `après rechargement : ${await txt(".lib-item")}`);
    await page.screenshot({ path: path.join(OUT, "6-accueil.png"), fullPage: true });

    // --- Guitare un demi-ton plus bas : un son de D joué avec une forme de Eb… on vérifie le décalage de nom ---
    await page.click("[data-testid=tuning-down]");
    await page.click("[data-testid=new]");
    await page.waitForFunction(() => /Grattez/.test(document.querySelector("[data-testid=status]").textContent), null, { timeout: 10000 });
    await play("D", "Eb");
    await page.evaluate(() => history.back());
    await page.waitForSelector("[data-testid=new]");
    await page.click("[data-testid=tuning-down]").catch(() => {});
    await page.click(".seg-btn:first-child");

    // --- Micro refusé : aide affichée ---
    await page.evaluate(() => (window.__fakeDeny = "NotAllowedError"));
    await page.click("[data-testid=new]");
    await page.waitForSelector(".help", { timeout: 5000 }).catch(() => {});
    check(/bloqué le micro/.test((await page.textContent(".help").catch(() => "")) || ""), "micro refusé : aide pas à pas affichée");
    await page.screenshot({ path: path.join(OUT, "7-micro-refuse.png") });

    check(errors.length === 0, `aucune erreur JavaScript (${errors.join(" | ")})`);
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert.");
  process.exit(failures ? 1 : 0);
})();
