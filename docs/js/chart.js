/* 衡 HENG — SVG matching-engine tape chart */
(function (g) {
  "use strict";

  var UP = "#b6f5c2";
  var DN = "#e07a5f";
  var GRID = "#1a1f1c";
  var MUTED = "#6b7a70";
  var FAST = "#d4e8a8";
  var SLOW = "#7eb8c9";

  function fmtAxis(x) {
    var a = Math.abs(x);
    if (a >= 1000) return x.toFixed(1);
    if (a >= 1) return x.toFixed(2);
    if (a >= 0.01) return x.toFixed(4);
    if (a >= 0.0001) return x.toFixed(6);
    return x.toExponential(2);
  }

  function renderChart(el, opt) {
    var bars = opt.bars || [];
    var W = opt.width || el.clientWidth || 720;
    var H = opt.height || 420;
    if (W < 240) W = 240;
    var viewN = opt.viewN || 200;
    var cursor = opt.cursor == null ? bars.length - 1 : opt.cursor;
    if (cursor < 0) cursor = 0;
    if (cursor > bars.length - 1) cursor = bars.length - 1;
    var end = cursor;
    var start = Math.max(0, end - viewN + 1);
    var slice = bars.slice(start, end + 1);
    var overlays = opt.overlays || [];
    var signals = opt.signals || [];
    var padL = 8;
    var padR = 64;
    var padT = 12;
    var padB = 28;
    var innerW = W - padL - padR;
    var innerH = H - padT - padB;
    if (!slice.length || innerW < 10) {
      el.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" height="100%" preserveAspectRatio="none"></svg>';
      return { start: start, end: end };
    }

    var lo = Infinity;
    var hi = -Infinity;
    for (var i = 0; i < slice.length; i++) {
      var b = slice[i];
      if (b.l < lo) lo = b.l;
      if (b.h > hi) hi = b.h;
      overlays.forEach(function (ov) {
        var v = ov.values[start + i];
        if (v != null) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      });
    }
    var span = hi - lo || hi * 0.01 || 1;
    lo -= span * 0.06;
    hi += span * 0.06;
    span = hi - lo;

    function xAt(i) {
      var n = slice.length;
      var slot = innerW / n;
      return padL + slot * (i + 0.5);
    }
    function yAt(p) {
      return padT + ((hi - p) / span) * innerH;
    }
    var slot = innerW / slice.length;
    var bodyW = Math.max(1, Math.min(9, slot * 0.62));

    var parts = [];
    parts.push(
      '<svg class="tape-svg" viewBox="0 0 ' +
        W +
        " " +
        H +
        '" width="100%" height="100%" preserveAspectRatio="none" role="img" aria-label="K线">'
    );
    parts.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#090b0a"/>');

    var gy = 5;
    for (var gyi = 0; gyi <= gy; gyi++) {
      var py = padT + (innerH * gyi) / gy;
      var pv = hi - (span * gyi) / gy;
      parts.push(
        '<line x1="' +
          padL +
          '" y1="' +
          py.toFixed(1) +
          '" x2="' +
          (W - padR) +
          '" y2="' +
          py.toFixed(1) +
          '" stroke="' +
          GRID +
          '" stroke-width="1"/>'
      );
      parts.push(
        '<text x="' +
          (W - padR + 6) +
          '" y="' +
          (py + 3).toFixed(1) +
          '" fill="' +
          MUTED +
          '" font-size="10" font-family="JetBrains Mono, ui-monospace, monospace">' +
          fmtAxis(pv) +
          "</text>"
      );
    }

    overlays.forEach(function (ov) {
      var d = [];
      var started = false;
      for (var i = 0; i < slice.length; i++) {
        var v = ov.values[start + i];
        if (v == null) {
          started = false;
          continue;
        }
        var cmd = started ? "L" : "M";
        d.push(cmd + xAt(i).toFixed(2) + " " + yAt(v).toFixed(2));
        started = true;
      }
      var col = ov.kind === "fast" ? FAST : SLOW;
      parts.push(
        '<polyline fill="none" stroke="' +
          col +
          '" stroke-width="1.15" points=""></polyline><path d="' +
          d.join(" ") +
          '" fill="none" stroke="' +
          col +
          '" stroke-width="1.15"/>'
      );
    });

    for (var i = 0; i < slice.length; i++) {
      var b = slice[i];
      var x = xAt(i);
      var up = b.c >= b.o;
      var col = up ? UP : DN;
      var yO = yAt(b.o);
      var yC = yAt(b.c);
      var yH = yAt(b.h);
      var yL = yAt(b.l);
      var top = Math.min(yO, yC);
      var bot = Math.max(yO, yC);
      var bh = Math.max(1, bot - top);
      parts.push(
        '<line x1="' +
          x.toFixed(2) +
          '" y1="' +
          yH.toFixed(2) +
          '" x2="' +
          x.toFixed(2) +
          '" y2="' +
          yL.toFixed(2) +
          '" stroke="' +
          col +
          '" stroke-width="1"/>'
      );
      parts.push(
        '<rect x="' +
          (x - bodyW / 2).toFixed(2) +
          '" y="' +
          top.toFixed(2) +
          '" width="' +
          bodyW.toFixed(2) +
          '" height="' +
          bh.toFixed(2) +
          '" fill="' +
          (up ? "#090b0a" : col) +
          '" stroke="' +
          col +
          '" stroke-width="1"/>'
      );
      if (up) {
        parts.push(
          '<rect x="' +
            (x - bodyW / 2).toFixed(2) +
            '" y="' +
            top.toFixed(2) +
            '" width="' +
            bodyW.toFixed(2) +
            '" height="' +
            bh.toFixed(2) +
            '" fill="' +
            col +
            '" fill-opacity="0.18" stroke="none"/>'
        );
      }
    }

    for (var i = 0; i < slice.length; i++) {
      var gi = start + i;
      var s = signals[gi];
      if (s !== 1 && s !== -1) continue;
      var prev = gi > 0 ? signals[gi - 1] : 0;
      if (prev === s) continue;
      var x = xAt(i);
      var b = slice[i];
      if (s === 1) {
        var y = yAt(b.l) + 8;
        parts.push(
          '<polygon points="' +
            x.toFixed(2) +
            "," +
            (y - 7).toFixed(2) +
            " " +
            (x - 4).toFixed(2) +
            "," +
            (y + 1).toFixed(2) +
            " " +
            (x + 4).toFixed(2) +
            "," +
            (y + 1).toFixed(2) +
            '" fill="' +
            UP +
            '"/>'
        );
      } else {
        var y2 = yAt(b.h) - 8;
        parts.push(
          '<polygon points="' +
            x.toFixed(2) +
            "," +
            (y2 + 7).toFixed(2) +
            " " +
            (x - 4).toFixed(2) +
            "," +
            (y2 - 1).toFixed(2) +
            " " +
            (x + 4).toFixed(2) +
            "," +
            (y2 - 1).toFixed(2) +
            '" fill="' +
            DN +
            '"/>'
        );
      }
    }

    var cx = xAt(slice.length - 1);
    parts.push(
      '<line x1="' +
        cx.toFixed(2) +
        '" y1="' +
        padT +
        '" x2="' +
        cx.toFixed(2) +
        '" y2="' +
        (padT + innerH) +
        '" stroke="' +
        UP +
        '" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="2 3"/>'
    );
    var last = slice[slice.length - 1];
    var ly = yAt(last.c);
    parts.push(
      '<line x1="' +
        padL +
        '" y1="' +
        ly.toFixed(2) +
        '" x2="' +
        (W - padR) +
        '" y2="' +
        ly.toFixed(2) +
        '" stroke="' +
        (last.c >= last.o ? UP : DN) +
        '" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="3 4"/>'
    );
    parts.push(
      '<rect x="' +
        (W - padR) +
        '" y="' +
        (ly - 8).toFixed(2) +
        '" width="' +
        (padR - 2) +
        '" height="16" fill="' +
        (last.c >= last.o ? UP : DN) +
        '"/>'
    );
    parts.push(
      '<text x="' +
        (W - padR + 6) +
        '" y="' +
        (ly + 4).toFixed(2) +
        '" fill="#090b0a" font-size="10" font-family="JetBrains Mono, ui-monospace, monospace">' +
        fmtAxis(last.c) +
        "</text>"
    );

    parts.push("</svg>");
    el.innerHTML = parts.join("");
    return { start: start, end: end, last: last };
  }

  function renderSpark(el, curve, w, h) {
    w = w || 220;
    h = h || 56;
    if (!curve || curve.length < 2) {
      el.innerHTML = "";
      return;
    }
    var lo = Infinity,
      hi = -Infinity;
    curve.forEach(function (p) {
      if (p.eq < lo) lo = p.eq;
      if (p.eq > hi) hi = p.eq;
    });
    var span = hi - lo || 1;
    var d = [];
    for (var i = 0; i < curve.length; i++) {
      var x = (i / (curve.length - 1)) * (w - 2) + 1;
      var y = h - 2 - ((curve[i].eq - lo) / span) * (h - 4);
      d.push((i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1));
    }
    var up = curve[curve.length - 1].eq >= curve[0].eq;
    var col = up ? UP : DN;
    el.innerHTML =
      '<svg class="spark" viewBox="0 0 ' +
      w +
      " " +
      h +
      '" width="100%" height="' +
      h +
      '" preserveAspectRatio="none"><path d="' +
      d.join(" ") +
      '" fill="none" stroke="' +
      col +
      '" stroke-width="1.25"/></svg>';
  }

  g.HENG = g.HENG || {};
  g.HENG.renderChart = renderChart;
  g.HENG.renderSpark = renderSpark;
})(typeof window !== "undefined" ? window : globalThis);
