// session.js — one Gemini Live conversation over a WebSocket.
//
// The phone talks to Google directly: no PC, no server of ours. The API key is
// the user's own, kept in this browser's storage and sent only to Google.
// Works in browsers and in Node 22+ (global WebSocket), which is how it is tested.

const URL_BASE =
  "wss://generativelanguage.googleapis.com/ws/" +
  "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=";

export const DEFAULT_MODEL = "models/gemini-3.1-flash-live-preview";

function b64FromBytes(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function bytesFromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export class LiveSession {
  /**
   * opts: { key, model, voice, system, tools, resumeHandle }
   * events (assign functions): onOpen, onClose(reason), onAudio(Int16Array 24 kHz),
   *   onUserText(text), onModelText(text), onTurnDone(), onInterrupted(),
   *   onToolCall({id, name, args}), onHandle(handle), onError(msg)
   */
  constructor(opts) {
    this.opts = opts;
    this.ws = null;
    this.ready = false;
    this.closedByUs = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const { key, model, voice, system, tools, resumeHandle } = this.opts;
      let settled = false;
      const ws = new WebSocket(URL_BASE + encodeURIComponent(key));
      this.ws = ws;
      const fail = (msg) => {
        if (!settled) { settled = true; reject(new Error(msg)); }
      };
      const timer = setTimeout(() => { fail("O Gemini não respondeu a tempo."); try { ws.close(); } catch {} }, 15000);

      ws.onopen = () => {
        const setup = {
          model: model || DEFAULT_MODEL,
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || "Charon" } } },
          },
          systemInstruction: { parts: [{ text: system || "" }] },
          tools: tools && tools.length ? [{ functionDeclarations: tools }] : [],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: { slidingWindow: {} },
          sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
        };
        ws.send(JSON.stringify({ setup }));
      };

      ws.onmessage = async (ev) => {
        let raw = ev.data;
        if (typeof raw !== "string") {
          raw = typeof raw.text === "function" ? await raw.text() : new TextDecoder().decode(raw);
        }
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }

        if (msg.setupComplete) {
          clearTimeout(timer);
          this.ready = true;
          settled = true;
          resolve();
          this.onOpen?.();
          return;
        }
        if (msg.sessionResumptionUpdate?.newHandle && msg.sessionResumptionUpdate.resumable !== false) {
          this.onHandle?.(msg.sessionResumptionUpdate.newHandle);
        }
        if (msg.goAway) this.onGoAway?.();
        if (msg.toolCall?.functionCalls) {
          for (const fc of msg.toolCall.functionCalls) {
            this.onToolCall?.({ id: fc.id, name: fc.name, args: fc.args || {} });
          }
        }
        const sc = msg.serverContent;
        if (sc) {
          if (sc.interrupted) this.onInterrupted?.();
          for (const p of sc.modelTurn?.parts || []) {
            if (p.inlineData?.data && (p.inlineData.mimeType || "").startsWith("audio/pcm")) {
              const b = bytesFromB64(p.inlineData.data);
              this.onAudio?.(new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1));
            }
          }
          if (sc.inputTranscription?.text) this.onUserText?.(sc.inputTranscription.text);
          if (sc.outputTranscription?.text) this.onModelText?.(sc.outputTranscription.text);
          if (sc.turnComplete) this.onTurnDone?.();
        }
      };

      ws.onerror = () => fail("Não consegui conectar ao Gemini. Verifique a internet e a chave.");
      ws.onclose = (ev) => {
        clearTimeout(timer);
        this.ready = false;
        const why = ev.reason || (ev.code === 1008 ? "chave inválida ou sem permissão" : `código ${ev.code}`);
        if (!settled) fail(`O Gemini recusou a conexão (${why}).`);
        if (!this.closedByUs) this.onClose?.(why);
      };
    });
  }

  sendAudio(int16) {
    if (!this.ready) return;
    const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
    this.ws.send(JSON.stringify({
      realtimeInput: { audio: { data: b64FromBytes(bytes), mimeType: "audio/pcm;rate=16000" } },
    }));
  }

  sendText(text) {
    if (!this.ready) return;
    this.ws.send(JSON.stringify({ realtimeInput: { text } }));
  }

  sendToolResult(id, name, result) {
    if (!this.ready) return;
    this.ws.send(JSON.stringify({
      toolResponse: { functionResponses: [{ id, name, response: { result } }] },
    }));
  }

  close() {
    this.closedByUs = true;
    this.ready = false;
    try { this.ws?.close(); } catch {}
  }
}
