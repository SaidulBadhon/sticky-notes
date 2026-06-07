// AudioWorklet processor: batches mono microphone samples into fixed-size
// frames and ships them to the dictation controller on the main thread.
// Dependency-free so it can load directly via audioWorklet.addModule.

const FRAME = 2048;

class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(FRAME);
    this._n = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this._buf[this._n++] = channel[i];
        if (this._n === FRAME) {
          this.port.postMessage(this._buf, [this._buf.buffer]);
          this._buf = new Float32Array(FRAME);
          this._n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('pcm-worklet', PcmWorklet);
