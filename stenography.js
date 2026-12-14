const crypto = require("crypto");
const fs = require("fs");
const { PNG } = require("pngjs");
const { gzipSync, gunzipSync } = require("zlib");

/** 4 bytes of payload length + 32 bytes of SHA-256 hash */
const HEADER_SIZE = 4 + 32;
/** Every pixel stores 3 bits: one in the LSB of R, G and B */
const BITS_PER_PIXEL = 3;
const IV_SIZE = 16;

function pixelsForBytes(byteCount) {
  return Math.ceil((byteCount * 8) / BITS_PER_PIXEL);
}

function toBuffer(data) {
  return typeof data === "string" ? Buffer.from(data, "utf-8") : Buffer.from(data);
}

module.exports = class Stenography {
  png;

  constructor(png) {
    if (png.data.length < 4) {
      throw new Error("Cant use this PNG file");
    }

    this.png = png;
  }

  hashData(binaryData) {
    return crypto.createHash("sha256").update(binaryData).digest();
  }

  deriveAESKey(key) {
    return crypto.createHash("sha256").update(key).digest();
  }

  unmask(pixels) {
    const bytes = [];
    let dataBitIndex = 0;
    let currentByte = 0;

    for (let i = 0; i < pixels.length; i += 4) {
      for (let j = 0; j < 3; j++) {
        const bit = pixels[i + j] & 1;

        currentByte = (currentByte << 1) | bit;
        dataBitIndex++;

        if (dataBitIndex % 8 === 0) {
          bytes.push(currentByte);
          currentByte = 0;
        }
      }
    }

    return Buffer.from(bytes);
  }

  mask(pixels, data) {
    const outputBuffer = Buffer.from(pixels);

    let dataBitIndex = 0;

    for (let i = 0; i < outputBuffer.length; i += 4) {
      for (let j = 0; j < 3; j++) {
        const bit = dataBitIndex < data.length * 8 ? (data[Math.floor(dataBitIndex / 8)] >> (7 - (dataBitIndex % 8))) & 1 : crypto.randomInt(2);

        outputBuffer[i + j] = (outputBuffer[i + j] & 0xfe) | bit;
        dataBitIndex++;
      }
    }

    return outputBuffer;
  }

  clone(buffer = null) {
    const outputPicture = new PNG({
      width: this.png.width,
      height: this.png.height,
    });

    if (!buffer) {
      buffer = this.png.data;
    }

    buffer.copy(outputPicture.data);

    return new Stenography(outputPicture);
  }

  getAvailableEncodeBytes() {
    return (Math.floor(this.png.data.length / 4) * BITS_PER_PIXEL) / 8;
  }

  /**
   * Открыть существующий файл
   */
  static async openPNG(path) {
    return new Promise((resolve, reject) => {
      const parser = new PNG();

      parser.on("error", reject).on("parsed", function () {
        try {
          resolve(new Stenography(this));
        } catch (error) {
          reject(error);
        }
      });

      fs.createReadStream(path).on("error", reject).pipe(parser);
    });
  }

  /**
   * Свободное место в хранилище
   */
  getMemorySize() {
    return this.getAvailableEncodeBytes() - HEADER_SIZE;
  }

  /**
   * Раскодировать изображение
   */
  decode(binary = false) {
    const headerPixels = pixelsForBytes(HEADER_SIZE);

    if (this.png.data.length < headerPixels * 4) {
      throw new Error("Cant decode this container");
    }

    const meta = this.unmask(this.png.data.subarray(0, headerPixels * 4));

    const length = meta.readUInt32BE(0);
    const hash = meta.subarray(4, HEADER_SIZE);

    if (length > this.getMemorySize()) {
      throw new Error("Cant decode this container");
    }

    // Only unmask the pixels that actually hold the header and the payload
    const payloadPixels = pixelsForBytes(HEADER_SIZE + length);
    const data = this.unmask(this.png.data.subarray(0, payloadPixels * 4)).subarray(HEADER_SIZE, HEADER_SIZE + length);

    if (!this.hashData(data).equals(hash)) {
      throw new Error("Cant decode this container");
    }

    const unzippedData = gunzipSync(data);

    return binary ? unzippedData : new TextDecoder().decode(unzippedData);
  }

  /**
   * Закодировать изображение
   */
  encode(data) {
    const binaryData = toBuffer(data);

    /**
     * Сжимаем для экономии места
     */
    const compressedBinaryData = gzipSync(binaryData);

    /**
     * Записываем длину данных
     */
    const length = Buffer.alloc(4);
    length.writeUInt32BE(compressedBinaryData.length, 0);

    /**
     * Записываем хэш данных
     */
    const hash = this.hashData(compressedBinaryData);

    /**
     * Собираем все вместе
     */
    const serializedData = Buffer.concat([length, hash, compressedBinaryData]);

    if (serializedData.length > this.getAvailableEncodeBytes()) {
      throw new Error("Message is too long");
    }

    return this.clone(this.mask(this.png.data, serializedData));
  }

  /**
   * Сохранение картинки
   */
  async saveToFile(path) {
    return new Promise((resolve, reject) => {
      const stream = fs.createWriteStream(path);

      stream.on("error", reject).on("finish", resolve);

      this.png.pack().on("error", reject).pipe(stream);
    });
  }

  /**
   * Закодировать изображение с AES ключом
   */
  encodeWithKey(key, data) {
    const cryptoKey = this.deriveAESKey(key);

    const binaryData = toBuffer(data);

    const iv = crypto.randomBytes(IV_SIZE);
    const cipher = crypto.createCipheriv("aes-256-cbc", cryptoKey, iv);
    const encryptedData = Buffer.concat([cipher.update(binaryData), cipher.final()]);

    const finalData = Buffer.concat([iv, encryptedData]);

    return this.encode(finalData);
  }

  /**
   * Раскодировать изображение с AES ключом
   */
  decodeWithKey(key, binary = false) {
    const cryptoKey = this.deriveAESKey(key);

    const encodedData = this.decode(true);

    if (encodedData.length <= IV_SIZE) {
      throw new Error("Cant decrypt this container: no encrypted data");
    }

    const iv = encodedData.subarray(0, IV_SIZE);
    const encryptedData = encodedData.subarray(IV_SIZE);

    let decryptedData;
    try {
      const decipher = crypto.createDecipheriv("aes-256-cbc", cryptoKey, iv);
      decryptedData = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
    } catch (error) {
      throw new Error("Cant decrypt this container: wrong key or corrupted data", { cause: error });
    }

    // Возвращаем расшифрованные данные
    return binary ? decryptedData : new TextDecoder().decode(decryptedData);
  }

  /**
   * Закодировать файл внутрь изображения
   */
  encodeFile(fromDataPath) {
    const dataBuffer = fs.readFileSync(fromDataPath);

    return this.encode(dataBuffer);
  }

  /**
   * Раскодировать файл внутри изображения
   */
  decodeFile(toDataPath) {
    const decode = this.decode(true);

    fs.writeFileSync(toDataPath, decode);
  }

  /**
   * Закодировать файл внутрь изображения с AES ключом
   */
  encodeFileWithKey(key, fromDataPath) {
    const dataBuffer = fs.readFileSync(fromDataPath);

    return this.encodeWithKey(key, dataBuffer);
  }

  /**
   * Раскодировать файл внутри изображения с AES ключем
   */
  decodeFileWithKey(key, toDataPath) {
    const decode = this.decodeWithKey(key, true);

    fs.writeFileSync(toDataPath, decode);
  }
}
