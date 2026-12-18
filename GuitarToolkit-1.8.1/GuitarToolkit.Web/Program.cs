using System.Collections.Concurrent;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using GuitarToolkit.Core.Notation;
using GuitarToolkit.Core.Services;
using GuitarToolkit.Mobile;
using GuitarToolkit.Web;
using Microsoft.AspNetCore.StaticFiles;

var portIndex = Array.IndexOf(args, "--port");
int port = portIndex >= 0 ? int.Parse(args[portIndex + 1]) : 8787;
if (port is < 1024 or > 65535) throw new ArgumentException("端口须为 1024–65535。");
string root = AppContext.BaseDirectory;
var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = [], ContentRootPath = root, WebRootPath = Path.Combine(root, "wwwroot") });
builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 28 * 1024 * 1024);
var json = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, PropertyNameCaseInsensitive = true };
var sessions = new ConcurrentDictionary<string, BrowserSession>();
using var audioAnalyzer = new OfflineAudioAnalyzer(root);
var app = builder.Build();
app.Use(async (context, next) =>
{
    if (context.Request.Host.Host != "127.0.0.1" || context.Request.Host.Port != port)
    { context.Response.StatusCode = 403; return; }
    if (context.Request.Path == "/index.html") { context.Response.Redirect("/"); return; }
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    if (context.Request.Path == "/" || context.Request.Path.Value?.EndsWith(".js", StringComparison.OrdinalIgnoreCase) == true || context.Request.Path.Value?.EndsWith(".css", StringComparison.OrdinalIgnoreCase) == true)
        context.Response.Headers.CacheControl = "no-cache";
    if (context.Request.Path.StartsWithSegments("/api"))
    {
        context.Response.Headers.CacheControl = "no-store";
        if (context.Request.Method == "POST" && (context.Request.Headers["X-GuitarToolkit-Client"] != "web" ||
            context.Request.Headers.Origin.Any(v => v != $"http://127.0.0.1:{port}")))
        { context.Response.StatusCode = 403; return; }
    }
    await next();
});
app.MapGet("/api/health", () => Results.Json(new { product = "GuitarToolkit.Web", version = "1.2.9", offline = true }));
app.MapPost("/api/native", async (HttpContext context) =>
{
    try
    {
        var request = await JsonSerializer.DeserializeAsync<JsonElement>(context.Request.Body, cancellationToken: context.RequestAborted);
        var p = request.GetProperty("args");
        string command = request.GetProperty("command").GetString()!;
        string S(string key, string fallback = "") => p.TryGetProperty(key, out var v) ? v.GetString() ?? fallback : fallback;
        int I(string key, int fallback = 0) => p.TryGetProperty(key, out var v) ? v.GetInt32() : fallback;
        bool B(string key) => p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.True;
        T Read<T>(string key) => JsonSerializer.Deserialize<T>(p.GetProperty(key).GetRawText(), json)!;
        string id = context.Request.Cookies["gt-session"] ?? "";
        if (!sessions.TryGetValue(id, out var session))
        {
            if (sessions.Count >= 8) throw new InvalidOperationException("已打开过多独立浏览器会话，请关闭网页版服务后重新启动。");
            id = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
            session = new BrowserSession(Path.Combine(root, "models")); sessions[id] = session;
            context.Response.Cookies.Append("gt-session", id, new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Strict, IsEssential = true });
        }
        object? result;
        await session.Gate.WaitAsync(context.RequestAborted);
        try
        {
            void RequireArrangement() { if (session.Arrangement == null || S("version") != session.Version) throw new InvalidOperationException("简谱已改变，请重新生成。"); }
            object Audio(float[] samples) => new { audio = Convert.ToBase64String(MobileToolkit.Wave(samples)), loop = B("loop") };
            switch (command)
            {
                case "catalog": result = MobileToolkit.Catalog(); break;
                case "analyzeScoreAudio": result = await audioAnalyzer.Analyze(S("pcm"), I("sampleRate"), context.RequestAborted); break;
                case "recognizeOfflineScore":
                    int width = I("width"), height = I("height");
                    if (width < 1 || height < 1 || (long)width * height > 12_000_000) throw new ArgumentException("图片限 1200 万像素。");
                    byte[] gray = Convert.FromBase64String(S("gray"));
                    if (gray.Length != width * height) throw new ArgumentException("图片数据不完整。");
                    result = await Task.Run(() => OfflineTabRecognizer.Recognize(gray, width, height, Read<OfflineScoreOptions>("options"), context.RequestAborted), context.RequestAborted); break;
                case "previewOfflineScore": result = OfflineScoreMusicXml.Export(Read<OfflineScoreDraft>("draft"), true); break;
                case "exportOfflineScore": result = new { xml = OfflineScoreMusicXml.Export(Read<OfflineScoreDraft>("draft"), B("confirmed")) }; break;
                case "chord": result = MobileToolkit.Chord(S("root", "C"), S("type", "Major")); break;
                case "commonChords": result = CommonChordCatalog.Get(S("key", "C")); break;
                case "diatonic": result = MobileToolkit.Diatonic(S("root", "C"), I("mode")); break;
                case "playChord": result = Audio(MobileToolkit.PlayChord(S("root"), S("type"), I("voicing"))); break;
                case "playCommonChord": result = Audio(MobileToolkit.PlayCommonChord(S("root"), S("type"))); break;
                case "playReference": result = Audio(MobileToolkit.PlayReference(S("note", "E2"), I("referenceA", 440))); break;
                case "tuningComplete": session.Tuner?.Reset(); result = Audio(MobileToolkit.TuningConfirmation()); break;
                case "playNotes": result = Audio(MobileToolkit.RenderNotes(Read<MobileNote[]>("notes"), I("tempo", 84))); break;
                case "intervalNew": result = Audio(session.Toolkit.NewInterval(I("max", 12), B("unison"))); break;
                case "intervalRepeat": result = Audio(session.Toolkit.RepeatInterval()); break;
                case "intervalAnswer": result = session.Toolkit.AnswerInterval(I("answer")); break;
                case "intervalReset": session.Toolkit.ResetInterval(); result = true; break;
                case "generateProgression": result = session.Toolkit.GenerateProgression(JsonSerializer.Deserialize<GuitarToolkit.Core.Generation.GenerationRequest>(p.GetRawText(), json)!); break;
                case "generateMelody": result = session.Toolkit.GenerateMelody(JsonSerializer.Deserialize<GuitarToolkit.Core.Generation.MelodyGenerationRequest>(p.GetRawText(), json)!); break;
                case "tunerSamples":
                    int rate = I("sampleRate"); float[] samples = Read<float[]>("samples");
                    if (rate is < 8000 or > 192000 || samples.Length is < 1 or > 8192 || samples.Any(v => !float.IsFinite(v) || Math.Abs(v) > 1)) throw new ArgumentException("麦克风采样无效。");
                    if (session.Tuner == null || session.SampleRate != rate) { session.Tuner = new TunerEngine(sampleRate: rate); session.SampleRate = rate; }
                    session.Tuner.ReferenceA = Math.Clamp(I("referenceA", 440), 430, 450); session.Tuner.Gain = Math.Clamp(I("gain", 100) / 100f, .2f, 5);
                    session.Tuner.ProcessSamples(samples, samples.Length);
                    result = new { note = session.Tuner.CurrentNote, frequency = session.Tuner.CurrentFrequency, cents = session.Tuner.CurrentCents, volume = session.Tuner.CurrentVolume }; break;
                case "resetTuner": session.Tuner?.Reset(); result = true; break;
                case "analyzeArrangementRange": result = ArrangementRangeAdvisor.Analyze(S("text"), Read<FingerstyleOptions>("options")); break;
                case "arrange":
                    session.Arrangement = FingerstyleArranger.Arrange(JianpuParser.Parse(S("text")), Read<FingerstyleOptions>("options")); session.Version = Guid.NewGuid().ToString("N");
                    result = new { version = session.Version, svg = FingerstyleExporter.Svg(session.Arrangement), warnings = session.Arrangement.Warnings, bars = session.Arrangement.Measures.Count }; break;
                case "arrangementXml": RequireArrangement(); result = FingerstyleExporter.MusicXml(session.Arrangement!); break;
                case "playArrangement": RequireArrangement(); result = Audio(MobileToolkit.RenderArrangement(session.Arrangement!)); break;
                case "exportArrangement":
                    RequireArrangement(); string format = S("format", "musicxml");
                    result = format switch {
                        "svg" => new { text = FingerstyleExporter.Svg(session.Arrangement!), name = "指弹独奏.svg" },
                        "txt" => new { text = FingerstyleExporter.TextTab(session.Arrangement!), name = "指弹独奏.txt" },
                        "wav" => (object)new { data = Convert.ToBase64String(MobileToolkit.Wave(MobileToolkit.RenderArrangement(session.Arrangement!))), name = "指弹独奏.wav" },
                        _ => new { text = FingerstyleExporter.MusicXml(session.Arrangement!), name = "指弹独奏.musicxml" }
                    }; break;
                default: throw new ArgumentException("不支持的本地操作。");
            }
        }
        finally { session.Gate.Release(); }
        return Results.Json(new { success = true, value = result }, json);
    }
    catch (OperationCanceledException) { return Results.Json(new { success = false, value = "操作已取消。" }, json); }
    catch (Exception ex) { return Results.Json(new { success = false, value = ex is JsonException or FormatException ? "本地请求格式无效。" : ex.Message }, json); }
});
app.MapGet("/", async () =>
{
    string html = await File.ReadAllTextAsync(Path.Combine(root, "wwwroot", "index.html"));
    html = html.Replace("<script defer src=\"app.js\">", "<link rel=\"stylesheet\" href=\"desktop.css\"><script defer src=\"browser.js\"></script><script defer src=\"web-app.js\">");
    html = html.Replace("</head>", "<script defer src=\"vendor/ocr/tesseract.min.js\"></script><script defer src=\"jianpu-omr.js\"></script><script defer src=\"jianpu-rhythm.js\"></script><script defer src=\"jianpu-image.js\"></script><script defer src=\"arrangement-range.js\"></script><script defer src=\"rhythm-repair.js\"></script><script defer src=\"audio-score.js\"></script><script defer src=\"audio-calibration.js\"></script></head>");
    return Results.Content(html, "text/html; charset=utf-8");
});
app.MapGet("/web-app.js", async () => Results.Text((await File.ReadAllTextAsync(Path.Combine(root, "wwwroot", "app.js"))).Replace("if (window.__nativeTest)", "if (window.guitarToolkitWeb) window.guitarToolkitWeb(message);\n  else if (window.__nativeTest)"), "text/javascript"));
app.MapGet("/index.html", () => Results.Redirect("/"));
var contentTypes = new FileExtensionContentTypeProvider();
contentTypes.Mappings[".sf2"] = "application/octet-stream";
contentTypes.Mappings[".gz"] = "application/gzip";
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = contentTypes });
app.Lifetime.ApplicationStopped.Register(() => { foreach (var session in sessions.Values) session.Dispose(); });
app.Lifetime.ApplicationStarted.Register(() =>
{
    Console.WriteLine($"\n吉他工具箱 PC 网页版 1.2.9\n浏览器地址：http://127.0.0.1:{port}\n全部图片识别在本机完成。关闭此窗口可停止服务。\n");
    if (args.Contains("--open-browser")) try { Process.Start(new ProcessStartInfo($"http://127.0.0.1:{port}") { UseShellExecute = true }); } catch { }
});
await app.RunAsync();

sealed class BrowserSession(string models) : IDisposable
{
    private MobileToolkit? toolkit;
    public MobileToolkit Toolkit => toolkit ??= new(models);
    public SemaphoreSlim Gate { get; } = new(1, 1);
    public FingerstyleScore? Arrangement { get; set; }
    public string Version { get; set; } = "";
    public TunerEngine? Tuner { get; set; }
    public int SampleRate { get; set; }
    public void Dispose() { toolkit?.Dispose(); Gate.Dispose(); }
}
