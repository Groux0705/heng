# 衡 HENG

**链上量化模拟盘。** 模拟盘 · 不上链成交 · 不持有私钥。

衡是 Groux0705 的纸面研究台：公开 1 小时 K 线、客户端信号、模拟成交、权益曲线。不是实盘、不是钱包、不是跟单，也不复制任何链上砸盘/洗盘工具。

在线：[https://groux0705.github.io/heng/](https://groux0705.github.io/heng/)

## 是 / 不是

| 是 | 不是 |
| --- | --- |
| 研究 + 纸面撮合 | 链上发单、钱包连接 |
| 公开 OHLCV（Binance klines） | 私钥、助记词、批转 |
| 客户端均线 / 动量 / 均值回归 | MEV、跟单、实盘执行 |

真要实盘，需要你自己的钱包与后端。本仓库不做那一层。

## 盘面

| 路由 | 页 |
| --- | --- |
| `#/` | 盘面：标的切换、K 线 SVG、均线、最后信号、纸面权益 |
| `#/book` | 策略：参数、挂载/卸载、仓位 25/50/100% |
| `#/fills` | 成交带：时间、方向、价格、数量、费用、策略名 |
| `#/about` | 模拟盘说明 |

标的：BTC-USDT、ETH-USDT、SOL-USDT、JUP-USDT、BONK-USDT（Binance 公开 1h；某对若拉取失败则不展示）。

## 行情

1. **构建时** `python3 scripts/fetch_klines.py` 拉取 Binance 公开 klines，写入 `docs/data/*.json`。本机构建若打不开 `api.binance.com`（常见 451 地域限制），脚本会改走 `data-api.binance.vision`（同一套公开 K 线）。
2. **运行时** 浏览器先请求 `api.binance.com`，失败再试 vision 镜像；都失败则沿用嵌入缓存，并显示「行情为构建缓存，未能实时刷新」。
3. 可选：Jupiter lite 的 SOL 现货标记价，只作对照，需要 CORS，无 API key。不成交。

价格是 CEX 代理，不是直接扫链。本站从不编造价格：拉不到就用缓存或去掉该标的。

## 策略（全部在 1h 收盘上算）

1. **双均线** 默认 12 / 26。快 > 慢做多，快 < 慢空仓。
2. **动量** 默认近 24 根收益 > 2% 做多，否则空仓。
3. **均值回归** 相对 SMA(48) 的 z：z < −1.2 做多；z > 1.2 合成空（美元记账，非链上借贷）；中间持有。

纸面规则：起始 10,000 USDT；信号变化后按下一根开盘价成交，费率 5 bps；做多占用当时现金的仓位%；空仓为 0。回放把时间指针往前走，默认图窗最近 200 根。

状态键：`localStorage['heng.v1']`（仓位参数、挂载、纸面现金/持仓/成交快照）。只在本机。

## 本地

GitHub Pages 经典模式：`main` 分支 `/docs`。无 GitHub Actions，无 `.github/workflows`。

```bash
python3 scripts/fetch_klines.py   # 可选，刷新嵌入 K 线
python3 -m http.server 8080 --directory docs
```

打开 <http://127.0.0.1:8080/> 。直接双击 `docs/index.html` 会因 `fetch` 本地 JSON 失败，请用静态服务器。

## 许可

源码以仓库为准。行情版权与使用条款属于 Binance / Jupiter，本站只做公开接口的只读缓存与展示。
