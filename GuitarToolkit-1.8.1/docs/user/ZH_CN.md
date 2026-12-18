# 简体中文本地版本

基于官方 v1.8.1，界面语言为简体中文，文件与程序集版本仍为 1.8.1，InformationalVersion 标记为 1.8.1-zh-CN。

只调整界面及显示文字。调弦字典的原始键值、音名、和弦与模型标识保留；调弦下拉框通过 ComboBoxItem 的 Content/Tag 分离显示名和原始键。设置页显示当前使用简体中文，保留深色/浅色主题和原用户设置字段。

原项目 78 项 Debug 测试通过。模型缺失提示的断言同步为中文，其回退状态及和弦数量断言不变。tools/zh-verification 提供独立的静音 WPF 页面验证程序，用于渲染并检查 12 个页面、定弦映射和节拍器交互。

构建：

```powershell
dotnet restore GuitarToolkit.sln -p:Platform=x64
dotnet build GuitarToolkit.sln --no-restore -c Debug -p:Platform=x64
dotnet test GuitarToolkit.sln --no-restore -c Debug -p:Platform=x64
dotnet publish GuitarToolkit.Desktop/GuitarToolkit.Desktop.csproj --no-restore -c Release -p:Platform=x64 -o publish/zh-CN
```

原版安装包与修改前文件应另外保留；不要将编译输出、截图及本地设置提交到上游仓库。
