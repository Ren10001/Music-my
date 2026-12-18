using System.Xml.Linq;
using AlphaTab.Importer;
using GuitarToolkit.Core.Notation;
using Xunit;

namespace GuitarToolkit.Tests;

[Collection("AlphaTabMusicXml")]
public class OfflineScoreTests
{
    private static OfflineScoreDraft Draft()=>new(){Options=new(){Title="测试 & <谱>",Tempo=90},Measures=[new(){Number=1,Events=[new(){Duration=960,Notes=[new(){String=5,Fret=0,Confidence=1},new(){String=4,Fret=2,Confidence=1}]},new(){Duration=960,Notes=[new(){String=1,Fret=12,Confidence=1}]}]}]};
    [Fact]
    public void MusicXmlPreservesSoundingPitchesChordsFingeringAndMeasureLength()
    {
        string xml=OfflineScoreMusicXml.Export(Draft(),true);var doc=XDocument.Parse(xml);var notes=doc.Descendants("note").ToArray();
        Assert.Equal(3,notes.Length);Assert.NotNull(notes[1].Element("chord"));Assert.Equal(new[]{"5","4","1"},notes.Select(n=>n.Descendants("string").Single().Value));
        Assert.Equal(new[]{"0","2","12"},notes.Select(n=>n.Descendants("fret").Single().Value));
        Assert.Equal(new[]{"A","E","E"},notes.Select(n=>n.Element("pitch")!.Element("step")!.Value));Assert.Equal(new[]{"2","3","5"},notes.Select(n=>n.Element("pitch")!.Element("octave")!.Value));
        Assert.Contains("&amp;",xml);Assert.Contains("&lt;谱&gt;",xml);
        var score=ScoreLoader.LoadScoreFromBytes(System.Text.Encoding.UTF8.GetBytes(xml));Assert.Single(score.MasterBars);Assert.Single(score.Tracks);
    }
    [Fact]
    public void ReviewIsRequiredAndUnknownFretsAreNotGuessed()
    {
        Assert.Throws<JianpuException>(()=>OfflineScoreMusicXml.Export(Draft(),false));var d=Draft();d.Measures[0].Events[0].Notes[0].Fret=null;
        Assert.Throws<JianpuException>(()=>OfflineScoreMusicXml.Export(d,true));Assert.Null(d.Measures[0].Events[0].Notes[0].Fret);
    }
    [Theory]
    [InlineData(-1)][InlineData(25)]
    public void InvalidFretsAreRejected(int fret){var d=Draft();d.Measures[0].Events[0].Notes[0].Fret=fret;Assert.Throws<JianpuException>(()=>OfflineScoreMusicXml.Export(d,true));}
    [Fact]
    public void WrongRhythmIsRejectedWithoutPaddingOrDeletingNotes(){var d=Draft();d.Measures[0].Events[0].Duration=240;Assert.Throws<JianpuException>(()=>OfflineScoreMusicXml.Export(d,true));Assert.Equal(240,d.Measures[0].Events[0].Duration);Assert.Equal(2,d.Measures[0].Events.Count);}
    [Fact]
    public void DuplicateStringsCannotBeExported(){var d=Draft();d.Measures[0].Events[0].Notes.Add(new(){String=5,Fret=3});Assert.Throws<JianpuException>(()=>OfflineScoreMusicXml.Export(d,true));}
    [Fact]
    public void ExplicitRestAndDottedRhythmRemainExact(){var d=Draft();d.Measures[0].Events=[new(){Duration=720,Notes=[]},new(){Duration=240,Notes=[new(){String=2,Fret=1}]},new(){Duration=960,Notes=[new(){String=3,Fret=0}]}];var doc=XDocument.Parse(OfflineScoreMusicXml.Export(d,true));Assert.Single(doc.Descendants("rest"));Assert.Single(doc.Descendants("dot"));}
    [Fact]
    public void CapoAndAlternateTuningChangeSoundWithoutChangingFrets(){var d=Draft();d.Options.Capo=2;d.Options.Tuning[4]=43;var doc=XDocument.Parse(OfflineScoreMusicXml.Export(d,true));var first=doc.Descendants("note").First();Assert.Equal("A",first.Element("pitch")!.Element("step")!.Value);Assert.Equal("0",first.Descendants("fret").Single().Value);}
    [Fact]
    public void BlankAndInvalidSizedImagesFailInsteadOfInventingAScore(){Assert.Throws<JianpuException>(()=>OfflineTabRecognizer.Recognize(new byte[1],1,1,new()));Assert.Throws<JianpuException>(()=>OfflineTabRecognizer.Recognize(Enumerable.Repeat((byte)255,600*250).ToArray(),600,250,new()));}
    [Fact]
    public void CancelledRecognitionStopsBeforeReturningADraft(){using var c=new CancellationTokenSource();c.Cancel();Assert.Throws<OperationCanceledException>(()=>OfflineTabRecognizer.Recognize(new byte[600*250],600,250,new(),c.Token));}
    [Theory]
    [InlineData(0,4,90)][InlineData(4,3,90)][InlineData(4,4,0)]
    public void InvalidMetadataIsRejectedBeforeRecognition(int beats,int beatType,int tempo){Assert.Throws<JianpuException>(()=>OfflineTabRecognizer.Recognize(new byte[600*250],600,250,new(){Beats=beats,BeatType=beatType,Tempo=tempo}));}
    [Fact]
    public void SixLineGeometryAndBundledDigitModelWorkWithoutNetworkOrFonts()
    {
        const int width=600,height=240;var gray=Enumerable.Repeat((byte)255,width*height).ToArray();
        for(int y=30;y<=66;y+=9)for(int x=40;x<=560;x++)gray[y*width+x]=0;
        for(int y=120;y<=190;y+=14)for(int x=40;x<=560;x++)gray[y*width+x]=0;
        foreach(int x in new[]{40,560}){for(int y=30;y<=66;y++)gray[y*width+x]=0;for(int y=120;y<=190;y++)gray[y*width+x]=0;}
        string[] zero=["01110","10001","10001","10001","10001","10001","01110"];
        foreach(int start in new[]{120,230,340,450})for(int y=0;y<7;y++)for(int x=0;x<5;x++)if(zero[y][x]=='1')for(int dy=0;dy<2;dy++)for(int dx=0;dx<2;dx++)gray[(114+y*2+dy)*width+start+x*2+dx]=0;
        var result=OfflineTabRecognizer.Recognize(gray,width,height,new());Assert.Single(result.Measures);Assert.True(result.Measures[0].Events.Count>=3);Assert.All(result.Measures[0].Events.SelectMany(e=>e.Notes),n=>Assert.InRange(n.Fret!.Value,0,9));Assert.Contains(result.Warnings,w=>w.Contains("校对"));
    }
}
