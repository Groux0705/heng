/* 衡 HENG — desk UI. Paper only. */
(function () {
  "use strict";

  var LS_KEY = "heng.v1";
  var SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "JUPUSDT", "BONKUSDT"];
  var PAIR = {
    BTCUSDT: "BTC-USDT",
    ETHUSDT: "ETH-USDT",
    SOLUSDT: "SOL-USDT",
    JUPUSDT: "JUP-USDT",
    BONKUSDT: "BONK-USDT",
  };
  var BASE = "./data/";
  var BN = [
    "https://api.binance.com/api/v3/klines",
    "https://data-api.binance.vision/api/v3/klines",
  ];
  var JUP_MINT = "So11111111111111111111111111111111111111112";
  var JUP_URLS = [
    "https://lite-api.jup.ag/price/v2?ids=" + JUP_MINT,
    "https://lite-api.jup.ag/price/v3?ids=" + JUP_MINT,
  ];

  var series = {};
  var meta = null;
  var liveOk = false;
  var liveTried = false;
  var jupMark = null;
  var sim = null;
  var playTimer = null;
  var chartW = 0;

  var state = loadState();

  function defaultState() {
    var symbols = {};
    SYMBOLS.forEach(function (s) {
      symbols[s] = { on: s === "SOLUSDT", strategy: "ma" };
    });
    return {
      sizePct: 100,
      mode: "global",
      globalStrategy: "ma",
      params: JSON.parse(JSON.stringify(HENG.DEFAULTS)),
      symbols: symbols,
      active: "SOLUSDT",
      cursor: null,
    };
  }

  function loadState() {
    var d = defaultState();
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return d;
      var o = JSON.parse(raw);
      if (o.sizePct) d.sizePct = o.sizePct;
      if (o.mode) d.mode = o.mode;
      if (o.globalStrategy) d.globalStrategy = o.globalStrategy;
      if (o.params) {
        ["ma", "mom", "mr"].forEach(function (k) {
          if (o.params[k]) Object.assign(d.params[k], o.params[k]);
        });
      }
      if (o.symbols) {
        SYMBOLS.forEach(function (s) {
          if (o.symbols[s]) Object.assign(d.symbols[s], o.symbols[s]);
        });
      }
      if (o.active && PAIR[o.active]) d.active = o.active;
      if (typeof o.cursor === "number") d.cursor = o.cursor;
    } catch (e) {}
    return d;
  }

  function saveState() {
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          sizePct: state.sizePct,
          mode: state.mode,
          globalStrategy: state.globalStrategy,
          params: state.params,
          symbols: state.symbols,
          active: state.active,
          cursor: state.cursor,
          cash: sim ? sim.cash : HENG.START_CASH,
          positions: sim ? sim.positions : {},
          fills: sim ? sim.fills : [],
          equity: sim ? sim.equity : HENG.START_CASH,
        })
      );
    } catch (e) {}
  }

  function fmtPx(x) {
    if (x == null || !isFinite(x)) return "—";
    var a = Math.abs(x);
    if (a >= 1000)
      return x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (a >= 1)
      return x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    if (a >= 0.01) return x.toFixed(5);
    if (a >= 0.0001) return x.toFixed(7);
    return x.toFixed(10).replace(/0+$/, "").replace(/\.$/, "");
  }

  function fmtQty(x) {
    if (x == null || !isFinite(x)) return "—";
    var a = Math.abs(x);
    if (a >= 1000) return x.toLocaleString("en-US", { maximumFractionDigits: 3 });
    if (a >= 1) return x.toFixed(4);
    return x.toPrecision(6);
  }

  function fmtUsd(x) {
    if (x == null || !isFinite(x)) return "—";
    return x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtPct(x) {
    if (x == null || !isFinite(x)) return "—";
    return (x * 100).toFixed(2) + "%";
  }

  function fmtTime(ms) {
    var d = new Date(ms);
    var parts = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Shanghai",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
    return parts.replace(" ", " ") + " CST";
  }

  function parseKlines(raw, symbol) {
    if (!Array.isArray(raw) || !raw.length) return null;
    var bars = raw.map(function (k) {
      return {
        t: +k[0],
        o: +k[1],
        h: +k[2],
        l: +k[3],
        c: +k[4],
        v: +k[5],
      };
    });
    return { symbol: symbol, interval: "1h", bars: bars };
  }

  function chg(bars) {
    if (!bars || bars.length < 2) return 0;
    var a = bars[bars.length - 1].c;
    var b = bars[bars.length - 2].c;
    if (!b) return 0;
    return a / b - 1;
  }

  function route() {
    var h = (location.hash || "#/").replace(/^#/, "") || "/";
    if (h.charAt(0) !== "/") h = "/" + h;
    var path = h.split("?")[0];
    if (path !== "/" && path.slice(-1) === "/") path = path.slice(0, -1);
    document.querySelectorAll(".nav a").forEach(function (a) {
      a.classList.toggle("on", a.getAttribute("data-r") === path);
    });
    document.getElementById("page-desk").classList.toggle("hidden", path !== "/");
    document.getElementById("page-book").classList.toggle("hidden", path !== "/book");
    document.getElementById("page-fills").classList.toggle("hidden", path !== "/fills");
    document.getElementById("page-about").classList.toggle("hidden", path !== "/about");
    if (path === "/") drawChart();
    if (path === "/fills") renderFills();
  }

  function cursorIndex() {
    var bars = series[state.active] && series[state.active].bars;
    if (!bars || !bars.length) return 0;
    if (state.cursor == null || state.cursor > bars.length - 1) return bars.length - 1;
    if (state.cursor < 0) return 0;
    return state.cursor;
  }

  function asOfT() {
    var bars = series[state.active] && series[state.active].bars;
    if (!bars || !bars.length) return Infinity;
    return bars[cursorIndex()].t;
  }

  function runSim() {
    var cfg = {
      sizePct: state.sizePct,
      mode: state.mode,
      globalStrategy: state.globalStrategy,
      params: state.params,
      symbols: state.symbols,
    };
    sim = HENG.simulate(series, cfg, asOfT());
    saveState();
    paintDesk();
  }

  function activeStrat(sym) {
    if (state.mode === "global") return state.globalStrategy;
    return (state.symbols[sym] && state.symbols[sym].strategy) || "ma";
  }

  function sideLabel(s) {
    if (s === 1) return { t: "多", c: "up" };
    if (s === -1) return { t: "合成空", c: "dn" };
    return { t: "空仓", c: "flat" };
  }

  function paintDesk() {
    var list = document.getElementById("symList");
    var html = "";
    SYMBOLS.forEach(function (s) {
      if (!series[s]) return;
      var bars = series[s].bars;
      var last = bars[bars.length - 1];
      var c = chg(bars);
      var armed = state.symbols[s] && state.symbols[s].on;
      html +=
        '<button type="button" class="sym' +
        (s === state.active ? " on" : "") +
        '" data-sym="' +
        s +
        '"><span class="code">' +
        PAIR[s] +
        '</span><span class="px ' +
        (c >= 0 ? "up" : "dn") +
        '">' +
        fmtPx(last.c) +
        '</span><span class="chg ' +
        (c >= 0 ? "up" : "dn") +
        '">' +
        (c >= 0 ? "+" : "") +
        (c * 100).toFixed(2) +
        '%</span><span class="arm">' +
        (armed ? HENG.stratName(activeStrat(s)) : "未挂载") +
        "</span></button>";
    });
    list.innerHTML = html;

    var eq = sim ? sim.equity : HENG.START_CASH;
    var ret = sim ? sim.ret : 0;
    var chip = document.getElementById("eqChip");
    chip.innerHTML =
      "权益 <strong class='" +
      (ret >= 0 ? "" : "dn") +
      "'>" +
      fmtUsd(eq) +
      "</strong> USDT  " +
      "<span class='" +
      (ret >= 0 ? "up" : "dn") +
      "'>" +
      (ret >= 0 ? "+" : "") +
      fmtPct(ret) +
      "</span>";

    var pos = (sim && sim.positions[state.active]) || { qty: 0, avg: 0, side: 0 };
    var bars = series[state.active] && series[state.active].bars;
    var ci = cursorIndex();
    var strat = activeStrat(state.active);
    var sigSeries = sim && sim.lastSig[state.active] && sim.lastSig[state.active].series;
    var sig = sigSeries ? HENG.signalAt(sigSeries, ci) : null;
    var sl = sideLabel(sig);
    var big = document.getElementById("sigBig");
    big.textContent = sl.t;
    big.className = "sig-big " + sl.c;
    var kv = document.getElementById("sigKv");
    kv.innerHTML =
      "<dt>策略</dt><dd>" +
      HENG.stratName(strat) +
      "</dd><dt>挂载</dt><dd>" +
      (state.symbols[state.active] && state.symbols[state.active].on ? "ON" : "OFF") +
      "</dd><dt>收盘</dt><dd>" +
      (bars ? fmtPx(bars[ci].c) : "—") +
      "</dd>";

    var mark = bars ? bars[ci].c : 0;
    var upnl = pos.qty ? pos.qty * (mark - pos.avg) : 0;
    if (pos.qty < 0) upnl = pos.qty * (mark - pos.avg);
    document.getElementById("bookKv").innerHTML =
      "<dt>现金</dt><dd>" +
      fmtUsd(sim ? sim.cash : HENG.START_CASH) +
      "</dd><dt>仓位</dt><dd>" +
      (pos.qty
        ? (pos.qty > 0 ? "+" : "") + fmtQty(pos.qty) + " @ " + fmtPx(pos.avg)
        : "FLAT") +
      "</dd><dt>浮盈</dt><dd class='" +
      (upnl >= 0 ? "up" : "dn") +
      "'>" +
      fmtUsd(upnl) +
      "</dd><dt>仓位%</dt><dd>" +
      state.sizePct +
      "</dd>";

    HENG.renderSpark(document.getElementById("spark"), sim ? sim.curve : []);

    var st = document.getElementById("stats");
    st.innerHTML =
      "<div><span>TOTAL RET</span>" +
      (sim ? (sim.ret >= 0 ? "+" : "") + fmtPct(sim.ret) : "—") +
      "</div><div><span>MAX DD</span>" +
      (sim ? fmtPct(sim.maxDD) : "—") +
      "</div><div><span>FILLS</span>" +
      (sim ? sim.nFills : "—") +
      "</div><div><span>WIN</span>" +
      (sim && sim.winRate != null ? fmtPct(sim.winRate) + " / " + sim.nClosed : "样本不足") +
      "</div>";

    if (jupMark && state.active === "SOLUSDT") {
      kv.innerHTML += "<dt>JUP标记</dt><dd>" + fmtPx(jupMark) + "</dd>";
    }

    var r = document.getElementById("replayRange");
    if (bars) {
      r.min = 0;
      r.max = bars.length - 1;
      r.value = ci;
      document.getElementById("barIdx").textContent = ci + 1 + " / " + bars.length;
      document.getElementById("clock").textContent = fmtTime(bars[ci].t);
    }
    drawChart();
    renderFills();
    renderBookPage();
  }

  function drawChart() {
    var el = document.getElementById("chart");
    var bars = series[state.active] && series[state.active].bars;
    if (!bars) return;
    var strat = activeStrat(state.active);
    var ov = HENG.overlays(bars, strat, state.params[strat]);
    var sig = HENG.computeSignals(bars, strat, state.params[strat]);
    document.getElementById("chartPair").textContent =
      PAIR[state.active] + " · 1H · " + HENG.stratName(strat);
    var leg = ov
      .map(function (o) {
        return '<i class="' + (o.kind === "fast" ? "f" : "s") + '">' + o.name + "</i>";
      })
      .join("");
    document.getElementById("chartLegend").innerHTML = leg || "<i>CLOSE</i>";
    var w = el.clientWidth || 640;
    var h = el.clientHeight || 400;
    HENG.renderChart(el, {
      bars: bars,
      overlays: ov,
      signals: sig,
      cursor: cursorIndex(),
      viewN: 200,
      width: w,
      height: h,
    });
  }

  function renderFills() {
    var el = document.getElementById("fillTape");
    var n = sim ? sim.fills.length : 0;
    document.getElementById("fillCount").textContent = n + " 笔";
    if (!n) {
      el.innerHTML = '<div class="empty">尚无纸面成交。到「策略」挂载一条规则，回放或看盘面。</div>';
      return;
    }
    var rows = sim.fills
      .slice()
      .reverse()
      .map(function (f, i) {
        var seq = String(n - i).padStart(5, "0");
        return (
          "<tr><td>" +
          seq +
          "</td><td>" +
          fmtTime(f.t) +
          "</td><td>" +
          (PAIR[f.symbol] || f.symbol) +
          '</td><td class="side-' +
          f.side +
          '">' +
          f.side +
          '</td><td class="r">' +
          fmtPx(f.price) +
          '</td><td class="r">' +
          fmtQty(f.qty) +
          '</td><td class="r">' +
          fmtUsd(f.fee) +
          "</td><td>" +
          (f.note || "") +
          "</td></tr>"
        );
      })
      .join("");
    el.innerHTML =
      '<table class="tape"><thead><tr><th>SEQ</th><th>TIME</th><th>SYMBOL</th><th>SIDE</th><th>PRICE</th><th>QTY</th><th>FEE</th><th>NOTE</th></tr></thead><tbody>' +
      rows +
      "</tbody></table>";
  }

  function renderBookPage() {
    var modeSeg = document.getElementById("modeSeg");
    modeSeg.querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-mode") === state.mode);
    });
    document.getElementById("gStratSeg").querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-gs") === state.globalStrategy);
    });
    document.getElementById("sizeSeg").querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("on", +b.getAttribute("data-sz") === state.sizePct);
    });

    function bindNum(rangeId, numId, obj, key, fn) {
      var r = document.getElementById(rangeId);
      var n = document.getElementById(numId);
      if (r.value != obj[key]) r.value = obj[key];
      if (n.value != obj[key]) n.value = obj[key];
      if (!r._bound) {
        r._bound = true;
        function sync(v) {
          obj[key] = fn(v);
          r.value = obj[key];
          n.value = obj[key];
          runSim();
        }
        r.addEventListener("input", function () {
          sync(r.value);
        });
        n.addEventListener("change", function () {
          sync(n.value);
        });
      }
    }
    bindNum("pMaFast", "pMaFastN", state.params.ma, "fast", function (v) {
      return Math.max(2, +v | 0);
    });
    bindNum("pMaSlow", "pMaSlowN", state.params.ma, "slow", function (v) {
      return Math.max(3, +v | 0);
    });
    bindNum("pMomN", "pMomNN", state.params.mom, "n", function (v) {
      return Math.max(2, +v | 0);
    });
    bindNum("pMomTh", "pMomThN", state.params.mom, "thresh", function (v) {
      return +(+v).toFixed(2);
    });
    bindNum("pMrN", "pMrNN", state.params.mr, "n", function (v) {
      return Math.max(4, +v | 0);
    });
    bindNum("pMrZL", "pMrZLN", state.params.mr, "zLong", function (v) {
      return +(+v).toFixed(2);
    });
    bindNum("pMrZS", "pMrZSN", state.params.mr, "zShort", function (v) {
      return +(+v).toFixed(2);
    });

    var rows = SYMBOLS.filter(function (s) {
      return series[s];
    })
      .map(function (s) {
        var on = state.symbols[s].on;
        var st = state.symbols[s].strategy;
        return (
          "<tr><td>" +
          PAIR[s] +
          '</td><td><button type="button" class="toggle' +
          (on ? " on" : "") +
          '" data-arm="' +
          s +
          '">' +
          (on ? "ARMED" : "FLAT") +
          "</button></td><td><select data-stsym=\"" +
          s +
          '"><option value="ma"' +
          (st === "ma" ? " selected" : "") +
          '>双均线</option><option value="mom"' +
          (st === "mom" ? " selected" : "") +
          '>动量</option><option value="mr"' +
          (st === "mr" ? " selected" : "") +
          ">均值回归</option></select></td></tr>"
        );
      })
      .join("");
    document.getElementById("armTable").innerHTML =
      '<table class="tbl"><thead><tr><th>SYMBOL</th><th>ARM</th><th>STRAT</th></tr></thead><tbody>' +
      rows +
      "</tbody></table>";
  }

  function setBanner() {
    var el = document.getElementById("banner");
    var bits = [];
    if (liveTried && !liveOk) bits.push("行情为构建缓存，未能实时刷新");
    else if (liveOk) bits.push("行情已从 Binance 公开接口刷新");
    else bits.push("行情为构建缓存");
    if (meta && meta.fetchedAt) bits.push("缓存 " + fmtTime(meta.fetchedAt));
    if (jupMark != null) bits.push("Jupiter SOL 标记 " + fmtPx(jupMark));
    el.textContent = bits.join("  ·  ");
    el.classList.add("show");
  }

  async function loadEmbedded() {
    try {
      var m = await fetch(BASE + "meta.json");
      if (m.ok) meta = await m.json();
    } catch (e) {}
    var ok = [];
    for (var i = 0; i < SYMBOLS.length; i++) {
      var s = SYMBOLS[i];
      try {
        var r = await fetch(BASE + s + ".json");
        if (!r.ok) continue;
        var j = await r.json();
        if (j && j.bars && j.bars.length) {
          series[s] = j;
          ok.push(s);
        }
      } catch (e) {}
    }
    return ok;
  }

  async function tryLive() {
    liveTried = true;
    var any = false;
    for (var i = 0; i < SYMBOLS.length; i++) {
      var s = SYMBOLS[i];
      var got = null;
      for (var u = 0; u < BN.length && !got; u++) {
        try {
          var r = await fetch(BN[u] + "?symbol=" + s + "&interval=1h&limit=500");
          if (!r.ok) continue;
          var raw = await r.json();
          got = parseKlines(raw, s);
        } catch (e) {}
      }
      if (got) {
        series[s] = got;
        any = true;
      }
    }
    liveOk = any;
  }

  async function tryJup() {
    for (var i = 0; i < JUP_URLS.length; i++) {
      try {
        var r = await fetch(JUP_URLS[i]);
        if (!r.ok) continue;
        var j = await r.json();
        var p = null;
        if (j && j.data && j.data[JUP_MINT]) {
          p = j.data[JUP_MINT].price || j.data[JUP_MINT].usdPrice;
        } else if (j && j[JUP_MINT]) {
          p = j[JUP_MINT].usdPrice || j[JUP_MINT].price;
        }
        if (p != null) {
          jupMark = +p;
          return;
        }
      } catch (e) {}
    }
  }

  function stopPlay() {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    document.getElementById("btnPlay").textContent = "回放";
  }

  function startPlay() {
    var bars = series[state.active] && series[state.active].bars;
    if (!bars) return;
    if (cursorIndex() >= bars.length - 1) state.cursor = Math.max(0, bars.length - 200);
    document.getElementById("btnPlay").textContent = "暂停";
    playTimer = setInterval(function () {
      var b = series[state.active].bars;
      var c = cursorIndex() + 1;
      if (c >= b.length) {
        stopPlay();
        state.cursor = b.length - 1;
        runSim();
        return;
      }
      state.cursor = c;
      runSim();
    }, 90);
  }

  function bind() {
    window.addEventListener("hashchange", route);
    document.getElementById("symList").addEventListener("click", function (e) {
      var b = e.target.closest("[data-sym]");
      if (!b) return;
      state.active = b.getAttribute("data-sym");
      var bars = series[state.active].bars;
      if (state.cursor == null || state.cursor > bars.length - 1) state.cursor = bars.length - 1;
      stopPlay();
      runSim();
    });
    document.getElementById("replayRange").addEventListener("input", function () {
      stopPlay();
      state.cursor = +this.value;
      runSim();
    });
    document.getElementById("btnPlay").addEventListener("click", function () {
      if (playTimer) stopPlay();
      else startPlay();
    });
    document.getElementById("modeSeg").addEventListener("click", function (e) {
      var b = e.target.closest("[data-mode]");
      if (!b) return;
      state.mode = b.getAttribute("data-mode");
      runSim();
    });
    document.getElementById("gStratSeg").addEventListener("click", function (e) {
      var b = e.target.closest("[data-gs]");
      if (!b) return;
      state.globalStrategy = b.getAttribute("data-gs");
      runSim();
    });
    document.getElementById("sizeSeg").addEventListener("click", function (e) {
      var b = e.target.closest("[data-sz]");
      if (!b) return;
      state.sizePct = +b.getAttribute("data-sz");
      runSim();
    });
    document.getElementById("armTable").addEventListener("click", function (e) {
      var b = e.target.closest("[data-arm]");
      if (!b) return;
      var s = b.getAttribute("data-arm");
      state.symbols[s].on = !state.symbols[s].on;
      runSim();
    });
    document.getElementById("armTable").addEventListener("change", function (e) {
      var sel = e.target.closest("[data-stsym]");
      if (!sel) return;
      state.symbols[sel.getAttribute("data-stsym")].strategy = sel.value;
      runSim();
    });
    document.getElementById("btnReset").addEventListener("click", function () {
      stopPlay();
      var keepActive = state.active;
      state = defaultState();
      state.active = keepActive;
      state.cursor = null;
      try {
        localStorage.removeItem(LS_KEY);
      } catch (e) {}
      runSim();
    });
    window.addEventListener("keydown", function (e) {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
      var bars = series[state.active] && series[state.active].bars;
      if (!bars) return;
      if (e.key === "ArrowLeft") {
        stopPlay();
        state.cursor = Math.max(0, cursorIndex() - 1);
        runSim();
      } else if (e.key === "ArrowRight") {
        stopPlay();
        state.cursor = Math.min(bars.length - 1, cursorIndex() + 1);
        runSim();
      } else if (e.key === " ") {
        if ((location.hash || "#/") === "#/" || location.hash === "" || location.hash === "#") {
          e.preventDefault();
          if (playTimer) stopPlay();
          else startPlay();
        }
      }
    });
    window.addEventListener("resize", function () {
      var w = document.getElementById("chart").clientWidth;
      if (Math.abs(w - chartW) > 8) {
        chartW = w;
        drawChart();
      }
    });
  }

  async function boot() {
    bind();
    var loaded = await loadEmbedded();
    if (!loaded.length) {
      document.getElementById("banner").textContent = "未能载入构建缓存 K 线。";
      document.getElementById("banner").classList.add("show");
    }
    if (!series[state.active]) {
      state.active = loaded[0] || "SOLUSDT";
    }
    var bars0 = series[state.active] && series[state.active].bars;
    if (bars0 && state.cursor == null) state.cursor = bars0.length - 1;
    runSim();
    route();
    setBanner();
    tryLive().then(function () {
      setBanner();
      runSim();
    });
    tryJup().then(function () {
      setBanner();
      paintDesk();
    });
  }

  boot();
})();
