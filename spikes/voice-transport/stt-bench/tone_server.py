"""AS-D3/D4 spike: T-one behind an OpenAI-compatible /v1/audio/transcriptions endpoint.

Lets the LiveKit worker use T-one through the stock OpenAI STT plugin (just a baseURL change).
The plugin sends the whole turn as WAV after the VAD closes it, so this is T-one run
offline over the turn — on CPU that costs about as much as the streaming finalize.
A true streaming adapter belongs to AS-V1. Logs carry sizes and timings only, never text.

Run (4 CPUs like the VDS):
  docker run --rm --cpuset-cpus 0-3 -p 127.0.0.1:8010:8010 -v fn-stt-hf:/root/.cache/huggingface \
    -v <bench dir>:/bench fn-stt-bench python -u tone_server.py
"""
import io
import json
import time
import wave
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import onnxruntime as ort

CPU_THREADS = 4
TONE_RATE = 8000

_options = ort.SessionOptions()
_options.intra_op_num_threads = CPU_THREADS
_options.inter_op_num_threads = 1
_original_session = ort.InferenceSession
ort.InferenceSession = lambda path, *a, **k: _original_session(path, sess_options=_options, *a, **k)

from tone import StreamingCTCPipeline  # noqa: E402  (after the session patch)
from tone.decoder import DecoderType  # noqa: E402

PIPELINE = StreamingCTCPipeline.from_hugging_face(decoder_type=DecoderType.GREEDY)
LEADING_SILENCE = np.zeros(TONE_RATE // 2, dtype=np.int32)


def to_tone_audio(wav_bytes: bytes) -> np.ndarray:
    with wave.open(io.BytesIO(wav_bytes)) as wav:
        rate, channels = wav.getframerate(), wav.getnchannels()
        samples = np.frombuffer(wav.readframes(wav.getnframes()), dtype=np.int16).astype(np.float32)
    if channels > 1:
        samples = samples.reshape(-1, channels).mean(axis=1)
    if rate != TONE_RATE:
        factor = rate / TONE_RATE
        width = max(1, int(round(factor)))
        smoothed = np.convolve(samples, np.ones(width) / width, mode="same")  # crude anti-aliasing
        positions = np.arange(0, len(smoothed), factor)
        samples = np.interp(positions, np.arange(len(smoothed)), smoothed)
    return np.concatenate([LEADING_SILENCE, samples.astype(np.int32)])


def transcribe(wav_bytes: bytes) -> str:
    phrases = PIPELINE.forward_offline(to_tone_audio(wav_bytes))
    return " ".join(p.text for p in phrases)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:  # noqa: N802 (http.server API)
        if self.path.rstrip("/") != "/v1/audio/transcriptions":
            self.send_error(404)
            return
        started = time.perf_counter()
        body = self.rfile.read(int(self.headers["content-length"]))
        head = f"content-type: {self.headers['content-type']}\r\n\r\n".encode()
        message = BytesParser(policy=HTTP).parsebytes(head + body)
        files = [p for p in message.iter_parts() if p.get_param("name", header="content-disposition") == "file"]
        if not files:
            self.send_error(400, "file part is required")
            return
        audio = files[0].get_payload(decode=True)
        text = transcribe(audio)
        payload = json.dumps({"text": text}, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
        print(f"[tone] audio_bytes={len(audio)} took_ms={(time.perf_counter() - started) * 1000:.0f}", flush=True)

    def log_message(self, *args) -> None:  # silence default access log
        return


if __name__ == "__main__":
    print("[tone] serving on :8010", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8010), Handler).serve_forever()
