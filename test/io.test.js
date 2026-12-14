const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PNG } = require("pngjs");
const Stenography = require("../stenography");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "png-steno-"));
}

function writeSamplePNG(file, width = 16, height = 16) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i++) png.data[i] = i % 256;
  fs.writeFileSync(file, PNG.sync.write(png));
}

test("openPNG rejects when the file does not exist", async () => {
  const missing = path.join(tmpDir(), "missing.png");
  await assert.rejects(Stenography.openPNG(missing), { code: "ENOENT" });
});

test("openPNG rejects when the file is not a PNG", async () => {
  const file = path.join(tmpDir(), "not-a-png.png");
  fs.writeFileSync(file, "definitely not a png");
  await assert.rejects(Stenography.openPNG(file));
});

test("saveToFile rejects when the target directory does not exist", async () => {
  const dir = tmpDir();
  const input = path.join(dir, "input.png");
  writeSamplePNG(input);

  const image = await Stenography.openPNG(input);
  await assert.rejects(image.saveToFile(path.join(dir, "no-such-dir", "out.png")), { code: "ENOENT" });
});

test("saveToFile resolves and the saved image can be opened and decoded", async () => {
  const dir = tmpDir();
  const input = path.join(dir, "input.png");
  const output = path.join(dir, "output.png");
  writeSamplePNG(input, 64, 64);

  const image = await Stenography.openPNG(input);
  await image.encode("hello").saveToFile(output);

  const saved = await Stenography.openPNG(output);
  assert.equal(saved.decode(), "hello");
});
