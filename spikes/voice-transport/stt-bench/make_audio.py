"""Synthesize the spike phrases with Piper (via Speaches) as raw PCM16 mono at 8 and 16 kHz.

Usage: python make_audio.py  (Speaches on 127.0.0.1:8000, voice denis — not the agent's voice)
Writes audio/<n>.<rate>.pcm and audio/refs.json.
"""
import json
import pathlib
import urllib.request

HERE = pathlib.Path(__file__).parent
PHRASES = json.loads((HERE.parent / "agent" / "phrases.json").read_text(encoding="utf-8"))
OUT = HERE / "audio"


def synthesize(text: str, rate: int) -> bytes:
    body = json.dumps({
        "model": "speaches-ai/piper-ru_RU-denis-medium",
        "voice": "denis",
        "input": text,
        "response_format": "pcm",
        "sample_rate": rate,
    }).encode("utf-8")
    request = urllib.request.Request(
        "http://127.0.0.1:8000/v1/audio/speech", data=body, headers={"content-type": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


OUT.mkdir(exist_ok=True)
for index, text in enumerate(PHRASES, start=1):
    for rate in (8000, 16000):
        (OUT / f"{index}.{rate}.pcm").write_bytes(synthesize(text, rate))
(OUT / "refs.json").write_text(json.dumps(PHRASES, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"wrote {len(PHRASES)} phrases to {OUT}")
