'use strict';
/* Runs in its own utility process so recognition never stalls the interface.
   Everything is local: audio is never written to disk or sent anywhere. */
const path = require('path');
const fs = require('fs');

let recognizer = null;
let stream = null;
const port = process.parentPort;

function start(dir) {
  const sherpa = require('sherpa-onnx-node');
  const file = (name) => {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) throw new Error('The speech model is not installed.');
    return p;
  };
  recognizer = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: file('encoder.int8.onnx'), decoder: file('decoder.onnx'), joiner: file('joiner.int8.onnx') },
      tokens: file('tokens.txt'), numThreads: 2, provider: 'cpu', debug: 0
    },
    enableEndpoint: 1, rule1MinTrailingSilence: 2.4, rule2MinTrailingSilence: 1.0, rule3MinUtteranceLength: 20
  });
  stream = recognizer.createStream();
  // A little leading silence stops the first word being clipped.
  stream.acceptWaveform({ sampleRate: 16000, samples: new Float32Array(8000) });
}

let last = '';
function audio(samples) {
  if (!recognizer) return;
  stream.acceptWaveform({ sampleRate: 16000, samples });
  while (recognizer.isReady(stream)) recognizer.decode(stream);
  const text = recognizer.getResult(stream).text.trim();
  const final = recognizer.isEndpoint(stream);
  if (text && (text !== last || final)) port.postMessage({ type: 'result', text, final });
  last = text;
  if (final) { recognizer.reset(stream); last = ''; }
}

port.on('message', ({ data }) => {
  try {
    if (data.type === 'start') { start(data.dir); port.postMessage({ type: 'ready' }); }
    else if (data.type === 'audio') audio(new Float32Array(data.samples));
  } catch (err) {
    port.postMessage({ type: 'error', message: err.message });
  }
});
