# Ball-detector training (scaffold, NOT run)

The app currently ships a **classical detector** (frame differencing + colour blobs, see
`src/vision/classical.ts`). A learned detector would be more accurate, especially for the serve
toss, a ball in front of white clothing, and motion blur. This folder holds an *untested*
starting point for that. It was written without access to a dataset or a GPU, so **no model has
been trained, evaluated or wired into the app**. Treat it as a plan, not a result.

## Contract the app expects (not implemented yet)

`Candidate[]` per frame, same as `ClassicalBallDetector.detect`: `{ x, y, score, area }` in the
analysis resolution. A model-based detector would replace the class inside
`src/vision/detector.worker.ts` (e.g. with `onnxruntime-web`, WebGPU → WASM fallback) and keep the
tracker and everything downstream unchanged.

## Suggested recipe

1. Data: a public ball-annotated table-tennis dataset such as OpenTTGames (frame-level ball
   positions plus bounce/net events). **Check the licence** - several are non-commercial.
2. Model: a TrackNet-style heat-map network fed with 3 consecutive frames (9 channels) cropped to
   the calibrated table region. `train_tracknet_lite.py` is a compact PyTorch sketch.
3. Export to ONNX (`--export`), quantise to fp16/int8, keep it under ~6 MB.
4. Evaluate recall/precision at a 5 px tolerance on held-out *matches* (not frames).

```
pip install torch numpy pillow onnx
python train_tracknet_lite.py --data /path/to/prepared --epochs 30 --export ball.onnx
```

`--data` must contain `frames/<clip>/<idx>.jpg` and `labels.json` mapping `clip/idx -> [x, y] | null`.
