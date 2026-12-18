using System.Xml.Linq;

namespace GuitarToolkit.Core.Notation;

public sealed class OfflineScoreOptions
{
    public string Title { get; set; } = "图片吉他谱";
    public int Tempo { get; set; } = 90;
    public int Beats { get; set; } = 4;
    public int BeatType { get; set; } = 4;
    public int Capo { get; set; }
    public int[] Tuning { get; set; } = [64,59,55,50,45,40];
}
public sealed class OfflineScoreNote
{
    public int String { get; set; }
    public int? Fret { get; set; }
    public double Confidence { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
}
public sealed class OfflineScoreEvent
{
    public int X { get; set; }
    public int Duration { get; set; }
    public List<OfflineScoreNote> Notes { get; set; } = [];
}
public sealed class OfflineScoreMeasure
{
    public int Number { get; set; }
    public int System { get; set; }
    public int Left { get; set; }
    public int Right { get; set; }
    public int Top { get; set; }
    public int Bottom { get; set; }
    public List<OfflineScoreEvent> Events { get; set; } = [];
}
public sealed class OfflineScoreDraft
{
    public OfflineScoreOptions Options { get; set; } = new();
    public int Width { get; set; }
    public int Height { get; set; }
    public List<OfflineScoreMeasure> Measures { get; set; } = [];
    public List<string> Warnings { get; set; } = [];
}

/// <summary>Draft export never fills missing notes or silently fixes a bar's rhythm.</summary>
public static class OfflineScoreMusicXml
{
    public static readonly IReadOnlyDictionary<int,(string Type,int Dots)> Rhythms = new Dictionary<int,(string,int)>
    {
        [60]=("32nd",0),[90]=("32nd",1),[120]=("16th",0),[180]=("16th",1),
        [240]=("eighth",0),[360]=("eighth",1),[480]=("quarter",0),[720]=("quarter",1),
        [960]=("half",0),[1440]=("half",1),[1920]=("whole",0)
    };
    public static void Validate(OfflineScoreDraft draft)
    {
        var o=draft.Options??throw new JianpuException("缺少乐谱设置。");
        if(o.Beats<1||o.Beats>12||!new[]{2,4,8,16}.Contains(o.BeatType)||o.Tempo<20||o.Tempo>300||o.Capo<0||o.Capo>12||o.Tuning is not {Length:6}||o.Tuning.Any(n=>n<24||n>88))
            throw new JianpuException("请检查拍号、速度、变调夹与六弦定弦。");
        if(draft.Measures is not {Count:>0 and <=500})throw new JianpuException("没有可导出的小节，或页数过长。");
        int ticks=o.Beats*1920/o.BeatType;
        foreach(var m in draft.Measures)
        {
            if(m.Events is not {Count:>0 and <=128}||m.Events.Any(e=>!Rhythms.ContainsKey(e.Duration))||m.Events.Sum(e=>e.Duration)!=ticks)
                throw new JianpuException($"第 {m.Number} 小节时值不等于 {o.Beats}/{o.BeatType}，请先校对节奏。");
            foreach(var e in m.Events)
            {
                if(e.Notes.Count>6||e.Notes.Select(n=>n.String).Distinct().Count()!=e.Notes.Count)throw new JianpuException($"第 {m.Number} 小节存在重复弦位。");
                if(e.Notes.Any(n=>n.String<1||n.String>6||n.Fret is null or <0 or >24))throw new JianpuException($"第 {m.Number} 小节仍有未确认的品位（0–24）。");
            }
        }
    }
    public static string Export(OfflineScoreDraft draft,bool confirmed)
    {
        if(!confirmed)throw new JianpuException("请先对照原图确认音符、节奏与定弦，再导出 MusicXML。");
        Validate(draft);var o=draft.Options;
        var part=new XElement("part",new XAttribute("id","P1"));
        var root=new XElement("score-partwise",new XAttribute("version","4.0"),new XElement("work",new XElement("work-title",o.Title)),
            new XElement("identification",new XElement("creator",new XAttribute("type","transcriber"),"GuitarToolkit · 离线识谱校对稿")),
            new XElement("part-list",new XElement("score-part",new XAttribute("id","P1"),new XElement("part-name","Guitar"),
                new XElement("score-instrument",new XAttribute("id","I1"),new XElement("instrument-name","Acoustic Guitar")),
                new XElement("midi-instrument",new XAttribute("id","I1"),new XElement("midi-channel",1),new XElement("midi-program",25)))),part);
        foreach(var m in draft.Measures)
        {
            var measure=new XElement("measure",new XAttribute("number",m.Number));
            if(part.Elements().Any()==false)
            {
                var details=new XElement("staff-details",new XElement("staff-lines",6));
                for(int line=1;line<=6;line++)
                {var p=Pitch(o.Tuning[6-line]+o.Capo);details.Add(new XElement("staff-tuning",new XAttribute("line",line),new XElement("tuning-step",p.Step),new XElement("tuning-alter",p.Alter),new XElement("tuning-octave",p.Octave)));}
                measure.Add(new XElement("attributes",new XElement("divisions",480),new XElement("time",new XElement("beats",o.Beats),new XElement("beat-type",o.BeatType)),new XElement("clef",new XElement("sign","TAB"),new XElement("line",5)),details));
                measure.Add(new XElement("direction",new XElement("direction-type",new XElement("words","离线识谱校对稿；低音延音、连音及扫弦方向需对照原图复核")),new XElement("sound",new XAttribute("tempo",o.Tempo))));
            }
            foreach(var e in m.Events)
            {
                var rhythm=Rhythms[e.Duration];int noteIndex=0;
                foreach(var n in e.Notes.OrderByDescending(n=>n.String))
                {
                    var p=Pitch(o.Tuning[n.String-1]+n.Fret!.Value+o.Capo);var note=new XElement("note");
                    if(noteIndex++>0)note.Add(new XElement("chord"));
                    note.Add(new XElement("pitch",new XElement("step",p.Step),new XElement("alter",p.Alter),new XElement("octave",p.Octave)),new XElement("duration",e.Duration),new XElement("voice",1),new XElement("type",rhythm.Type));
                    for(int d=0;d<rhythm.Dots;d++)note.Add(new XElement("dot"));
                    note.Add(new XElement("notations",new XElement("technical",new XElement("string",n.String),new XElement("fret",n.Fret.Value))));measure.Add(note);
                }
                if(e.Notes.Count==0){var rest=new XElement("note",new XElement("rest"),new XElement("duration",e.Duration),new XElement("voice",1),new XElement("type",rhythm.Type));for(int d=0;d<rhythm.Dots;d++)rest.Add(new XElement("dot"));measure.Add(rest);}
            }
            part.Add(measure);
        }
        return new XDocument(new XDeclaration("1.0","utf-8",null),root).ToString();
    }
    private static (string Step,int Alter,int Octave) Pitch(int midi)
    {string[] steps=["C","C","D","D","E","F","F","G","G","A","A","B"];int[] alters=[0,1,0,1,0,0,1,0,1,0,1,0];return(steps[midi%12],alters[midi%12],midi/12-1);}
}
