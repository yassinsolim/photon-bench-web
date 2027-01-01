import { readFile } from 'node:fs/promises';
import { expect, test as base, type Page } from '@playwright/test';
import { isGlass } from '../src/optics/parts';
import { PRESETS } from '../src/presets';
import { PUZZLES, solutionOf } from '../src/puzzles';

const SHOTS = process.env.SHOTS ?? 'test-results/shots';

/** Fails a test on any console error or warning, page error or failed request. */
const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    // Headless Chromium logs reading the canvas back, which only these tests do.
    page.on('console', (m) => void (['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall due to ReadPixels') && problems.push(`console: ${m.text()}`)));
    page.on('pageerror', (e) => void problems.push(`page: ${e.message}`));
    page.on('requestfailed', (r) => void problems.push(`failed: ${r.url()}`));
    page.on('response', (r) => void (r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`)));
    await use(page);
    expect(problems).toEqual([]);
  },
});

type Point = { x: number; y: number };
const at = (page: Page, x: number, y: number): Promise<Point> => page.evaluate(([a, b]) => window.photonBench.toScreen(a, b), [x, y] as const);
const parts = (page: Page) => page.evaluate(() => window.photonBench.bench.parts);
const rays = (page: Page): Promise<string> => page.evaluate(() => {
  const { data, count, stride } = window.photonBench.tracer.segments;
  return data.slice(0, Math.min(count, 200) * stride).join();
});
const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const drag = async (page: Page, from: Point, to: Point): Promise<void> => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await settle(page);
};
/** Turns the selected part to an angle with its knob. */
const turnTo = async (page: Page, id: number, rot: number): Promise<void> => {
  const knob = (await page.evaluate(() => window.photonBench.knob()))!;
  const part = (await parts(page)).find((p) => p.id === id)!;
  const c = await at(page, part.x, part.y);
  const r = Math.hypot(knob.x - c.x, knob.y - c.y);
  const a = ((rot - 90) * Math.PI) / 180;
  await page.keyboard.down('Shift');
  await drag(page, knob, { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
  await page.keyboard.up('Shift');
};
/** Colours of the light canvas: count of bright pixels, and which pure hues occur. */
const light = (page: Page) =>
  page.evaluate(() => new Promise<{ bright: number; red: number; green: number; blue: number; white: number }>((done) => {
    window.photonBench.draw();
    requestAnimationFrame(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#light')!;
      const c = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!;
      c.drawImage(canvas, 0, 0);
      const { data } = c.getImageData(0, 0, canvas.width, canvas.height);
      const n = { bright: 0, red: 0, green: 0, blue: 0, white: 0 };
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (Math.max(r, g, b) > 130) n.bright++;
        if (r > 110 && r > 1.6 * g && r > 1.6 * b) n.red++;
        if (g > 110 && g > 1.3 * r && g > 1.3 * b) n.green++;
        if (b > 110 && b > 1.3 * r && b > 1.3 * g) n.blue++;
        if (Math.min(r, g, b) > 235) n.white++;
      }
      done(n);
    });
  }));
const open = async (page: Page, hash: string): Promise<void> => {
  await page.goto(`./#${hash}`);
  await settle(page);
};

test('opens all six demos from the list', async ({ page }) => {
  await open(page, 'demo=blank');
  expect((await light(page)).bright).toBe(0);
  await page.screenshot({ path: `${SHOTS}/demo-blank.png` });
  for (const preset of PRESETS.filter((p) => p.id !== 'blank')) {
    await page.getByRole('button', { name: preset.name }).click();
    const row = page.locator(`[data-preset=${preset.id}]`);
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    // The pointer still rests on the row: its dark text needs the light background.
    await expect(row).toHaveCSS('background-color', await page.locator('#mode-sandbox').evaluate((b) => getComputedStyle(b).backgroundColor));
    await settle(page);
    expect(await parts(page)).toHaveLength(preset.parts.length);
    const seen = await light(page);
    expect(seen.bright, preset.id).toBeGreaterThan(500);
    if (preset.id === 'newton') for (const hue of ['red', 'green', 'blue', 'white'] as const) expect(seen[hue], hue).toBeGreaterThan(50);
    await page.screenshot({ path: `${SHOTS}/demo-${preset.id}.png` });
  }
});

test('drags, turns, resizes and undoes a prism while the light follows', async ({ page }) => {
  await open(page, 'demo=newton');
  const start = await rays(page);
  const prism = (await parts(page))[1];
  const from = await at(page, prism.x, prism.y);
  await drag(page, from, { x: from.x + 20, y: from.y - 12 });
  const moved = (await parts(page))[1];
  expect(moved.x).toBeGreaterThan(prism.x + 15);
  const afterMove = await rays(page);
  expect(afterMove).not.toBe(start);

  await turnTo(page, 2, -20);
  expect((await parts(page))[1].rot).toBe(-20);
  const afterTurn = await rays(page);
  expect(afterTurn).not.toBe(afterMove);
  await page.screenshot({ path: `${SHOTS}/prism-turned.png` });

  const middle = await at(page, moved.x, moved.y);
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => (await parts(page))[1].size).toBeGreaterThan(105);
  // The step is recorded shortly after the last wheel tick.
  await page.waitForTimeout(450);

  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Undo' }).click();
  await settle(page);
  expect(await rays(page)).toBe(start);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+y');
  await settle(page);
  expect(await rays(page)).toBe(afterTurn);
});

test('changes glass from crown to diamond and shows it in the telemetry', async ({ page }) => {
  await open(page, 'demo=blank');
  await page.locator('[data-part=prism]').click();
  await page.locator('[data-part=laser]').first().click();
  await page.locator('#bench').focus();
  // Move the laser left of the prism, a little above its middle.
  const laser = (await parts(page))[1];
  const body = await at(page, laser.x - 30, laser.y);
  const goal = await at(page, -330, 10);
  await drag(page, body, goal);
  const prism = (await parts(page))[0];
  const centre = await at(page, prism.x, prism.y + 20);
  await page.mouse.click(centre.x, centre.y);
  await page.mouse.move(centre.x, centre.y + 200);
  const probe = (id: string) => page.locator(`[data-probe=${id}]`);

  for (const [glass, low, high] of [['crown', 1.51, 1.53], ['diamond', 2.41, 2.44]] as const) {
    await page.locator('[data-field=glass]').selectOption(glass);
    await settle(page);
    const text = await page.locator('#probe').innerText();
    const [n1, n2] = /Index n1, n2\s+([\d.]+), ([\d.]+)/.exec(text)!.slice(1).map(Number);
    expect(n1).toBe(1);
    expect(n2).toBeGreaterThan(low);
    expect(n2).toBeLessThan(high);
    const angle = async (id: string): Promise<number> => (Number.parseFloat(await probe(id).innerText()) * Math.PI) / 180;
    expect(n1 * Math.sin(await angle('incident'))).toBeCloseTo(n2 * Math.sin(await angle('refracted')), 3);
    const share = async (id: string): Promise<number> => Number.parseFloat(await probe(id).innerText());
    expect((await share('reflected')) + (await share('transmitted'))).toBeCloseTo(100, 0);
    await page.screenshot({ path: `${SHOTS}/glass-${glass}.png` });
  }
});

test('solves all eight puzzles with the mouse and remembers them', async ({ page }) => {
  test.slow();
  await open(page, 'demo=newton');
  await page.getByRole('button', { name: 'Puzzles' }).click();
  await expect(page.locator('[data-level="2"]')).toBeDisabled();
  for (const [i, puzzle] of PUZZLES.entries()) {
    await expect(page.locator('#level-name')).toHaveText(`${i + 1}. ${puzzle.name}`);
    await expect(page.locator('#next')).toHaveCount(0);
    if (i === 4) {
      await page.getByRole('button', { name: 'Show hint' }).click();
      await expect(page.locator('#hint-text')).toHaveText(puzzle.hint);
      await settle(page);
      await page.screenshot({ path: `${SHOTS}/puzzle-5-hint.png` });
    }
    for (const goal of solutionOf(puzzle).filter((p) => !p.fixed)) {
      const now = (await parts(page)).find((p) => p.id === goal.id)!;
      // A right-angle prism turns about its long face, so take it by the glass beside it.
      const grip = isGlass(now.kind) ? 8 : 0;
      const from = await at(page, now.x - grip, now.y + grip);
      const to = await at(page, goal.x - grip, goal.y + grip);
      await drag(page, from, to);
      if (goal.rot !== now.rot) await turnTo(page, goal.id, goal.rot);
    }
    await expect(page.locator('#win')).toContainText(i < 7 ? `Level ${i + 1} solved.` : 'All eight levels solved.');
    await expect(page.locator('#targets b').filter({ hasNotText: 'Lit' })).toHaveCount(0);
    await settle(page);
    await page.screenshot({ path: `${SHOTS}/puzzle-${i + 1}-solved.png` });
    if (i < 7) await page.locator('#next').click();
  }
  await page.reload();
  await expect(page.locator('#levels small').filter({ hasText: 'Solved' })).toHaveCount(8);
});

test('mixes red, green and blue light to white on screen', async ({ page }) => {
  await open(page, 'demo=blank');
  const beams = [[640, -12], [532, 0], [450, 12]].map(([nm, turn]) => ['laser', -400 * Math.cos((turn * Math.PI) / 180), -400 * Math.sin((turn * Math.PI) / 180), turn, { nm }]);
  await open(page, `s=${Buffer.from(JSON.stringify(beams)).toString('base64url')}`);
  await expect.poll(async () => (await parts(page)).length).toBe(3);
  const seen = await light(page);
  for (const hue of ['red', 'green', 'blue', 'white'] as const) expect(seen[hue], hue).toBeGreaterThan(20);
  await page.screenshot({ path: `${SHOTS}/rgb-white.png` });
});

test('adds parts by click and by dragging, and deletes them', async ({ page }) => {
  await open(page, 'demo=blank');
  const buttons = page.locator('[data-part]');
  const count = await buttons.count();
  expect(count).toBe(16);
  for (let i = 0; i < count; i++) await buttons.nth(i).click();
  expect(await parts(page)).toHaveLength(count);
  await page.keyboard.press('Delete');
  expect(await parts(page)).toHaveLength(count - 1);

  await open(page, 'demo=blank');
  await page.locator('[data-part=convex]').scrollIntoViewIfNeeded();
  const tile = (await page.locator('[data-part=convex]').boundingBox())!;
  await drag(page, { x: tile.x + 30, y: tile.y + 20 }, await at(page, 100, -50));
  const [lens] = await parts(page);
  expect(lens.kind).toBe('convex');
  expect(Math.hypot(lens.x - 100, lens.y + 50)).toBeLessThan(3);
  await expect(page.locator('.fact')).toContainText('Focal length');
});

test('exports a PNG of the bench and reopens a shared link', async ({ page, context }) => {
  await open(page, 'demo=lens');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export PNG' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('photon-bench.png');
  await file.saveAs(`${SHOTS}/export.png`);
  const png = await readFile(`${SHOTS}/export.png`);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  const size = await page.evaluate(() => [document.querySelector<HTMLCanvasElement>('#light')!.width, document.querySelector<HTMLCanvasElement>('#light')!.height]);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(size);
  expect(png.length).toBeGreaterThan(60_000);

  const lens = (await parts(page))[1];
  const from = await at(page, lens.x, lens.y);
  await drag(page, from, { x: from.x + 40, y: from.y });
  const changed = await parts(page);
  const url = page.url();
  expect(url).toContain('#s=');
  const copy = await context.newPage();
  await copy.goto(url);
  expect((await parts(copy)).map((p) => [p.kind, p.x, p.y, p.size])).toEqual(changed.map((p) => [p.kind, p.x, p.y, p.size]));
  await copy.close();

  await open(page, 's=broken');
  await expect(page.locator('#message')).toHaveText('This link does not hold a valid bench.');
});

test('keeps 60 frames per second while dragging 480 rays through a lens', async ({ page }) => {
  // Shared CI runners draw without a graphics card.
  test.skip(!!process.env.CI, 'needs a GPU');
  await open(page, 'demo=lens');
  const fps = await page.evaluate(async () => {
    const { bench } = window.photonBench;
    const times: number[] = [];
    await new Promise<void>((done) => {
      const tick = (now: number): void => {
        times.push(now);
        bench.change(2, { x: -200 + 60 * Math.sin(now / 200), rot: 10 * Math.sin(now / 300) });
        window.photonBench.draw();
        if (times.length < 150) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    return (1000 * (times.length - 31)) / (times.at(-1)! - times[30]);
  });
  console.log(`${fps.toFixed(1)} frames per second`);
  expect(fps).toBeGreaterThan(57);
});

test('fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'demo=newton');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect((await light(page)).bright).toBeGreaterThan(200);
  await page.screenshot({ path: `${SHOTS}/phone.png` });
});
