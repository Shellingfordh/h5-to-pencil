# kouyutong-h5-to-pencil

[English](README.md)

把线上[口语通](https://kouyutong.shellingfordhams.workers.dev/) H5 采集成 Pencil 原生 `.pen`。每一屏都是可编辑的 Frame 和文字，来自页面上可见的 DOM、计算样式和图标截图，不是整页截图贴进画布。

生成文件不需要登录 Pencil CLI。用 Pencil 桌面版打开结果即可。

## 自己运行

需要 Node.js 22 或更高版本，以及能访问该 H5 的网络。

```bash
git clone https://github.com/Shellingfordh/kouyutong-h5-to-pencil.git
cd kouyutong-h5-to-pencil
chmod +x run.sh
./run.sh --help
```

全站采集（未登录流程、登录后流程、运营后台）。需要几分钟。

```bash
./run.sh
```

只采主页面：首页、学习、拍照、好友、我的、学习数据、套餐、账单、会话、设置、历史会话、同声传译。

```bash
./run.sh --primary
```

先跑 4 屏做检查：

```bash
./run.sh --limit 4 --out artifacts/pencil/smoke.pen
```

在已有文件下面追加一轮：

```bash
./run.sh --primary --append
```

装好依赖后也可以用 npm：

```bash
npm install
npx playwright install chromium
npm run full
npm run primary
```

`./run.sh` 会在第一次运行时自己执行 `npm install` 和 Chromium 安装。

## 产物

| 路径 | 内容 |
| --- | --- |
| `artifacts/pencil/kouyutong-full-site.pen` | Pencil 文档，用 Pencil 打开 |
| `artifacts/pencil/state-index.json` | 画面名称、尺寸、图层数量 |
| `artifacts/pencil/assets/` | `.pen` 引用的图标 PNG。要和 `.pen` 放在一起 |

默认地址是 `https://kouyutong.shellingfordhams.workers.dev/`，可以用 `--url` 换成别的部署。

登录后的画面走 H5 里的公开演示账号（页面函数 `acctTestQuick`，手机号 `123`）。脚本不会发送消息、支付、删除、上传，也不会打开摄像头或麦克风。

## 覆盖范围

- 手机壳设计尺寸 406×862
- 主 Tab，以及页面通过安全导航函数能打开的二级状态
- `?admin=1` 下的运营后台各页
- 手机页真的能滚动时，额外一屏「下半屏」

网页点击不会自动变成 Pencil 原型连线。`state-index.json` 记下了每个画面，方便之后在 Pencil 里补跳转。

## 参数

```text
--url <地址>       要打开的页面
--out <file.pen>   输出文件，默认 artifacts/pencil/kouyutong-full-site.pen
--limit <n>        最多采集 n 个画面，0 表示不限制
--primary          只采上面列出的主页面
--append           追加到已有的 --out 文件
PEN_ONLY=<中文名>  配合 --primary，只采其中一个画面
```

## 许可证

MIT
