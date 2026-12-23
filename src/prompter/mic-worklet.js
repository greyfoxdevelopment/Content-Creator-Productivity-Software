// Collects microphone samples into 100 ms blocks.
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.buffer = new Float32Array(1600); this.length = 0; }
  process(inputs) {
    const channel = inputs[0][0];
    if (channel) {
      for (const sample of channel) {
        this.buffer[this.length++] = sample;
        if (this.length === this.buffer.length) { this.port.postMessage(this.buffer.slice()); this.length = 0; }
      }
    }
    return true;
  }
}
registerProcessor('mic', Mic);
