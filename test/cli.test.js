const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PNG } = require("pngjs");

const CLI = path.join(__dirname, "..", "cli.js");

function run(args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf-8", env: { ...process.env, ...env } });
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "png-steno-cli-"));
  const input = path.join(dir, "input.png");
  const png = new PNG({ width: 64, height: 64 });
  png.data.fill(128);
  fs.writeFileSync(input, PNG.sync.write(png));
  return { dir, input, output: path.join(dir, "output.png") };
}

test("encode --text and decode to stdout", () => {
  const { input, output } = setup();
  assert.equal(run(["encode", input, output, "--text", "hello cli"]).status, 0);

  const result = run(["decode", output]);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "hello cli");
});

test("encode --file and decode --out round-trip a file", () => {
  const { dir, input, output } = setup();
  const source = path.join(dir, "secret.bin");
  const target = path.join(dir, "restored.bin");
  fs.writeFileSync(source, Buffer.from([0, 1, 2, 250, 255]));

  assert.equal(run(["encode", input, output, "-f", source]).status, 0);
  assert.equal(run(["decode", output, "-o", target]).status, 0);
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(source));
});

test("--key and PNG_STENO_KEY are interchangeable", () => {
  const { input, output } = setup();
  assert.equal(run(["encode", input, output, "-t", "secret", "--key", "k1"]).status, 0);

  const result = run(["decode", output], { PNG_STENO_KEY: "k1" });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "secret");
});

test("capacity prints the available bytes", () => {
  const { input } = setup();
  const result = run(["capacity", input]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^1500 bytes/);
});

test("usage errors exit with code 2 and print help", () => {
  const { input, output } = setup();
  for (const args of [[], ["frobnicate"], ["encode", input, output], ["encode", input, output, "-t", "a", "-f", "b"], ["decode"], ["decode", input, "--bogus"]]) {
    const result = run(args);
    assert.equal(result.status, 2, `args: ${args.join(" ")}`);
    assert.match(result.stderr, /Usage:/);
  }
});

test("runtime errors exit with code 1 without a stack trace", () => {
  const { dir, input } = setup();
  const missing = run(["decode", path.join(dir, "missing.png")]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^Error: ENOENT/);

  const empty = run(["decode", input]);
  assert.equal(empty.status, 1);
  assert.equal(empty.stderr.trim(), "Error: Cant decode this container");
});
