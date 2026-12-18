using System.Text;
using System.Text.Json;
using GuitarToolkit.Core.DSP;
using GuitarToolkit.Core.Generation;
using GuitarToolkit.Core.Notation;
using GuitarToolkit.Core.Models;
using GuitarToolkit.Mobile;
using Xunit;

public sealed class MobileTests
{
    [Fact]
    public void TuningConfirmationIsTwoSoftClickFreeRisingPips()
    {
        var samples=MobileToolkit.TuningConfirmation();
        Assert.Equal(14994,samples.Length);
        Assert.All(samples,x=>Assert.True(float.IsFinite(x)));
        Assert.InRange(samples.Max(Math.Abs),.1f,.161f);
        Assert.All(samples[4410..8379],x=>Assert.Equal(0,x));
        Assert.All(samples[14112..],x=>Assert.Equal(0,x));
        foreach(var (start,count,frequency) in new[]{(0,4410,880d),(8379,5733,1174.65907167)})
        {
            Assert.InRange(Math.Abs(samples[start]),0,1e-6);
            Assert.InRange(Math.Abs(samples[start+count-1]),0,1e-6);
            var crossings=new List<double>();
            for(int i=start+1;i<start+count;i++)
                if(samples[i-1]<0&&samples[i]>=0)crossings.Add(i-1-samples[i-1]/(samples[i]-samples[i-1]));
            double measured=(crossings.Count-1)*44100/(crossings[^1]-crossings[0]);
            Assert.InRange(Math.Abs(measured-frequency),0,.1);
        }
        for(int i=1;i<samples.Length;i++)Assert.InRange(Math.Abs(samples[i]-samples[i-1]),0,.03);
    }

    [Theory]
    [InlineData("C")][InlineData("D")][InlineData("E")][InlineData("F")]
    [InlineData("G")][InlineData("A")][InlineData("B")]
    public void CommonChordFingeringsMatchChordTonesAndPlayableBarres(string key)
    {
        var group = CommonChordCatalog.Get(key);
        Assert.Equal(7, group.Chords.Count);
        int[] tuning = [40,45,50,55,59,64];
        foreach (var item in group.Chords)
        {
            var d = item.Diagram;
            int root = Array.IndexOf(MobileToolkit.NoteNames, d.Root);
            var expected = ChordTheory.Formulas[d.Type].Select(n => (root+n)%12).Order().ToArray();
            var actual = d.Frets.Select((f,s) => f < 0 ? -1 : (tuning[s]+f)%12).Where(n=>n>=0).Distinct().Order().ToArray();
            Assert.All(actual, note=>Assert.Contains(note,expected));
            // The standard open C7 omits the fifth; root, third and seventh remain required.
            Assert.All(ChordTheory.Formulas[d.Type].Where(n=>d.Type!="7"||n!=7), interval=>Assert.Contains((root+interval)%12,actual));
            Assert.Equal(6, d.Fingers!.Length);
            for (int s=0;s<6;s++)
            {
                Assert.InRange(d.Fingers[s], d.Frets[s]>0?1:0, d.Frets[s]>0?4:0);
                if(d.Frets[s]>0) Assert.InRange(d.Frets[s],d.BaseFret,d.BaseFret+4);
            }
            foreach(var barre in d.Barres)
            {
                Assert.InRange(barre.EndString,1,barre.FromString);
                for(int s=barre.EndString;s<=barre.FromString;s++) Assert.True(d.Frets[6-s]>=barre.Fret);
            }
            Assert.Contains(MobileToolkit.PlayCommonChord(d.Root,d.Type),sample=>Math.Abs(sample)>.01);
        }
    }

    [Fact]
    public void CommonChordsAreIndependentAndReferenceAudioUsesCalibration()
    {
        var b7 = CommonChordCatalog.Find("B","7");
        Assert.Equal(new[]{-1,2,1,2,0,2},b7.Frets);
        b7.Frets[1]=99;
        Assert.Equal(2,CommonChordCatalog.Find("B","7").Frets[1]);
        Assert.Equal("Bb",CommonChordCatalog.Get("F").Chords[3].Diagram.DisplayName);
        Assert.Equal(NoteSynth.GenerateNote(108,44100,1.2f,.3f),MobileToolkit.PlayReference("A2",432));
        Assert.Throws<ArgumentException>(()=>CommonChordCatalog.Get("Z"));
    }

    [Fact]
    public void CatalogIncludesAllTheoryAndCorrectEnharmonicCircleKeys()
    {
        using var catalog = JsonDocument.Parse(JsonSerializer.Serialize(MobileToolkit.Catalog(), new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase }));
        var root = catalog.RootElement;
        Assert.Equal(13, root.GetProperty("scales").GetArrayLength());
        Assert.Equal(8, root.GetProperty("tunings").GetArrayLength());
        Assert.Equal(12, root.GetProperty("circle").GetArrayLength());
        Assert.Equal("C#", root.GetProperty("circle")[7].GetProperty("chords")[0].GetProperty("root").GetString());
        Assert.DoesNotContain("Стандарт", root.GetRawText());
    }

    [Fact]
    public void AudioRendersRealTimingAndWaveHasValidLength()
    {
        var audio = MobileToolkit.RenderNotes([new(60, 0, 1), new(64, 1, 1)], 120);
        Assert.InRange(audio.Length, 48499, 48511);
        Assert.Contains(audio, n => Math.Abs(n) > .05);
        Assert.All(audio, n => Assert.True(float.IsFinite(n)));
        byte[] wave = MobileToolkit.Wave(audio);
        Assert.Equal("RIFF", Encoding.ASCII.GetString(wave, 0, 4));
        Assert.Equal("WAVE", Encoding.ASCII.GetString(wave, 8, 4));
        Assert.Equal(audio.Length * 2 + 44, wave.Length);
        Assert.Equal(audio.Length * 2, BitConverter.ToInt32(wave, 40));
    }

    [Fact]
    public void FingerstyleTiedMelodyIsRenderedAsOneSustainedNote()
    {
        var source = JianpuParser.Parse("tempo=120\n1/1 |");
        var beats = Enumerable.Range(0, 8).Select(i => new TabBeat(i * 240, 240,
            new[] { new TabNote(60, 2, 1, true, i > 0, i < 7) })).ToArray();
        var score = new FingerstyleScore(source, new(), new[] { new TabMeasure("C", beats) }, []);
        var actual = MobileToolkit.RenderArrangement(score);
        var expected = NoteSynth.GenerateNote(440f * MathF.Pow(2, (60 - 69) / 12f), 44100, 2f, .26f);
        Assert.Equal(expected, actual.Take(expected.Length));
    }

    [Fact]
    public void InvalidAndUnboundedAudioRequestsAreRejected()
    {
        Assert.Throws<InvalidOperationException>(() => MobileToolkit.RenderNotes([]));
        Assert.Throws<InvalidOperationException>(() => MobileToolkit.RenderNotes([new(60, -1, 1)]));
        Assert.Throws<InvalidOperationException>(() => MobileToolkit.RenderNotes([new(160, 0, 1)]));
        Assert.Throws<InvalidOperationException>(() => MobileToolkit.RenderNotes([new(60, 200, 1)], 30));
    }

    [Fact]
    public void IntervalTrainerScoresEachQuestionExactlyOnce()
    {
        using var toolkit = new MobileToolkit("no-models");
        Assert.Throws<InvalidOperationException>(() => toolkit.RepeatInterval());
        Assert.NotEmpty(toolkit.NewInterval(1, false));
        string result = JsonSerializer.Serialize(toolkit.AnswerInterval(1));
        Assert.Contains("\"correct\":true", result);
        Assert.Throws<InvalidOperationException>(() => toolkit.AnswerInterval(1));
    }

    [Fact]
    public void BundledModelsRunForProgressionsAndMelody()
    {
        using var toolkit = new MobileToolkit(Path.Combine(AppContext.BaseDirectory, "models"));
        var progression = toolkit.GenerateProgression(new GenerationRequest { Bars = 4, RootNote = "E", Seed = 17 });
        Assert.True(progression.UsedPrimaryModel, progression.ModelStatus);
        Assert.Equal(4, progression.Chords.Count);
        var melody = toolkit.GenerateMelody(new MelodyGenerationRequest { Bars = 1, RootNote = "C", Seed = 17 });
        Assert.True(melody.UsedPrimaryModel, melody.ModelStatus);
        Assert.NotEmpty(melody.Events);
    }

    [Fact]
    public void MissingModelsUseAnExplicitFallbackStatus()
    {
        using var toolkit = new MobileToolkit("no-models");
        var result = toolkit.GenerateProgression(new GenerationRequest { Bars = 4, Seed = 17 });
        Assert.False(result.UsedPrimaryModel);
        Assert.Contains("未找到", result.ModelStatus);
    }
}
