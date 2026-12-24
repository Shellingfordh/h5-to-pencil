# h5-to-pencil

[English](README.md)

打开一个网页，写成 Pencil 原生 `.pen`。每一屏都是可编辑的 Frame 和文字，来自可见区块、计算样式和小图标，不是把整页截图贴进画布。

不需要登录 Pencil CLI。用 Pencil 打开生成的 `.pen` 即可。

## 运行

需要 Node.js 22 或更高版本。

```bash
git clone https://github.com/Shellingfordh/h5-to-pencil.git
cd h5-to-pencil
chmod +x run.sh
./run.sh --url https://example.com
```

`./run.sh` 第一次运行时会安装依赖和 Chromium。

```bash
./run.sh --url https://example.com --root "#app" --viewport 390x844 --limit 8
./run.sh --url https://example.com --actions ./actions.json --append
```

也可以：

```bash
npm install
npx playwright install chromium
npm start -- --url https://example.com
```

## 产物

| 路径 | 内容 |
| --- | --- |
| `artifacts/pencil/site.pen` | Pencil 文档 |
| `artifacts/pencil/state-index.json` | 画面名称、尺寸、图层数量 |
| `artifacts/pencil/assets/` | `.pen` 引用的图标。和 `.pen` 放在一起 |

## 会点到哪里

从打开的页面出发，跟随可见按钮、Tab 和同站链接。深度默认 3，画面数量默认 30。标签看起来像删除、支付、提交、发送、上传、退出的控件会跳过。

可选的 `actions.json` 用来在开始自动点击之前先执行你自己的页面脚本。格式见 `actions.example.json`。这个文件留在本机，不要把私有步骤提交进去。

网页上的点击不会自动变成 Pencil 里的原型连线。索引列出了每个画面，方便之后在 Pencil 里补跳转。

## 参数

```text
--url         要打开的页面，必填
--out         输出 .pen，默认 artifacts/pencil/site.pen
--root        要采集的 CSS 选择器，默认 body
--viewport    宽x高，默认 1280x800
--limit N     最多多少屏，0 表示不限制，默认 30
--max-depth N 点击深度，默认 3
--actions     额外步骤的 JSON 文件
--append      追加到已有的 --out 文件
```

## 许可证

GPL-3.0-only
