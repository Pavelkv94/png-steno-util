# png-steno

Hide a text message or a whole file inside a PNG image, optionally encrypted with AES-256.
The data goes into the least significant bit of the red, green and blue channels, so the
change is not visible to the eye.

## Install

```bash
yarn install        # Node.js 20+
```

## Command line

```bash
# hide a message
node cli.js encode input.png output.png --text "My Message"

# hide a file, encrypted
PNG_STENO_KEY="my secret" node cli.js encode input.png output.png --file data.zip

# read it back
node cli.js decode output.png                          # prints to stdout
PNG_STENO_KEY="my secret" node cli.js decode output.png --out result.zip

# how much fits into an image
node cli.js capacity input.png
```

| Option | Description |
|---|---|
| `-t, --text <message>` | message to hide |
| `-f, --file <path>` | file to hide |
| `-o, --out <path>` | write the decoded payload to a file instead of stdout |
| `-k, --key <key>` | AES key; prefer the `PNG_STENO_KEY` environment variable so the key does not end up in your shell history |

Exit codes: `0` success, `1` runtime error (missing file, wrong key, no hidden data…), `2` invalid arguments.

`yarn encode` and `yarn decode` run the same CLI on the sample files in `data/`.

## Library

```javascript
const Stenography = require("./stenography");

// text
const input = await Stenography.openPNG("input.png");
await input.encode("My Message").saveToFile("output.png");

const output = await Stenography.openPNG("output.png");
output.decode(); // "My Message"
output.decode(true); // Buffer

// encrypted text
await input.encodeWithKey("My AES Key", "My Message").saveToFile("output.png");
output.decodeWithKey("My AES Key"); // "My Message"

// files
await input.encodeFile("data.zip").saveToFile("output.png");
output.decodeFile("result.zip");

await input.encodeFileWithKey("My AES Key", "data.zip").saveToFile("output.png");
output.decodeFileWithKey("My AES Key", "result.zip");

input.getMemorySize(); // bytes available for the (gzip-compressed) payload
```

`encode*` methods return a new `Stenography` instance and leave the source image untouched.
`openPNG` and `saveToFile` return promises that reject on I/O or PNG parsing errors.

## How it works

Each pixel stores 3 bits, one in the LSB of R, G and B (alpha is not touched), most significant bit first.
The hidden container is:

| Bytes | Content |
|---|---|
| 4 | payload length, big-endian |
| 32 | SHA-256 of the payload, used to detect "no data / corrupted data" |
| *length* | gzip-compressed payload |

Bits after the payload are filled with random values, so the used area is not obvious from the image.

With a key, the data is encrypted with AES-256-CBC before compression. The key is SHA-256 of the passphrase,
and a random 16-byte IV is stored in front of the ciphertext.

Capacity: `width × height × 3 / 8 − 36` bytes. A 1920×1080 image holds about 777 KB.

## Limitations

- The output must stay a lossless PNG. Converting to JPEG, resizing or re-compressing the image destroys the data.
- LSB embedding can be found with statistical steganalysis. It hides data from a casual look, not from a forensic one.
- The passphrase is hashed once with SHA-256, with no salt and no slow KDF, so use a long random key.

## Development

```bash
yarn test
```
