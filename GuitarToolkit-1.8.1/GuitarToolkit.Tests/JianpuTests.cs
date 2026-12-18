using System.Net;
using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using AlphaTab;
using AlphaTab.Importer;
using GuitarToolkit.Core.Notation;
using Xunit;

namespace GuitarToolkit.Tests;

// alphaTab lazily initializes shared Bravura metadata; serialize the two import suites.
[Collection("AlphaTabMusicXml")]
public sealed class JianpuTests
{
    [Fact]
    public void Parser_ResolvesKeyOctaveAccidentalsAndExactDurations()
    {
        var score = JianpuParser.Parse("title=测试\n1=Bb\ntime=4/4\ntempo=90\n1,/8 #2/8 3'/4. 0/4. |");
        Assert.Equal(new int?[] { 58, 73, 86, null }, score.Measures[0].Notes.Select(n => n.Midi));
        Assert.Equal(new[] { 240, 240, 720, 720 }, score.Measures[0].Notes.Select(n => n.Duration));
        Assert.Equal("测试", score.Title);
        Assert.Equal(90, score.Tempo);
    }

    [Theory]
    [InlineData("1=C", 60)] [InlineData("1=G", 67)] [InlineData("1=F#3", 54)] [InlineData("1=Cb4", 59)]
    public void Parser_UsesActualTonicRegister(string header, int expected)
        => Assert.Equal(expected, JianpuParser.Parse(header + "\n1/1").Measures[0].Notes[0].Midi);

    [Fact]
    public void Parser_ExtensionsDottedNotesAndCompoundMeter()
    {
        var simple = JianpuParser.Parse("1/2 - 0/4 |");
        Assert.Equal(1440, simple.Measures[0].Notes[0].Duration);
        var compound = JianpuParser.Parse("time=6/8\n1/4. 2/4. |");
        Assert.Equal(1440, compound.MeasureTicks);
        Assert.Equal(1440, compound.Measures[0].Notes.Sum(n => n.Duration));
        Assert.Equal(105, JianpuParser.Parse("1/32.. 2/32.. 3/32.. 4/32.. 0/2 0/4 0/32 |").Measures[0].Notes[0].Duration);
    }

    [Theory]
    [InlineData("1 2 3 |", "第 1 小节")]
    [InlineData("1 2 ? 4 |", "无法识别")]
    [InlineData("1 2 3 8 |", "无法识别")]
    [InlineData("1/3 0/1", "无法识别")]
    [InlineData("time=5/4\n1/1", "拍号")]
    [InlineData("tempo=0\n1/1", "速度")]
    [InlineData("1=H\n1/1", "调号")]
    [InlineData("1/1\n1=G", "曲中转调")]
    [InlineData("- 1/1", "延音")]
    [InlineData("#0/1", "休止符")]
    [InlineData("1',/1", "同时升")]
    public void Parser_RejectsAmbiguousOrMalformedInputWithActionableLocation(string text, string message)
        => Assert.Contains(message, Assert.Throws<JianpuException>(() => JianpuParser.Parse(text)).Message);

    [Theory]
    [InlineData(0)] [InlineData(2)] [InlineData(5)]
    public void Arrangement_PreservesEveryMelodyPitchAndDuration_WithPlayablePositions(int capo)
    {
        var source = JianpuParser.Parse(JianpuParser.Example);
        var score = FingerstyleArranger.Arrange(source, new FingerstyleOptions { Capo = capo });
        for (int bar = 0; bar < source.Measures.Count; bar++)
        {
            Assert.Equal(source.MeasureTicks, score.Measures[bar].Beats.Sum(b => b.Duration));
            int sourceStart = 0;
            foreach (var n in source.Measures[bar].Notes)
            {
                var fragments = score.Measures[bar].Beats.Where(b => b.Start >= sourceStart && b.Start < sourceStart + n.Duration).ToList();
                Assert.Equal(n.Duration, fragments.Sum(b => b.Duration));
                for (int i = 0; i < fragments.Count; i++)
                {
                    var melody = Assert.Single(fragments[i].Notes.Where(t => t.IsMelody));
                    Assert.Equal(n.Midi, melody.Midi);
                    Assert.Equal(i > 0, melody.TieFromPrevious);
                    Assert.Equal(i + 1 < fragments.Count, melody.TieToNext);
                }
                sourceStart += n.Duration;
            }
            foreach (var beat in score.Measures[bar].Beats)
            {
                Assert.Equal(beat.Notes.Count, beat.Notes.Select(n => n.String).Distinct().Count());
                var frets = beat.Notes.Where(n => n.Fret > 0).Select(n => n.Fret).ToArray();
                if (frets.Length > 1) Assert.InRange(frets.Max() - frets.Min(), 0, score.Options.MaxSpan);
                foreach (var n in beat.Notes)
                {
                    Assert.Equal(n.Midi, FingerstyleScore.StandardTuning[n.String - 1] + capo + n.Fret);
                    Assert.InRange(n.Fret, 0, 12);
                }
            }
        }
        Assert.Contains(score.Measures.SelectMany(m => m.Beats), b => b.Notes.Any(n => n.IsMelody) && b.Notes.Any(n => !n.IsMelody && n.String >= 4));
        Assert.Contains(score.Measures.SelectMany(m => m.Beats), b => b.Notes.Any(n => !n.IsMelody && n.String is 2 or 3));
    }

    [Fact]
    public void Arrangement_FailsInsteadOfDroppingOutOfRangeMelody()
    {
        var source = JianpuParser.Parse("1=C3\n1,/1 |");
        Assert.Contains("第 1 小节", Assert.Throws<JianpuException>(() => FingerstyleArranger.Arrange(source, new())).Message);
        var shifted = FingerstyleArranger.Arrange(source, new() { OctaveShift = 1 });
        Assert.All(shifted.Measures[0].Beats.Where(b => b.Notes.Any(n => n.IsMelody)),
            b => Assert.Equal(48, b.Notes.First(n => n.IsMelody).Midi));
    }

    [Fact]
    public void Arrangement_RespectsManualHarmonyAndRestOnlyMeasures()
    {
        var source = JianpuParser.Parse("0/1 | 1/1 |");
        var score = FingerstyleArranger.Arrange(source, new() { Chords = "F | C" });
        Assert.Equal(new[] { "F", "C" }, score.Measures.Select(m => m.Chord));
        Assert.All(score.Measures[0].Beats, b => Assert.Empty(b.Notes));
        Assert.Throws<JianpuException>(() => FingerstyleArranger.Arrange(source, new() { Chords = "C" }));
        Assert.Throws<JianpuException>(() => FingerstyleArranger.Arrange(source, new() { Chords = "F | C7" }));
    }

    [Theory]
    [InlineData("time=3/4\n1/4 2/4 3/4 |")]
    [InlineData("time=6/8\n1/4. 5/4. |")]
    [InlineData("1/8. 2/16 3/4 0/2 |")]
    [InlineData("1/4.. 2/16 0/2 |")]
    public void Arrangement_UnusualRhythmsRemainExactAndNotatable(string input)
    {
        var source = JianpuParser.Parse(input);
        var score = FingerstyleArranger.Arrange(source, new());
        Assert.Equal(source.MeasureTicks, score.Measures[0].Beats.Sum(b => b.Duration));
        Assert.All(score.Measures[0].Beats, b => Assert.Contains(NotationRhythm.Values, v => v.Ticks == b.Duration));
        Assert.NotEmpty(XDocument.Parse(FingerstyleExporter.MusicXml(score)).Descendants("note"));
    }

    [Fact]
    public void Exports_EscapeTextAndWriteAllBarsAndFingering()
    {
        var source = JianpuParser.Parse("title=<测试 & 曲>\n1/1 |");
        var score = FingerstyleArranger.Arrange(source, new());
        var xml = XDocument.Parse(FingerstyleExporter.MusicXml(score));
        Assert.Equal(source.Title, xml.Descendants("work-title").Single().Value);
        Assert.Equal(6, xml.Descendants("staff-tuning").Count());
        Assert.Equal(score.Measures[0].Beats.Sum(b => b.Notes.Count), xml.Descendants("technical").Count());
        var svg = XDocument.Parse(FingerstyleExporter.Svg(score));
        Assert.Contains(svg.Descendants(), e => e.Value == source.Title);
        Assert.Contains("dur", FingerstyleExporter.TextTab(score));
    }

    [Theory]
    [InlineData(0)] [InlineData(3)]
    public void MusicXml_ReimportsIntoExistingAlphaTabWithoutChangingPitchOrFrets(int capo)
    {
        var arranged = FingerstyleArranger.Arrange(JianpuParser.Parse(JianpuParser.Example), new() { Capo = capo });
        var imported = ScoreLoader.LoadScoreFromBytes(Encoding.UTF8.GetBytes(FingerstyleExporter.MusicXml(arranged)), new Settings());
        Assert.Single(imported.Tracks);
        var staff = imported.Tracks[0].Staves[0];
        Assert.Equal(arranged.Measures.Count, staff.Bars.Count);
        Assert.Equal(FingerstyleScore.StandardTuning.Select(n => (double)n + capo), staff.Tuning);
        for (int bar = 0; bar < arranged.Measures.Count; bar++)
        {
            var beats = staff.Bars[bar].Voices[0].Beats;
            Assert.Equal(arranged.Measures[bar].Beats.Count, beats.Count);
            for (int i = 0; i < beats.Count; i++)
            {
                var expected = arranged.Measures[bar].Beats[i];
                Assert.Equal(expected.Duration * 2, beats[i].PlaybackDuration); // alphaTab uses 960 ticks/quarter
                Assert.Equal(expected.Notes.Select(n => (double)n.Midi).OrderBy(x => x), beats[i].Notes.Select(n => n.RealValue).OrderBy(x => x));
                Assert.Equal(expected.Notes.Select(n => (double)n.Fret).OrderBy(x => x), beats[i].Notes.Select(n => n.Fret).OrderBy(x => x));
            }
        }
    }

    [Fact]
    public async Task Recognition_SendsExplicitPdfInputAndExtractsText_NoLiveService()
    {
        string path = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".pdf");
        await File.WriteAllTextAsync(path, "%PDF-1.4 test fixture");
        try
        {
            var handler = new StubHandler(async request =>
            {
                Assert.Equal("Bearer", request.Headers.Authorization?.Scheme);
                using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync());
                Assert.False(json.RootElement.GetProperty("store").GetBoolean());
                Assert.Equal("input_file", json.RootElement.GetProperty("input")[0].GetProperty("content")[1].GetProperty("type").GetString());
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"status\":\"completed\",\"output\":[{\"type\":\"message\",\"content\":[{\"type\":\"output_text\",\"text\":\"1/1 |\"}]}]}") };
            });
            using var client = new HttpClient(handler);
            string result = await new JianpuRecognitionClient(client).RecognizeAsync(path, new Uri("https://example.test/v1/responses"), "vision-model", "fake-test-key", default);
            Assert.Equal("1/1 |", result);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData("{\"status\":\"incomplete\",\"output\":[]}")]
    [InlineData("{\"status\":\"completed\",\"output\":[{\"content\":[{\"type\":\"refusal\"}]}]}")]
    public async Task Recognition_RejectsTruncatedOrEmptyOutput(string json)
    {
        string path = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".png");
        await File.WriteAllBytesAsync(path, [1, 2, 3]);
        try
        {
            using var client = new HttpClient(new StubHandler(_ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json) })));
            await Assert.ThrowsAsync<JianpuException>(() => new JianpuRecognitionClient(client).RecognizeAsync(path, new Uri("http://localhost:8080/v1/responses"), "vision", "", default));
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public async Task Recognition_ImagePayloadAndAuthorizationFailureDoNotLeakServiceBody()
    {
        string path = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".png");
        await File.WriteAllBytesAsync(path, [1, 2, 3]);
        try
        {
            using var client = new HttpClient(new StubHandler(async request =>
            {
                using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync());
                var attachment = json.RootElement.GetProperty("input")[0].GetProperty("content")[1];
                Assert.Equal("input_image", attachment.GetProperty("type").GetString());
                Assert.StartsWith("data:image/png;base64,", attachment.GetProperty("image_url").GetString());
                return new HttpResponseMessage(HttpStatusCode.Unauthorized) { Content = new StringContent("private service details") };
            }));
            var error = await Assert.ThrowsAsync<JianpuException>(() => new JianpuRecognitionClient(client).RecognizeAsync(path,
                new Uri("https://example.test/responses"), "vision", "fake-test-key", default));
            Assert.Contains("401", error.Message);
            Assert.DoesNotContain("private service details", error.Message);
            Assert.DoesNotContain("fake-test-key", error.Message);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public async Task Recognition_CancelledRequestNeverReturnsText()
    {
        string path = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".png");
        await File.WriteAllBytesAsync(path, [1, 2, 3]);
        try
        {
            using var cancellation = new CancellationTokenSource();
            cancellation.Cancel();
            using var client = new HttpClient(new StubHandler(_ => throw new Exception("Must not send cancelled upload")));
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => new JianpuRecognitionClient(client).RecognizeAsync(path,
                new Uri("http://localhost:8080/responses"), "vision", "", cancellation.Token));
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public async Task Recognition_RejectsInsecureRemoteEndpointBeforeSendingCredentials()
    {
        using var client = new HttpClient(new StubHandler(_ => throw new Exception("Must not send insecure upload")));
        await Assert.ThrowsAsync<JianpuException>(() => new JianpuRecognitionClient(client).RecognizeAsync("any.png",
            new Uri("http://example.test/responses"), "vision", "fake-test-key", default));
    }

    private sealed class StubHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => respond(request);
    }
}
