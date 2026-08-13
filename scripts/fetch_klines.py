#!/usr/bin/env python3
"""Build-time public kline cache. No API key. Paper desk only."""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from pathlib import Path

SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "JUPUSDT", "BONKUSDT"]
ENDPOINTS = [
    "https://api.binance.com/api/v3/klines",
    "https://data-api.binance.vision/api/v3/klines",
]
OUT = Path(__file__).resolve().parents[1] / "docs" / "data"


def fetch(symbol: str) -> list:
    last_err = None
    for base in ENDPOINTS:
        url = f"{base}?symbol={symbol}&interval=1h&limit=500"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "heng-quant-cache/1"})
            with urllib.request.urlopen(req, timeout=30) as r:
                if r.status != 200:
                    last_err = f"{url} -> {r.status}"
                    continue
                data = json.loads(r.read().decode("utf-8"))
                if isinstance(data, list) and data:
                    return data, url
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last_err = f"{url} -> {e}"
            continue
    raise SystemExit(f"skip/fail {symbol}: {last_err}")


def compact(raw: list, symbol: str) -> dict:
    bars = []
    for k in raw:
        bars.append(
            {
                "t": int(k[0]),
                "o": float(k[1]),
                "h": float(k[2]),
                "l": float(k[3]),
                "c": float(k[4]),
                "v": float(k[5]),
            }
        )
    return {"symbol": symbol, "interval": "1h", "bars": bars}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    meta = {
        "interval": "1h",
        "source": "binance-public-klines",
        "fetchedAt": int(time.time() * 1000),
        "symbols": [],
    }
    used = None
    for sym in SYMBOLS:
        try:
            raw, url = fetch(sym)
        except SystemExit as e:
            print(e)
            continue
        used = url.split("?")[0]
        doc = compact(raw, sym)
        fp = OUT / f"{sym}.json"
        fp.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
        last = doc["bars"][-1]
        meta["symbols"].append(
            {
                "symbol": sym,
                "n": len(doc["bars"]),
                "t0": doc["bars"][0]["t"],
                "t1": last["t"],
                "last": last["c"],
                "bytes": fp.stat().st_size,
            }
        )
        print(sym, "n=", len(doc["bars"]), "last=", last["c"], "via", used)
    meta["endpoint"] = used
    (OUT / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("wrote", OUT / "meta.json")


if __name__ == "__main__":
    main()
