"""AS-D3 spike: streaming STT on CPU, fed in real time like a live microphone.

For each phrase the audio (plus TRAILING_SILENCE_MS, what the VAD waits before it closes the
turn) is fed chunk by chunk at wall-clock pace. Latency = time from the moment the last audio
arrived (the VAD would fire here) to the final text. A recognizer that cannot keep up with
real time accumulates a backlog, and that backlog shows up in the latency too.

Usage (inside the bench image, 4 CPUs like the VDS):
  python bench.py tone [greedy|beam]  # T-one, 8 kHz, 300 ms chunks
  python bench.py vosk <model>    # Vosk, 16 kHz, 100 ms chunks
"""
import json
import pathlib
import re
import sys
import time

import numpy as np

AUDIO = pathlib.Path(__file__).parent / "audio"
TRAILING_SILENCE_MS = 300
# A live microphone has a pause before the phrase; streaming models clip the first word without it.
LEADING_SILENCE_MS = 500
CPU_THREADS = 4
SPEACHES_URL = "http://host.docker.internal:8000"


class ToneEngine:
    rate = 8000

    def __init__(self, decoder: str) -> None:
        import onnxruntime as ort
        from tone import StreamingCTCPipeline
        from tone.decoder import DecoderType

        # onnxruntime sizes its pool by the host's cores, not the container's cpuset: pin it.
        options = ort.SessionOptions()
        options.intra_op_num_threads = CPU_THREADS
        options.inter_op_num_threads = 1
        original = ort.InferenceSession
        ort.InferenceSession = lambda path, *a, **k: original(path, sess_options=options, *a, **k)
        # greedy: acoustic model only (144 MB); beam: adds the 5.4 GB KenLM language model.
        kind = DecoderType.BEAM_SEARCH if decoder == "beam" else DecoderType.GREEDY
        self.pipeline = StreamingCTCPipeline.from_hugging_face(decoder_type=kind)
        self.chunk = StreamingCTCPipeline.CHUNK_SIZE

    def start(self) -> None:
        self.state = None
        self.text: list[str] = []

    def feed(self, samples: np.ndarray) -> None:
        phrases, self.state = self.pipeline.forward(samples.astype(np.int32), self.state)
        self.text += [p.text for p in phrases]

    def finish(self) -> str:
        phrases, _ = self.pipeline.finalize(self.state)
        return " ".join(self.text + [p.text for p in phrases])


class VoskEngine:
    rate = 16000

    def __init__(self, model_dir: str) -> None:
        from vosk import Model, SetLogLevel

        SetLogLevel(-1)
        self.model = Model(model_dir)
        self.chunk = self.rate // 10

    def start(self) -> None:
        from vosk import KaldiRecognizer

        self.recognizer = KaldiRecognizer(self.model, self.rate)
        self.text: list[str] = []

    def feed(self, samples: np.ndarray) -> None:
        if self.recognizer.AcceptWaveform(samples.astype(np.int16).tobytes()):
            self.text.append(json.loads(self.recognizer.Result())["text"])

    def finish(self) -> str:
        return " ".join(self.text + [json.loads(self.recognizer.FinalResult())["text"]]).strip()


class WhisperEngine:
    """Baseline: batch faster-whisper in Speaches (its own 4-CPU container), sent at end of turn."""

    rate = 16000

    def __init__(self, model: str) -> None:
        self.model = model
        self.chunk = self.rate // 10

    def start(self) -> None:
        self.buffer: list[np.ndarray] = []

    def feed(self, samples: np.ndarray) -> None:
        self.buffer.append(samples.astype(np.int16))

    def finish(self) -> str:
        import io
        import urllib.request
        import uuid
        import wave

        wav = io.BytesIO()
        with wave.open(wav, "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(2)
            out.setframerate(self.rate)
            out.writeframes(np.concatenate(self.buffer).tobytes())
        boundary = uuid.uuid4().hex
        parts = [
            f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
            for k, v in (("model", self.model), ("language", "ru"))
        ]
        file_head = f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n'
        body = b"".join(parts) + file_head.encode() + wav.getvalue() + f"\r\n--{boundary}--\r\n".encode()
        request = urllib.request.Request(
            f"{SPEACHES_URL}/v1/audio/transcriptions",
            data=body,
            headers={"content-type": f"multipart/form-data; boundary={boundary}"},
        )
        with urllib.request.urlopen(request, timeout=120) as response:
            return json.loads(response.read())["text"]


def run_phrase(engine, samples: np.ndarray) -> tuple[str, float]:
    lead = np.zeros(engine.rate * LEADING_SILENCE_MS // 1000, dtype=samples.dtype)
    trail = np.zeros(engine.rate * TRAILING_SILENCE_MS // 1000, dtype=samples.dtype)
    audio = np.concatenate([lead, samples, trail])
    audio = np.pad(audio, (0, -len(audio) % engine.chunk))
    chunk_seconds = engine.chunk / engine.rate
    engine.start()
    started = time.perf_counter()
    for i in range(len(audio) // engine.chunk):
        arrives = started + (i + 1) * chunk_seconds
        delay = arrives - time.perf_counter()
        if delay > 0:
            time.sleep(delay)
        engine.feed(audio[i * engine.chunk:(i + 1) * engine.chunk])
    audio_end = started + len(audio) / engine.rate
    text = engine.finish()
    return text, (time.perf_counter() - audio_end) * 1000


def normalize(text: str) -> list[str]:
    return re.sub(r"[^\w\s]", " ", text.lower().replace("ё", "е")).split()


def word_errors(ref: list[str], hyp: list[str]) -> int:
    row = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, start=1):
        prev, row[0] = row[0], i
        for j, h in enumerate(hyp, start=1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (r != h))
    return row[-1]


def main() -> None:
    name = sys.argv[1]
    loaded = time.perf_counter()
    if name == "tone":
        engine = ToneEngine(sys.argv[2] if len(sys.argv) > 2 else "greedy")
    elif name == "whisper":
        engine = WhisperEngine(sys.argv[2] if len(sys.argv) > 2 else "Systran/faster-whisper-small")
    else:
        engine = VoskEngine(sys.argv[2])
    print(f"[{name}] model load {time.perf_counter() - loaded:.1f}s")
    refs = json.loads((AUDIO / "refs.json").read_text(encoding="utf-8"))
    latencies, errors, words = [], 0, 0
    for index, ref in enumerate(refs, start=1):
        samples = np.frombuffer((AUDIO / f"{index}.{engine.rate}.pcm").read_bytes(), dtype=np.int16)
        text, latency = run_phrase(engine, samples)
        ref_words = normalize(ref)
        errs = word_errors(ref_words, normalize(text))
        errors, words = errors + errs, words + len(ref_words)
        latencies.append(latency)
        print(f"[{name}] {index:2} latency={latency:6.0f}ms errors={errs} | {text}")
    p50, p90 = np.percentile(latencies, [50, 90])
    print(f"[{name}] p50={p50:.0f}ms p90={p90:.0f}ms max={max(latencies):.0f}ms WER={errors / words:.1%}")


if __name__ == "__main__":
    main()
