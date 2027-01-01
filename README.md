# 2027 跨年烟花

送给朋友的新年祝福网页：30 秒跟着音乐的烟花飞行，把对方的名字、倒计时和一句话写进夜空。

**在线打开：<https://cyaoc.github.io/2027/>**（手机、电脑都可以，不用安装）

![满屏金色烟花中的“2027”，下方是送礼人写的一句话](docs/finale.jpg)

| 名字用烟花写出来 | 从 10 到 1 的倒计时 |
| :---: | :---: |
| ![夜空里用烟花粒子写出的名字](docs/name.jpg) | ![烟花粒子组成的数字 8](docs/countdown.jpg) |

## 它是什么

打开是一张封面，写着“致 某某”和一个“点亮烟花”按钮。点下去之后：

1. 镜头贴着海面起飞，绕着海湾和大桥看烟花；
2. 对方的名字在夜空里用烟花写出来；
3. 从 10 倒数到 1，每个数字都是一簇烟花；
4. “2027”升空，满屏金色烟花，最后停在你写给对方的那句话上。

整段约 30 秒，跟着音乐的节拍走。

## 给朋友做一份

1. 打开 <https://cyaoc.github.io/2027/>，点封面下方的“写一份送给别人”。
2. 填对方的名字（最多 6 个字）和片尾的一句话（最多 16 个字），可以先点“预览”。
3. 点“复制链接”，把链接发给对方。

几点说明：

- 名字和那句话只写在链接的 `#` 后面，不会传到服务器；从链接上看不出内容，不会提前剧透。
- 对方打开的页面没有“写祝福”入口，只看到你写好的这一份。
- 在微信里请发链接，不要发 `.html` 文件：微信的文件预览只显示页面、不运行程序，看到的会是一片黑。
- 片尾那句话超过 12 个字左右，在手机上会折成两行。

## 自己修改和构建

需要 [Node.js](https://nodejs.org/) 20 或更新的版本。

```bash
cd src
npm ci            # 安装打包工具 esbuild 和自检用的 playwright-core
node build.mjs    # 生成 2027.html（单个文件，可离线打开）和 web/（线上用的两个文件）
```

改完想确认没弄坏，可以跑自检。它用无头浏览器把整段烟花走一遍，核对名字、倒计时、专属链接，以及镜像失效时的后路，并把截图存进指定的文件夹：

```bash
npx playwright-core install chromium    # 只需一次
node check.mjs shots                    # 电脑尺寸
node check.mjs shots phone              # 手机尺寸
```

自检目前只在 macOS 上跑过（启动浏览器时用了 macOS 的图形参数）。

### 文件在哪

| 路径 | 内容 |
| :--- | :--- |
| [`index.html`](index.html)、[`app.js`](app.js) | 线上正在用的成品，由 `src/` 构建而来 |
| [`src/index.html`](src/index.html)、[`src/css/`](src/css)、[`src/js/`](src/js) | 页面、样式和程序 |
| [`src/assets/`](src/assets) | 音乐和天际线图片 |
| [`src/vendor/three/`](src/vendor/three) | three.js |
| [`src/build.mjs`](src/build.mjs)、[`src/check.mjs`](src/check.mjs) | 打包脚本和自检脚本 |

### 发布到线上

线上版是两个文件：一个 30 KB 的小网页 `index.html`，和装着音乐、图片、程序的 `app.js`。小网页按顺序向 jsDelivr 的三个域名要 `app.js`，哪个出错或 5 秒没动静就换下一个，都不行再用本站自己的那份。

小网页里钉的是 `app.js` 所在的提交号，所以发布分两步：

```bash
# 1. 先把脚本推上去，得到提交号
cp src/web/app.js app.js
git add app.js && git commit -m "更新脚本" && git push

# 2. 用这个提交号重新构建，再把小网页推上去
(cd src && node build.mjs "$(git rev-parse HEAD)")
cp src/web/index.html index.html
git add index.html && git commit -m "更新首页" && git push
```

放到你自己的仓库时，先把 [`src/build.mjs`](src/build.mjs) 里的 `REPO` 改成你的仓库。

## 为什么线上版拆成两个文件

GitHub Pages 在中国大陆下载大文件很慢。2026-12-31 在一条大陆直连线路上实测：约 1 MB 的整页从 github.io 下载，5 次都没能在 60 秒内下完；同样的内容从 jsDelivr 下载，6 次都在 2.2 到 4.3 秒内完成。

jsDelivr 不能直接托管网页（它把 `.html` 当纯文本发出），所以只把重的部分交给它。拆分后在同一条线路上用浏览器实测 4 次，从打开到封面出现用了 2.3 到 6.2 秒。

## 出处与致谢

本页面改编自 [flight-to-2027](https://github.com/cccwinp/flight-to-2027)，原作者：吮指原味小p（cccwinp），抖音主页：<https://v.douyin.com/0xs1NcfouF0/>。飞行运镜、烟花、海面和音乐卡点都来自原作。

在原作基础上的改动：

- 新增：名字和倒计时用烟花粒子写出、片尾一句话、“写祝福”生成专属链接、单文件打包、经 jsDelivr 加载；
- 去掉：照片快闪、手势控制和默认照片；
- 天际线图片重新压缩过，音乐没有改动。

音乐和天际线图片沿用原项目的素材；如果你要再次部署，请自行确认它们的授权。

渲染使用 [three.js](https://threejs.org/)（MIT 协议）。

## 参与

这是一份私人祝福，不打算再加功能。发现打不开或显示不对，可以提 issue；想做成自己的版本，直接 fork，遵守下面的协议即可。

## 协议

[CC BY-NC-SA 4.0](LICENSE)（`CC-BY-NC-SA-4.0`）：署名、非商业性使用、相同方式共享。原作版权归吮指原味小p（cccwinp）所有，本仓库的改动以同一协议发布。
