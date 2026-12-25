"""Speak script.json with the open Kokoro voice, one file per line.

Needs `pip install "sherpa-onnx<1.12"` and kokoro-en-v0_19 from the sherpa-onnx releases:
    python narrate.py <model folder> <output folder>
"""
import json, sys, wave
from pathlib import Path
import numpy as np
import sherpa_onnx

model, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
    kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
        model=str(model / "model.onnx"), voices=str(model / "voices.bin"),
        tokens=str(model / "tokens.txt"), data_dir=str(model / "espeak-ng-data")),
    num_threads=4)))
total, lengths = 0, {}
for line in json.loads(Path(__file__).with_name("script.json").read_text()):
    audio = tts.generate(line["say"], sid=int(sys.argv[3]) if len(sys.argv) > 3 else 9, speed=1.04)
    samples = np.array(audio.samples)
    samples = samples / max(0.01, np.abs(samples).max()) * 0.85
    with wave.open(str(out / f"{line['id']}.wav"), "wb") as file:
        file.setparams((1, 2, audio.sample_rate, 0, "NONE", ""))
        file.writeframes((samples * 32767).astype("<i2").tobytes())
    lengths[line["id"]] = round(len(samples) / audio.sample_rate, 2)
    total += lengths[line["id"]]
(out / "lengths.json").write_text(json.dumps(lengths, indent=1))
print(lengths, round(total, 1))
