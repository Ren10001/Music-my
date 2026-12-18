using System.Net.Http;
using System.Text;
using System.Text.Json;
using Android.App;
using Android.Content;
using Android.Content.PM;
using Android.OS;
using Android.Print;
using Android.Provider;
using Android.Webkit;
using GuitarToolkit.Core.Generation;
using GuitarToolkit.Core.Notation;
using GuitarToolkit.Mobile;
using AUri = Android.Net.Uri;

namespace GuitarToolkit.Android;

[Activity(Label = "吉他工具箱", MainLauncher = true, Exported = true,
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.KeyboardHidden)]
public sealed class MainActivity : Activity
{
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, PropertyNameCaseInsensitive = true };
    private readonly AndroidAudio _audio = new();
    private readonly SemaphoreSlim _commands = new(1);
    private readonly HttpClient _http = new(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromMinutes(4) };
    private WebView _web = null!;
    private MobileToolkit _toolkit = null!;
    private string? _sourcePath;
    private string? _offlineSourcePath;
    private FingerstyleScore? _arrangement;
    private string? _version;
    private CancellationTokenSource? _recognition;
    private TaskCompletionSource<AUri?>? _document;
    private TaskCompletionSource<bool>? _microphonePermission;
    private bool _destroyed;

    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);
        if (!OperatingSystem.IsAndroidVersionAtLeast(35))
        {
            Window!.SetStatusBarColor(global::Android.Graphics.Color.Rgb(23, 37, 31));
            Window.SetNavigationBarColor(global::Android.Graphics.Color.Rgb(23, 37, 31));
        }
        _web = new WebView(this);
        _web.SetFitsSystemWindows(true);
        _web.Settings.JavaScriptEnabled = true;
        _web.Settings.DomStorageEnabled = true;
        _web.Settings.AllowFileAccess = false;
        _web.Settings.AllowContentAccess = false;
        _web.Settings.MediaPlaybackRequiresUserGesture = true;
        _web.Settings.SetSupportZoom(false);
        _web.SetWebViewClient(new LocalAssets(this));
        _web.SetWebChromeClient(new Bridge(this));
        SetContentView(_web);
        string models = Path.Combine(FilesDir!.AbsolutePath, "models");
        Directory.CreateDirectory(models);
        foreach (string file in new[] { "ProgressionNextTokenModel.onnx", "MelodyPhraseTransformer.onnx", "MelodyPhraseTransformer.vocab.json" })
        {
            string target = Path.Combine(models, file);
            using var input = Assets!.Open("models/" + file);
            using var output = File.Create(target);
            input.CopyTo(output);
        }
        _toolkit = new MobileToolkit(models);
        _audio.Failed += error => Event("error", new { message = error });
        _audio.Metronome.BeatTick += beat => Event("beat", new { beat });
        _web.LoadUrl("https://guitartoolkit.local/index.html");
    }

    private void Event(string name, object? data) => Script($"window.onNativeEvent?.({JsonSerializer.Serialize(name)},{JsonSerializer.Serialize(data, Json)})");
    private void Script(string script)
    { if (!_destroyed) RunOnUiThread(() => { if (!_destroyed) _web.EvaluateJavascript(script, null); }); }

    private async Task Dispatch(string message)
    {
        int id = 0;
        bool held = false;
        try
        {
            using var doc = JsonDocument.Parse(message);
            var root = doc.RootElement; id = root.GetProperty("id").GetInt32();
            string command = root.GetProperty("command").GetString() ?? "";
            var args = root.GetProperty("args").Clone();
            object? result;
            if (command == "cancelRecognition") { _recognition?.Cancel(); result = true; }
            else if (command == "stop") { _audio.StopMusic(); _audio.StopMetronome(); _audio.StopMicrophone(); result = true; }
            else
            {
                await _commands.WaitAsync(); held = true;
                result = await Execute(command, args);
            }
            Script($"window.resolveNative({id},true,{JsonSerializer.Serialize(result, Json)})");
        }
        catch (Exception ex)
        {
            string error = ex is System.OperationCanceledException ? "操作已取消或识谱服务超时，原内容未修改。" : ex.Message;
            Script($"window.resolveNative({id},false,{JsonSerializer.Serialize(error)})");
        }
        finally { if (held) _commands.Release(); }
    }

    private async Task<object?> Execute(string command, JsonElement args)
    {
        string S(string key, string fallback = "") => args.TryGetProperty(key, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() ?? fallback : fallback;
        int I(string key, int fallback = 0) => args.TryGetProperty(key, out var p) && p.TryGetInt32(out int n) ? n : fallback;
        bool B(string key) => args.TryGetProperty(key, out var p) && p.ValueKind == JsonValueKind.True;
        switch (command)
        {
            case "catalog": return MobileToolkit.Catalog();
            case "pickOfflineScore":
                var offlineUri=await Pick("image/*","选择离线识别的吉他谱 JPG／PNG",["image/jpeg","image/png"]);
                if(offlineUri==null)return null;
                var offlineFile=await CopyImport(offlineUri,20*1024*1024);
                var offlinePreview=await Task.Run(()=>{
                    using var bitmap=LoadOfflineBitmap(offlineFile.Path);
                    using var preview=new MemoryStream();bitmap.Compress(global::Android.Graphics.Bitmap.CompressFormat.Jpeg!,85,preview);
                    return "data:image/jpeg;base64,"+Convert.ToBase64String(preview.ToArray());
                });
                _offlineSourcePath=offlineFile.Path;return new{name=offlineFile.Name,preview=offlinePreview};
            case "recognizeOfflineScore":
                if(_offlineSourcePath==null)throw new InvalidOperationException("请先选择 JPG／PNG 图片。");
                var offlineOptions=JsonSerializer.Deserialize<OfflineScoreOptions>(args.GetProperty("options").GetRawText(),Json)??new();
                _recognition?.Dispose();_recognition=new CancellationTokenSource();
                try{return await Task.Run(()=>{
                    using var bitmap=LoadOfflineBitmap(_offlineSourcePath);int width=bitmap.Width,height=bitmap.Height;
                    var pixels=new int[width*height];bitmap.GetPixels(pixels,0,width,0,0,width,height);var gray=new byte[pixels.Length];
                    for(int i=0;i<pixels.Length;i++)gray[i]=(byte)(((pixels[i]>>16&255)*299+(pixels[i]>>8&255)*587+(pixels[i]&255)*114)/1000);
                    return OfflineTabRecognizer.Recognize(gray,width,height,offlineOptions,_recognition.Token);
                },_recognition.Token);}
                finally{_recognition.Dispose();_recognition=null;}
            case "previewOfflineScore":
                return OfflineScoreMusicXml.Export(ReadOfflineDraft(args),true);
            case "exportOfflineScore":
                var offlineDraft=ReadOfflineDraft(args);
                string offlineXml=OfflineScoreMusicXml.Export(offlineDraft,B("confirmed"));
                return await SaveDocument(SafeName(offlineDraft.Options.Title)+".musicxml","application/vnd.recordare.musicxml+xml",Encoding.UTF8.GetBytes(offlineXml));
            case "chord": return await Task.Run(() => MobileToolkit.Chord(S("root", "C"), S("type", "Major")));
            case "commonChords": return CommonChordCatalog.Get(S("key", "C"));
            case "playCommonChord": _audio.Play(await Task.Run(() => MobileToolkit.PlayCommonChord(S("root"), S("type")))); return true;
            case "playReference": _audio.Play(MobileToolkit.PlayReference(S("note", "E2"), I("referenceA", 440))); return true;
            case "tuningComplete": _audio.PlayTuningConfirmation(); return true;
            case "diatonic": return MobileToolkit.Diatonic(S("root", "C"), I("mode"));
            case "playChord": _audio.Play(await Task.Run(() => MobileToolkit.PlayChord(S("root", "C"), S("type", "Major"), I("voicing")))); return true;
            case "playNotes":
                var notes = JsonSerializer.Deserialize<MobileNote[]>(args.GetProperty("notes").GetRawText(), Json)!;
                _audio.Play(await Task.Run(() => MobileToolkit.RenderNotes(notes, I("tempo", 84))), B("loop")); return true;
            case "metronome": _audio.StartMetronome(Math.Clamp(I("bpm", 84), 30, 300), Math.Clamp(I("beats", 4), 2, 8)); return true;
            case "stopMetronome": _audio.StopMetronome(); return true;
            case "tuner":
                if (CheckSelfPermission(global::Android.Manifest.Permission.RecordAudio) != Permission.Granted)
                {
                    _microphonePermission = new(TaskCreationOptions.RunContinuationsAsynchronously);
                    RequestPermissions([global::Android.Manifest.Permission.RecordAudio], 101);
                    if (!await _microphonePermission.Task) throw new InvalidOperationException("麦克风未授权。其他功能仍可正常使用。");
                }
                _audio.StartMicrophone(I("referenceA", 440), Math.Clamp(I("gain", 100) / 100f, 0.2f, 5), d => Event("tuner", d)); return true;
            case "stopTuner": _audio.StopMicrophone(); return true;
            case "tunerGain": _audio.SetInputGain(I("gain", 100) / 100f); return true;
            case "volume": _audio.Volume = Math.Clamp(I("value", 60) / 100f, 0, 1); return true;
            case "intervalNew": _audio.Play(_toolkit.NewInterval(I("max", 12), B("unison"))); return true;
            case "intervalRepeat": _audio.Play(_toolkit.RepeatInterval()); return true;
            case "intervalAnswer": return _toolkit.AnswerInterval(I("answer"));
            case "intervalReset": _toolkit.ResetInterval(); return true;
            case "generateProgression": return await Task.Run(() => _toolkit.GenerateProgression(JsonSerializer.Deserialize<GenerationRequest>(args.GetRawText(), Json)!));
            case "generateMelody": return await Task.Run(() => _toolkit.GenerateMelody(JsonSerializer.Deserialize<MelodyGenerationRequest>(args.GetRawText(), Json)!));
            case "pickNotation":
                var source = await Pick("*/*", "选择简谱图片、PDF 或 UTF-8 文本", ["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain"]);
                if (source == null) return null;
                var picked = await CopyImport(source, 20 * 1024 * 1024);
                string extension = Path.GetExtension(picked.Name).ToLowerInvariant();
                if (extension == ".txt" || picked.Mime.StartsWith("text/"))
                    return new { name = picked.Name, kind = "text", text = await File.ReadAllTextAsync(picked.Path, new UTF8Encoding(false, true)) };
                _sourcePath = picked.Path;
                return new { name = picked.Name, kind = "image", text = "" };
            case "recognize":
                if (_sourcePath == null) throw new InvalidOperationException("请先导入图片或 PDF。");
                _recognition?.Cancel(); _recognition?.Dispose(); _recognition = new();
                var endpoint = new Uri(S("endpoint"));
                if (string.IsNullOrWhiteSpace(S("key")) && !endpoint.IsLoopback) throw new InvalidOperationException("请填写识谱 API 密钥；数字文本转换不需要密钥。");
                return await new JianpuRecognitionClient(_http).RecognizeAsync(_sourcePath, endpoint, S("model"), S("key"), _recognition.Token);
            case "arrange":
                var input = S("text");
                var options = JsonSerializer.Deserialize<FingerstyleOptions>(args.GetProperty("options").GetRawText(), Json)!;
                _arrangement = await Task.Run(() => FingerstyleArranger.Arrange(JianpuParser.Parse(input), options));
                _version = Guid.NewGuid().ToString("N");
                return new { version = _version, svg = FingerstyleExporter.Svg(_arrangement), warnings = _arrangement.Warnings, bars = _arrangement.Measures.Count };
            case "playArrangement": RequireVersion(S("version")); _audio.Play(await Task.Run(() => MobileToolkit.RenderArrangement(_arrangement!)), B("loop")); return true;
            case "arrangementXml": RequireVersion(S("version")); return FingerstyleExporter.MusicXml(_arrangement!);
            case "exportArrangement":
                RequireVersion(S("version"));
                string format = S("format", "musicxml");
                byte[] bytes = format switch
                {
                    "svg" => Encoding.UTF8.GetBytes(FingerstyleExporter.Svg(_arrangement!)),
                    "txt" => Encoding.UTF8.GetBytes(FingerstyleExporter.TextTab(_arrangement!)),
                    "wav" => await Task.Run(() => MobileToolkit.Wave(MobileToolkit.RenderArrangement(_arrangement!))),
                    _ => Encoding.UTF8.GetBytes(FingerstyleExporter.MusicXml(_arrangement!))
                };
                return await SaveDocument("指弹独奏." + format, format == "wav" ? "audio/wav" : format == "svg" ? "image/svg+xml" : "application/octet-stream", bytes);
            case "pickTab":
                var tab = await Pick("*/*", "选择 Guitar Pro 或 MusicXML 曲谱");
                if (tab == null) return null;
                var imported = await CopyImport(tab, 10 * 1024 * 1024);
                string library = Path.Combine(FilesDir!.AbsolutePath, "tabs"); Directory.CreateDirectory(library);
                string target = Path.Combine(library, Guid.NewGuid().ToString("N") + "_" + SafeName(imported.Name));
                File.Copy(imported.Path, target);
                return new { name = imported.Name, path = Path.GetFileName(target), data = Convert.ToBase64String(await File.ReadAllBytesAsync(target)) };
            case "listTabs":
                string dir = Path.Combine(FilesDir!.AbsolutePath, "tabs");
                return Directory.Exists(dir) ? Directory.GetFiles(dir).Select(p => new { path = Path.GetFileName(p), name = Path.GetFileName(p).Length > 33 ? Path.GetFileName(p)[33..] : Path.GetFileName(p) }).ToArray() : [];
            case "openTab":
                string filename = SafeName(S("path"));
                string tabPath = Path.Combine(FilesDir!.AbsolutePath, "tabs", filename);
                return new { name = filename.Length > 33 ? filename[33..] : filename, path = filename, data = Convert.ToBase64String(await File.ReadAllBytesAsync(tabPath)) };
            case "exportText":
                string content = S("text");
                if (content.Length > 3_000_000) throw new InvalidOperationException("导出内容过大。");
                return await SaveDocument(SafeName(S("name", "乐谱.txt")), "application/octet-stream", Encoding.UTF8.GetBytes(content));
            case "print":
                var manager = (PrintManager)GetSystemService(PrintService)!;
                manager.Print("吉他工具箱曲谱", _web.CreatePrintDocumentAdapter("吉他工具箱曲谱"), new PrintAttributes.Builder()!.Build()!); return true;
            default: throw new InvalidOperationException("未知操作。");
        }
    }

    private void RequireVersion(string version)
    { if (_arrangement == null || version != _version) throw new InvalidOperationException("简谱已改变，请重新生成后再使用此操作。"); }

    private async Task<AUri?> Pick(string mime, string title, string[]? types = null)
    {
        if (_document != null) throw new InvalidOperationException("请先完成当前文件选择。");
        _document = new(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            var intent = new Intent(Intent.ActionOpenDocument); intent.AddCategory(Intent.CategoryOpenable); intent.SetType(mime);
            if (types != null) intent.PutExtra(Intent.ExtraMimeTypes, types);
            StartActivityForResult(Intent.CreateChooser(intent, title), 100);
            return await _document.Task;
        }
        finally { _document = null; }
    }
    private async Task<bool> SaveDocument(string name, string mime, byte[] bytes)
    {
        if (_document != null) throw new InvalidOperationException("请先完成当前文件选择。");
        _document = new(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            var intent = new Intent(Intent.ActionCreateDocument); intent.AddCategory(Intent.CategoryOpenable); intent.SetType(mime); intent.PutExtra(Intent.ExtraTitle, SafeName(name));
            StartActivityForResult(intent, 100);
            var uri = await _document.Task;
            if (uri == null) return false;
            using var stream = ContentResolver!.OpenOutputStream(uri, "wt") ?? throw new IOException("无法写入所选位置。");
            await stream.WriteAsync(bytes); return true;
        }
        finally { _document = null; }
    }
    private async Task<(string Name, string Path, string Mime)> CopyImport(AUri uri, long limit)
    {
        string name = "source", mime = ContentResolver!.GetType(uri) ?? "application/octet-stream";
        using (var cursor = ContentResolver.Query(uri, [IOpenableColumns.DisplayName], null, null, null))
            if (cursor?.MoveToFirst() == true) name = cursor.GetString(0) ?? name;
        if (Path.GetExtension(name).Length == 0) name += mime switch { "application/pdf" => ".pdf", "image/png" => ".png", "image/jpeg" => ".jpg", "image/webp" => ".webp", _ => ".txt" };
        string path = Path.Combine(CacheDir!.AbsolutePath, Guid.NewGuid().ToString("N") + Path.GetExtension(SafeName(name)));
        try
        {
            using var input = ContentResolver.OpenInputStream(uri) ?? throw new IOException("无法读取文件。");
            using var output = File.Create(path);
            byte[] buffer = new byte[65536]; long total = 0; int n;
            while ((n = await input.ReadAsync(buffer)) > 0)
            { total += n; if (total > limit) throw new InvalidOperationException($"文件超过 {limit / 1024 / 1024} MB，请先拆分或压缩。"); await output.WriteAsync(buffer.AsMemory(0, n)); }
            return (name, path, mime);
        }
        catch { File.Delete(path); throw; }
    }
    private static OfflineScoreDraft ReadOfflineDraft(JsonElement args)
    {
        string json=args.GetProperty("draft").GetRawText();if(json.Length>2000000)throw new InvalidOperationException("识谱草稿过大，请分段处理。");
        return JsonSerializer.Deserialize<OfflineScoreDraft>(json,Json)??throw new InvalidOperationException("识谱草稿为空。");
    }
    private static global::Android.Graphics.Bitmap LoadOfflineBitmap(string path)
    {
        var bounds=new global::Android.Graphics.BitmapFactory.Options{InJustDecodeBounds=true};
        global::Android.Graphics.BitmapFactory.DecodeFile(path,bounds);
        if(bounds.OutWidth<300||bounds.OutHeight<150||(long)bounds.OutWidth*bounds.OutHeight>12000000)throw new InvalidOperationException("请选择清晰且不超过 1200 万像素的单页 JPG／PNG；大图请先裁成谱行。");
        return global::Android.Graphics.BitmapFactory.DecodeFile(path)??throw new InvalidOperationException("无法解码这张图片，请另存为 JPG／PNG。");
    }
    private static string SafeName(string name) => Path.GetFileName(name.Replace('\\', '/')).Replace("..", "_");
    protected override void OnActivityResult(int requestCode, Result resultCode, Intent? data)
    { base.OnActivityResult(requestCode, resultCode, data); if (requestCode == 100) _document?.TrySetResult(resultCode == Result.Ok ? data?.Data : null); }
    public override void OnRequestPermissionsResult(int requestCode, string[] permissions, Permission[] grantResults)
    { base.OnRequestPermissionsResult(requestCode, permissions, grantResults); if (requestCode == 101) _microphonePermission?.TrySetResult(grantResults.Length > 0 && grantResults[0] == Permission.Granted); }
    protected override void OnPause() { base.OnPause(); _audio.Suspend(); Event("pause", null); }
    protected override void OnDestroy()
    {
        _destroyed = true; _recognition?.Cancel(); _document?.TrySetResult(null); _microphonePermission?.TrySetResult(false);
        _audio.Dispose(); _web.Destroy(); _http.Dispose(); _toolkit.Dispose(); base.OnDestroy();
    }

    private sealed class Bridge(MainActivity activity) : WebChromeClient
    {
        public override bool OnJsPrompt(WebView? view, string? url, string? message, string? defaultValue, JsPromptResult? result)
        {
            if (url?.StartsWith("https://guitartoolkit.local/", StringComparison.Ordinal) != true || message?.StartsWith("GT:", StringComparison.Ordinal) != true) return false;
            result!.Confirm(""); _ = activity.Dispatch(message[3..]); return true;
        }
    }
    private sealed class LocalAssets(MainActivity activity) : WebViewClient
    {
        public override bool ShouldOverrideUrlLoading(WebView? view, IWebResourceRequest? request) => request?.Url?.Host != "guitartoolkit.local";
        public override WebResourceResponse? ShouldInterceptRequest(WebView? view, IWebResourceRequest? request)
        {
            var uri = request?.Url;
            if (uri?.Host != "guitartoolkit.local") return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", null, new MemoryStream());
            string path = (AUri.Decode(uri.Path ?? "/") ?? "").TrimStart('/');
            if (path.Contains("..") || path.Contains('\\')) return new WebResourceResponse("text/plain", "UTF-8", new MemoryStream());
            try
            {
                if (path is "video-review/draft.json" or "video-review/opening.png" or "video-review/source.mp4")
                {
                    string mediaType = Path.GetExtension(path) switch
                    {
                        ".json" => "application/json", ".png" => "image/png", _ => "video/mp4"
                    };
                    return new WebResourceResponse(mediaType, mediaType == "application/json" ? "UTF-8" : null, activity.Assets!.Open(path));
                }
                string type = Path.GetExtension(path).ToLowerInvariant() switch { ".html" => "text/html", ".js" => "text/javascript", ".css" => "text/css", ".svg" => "image/svg+xml", ".woff2" => "font/woff2", ".woff" => "font/woff", ".mp4" => "video/mp4", ".json" => "application/json", ".csv" => "text/csv", ".sf2" => "application/octet-stream", _ => "application/octet-stream" };
                return new WebResourceResponse(type, type == "video/mp4" ? null : "UTF-8", activity.Assets!.Open("web/" + path));
            }
            catch { return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new MemoryStream()); }
        }
    }
}
