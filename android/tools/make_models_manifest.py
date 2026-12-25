#!/usr/bin/env python3
"""Write assets-src/models.json, the app's list of models.

Every entry names the URLs a page actually fetches, the prefix that decides
which downloads belong to it, and the page that uses it. Sizes are read from the
server (a HEAD per file), never typed from memory, so the number the app shows
before a download is the number the server will send.

Run it with network access when a page changes its model, or when a size drifts:

    python3 tools/make_models_manifest.py

The generated file is committed, so a build needs no network.
"""

import json
import os
import sys
import urllib.request

HF = "https://huggingface.co"

MODELS = [
    {
        "id": "piper-voice-id",
        "name": "Piper voice, Indonesian news (id_ID-news_tts-medium)",
        "page": "small-models-tts.html",
        "match": [HF + "/rhasspy/piper-voices/resolve/main/id/id_ID/news_tts/medium/"],
        "entry": [
            HF + "/rhasspy/piper-voices/resolve/main/id/id_ID/news_tts/medium/id_ID-news_tts-medium.onnx",
            HF + "/rhasspy/piper-voices/resolve/main/id/id_ID/news_tts/medium/id_ID-news_tts-medium.onnx.json",
        ],
    },
    {
        "id": "piper-voice-en-us",
        "name": "Piper voice, US English (en_US-hfc_female-medium)",
        "page": "small-models-tts.html",
        "match": [HF + "/rhasspy/piper-voices/resolve/main/en/en_US/hfc_female/medium/"],
        "entry": [
            HF + "/rhasspy/piper-voices/resolve/main/en/en_US/hfc_female/medium/en_US-hfc_female-medium.onnx",
            HF + "/rhasspy/piper-voices/resolve/main/en/en_US/hfc_female/medium/en_US-hfc_female-medium.onnx.json",
        ],
    },
    {
        "id": "piper-voice-en-gb",
        "name": "Piper voice, British English (en_GB-alba-medium)",
        "page": "small-models-tts.html",
        "match": [HF + "/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/"],
        "entry": [
            HF + "/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx",
            HF + "/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx.json",
        ],
    },
    {
        "id": "silero-vad",
        "name": "Silero VAD, the speech gate (silero_vad.onnx)",
        "page": "small-models-stt.html",
        "match": ["https://raw.githubusercontent.com/snakers4/silero-vad/master/src/silero_vad/data/"],
        "entry": [
            "https://raw.githubusercontent.com/snakers4/silero-vad/master/src/silero_vad/data/silero_vad.onnx",
        ],
    },
    {
        "id": "whisper-tiny-q8",
        "name": "Whisper tiny, quantised (Xenova/whisper-tiny)",
        "page": "small-models-stt.html",
        "match": [HF + "/Xenova/whisper-tiny/"],
        "entry": [
            HF + "/Xenova/whisper-tiny/resolve/main/config.json",
            HF + "/Xenova/whisper-tiny/resolve/main/preprocessor_config.json",
            HF + "/Xenova/whisper-tiny/resolve/main/generation_config.json",
            HF + "/Xenova/whisper-tiny/resolve/main/tokenizer.json",
            HF + "/Xenova/whisper-tiny/resolve/main/tokenizer_config.json",
            HF + "/Xenova/whisper-tiny/resolve/main/vocab.json",
            HF + "/Xenova/whisper-tiny/resolve/main/merges.txt",
            HF + "/Xenova/whisper-tiny/resolve/main/added_tokens.json",
            HF + "/Xenova/whisper-tiny/resolve/main/special_tokens_map.json",
            HF + "/Xenova/whisper-tiny/resolve/main/normalizer.json",
            HF + "/Xenova/whisper-tiny/resolve/main/onnx/encoder_model_quantized.onnx",
            HF + "/Xenova/whisper-tiny/resolve/main/onnx/decoder_model_merged_quantized.onnx",
        ],
    },
    {
        "id": "depth-anything-v2-small",
        "name": "Depth Anything V2 small, quantised (onnx-community)",
        "page": "small-models-3d-parse.html",
        "match": [HF + "/onnx-community/depth-anything-v2-small/"],
        "entry": [
            HF + "/onnx-community/depth-anything-v2-small/resolve/main/config.json",
            HF + "/onnx-community/depth-anything-v2-small/resolve/main/preprocessor_config.json",
            HF + "/onnx-community/depth-anything-v2-small/resolve/main/quantize_config.json",
            HF + "/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx",
        ],
    },
    {
        "id": "hand-landmarker",
        "name": "MediaPipe hand landmarker (hand_landmarker.task)",
        "page": "small-models-vision.html",
        "match": ["https://storage.googleapis.com/mediapipe-models/hand_landmarker/"],
        "entry": [
            "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
        ],
    },
    {
        "id": "pose-landmarker-lite",
        "name": "MediaPipe pose landmarker, lite (pose_landmarker_lite.task)",
        "page": "small-models-vision.html",
        "match": ["https://storage.googleapis.com/mediapipe-models/pose_landmarker/"],
        "entry": [
            "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
        ],
    },
]


def size_of(url):
    """Content-Length of the file the server will actually send, following redirects."""
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "daya-manifest/1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        length = r.headers.get("Content-Length")
        if length is None:
            raise RuntimeError("no content-length for " + url)
        return int(length)


def main():
    out = []
    for m in MODELS:
        total = 0
        missing = []
        for url in m["entry"]:
            try:
                total += size_of(url)
            except Exception as err:  # a URL that moved must be seen, not guessed
                missing.append("%s (%s)" % (url, err))
        if missing:
            print("could not size:\n  " + "\n  ".join(missing), file=sys.stderr)
            return 1
        entry = dict(m)
        entry["bytes"] = total
        out.append(entry)
        print("%-28s %10d  %s" % (m["id"], total, m["page"]))

    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "assets-src", "models.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"comment": "Generated by tools/make_models_manifest.py from the servers' own "
                              "content-length. Do not hand-edit sizes.",
                   "models": out}, f, indent=2)
        f.write("\n")
    print("wrote", path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
