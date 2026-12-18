#!/usr/bin/env python3
"""UNTESTED sketch of a TrackNet-lite ball heat-map trainer (see README.md).

Input : 3 consecutive RGB frames stacked to 9 channels, 288x512.
Output: 1-channel heat map (Gaussian around the ball centre), same resolution.
Not run in this repository's CI: needs torch and a prepared dataset.
"""
import argparse, json, os, random

import numpy as np


def build_model():
    import torch.nn as nn

    def block(i, o):
        return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True))

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            self.e1 = nn.Sequential(block(9, 32), block(32, 32))
            self.e2 = nn.Sequential(nn.MaxPool2d(2), block(32, 64), block(64, 64))
            self.e3 = nn.Sequential(nn.MaxPool2d(2), block(64, 128), block(128, 128))
            self.up2 = nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False)
            self.d2 = nn.Sequential(block(128 + 64, 64), block(64, 64))
            self.up1 = nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False)
            self.d1 = nn.Sequential(block(64 + 32, 32), block(32, 32))
            self.out = nn.Conv2d(32, 1, 1)

        def forward(self, x):
            import torch

            a = self.e1(x)
            b = self.e2(a)
            c = self.e3(b)
            d = self.d2(torch.cat([self.up2(c), b], 1))
            d = self.d1(torch.cat([self.up1(d), a], 1))
            return self.out(d)  # logits; apply sigmoid at inference

    return Net()


def gaussian(h, w, x, y, sigma=3.0):
    xs = np.arange(w)[None, :]
    ys = np.arange(h)[:, None]
    return np.exp(-((xs - x) ** 2 + (ys - y) ** 2) / (2 * sigma ** 2)).astype(np.float32)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--export", default="ball.onnx")
    args = ap.parse_args()

    import torch
    from PIL import Image

    labels = json.load(open(os.path.join(args.data, "labels.json")))
    keys = [k for k in labels if labels[k] is not None]
    H, W = 288, 512
    model = build_model()
    opt = torch.optim.Adam(model.parameters(), 1e-3)
    loss_fn = torch.nn.BCEWithLogitsLoss(pos_weight=torch.tensor(50.0))

    def load(clip, idx):
        im = Image.open(os.path.join(args.data, "frames", clip, f"{idx}.jpg")).convert("RGB").resize((W, H))
        return np.asarray(im, dtype=np.float32).transpose(2, 0, 1) / 255.0

    for epoch in range(args.epochs):
        random.shuffle(keys)
        total = 0.0
        for k in keys:
            clip, idx = k.rsplit("/", 1)
            i = int(idx)
            try:
                x = np.concatenate([load(clip, i - 2), load(clip, i - 1), load(clip, i)], 0)
            except FileNotFoundError:
                continue
            bx, by = labels[k]
            y = gaussian(H, W, bx * W / 1920, by * H / 1080)[None]  # assumes 1920x1080 labels
            xt = torch.from_numpy(x)[None]
            yt = torch.from_numpy(y)[None]
            opt.zero_grad()
            loss = loss_fn(model(xt), yt)
            loss.backward()
            opt.step()
            total += float(loss)
        print(f"epoch {epoch}: loss {total / max(len(keys), 1):.5f}")

    model.eval()
    torch.onnx.export(model, torch.zeros(1, 9, H, W), args.export, input_names=["frames"],
                      output_names=["heatmap"], opset_version=17)
    print("exported", args.export)


if __name__ == "__main__":
    main()
