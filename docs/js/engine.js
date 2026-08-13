/* 衡 HENG — client-side paper engine. No keys, no chain, no live orders. */
(function (g) {
  "use strict";

  var FEE = 0.0005; /* 5 bps */
  var START_CASH = 10000;

  var STRATS = {
    ma: { id: "ma", name: "双均线", short: "MA" },
    mom: { id: "mom", name: "动量", short: "MOM" },
    mr: { id: "mr", name: "均值回归", short: "MR" },
  };

  var DEFAULTS = {
    ma: { fast: 12, slow: 26 },
    mom: { n: 24, thresh: 2 },
    mr: { n: 48, zLong: -1.2, zShort: 1.2 },
  };

  function smaAt(closes, n, i) {
    if (n < 1 || i < n - 1) return null;
    var s = 0;
    for (var k = i - n + 1; k <= i; k++) s += closes[k];
    return s / n;
  }

  function smaSeries(closes, n) {
    var out = new Array(closes.length);
    for (var i = 0; i < closes.length; i++) out[i] = smaAt(closes, n, i);
    return out;
  }

  function stdAt(closes, mean, n, i) {
    if (mean == null) return null;
    var v = 0;
    for (var k = i - n + 1; k <= i; k++) {
      var d = closes[k] - mean;
      v += d * d;
    }
    return Math.sqrt(v / n);
  }

  function signalsMA(closes, fast, slow) {
    var n = closes.length;
    var sig = new Array(n);
    var fN = Math.max(1, fast | 0);
    var sN = Math.max(fN + 1, slow | 0);
    for (var i = 0; i < n; i++) {
      var f = smaAt(closes, fN, i);
      var s = smaAt(closes, sN, i);
      if (f == null || s == null) sig[i] = null;
      else sig[i] = f > s ? 1 : 0;
    }
    return sig;
  }

  function signalsMom(closes, bars, threshPct) {
    var n = closes.length;
    var sig = new Array(n);
    var N = Math.max(1, bars | 0);
    var th = threshPct / 100;
    for (var i = 0; i < n; i++) {
      if (i < N) {
        sig[i] = null;
        continue;
      }
      var prev = closes[i - N];
      if (!prev) {
        sig[i] = null;
        continue;
      }
      var ret = (closes[i] - prev) / prev;
      sig[i] = ret > th ? 1 : 0;
    }
    return sig;
  }

  function signalsMR(closes, nSma, zLong, zShort) {
    var n = closes.length;
    var sig = new Array(n);
    var N = Math.max(2, nSma | 0);
    var last = 0;
    for (var i = 0; i < n; i++) {
      var m = smaAt(closes, N, i);
      var sd = stdAt(closes, m, N, i);
      if (m == null || sd == null) {
        sig[i] = null;
        continue;
      }
      if (sd < 1e-18) {
        sig[i] = last;
        continue;
      }
      var z = (closes[i] - m) / sd;
      if (z < zLong) last = 1;
      else if (z > zShort) last = -1;
      sig[i] = last;
    }
    return sig;
  }

  function computeSignals(bars, stratId, params) {
    var closes = bars.map(function (b) {
      return b.c;
    });
    var p = params || {};
    if (stratId === "ma") {
      return signalsMA(closes, p.fast || 12, p.slow || 26);
    }
    if (stratId === "mom") {
      return signalsMom(closes, p.n || 24, p.thresh == null ? 2 : p.thresh);
    }
    if (stratId === "mr") {
      return signalsMR(
        closes,
        p.n || 48,
        p.zLong == null ? -1.2 : p.zLong,
        p.zShort == null ? 1.2 : p.zShort
      );
    }
    return closes.map(function () {
      return null;
    });
  }

  function overlays(bars, stratId, params) {
    var closes = bars.map(function (b) {
      return b.c;
    });
    var p = params || {};
    if (stratId === "ma") {
      return [
        { id: "fast", name: "MA" + (p.fast || 12), values: smaSeries(closes, p.fast || 12), kind: "fast" },
        { id: "slow", name: "MA" + (p.slow || 26), values: smaSeries(closes, p.slow || 26), kind: "slow" },
      ];
    }
    if (stratId === "mr") {
      return [{ id: "sma", name: "SMA" + (p.n || 48), values: smaSeries(closes, p.n || 48), kind: "slow" }];
    }
    return [];
  }

  function stratName(id) {
    return (STRATS[id] && STRATS[id].name) || id;
  }

  function applyTarget(state, symbol, target, price, t, note, sizePct) {
    var pos = state.positions[symbol] || { qty: 0, avg: 0, side: 0 };
    var fee = FEE;
    var closed = null;

    function flatten(reason) {
      if (!pos.qty) return;
      var qty = pos.qty;
      var abs = Math.abs(qty);
      var notional = abs * price;
      var f = notional * fee;
      var side, pnl;
      if (qty > 0) {
        state.cash += notional - f;
        side = "SELL";
        pnl = (price - pos.avg) * abs - f - pos.entryFee;
      } else {
        state.cash -= notional + f;
        side = "COVER";
        pnl = (pos.avg - price) * abs - f - pos.entryFee;
      }
      state.fills.push({
        t: t,
        symbol: symbol,
        side: side,
        price: price,
        qty: abs,
        fee: f,
        note: reason,
      });
      closed = { pnl: pnl, side: qty > 0 ? "long" : "short", symbol: symbol };
      pos = { qty: 0, avg: 0, side: 0, entryFee: 0 };
      state.positions[symbol] = pos;
    }

    var curSide = pos.qty > 0 ? 1 : pos.qty < 0 ? -1 : 0;
    if (curSide !== 0 && curSide !== target) {
      flatten(note + (target === 0 ? " · 平仓" : " · 反手平仓"));
      curSide = 0;
    }
    if (target === 0 || curSide === target) {
      state.positions[symbol] = pos;
      return closed;
    }

    var budget = state.cash * (sizePct / 100);
    if (!(budget > 1) || !(price > 0)) {
      state.positions[symbol] = pos;
      return closed;
    }

    if (target === 1) {
      var costPx = price * (1 + fee);
      var qty = budget / costPx;
      var notional = qty * price;
      var f = notional * fee;
      state.cash -= notional + f;
      pos = { qty: qty, avg: price, side: 1, entryFee: f };
      state.fills.push({
        t: t,
        symbol: symbol,
        side: "BUY",
        price: price,
        qty: qty,
        fee: f,
        note: note,
      });
    } else {
      var qtyS = budget / price;
      var notionalS = qtyS * price;
      var fS = notionalS * fee;
      state.cash += notionalS - fS;
      pos = { qty: -qtyS, avg: price, side: -1, entryFee: fS };
      state.fills.push({
        t: t,
        symbol: symbol,
        side: "SHORT",
        price: price,
        qty: qtyS,
        fee: fS,
        note: note + " · 合成空，非链上借贷",
      });
    }
    state.positions[symbol] = pos;
    return closed;
  }

  function markEquity(cash, positions, marks) {
    var eq = cash;
    Object.keys(positions).forEach(function (sym) {
      var p = positions[sym];
      var m = marks[sym];
      if (p && p.qty && m != null) eq += p.qty * m;
    });
    return eq;
  }

  function maxDrawdown(curve) {
    var peak = -Infinity;
    var dd = 0;
    for (var i = 0; i < curve.length; i++) {
      var v = curve[i].eq;
      if (v > peak) peak = v;
      if (peak > 0) {
        var d = (peak - v) / peak;
        if (d > dd) dd = d;
      }
    }
    return dd;
  }

  function simulate(seriesMap, cfg, asOfT) {
    var sizePct = cfg.sizePct || 100;
    var mode = cfg.mode || "global";
    var params = cfg.params || DEFAULTS;
    var symCfg = cfg.symbols || {};
    var armed = Object.keys(seriesMap).filter(function (s) {
      return seriesMap[s] && seriesMap[s].bars && seriesMap[s].bars.length && symCfg[s] && symCfg[s].on;
    });

    var byT = {};
    var allT = {};
    armed.forEach(function (s) {
      byT[s] = {};
      seriesMap[s].bars.forEach(function (b) {
        byT[s][b.t] = b;
        allT[b.t] = true;
      });
    });
    var times = Object.keys(allT)
      .map(Number)
      .sort(function (a, b) {
        return a - b;
      });

    var events = [];
    var lastSig = {};
    armed.forEach(function (s) {
      var strat = mode === "global" ? cfg.globalStrategy : symCfg[s].strategy;
      if (!strat) strat = "ma";
      var p = params[strat] || DEFAULTS[strat];
      var bars = seriesMap[s].bars;
      var sig = computeSignals(bars, strat, p);
      lastSig[s] = { strat: strat, series: sig };
      var prev = 0;
      var seen = false;
      for (var i = 0; i < bars.length - 1; i++) {
        var cur = sig[i];
        if (cur == null) continue;
        if (!seen) {
          seen = true;
          prev = 0;
        }
        if (cur !== prev) {
          events.push({
            t: bars[i + 1].t,
            px: bars[i + 1].o,
            symbol: s,
            target: cur,
            strat: strat,
          });
          prev = cur;
        }
      }
    });
    events.sort(function (a, b) {
      if (a.t !== b.t) return a.t - b.t;
      return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0;
    });

    var state = { cash: START_CASH, positions: {}, fills: [] };
    var closedTrades = [];
    var curve = [];
    var ei = 0;
    var cutoff = asOfT == null ? Infinity : asOfT;

    for (var ti = 0; ti < times.length; ti++) {
      var t = times[ti];
      if (t > cutoff) break;
      while (ei < events.length && events[ei].t <= t) {
        var ev = events[ei++];
        if (ev.t > cutoff) continue;
        var note = stratName(ev.strat);
        var c = applyTarget(state, ev.symbol, ev.target, ev.px, ev.t, note, sizePct);
        if (c) closedTrades.push(c);
      }
      var marks = {};
      armed.forEach(function (s) {
        var b = byT[s][t];
        if (b) marks[s] = b.c;
        else {
          var bars = seriesMap[s].bars;
          for (var k = bars.length - 1; k >= 0; k--) {
            if (bars[k].t <= t) {
              marks[s] = bars[k].c;
              break;
            }
          }
        }
      });
      curve.push({ t: t, eq: markEquity(state.cash, state.positions, marks) });
    }

    var eq = curve.length ? curve[curve.length - 1].eq : START_CASH;
    var wins = closedTrades.filter(function (x) {
      return x.pnl > 0;
    }).length;
    var lastMarks = {};
    Object.keys(seriesMap).forEach(function (s) {
      var bars = seriesMap[s] && seriesMap[s].bars;
      if (!bars || !bars.length) return;
      var b = bars[bars.length - 1];
      for (var i = bars.length - 1; i >= 0; i--) {
        if (bars[i].t <= cutoff) {
          b = bars[i];
          break;
        }
      }
      lastMarks[s] = b.c;
    });

    return {
      cash: state.cash,
      positions: state.positions,
      fills: state.fills,
      curve: curve,
      equity: eq,
      start: START_CASH,
      ret: eq / START_CASH - 1,
      maxDD: maxDrawdown(curve),
      nFills: state.fills.length,
      nClosed: closedTrades.length,
      winRate: closedTrades.length ? wins / closedTrades.length : null,
      lastSig: lastSig,
      lastMarks: lastMarks,
    };
  }

  function signalAt(series, i) {
    if (!series || i < 0 || i >= series.length) return null;
    return series[i];
  }

  g.HENG = g.HENG || {};
  g.HENG.FEE = FEE;
  g.HENG.START_CASH = START_CASH;
  g.HENG.STRATS = STRATS;
  g.HENG.DEFAULTS = DEFAULTS;
  g.HENG.smaSeries = smaSeries;
  g.HENG.computeSignals = computeSignals;
  g.HENG.overlays = overlays;
  g.HENG.simulate = simulate;
  g.HENG.signalAt = signalAt;
  g.HENG.stratName = stratName;
})(typeof window !== "undefined" ? window : globalThis);
