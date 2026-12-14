#!/usr/bin/env node
const { parseArgs } = require("node:util");
const fs = require("node:fs");
const Stenography = require("./stenography");

const USAGE = `Usage:
  png-steno encode <input.png> <output.png> (--text <message> | --file <path>) [--key <key>]
  png-steno decode <image.png> [--out <path>] [--key <key>]
  png-steno capacity <image.png>

Options:
  -t, --text <message>  message to hide
  -f, --file <path>     file to hide
  -o, --out <path>      write the decoded payload to a file instead of stdout
  -k, --key <key>       AES key (can also be set with the PNG_STENO_KEY environment variable)
  -h, --help            show this help`;

const OPTIONS = {
  text: { type: "string", short: "t" },
  file: { type: "string", short: "f" },
  out: { type: "string", short: "o" },
  key: { type: "string", short: "k" },
  help: { type: "boolean", short: "h" },
};

class UsageError extends Error {}

function requirePositionals(positionals, count) {
  if (positionals.length !== count) {
    throw new UsageError(`Expected ${count} path argument(s), got ${positionals.length}`);
  }
}

async function encode(positionals, { text, file, key }) {
  requirePositionals(positionals, 2);
  if ((text === undefined) === (file === undefined)) {
    throw new UsageError("Pass exactly one of --text or --file");
  }

  const [input, output] = positionals;
  const payload = text !== undefined ? text : fs.readFileSync(file);
  const image = await Stenography.openPNG(input);
  const encoded = key ? image.encodeWithKey(key, payload) : image.encode(payload);

  await encoded.saveToFile(output);
  console.error(`Hidden ${Buffer.byteLength(payload)} bytes in ${output}`);
}

async function decode(positionals, { out, key }) {
  requirePositionals(positionals, 1);

  const image = await Stenography.openPNG(positionals[0]);
  const payload = key ? image.decodeWithKey(key, true) : image.decode(true);

  if (out) {
    fs.writeFileSync(out, payload);
    console.error(`Wrote ${payload.length} bytes to ${out}`);
  } else {
    process.stdout.write(payload);
  }
}

async function capacity(positionals) {
  requirePositionals(positionals, 1);

  const image = await Stenography.openPNG(positionals[0]);
  console.log(`${Math.floor(image.getMemorySize())} bytes (before gzip compression)`);
}

const COMMANDS = { encode, decode, capacity };

async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  const [command, ...rest] = positionals;

  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (!COMMANDS[command]) {
    throw new UsageError(command ? `Unknown command: ${command}` : "Missing command");
  }

  values.key ??= process.env.PNG_STENO_KEY;
  await COMMANDS[command](rest, values);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    console.error(`Error: ${error.message}`);
    if (error instanceof UsageError || error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
      console.error(`\n${USAGE}`);
      process.exit(2);
    }
    process.exit(1);
  },
);
