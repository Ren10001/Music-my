# Music-my
关于吉他音乐的小程序，调音，曲谱自动生成等的一些想法

## 吉他工具箱

[GuitarToolkit-1.8.1](GuitarToolkit-1.8.1/) 包含安卓、PC 离线网页版和共享音乐处理代码。目录名沿用上游项目版本，安卓和 PC 各自发布。

| 平台 | 版本 | 代码与说明 |
| --- | --- | --- |
| Android | 1.2.4 | [安卓源码](GuitarToolkit-1.8.1/GuitarToolkit.Android/) · [构建与使用](GuitarToolkit-1.8.1/docs/user/ANDROID.md) |
| Windows PC 离线网页版 | 1.2.9 | [本机服务](GuitarToolkit-1.8.1/GuitarToolkit.Web/) · [构建与使用](GuitarToolkit-1.8.1/docs/user/PC_WEB.md) |

安卓调音器按采样时间累计稳定读数。快速模式下，1–3 弦需要 0.5 秒，4–6 弦需要 0.8 秒。只有在 ±5 音分内的连续有效读数才计时。短暂断音或轻微越界会暂停计时。要恢复原确认时长，可在“输入增益与参考音”中关闭快速确认。

### 本地课程

仓库包含视频播放器、逐音跟谱和循环练习代码。完整课程需要本地素材。个人谱表、演出视频、已打包的安装文件、签名密钥和口令文件均未上传。

若已有包含课程的本地安卓安装包，可把它作为 ZIP 打开。按下表复制自己有权使用的素材，然后重新构建。两个目标目录均已加入忽略规则。

| 安装包中的目录 | 源码中的目标目录 |
| --- | --- |
| `assets/web/duqiu/` | `GuitarToolkit-1.8.1/GuitarToolkit.Android/Assets/web/duqiu/` |
| `assets/video-review/` | `GuitarToolkit-1.8.1/GuitarToolkit.Android/Assets/video-review/` |

第一项供安卓和 PC 共用，包含 `lesson.mp4`、`lesson.json`、`bars.csv` 和 `notes.csv`。第二项供安卓旧版视频对谱功能使用，包含 `source.mp4`、`draft.json` 和 `opening.png`。缺少素材时，相关课程不能播放，调音器可独立使用。

### 运行调音器测试

在项目目录中使用 Node.js 运行以下命令。

```powershell
cd GuitarToolkit-1.8.1
node --test tools/mobile-verification/tuning-session-test.cjs tools/mobile-verification/android-tuner-test.cjs
```

项目基于 [GuitarToolkit](https://github.com/LuTiK1984/GuitarToolkit)。参见 [许可证](GuitarToolkit-1.8.1/LICENSE)和[第三方组件说明](GuitarToolkit-1.8.1/THIRD_PARTY_NOTICES.md)。
