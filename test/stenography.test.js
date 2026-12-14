const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PNG } = require("pngjs");
const Stenography = require("../stenography");

function makeImage(width = 64, height = 64) {
  const png = new PNG({ width, height });
  crypto.randomFillSync(png.data);
  return new Stenography(png);
}

describe("constructor", () => {
  test("rejects an image without pixel data", () => {
    assert.throws(() => new Stenography({ data: Buffer.alloc(0) }), /Cant use this PNG file/);
  });
});

describe("encode / decode", () => {
  test("round-trips a text message", () => {
    assert.equal(makeImage().encode("My Message").decode(), "My Message");
  });

  test("round-trips unicode text", () => {
    const message = "Привет, мир! 👋";
    assert.equal(makeImage().encode(message).decode(), message);
  });

  test("round-trips binary data when decoding in binary mode", () => {
    const data = crypto.randomBytes(200);
    const decoded = makeImage().encode(data).decode(true);
    assert.ok(Buffer.isBuffer(decoded));
    assert.deepEqual(decoded, data);
  });

  test("does not modify the source image", () => {
    const image = makeImage();
    const before = Buffer.from(image.png.data);
    image.encode("payload");
    assert.deepEqual(image.png.data, before);
  });

  test("only changes the least significant bit of RGB channels and keeps alpha", () => {
    const image = makeImage();
    const encoded = image.encode("payload");
    for (let i = 0; i < image.png.data.length; i++) {
      const original = image.png.data[i];
      const changed = encoded.png.data[i];
      if (i % 4 === 3) {
        assert.equal(changed, original, `alpha byte ${i} changed`);
      } else {
        assert.equal(changed >> 1, original >> 1, `byte ${i} changed above the LSB`);
      }
    }
  });

  test("throws when the message does not fit into the image", () => {
    const image = makeImage(8, 8);
    assert.throws(() => image.encode(crypto.randomBytes(1000)), /Message is too long/);
  });

  test("throws when decoding an image without a hidden message", () => {
    assert.throws(() => makeImage().decode(), /Cant decode this container/);
  });

  test("rejects a header whose length exceeds the image capacity", () => {
    const image = makeImage();
    const encoded = image.encode("payload");
    // Overwrite the length field with 0xFFFFFFFF (first 32 data bits = first 11 pixels)
    for (let bit = 0; bit < 32; bit++) {
      const index = Math.floor(bit / 3) * 4 + (bit % 3);
      encoded.png.data[index] |= 1;
    }
    assert.throws(() => encoded.decode(), /Cant decode this container/);
  });

  test("throws when the image is too small to hold the header", () => {
    assert.throws(() => makeImage(4, 4).decode(), /Cant decode this container/);
  });
});

describe("getMemorySize", () => {
  test("is the LSB capacity minus the 36-byte header", () => {
    const image = makeImage(64, 64);
    assert.equal(image.getMemorySize(), (64 * 64 * 3) / 8 - 36);
  });
});

describe("encodeWithKey / decodeWithKey", () => {
  test("round-trips a message with the correct key", () => {
    const encoded = makeImage().encodeWithKey("secret", "My Message");
    assert.equal(encoded.decodeWithKey("secret"), "My Message");
  });

  test("does not reveal the plaintext to a keyless decode", () => {
    const encoded = makeImage().encodeWithKey("secret", "My Message");
    assert.ok(!encoded.decode(true).includes(Buffer.from("My Message")));
  });

  test("produces different output for the same input (random IV)", () => {
    const image = makeImage();
    const a = image.encodeWithKey("secret", "same").decode(true);
    const b = image.encodeWithKey("secret", "same").decode(true);
    assert.notDeepEqual(a, b);
  });

  test("does not return the plaintext with a wrong key", () => {
    const encoded = makeImage().encodeWithKey("secret", "My Message");
    // AES-CBC usually rejects the padding, but a wrong key can occasionally
    // produce valid padding, so only assert the plaintext is not recovered.
    let result;
    try {
      result = encoded.decodeWithKey("wrong");
    } catch (error) {
      assert.match(error.message, /wrong key or corrupted data/);
      return;
    }
    assert.notEqual(result, "My Message");
  });
});

describe("compatibility", () => {
  test("decodes the sample image produced by the original implementation", async () => {
    const image = await Stenography.openPNG(path.join(__dirname, "..", "data", "output.png"));
    assert.deepEqual(image.decode(true), fs.readFileSync(path.join(__dirname, "..", "data", "file.txt")));
  });
});

describe("file helpers", () => {
  test("encodeFile / decodeFile round-trip a file", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "png-steno-"));
    const source = path.join(dir, "source.bin");
    const target = path.join(dir, "target.bin");
    const data = crypto.randomBytes(300);
    fs.writeFileSync(source, data);

    makeImage().encodeFile(source).decodeFile(target);

    assert.deepEqual(fs.readFileSync(target), data);
  });

  test("encodeFileWithKey / decodeFileWithKey round-trip a file", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "png-steno-"));
    const source = path.join(dir, "source.bin");
    const target = path.join(dir, "target.bin");
    const data = crypto.randomBytes(300);
    fs.writeFileSync(source, data);

    makeImage().encodeFileWithKey("k", source).decodeFileWithKey("k", target);

    assert.deepEqual(fs.readFileSync(target), data);
  });
});
