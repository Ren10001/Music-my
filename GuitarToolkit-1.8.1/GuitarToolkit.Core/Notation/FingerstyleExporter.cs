using System.Globalization;
using System.Text;
using System.Xml.Linq;

namespace GuitarToolkit.Core.Notation;

public static class FingerstyleExporter
{
    private static readonly string[] Steps = ["C", "C", "D", "D", "E", "F", "F", "G", "G", "A", "A", "B"];
    private static readonly int[] Alters = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];

    public static string MusicXml(FingerstyleScore score)
    {
        var part = new XElement("part", new XAttribute("id", "P1"));
        var root = new XElement("score-partwise", new XAttribute("version", "4.0"),
            new XElement("work", new XElement("work-title", score.Source.Title)),
            new XElement("identification", new XElement("creator", new XAttribute("type", "arranger"), "GuitarToolkit · 指弹初稿")),
            new XElement("part-list", new XElement("score-part", new XAttribute("id", "P1"),
                new XElement("part-name", "指弹吉他"),
                new XElement("score-instrument", new XAttribute("id", "I1"), new XElement("instrument-name", "Acoustic Guitar")),
                new XElement("midi-instrument", new XAttribute("id", "I1"), new XElement("midi-channel", 1), new XElement("midi-program", 25)))), part);
        for (int bar = 0; bar < score.Measures.Count; bar++)
        {
            var measure = new XElement("measure", new XAttribute("number", bar + 1));
            if (bar == 0)
            {
                var details = new XElement("staff-details", new XElement("staff-lines", 6));
                for (int line = 1; line <= 6; line++)
                {
                    // Effective tuning includes capo, so frets stay capo-relative in importers
                    // that ignore MusicXML's capo element. Actual playback pitches remain exact.
                    int midi = FingerstyleScore.StandardTuning[6 - line] + score.Options.Capo;
                    var pitch = Pitch(midi);
                    details.Add(new XElement("staff-tuning", new XAttribute("line", line),
                        new XElement("tuning-step", pitch.Step), new XElement("tuning-alter", pitch.Alter), new XElement("tuning-octave", pitch.Octave)));
                }
                measure.Add(new XElement("attributes", new XElement("divisions", 480),
                    new XElement("key", new XElement("fifths", 0)),
                    new XElement("time", new XElement("beats", score.Source.Beats), new XElement("beat-type", score.Source.BeatType)),
                    new XElement("clef", new XElement("sign", "TAB"), new XElement("line", 5)), details));
                measure.Add(new XElement("direction", new XElement("direction-type", new XElement("words",
                    $"标准定弦 E A D G B E · 变调夹 {score.Options.Capo} 品 · 品位从变调夹起算 · 自动编配初稿"))));
                measure.Add(new XElement("direction", new XElement("direction-type", new XElement("metronome",
                    new XElement("beat-unit", "quarter"), new XElement("per-minute", score.Source.Tempo))),
                    new XElement("sound", new XAttribute("tempo", score.Source.Tempo))));
            }
            var chord = score.Measures[bar].Chord;
            var rootName = chord.TrimEnd('m', 'd', 'i');
            int alter = rootName.Contains('#') ? 1 : rootName.Contains('b') ? -1 : 0;
            measure.Add(new XElement("harmony", new XElement("root", new XElement("root-step", chord[0]), new XElement("root-alter", alter)),
                new XElement("kind", new XAttribute("text", chord.EndsWith("dim") ? "dim" : chord.EndsWith('m') ? "m" : ""),
                    chord.EndsWith("dim") ? "diminished" : chord.EndsWith('m') ? "minor" : "major")));
            foreach (var beat in score.Measures[bar].Beats)
            {
                var rhythm = NotationRhythm.Values.First(v => v.Ticks == beat.Duration);
                if (beat.Notes.Count == 0)
                {
                    measure.Add(new XElement("note", new XElement("rest"), new XElement("duration", beat.Duration),
                        new XElement("type", rhythm.Type), Enumerable.Range(0, rhythm.Dots).Select(_ => new XElement("dot"))));
                    continue;
                }
                int index = 0;
                foreach (var n in beat.Notes.OrderBy(n => n.Midi))
                {
                    var pitch = Pitch(n.Midi);
                    var note = new XElement("note");
                    if (index++ > 0) note.Add(new XElement("chord"));
                    note.Add(new XElement("pitch", new XElement("step", pitch.Step), new XElement("alter", pitch.Alter), new XElement("octave", pitch.Octave)),
                        new XElement("duration", beat.Duration));
                    if (n.TieFromPrevious) note.Add(new XElement("tie", new XAttribute("type", "stop")));
                    if (n.TieToNext) note.Add(new XElement("tie", new XAttribute("type", "start")));
                    note.Add(new XElement("voice", 1), new XElement("type", rhythm.Type),
                        Enumerable.Range(0, rhythm.Dots).Select(_ => new XElement("dot")));
                    var notations = new XElement("notations", new XElement("technical", new XElement("string", n.String), new XElement("fret", n.Fret)));
                    if (n.TieFromPrevious) notations.Add(new XElement("tied", new XAttribute("type", "stop")));
                    if (n.TieToNext) notations.Add(new XElement("tied", new XAttribute("type", "start")));
                    note.Add(notations);
                    measure.Add(note);
                }
            }
            if (bar == score.Measures.Count - 1) measure.Add(new XElement("barline", new XAttribute("location", "right"), new XElement("bar-style", "light-heavy")));
            part.Add(measure);
        }
        return new XDocument(new XDeclaration("1.0", "utf-8", null), root).ToString();
    }

    public static string Svg(FingerstyleScore score)
    {
        const int rowHeight = 210, top = 108;
        int width = Math.Max(1100, score.Measures.Max(m => m.Beats.Count) * 28 + 100);
        int barWidth = width - 90, height = top + score.Measures.Count * rowHeight + 30;
        XNamespace ns = "http://www.w3.org/2000/svg";
        var svg = new XElement(ns + "svg", new XAttribute("viewBox", $"0 0 {width} {height}"),
            new XAttribute("width", width), new XAttribute("height", height),
            new XElement(ns + "rect", new XAttribute("width", "100%"), new XAttribute("height", "100%"), new XAttribute("fill", "white")));
        Text(35, 34, score.Source.Title, 23);
        Text(35, 61, $"{score.Source.Beats}/{score.Source.BeatType} · ♩={score.Source.Tempo} · E A D G B E · Capo {score.Options.Capo} · 品位相对变调夹 · 蓝色=旋律", 14);
        Text(35, 84, "自动指弹初稿 · 弧线连接的蓝色音符只拨第一次；下方标注四分音符拍数", 13);
        for (int bar = 0; bar < score.Measures.Count; bar++)
        {
            double x = 48, y = top + bar * rowHeight;
            Text(x, y + 2, $"{bar + 1}.  {score.Measures[bar].Chord}", 16);
            for (int s = 0; s < 6; s++) Line(x, y + 26 + s * 21, x + barWidth - 8, y + 26 + s * 21);
            Line(x, y + 26, x, y + 131); Line(x + barWidth - 8, y + 26, x + barWidth - 8, y + 131);
            foreach (var beat in score.Measures[bar].Beats)
            {
                double bx = x + 22 + beat.Start / (double)score.Source.MeasureTicks * (barWidth - 45);
                Text(bx - 4, y + 165, (beat.Duration / 480d).ToString("0.###", CultureInfo.InvariantCulture), 10);
                if (beat.Notes.Count == 0) Text(bx - 4, y + 77, "r", 14);
                foreach (var note in beat.Notes)
                {
                    double ny = y + 26 + (note.String - 1) * 21;
                    svg.Add(new XElement(ns + "rect", new XAttribute("x", F(bx - 8)), new XAttribute("y", F(ny - 11)),
                        new XAttribute("width", note.Fret >= 10 ? 25 : 18), new XAttribute("height", 21), new XAttribute("fill", "white")));
                    Text(bx - 5, ny + 5, note.Fret.ToString(), 15, note.IsMelody ? "#1264a3" : "#222222");
                    if (note.TieToNext)
                    {
                        double end = bx + beat.Duration / (double)score.Source.MeasureTicks * (barWidth - 45);
                        svg.Add(new XElement(ns + "path", new XAttribute("d", $"M {F(bx + 8)} {F(ny + 7)} Q {F((bx + end) / 2)} {F(ny + 20)} {F(end - 6)} {F(ny + 7)}"),
                            new XAttribute("stroke", "#1264a3"), new XAttribute("fill", "none")));
                    }
                }
            }
        }
        return new XDocument(svg).ToString();
        void Text(double x, double y, string text, int size, string color = "#222222") => svg.Add(new XElement(ns + "text",
            new XAttribute("x", F(x)), new XAttribute("y", F(y)), new XAttribute("font-family", "Microsoft YaHei, sans-serif"),
            new XAttribute("font-size", size), new XAttribute("fill", color), text));
        void Line(double x, double y, double x2, double y2) => svg.Add(new XElement(ns + "line", new XAttribute("x1", F(x)), new XAttribute("y1", F(y)),
            new XAttribute("x2", F(x2)), new XAttribute("y2", F(y2)), new XAttribute("stroke", "#777777")));
        static string F(double n) => n.ToString("0.##", CultureInfo.InvariantCulture);
    }

    public static string TextTab(FingerstyleScore score)
    {
        var text = new StringBuilder($"{score.Source.Title}\n{score.Source.Beats}/{score.Source.BeatType}  BPM={score.Source.Tempo}  Capo={score.Options.Capo}\n品位相对变调夹；~ 表示旋律延音，勿重新拨弦。每列时值见 dur（四分音符拍数）。\n\n");
        string[] names = ["e", "B", "G", "D", "A", "E"];
        for (int i = 0; i < score.Measures.Count; i++)
        {
            text.AppendLine($"小节 {i + 1}  和弦 {score.Measures[i].Chord}");
            for (int s = 1; s <= 6; s++)
            {
                text.Append(names[s - 1] + "|");
                foreach (var b in score.Measures[i].Beats)
                {
                    var n = b.Notes.FirstOrDefault(n => n.String == s);
                    string value = n == null ? "-" : (n.TieFromPrevious ? "~" : "") + n.Fret;
                    text.Append(value.PadRight(7, '-'));
                }
                text.AppendLine("|");
            }
            text.Append("dur ");
            foreach (var b in score.Measures[i].Beats) text.Append((b.Duration / 480d).ToString("0.###", CultureInfo.InvariantCulture).PadRight(7));
            text.AppendLine("\n");
        }
        return text.ToString();
    }

    private static (string Step, int Alter, int Octave) Pitch(int midi) => (Steps[midi % 12], Alters[midi % 12], midi / 12 - 1);
}
