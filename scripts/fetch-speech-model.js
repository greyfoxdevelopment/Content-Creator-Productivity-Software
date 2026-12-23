'use strict';
/* Downloads the offline English speech model (about 128 MB download, 45 MB kept).
   sherpa-onnx streaming zipformer 20M, Apache-2.0: https://github.com/k2-fsa/sherpa-onnx */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const NAME = 'sherpa-onnx-streaming-zipformer-en-20M-2023-02-17';
const URL_ = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${NAME}.tar.bz2`;
const SHA256 = '9c559283e8498d3fe95913c79ca1cb454bb26281ac2b102b41306c7d752765d9';
const FILES = {
  'encoder.int8.onnx': 'encoder-epoch-99-avg-1.int8.onnx', 'decoder.onnx': 'decoder-epoch-99-avg-1.onnx',
  'joiner.int8.onnx': 'joiner-epoch-99-avg-1.int8.onnx', 'tokens.txt': 'tokens.txt'
};
const out = path.join(__dirname, '..', 'models', 'speech');

(async () => {
  if (Object.keys(FILES).every((f) => fs.existsSync(path.join(out, f)))) { console.log('Speech model already present.'); return; }
  console.log('Downloading the offline speech model…');
  const res = await fetch(URL_);
  if (!res.ok) throw new Error(`Download failed (${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== SHA256) throw new Error('The downloaded model failed its integrity check.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vwp-model-'));
  // Older Windows tar.exe cannot unpack bzip2, so decompress here first.
  await pipeline(Readable.from([bytes]), require('unbzip2-stream')(), fs.createWriteStream(path.join(tmp, 'model.tar')));
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-xf', 'model.tar'], { cwd: tmp });
  fs.mkdirSync(out, { recursive: true });
  for (const [to, from] of Object.entries(FILES)) fs.copyFileSync(path.join(tmp, NAME, from), path.join(out, to));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('Speech model ready.');
})().catch((err) => { console.error(err.message); process.exit(1); });
