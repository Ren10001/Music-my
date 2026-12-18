using System.Text;
using System.Text.Json;
using GuitarToolkit.Core.Generation;
using GuitarToolkit.Core.Notation;
using GuitarToolkit.Mobile;
using Microsoft.Extensions.FileProviders;

// A localhost-only browser harness for the actual portable backend. It does not emulate Android devices.
var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://127.0.0.1:8769");
var app = builder.Build();
var sourceDirectory = new DirectoryInfo(Directory.GetCurrentDirectory());
while (sourceDirectory != null && !Directory.Exists(Path.Combine(sourceDirectory.FullName, "GuitarToolkit.Core"))) sourceDirectory = sourceDirectory.Parent;
string root = sourceDirectory?.FullName ?? throw new DirectoryNotFoundException("Run within the GuitarToolkit source tree.");
var json = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, PropertyNameCaseInsensitive = true };
using var toolkit = new MobileToolkit(Path.Combine(root, "GuitarToolkit.UI", "Models"));
FingerstyleScore? arrangement = null;
var demo = FingerstyleArranger.Arrange(JianpuParser.Parse(JianpuParser.Example), new());
app.MapPost("/native", async (HttpContext context) =>
{
    try
    {
        var request = await JsonSerializer.DeserializeAsync<JsonElement>(context.Request.Body);
        var p = request.GetProperty("args"); string command = request.GetProperty("command").GetString()!;
        string S(string key, string fallback = "") => p.TryGetProperty(key, out var value) ? value.GetString() ?? fallback : fallback;
        int I(string key, int fallback = 0) => p.TryGetProperty(key, out var value) ? value.GetInt32() : fallback;
        object? result = command switch
        {
            "catalog" => MobileToolkit.Catalog(),
            "pickOfflineScore" => OfflineTestImage(),
            "recognizeOfflineScore" => OfflineTabRecognizer.Recognize(Convert.FromBase64String(S("gray")),I("width"),I("height"),JsonSerializer.Deserialize<OfflineScoreOptions>(p.GetProperty("options").GetRawText(),json)!),
            "previewOfflineScore" => OfflineScoreMusicXml.Export(JsonSerializer.Deserialize<OfflineScoreDraft>(p.GetProperty("draft").GetRawText(),json)!,true),
            "exportOfflineScore" => new{xml=OfflineScoreMusicXml.Export(JsonSerializer.Deserialize<OfflineScoreDraft>(p.GetProperty("draft").GetRawText(),json)!,p.GetProperty("confirmed").GetBoolean())},
            "chord" => MobileToolkit.Chord(S("root"), S("type")),
            "commonChords" => CommonChordCatalog.Get(S("key", "C")),
            "playCommonChord" => new { samples = MobileToolkit.PlayCommonChord(S("root"), S("type")).Length },
            "playReference" => new { samples = MobileToolkit.PlayReference(S("note", "E2"), I("referenceA", 440)).Length },
            "tuningComplete" => new { samples=MobileToolkit.TuningConfirmation().Length },
            "diatonic" => MobileToolkit.Diatonic(S("root"), I("mode")),
            "arrange" => Arrange(),
            "arrangementXml" => FingerstyleExporter.MusicXml(arrangement ?? demo),
            "playArrangement" => new { samples = MobileToolkit.RenderArrangement(arrangement ?? demo).Length },
            "playNotes" => new { samples = MobileToolkit.RenderNotes(JsonSerializer.Deserialize<MobileNote[]>(p.GetProperty("notes").GetRawText(), json)!, I("tempo", 84)).Length },
            "playChord" => new { samples = MobileToolkit.PlayChord(S("root"), S("type"), I("voicing")).Length },
            "generateProgression" => toolkit.GenerateProgression(JsonSerializer.Deserialize<GenerationRequest>(p.GetRawText(), json)!),
            "generateMelody" => toolkit.GenerateMelody(JsonSerializer.Deserialize<MelodyGenerationRequest>(p.GetRawText(), json)!),
            "intervalNew" => new { samples = toolkit.NewInterval(I("max", 12), false).Length },
            "intervalRepeat" => new { samples = toolkit.RepeatInterval().Length },
            "intervalAnswer" => toolkit.AnswerInterval(I("answer")),
            "listTabs" => new[] { new { path = "example.musicxml", name = "测试曲谱.musicxml" } },
            "pickTab" or "openTab" => new { name = "测试曲谱.musicxml", path = "example.musicxml", data = Convert.ToBase64String(Encoding.UTF8.GetBytes(FingerstyleExporter.MusicXml(demo))) },
            "recognize" => throw new InvalidOperationException("浏览器验证不访问真实识谱服务。"),
            _ => true
        };
        return Results.Json(new { success = true, value = result }, json);
        object OfflineTestImage()
        {
            string path=Environment.GetEnvironmentVariable("GUITARTOOLKIT_OFFLINE_TEST_IMAGE")??throw new InvalidOperationException("Set the local test-image path before running the browser harness.");
            return new{name=Path.GetFileName(path),preview="data:image/jpeg;base64,"+Convert.ToBase64String(File.ReadAllBytes(path))};
        }
        object Arrange()
        {
            arrangement = FingerstyleArranger.Arrange(JianpuParser.Parse(S("text")), JsonSerializer.Deserialize<FingerstyleOptions>(p.GetProperty("options").GetRawText(), json)!);
            return new { version = "verification", svg = FingerstyleExporter.Svg(arrangement), warnings = arrangement.Warnings, bars = arrangement.Measures.Count };
        }
    }
    catch (Exception ex) { return Results.Json(new { success = false, value = ex.Message }, json); }
});
app.MapGet("/tuning-confirmation.wav",()=>Results.File(MobileToolkit.Wave(MobileToolkit.TuningConfirmation()),"audio/wav"));
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions { FileProvider = new PhysicalFileProvider(Path.Combine(root, "GuitarToolkit.Android", "Assets", "web")), ServeUnknownFileTypes = true });
app.MapGet("/", () => Results.File(Path.Combine(root, "GuitarToolkit.Android", "Assets", "web", "index.html"), "text/html"));
app.Run();
