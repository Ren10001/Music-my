using GuitarToolkit.Core.Models;

namespace GuitarToolkit.Mobile;

public sealed record ChordBarre(int Fret, int FromString, int EndString, int Finger);
public sealed record MobileChordDiagram(string Root, string Type, int[] Frets, int BaseFret,
    string DisplayName, string PositionLabel, ChordDifficulty Difficulty, int[]? Fingers,
    IReadOnlyList<ChordBarre> Barres, string Tip);
public sealed record CommonChord(string Degree, string Function, MobileChordDiagram Diagram);
public sealed record CommonChordKey(string Key, string RelativeMinor, IReadOnlyList<CommonChord> Chords);

/// <summary>Explicit beginner-friendly shapes and suggested fingering, strings ordered 6 → 1.
/// Finger 0 means open/muted, 1..4 means index through little finger; numbers are not frets.</summary>
public static class CommonChordCatalog
{
    private sealed record Shape(ChordDefinition Chord, int[] Fingers, ChordBarre[] Barres, string Tip, string? Name = null);
    public static IReadOnlyList<string> Keys { get; } = Array.AsReadOnly(new[] { "C", "D", "E", "F", "G", "A", "B" });
    private static readonly Dictionary<string, Shape> Shapes = BuildShapes();
    private static readonly Dictionary<string, (string Relative, string[] Chords)> KeyChords = new()
    {
        ["C"] = ("Am", ["C|Major", "D|m", "E|m", "F|Major", "G|Major", "A|m", "G|7"]),
        ["D"] = ("Bm", ["D|Major", "E|m", "F#|m", "G|Major", "A|Major", "B|m", "A|7"]),
        ["E"] = ("C#m", ["E|Major", "F#|m", "G#|m", "A|Major", "B|Major", "C#|m", "B|7"]),
        ["F"] = ("Dm", ["F|Major", "G|m", "A|m", "A#|Major", "C|Major", "D|m", "C|7"]),
        ["G"] = ("Em", ["G|Major", "A|m", "B|m", "C|Major", "D|Major", "E|m", "D|7"]),
        ["A"] = ("F#m", ["A|Major", "B|m", "C#|m", "D|Major", "E|Major", "F#|m", "E|7"]),
        ["B"] = ("G#m", ["B|Major", "C#|m", "D#|m", "E|Major", "F#|Major", "G#|m", "F#|7"])
    };

    public static CommonChordKey Get(string key)
    {
        if (!KeyChords.TryGetValue(key, out var item)) throw new ArgumentException("请选择 C、D、E、F、G、A 或 B 调。");
        string[] degrees = ["I", "ii", "iii", "IV", "V", "vi", "V7"];
        string[] functions = ["主和弦", "二级和弦", "三级和弦", "下属和弦", "属和弦", "关系小调", "属七和弦"];
        return new CommonChordKey(key, item.Relative, item.Chords.Select((id, i) => new CommonChord(degrees[i], functions[i], ToDiagram(Shapes[id]))).ToArray());
    }

    public static MobileChordDiagram Find(string root, string type)
        => Shapes.TryGetValue(root + "|" + type, out var shape) ? ToDiagram(shape) : throw new ArgumentException("未收录该常用和弦。");

    public static MobileChordDiagram Decorate(ChordDefinition chord)
    {
        if (Shapes.TryGetValue(chord.Root + "|" + chord.Type, out var shape) && shape.Chord.Frets.SequenceEqual(chord.Frets)) return ToDiagram(shape);
        return new(chord.Root, chord.Type, chord.Frets, chord.BaseFret, chord.DisplayName, chord.PositionLabel,
            chord.Difficulty, null, [], "圆点表示按弦位置，此替代把位未指定左手指号。");
    }

    private static MobileChordDiagram ToDiagram(Shape s) => new(s.Chord.Root, s.Chord.Type, s.Chord.Frets.ToArray(),
        s.Chord.BaseFret, s.Name ?? s.Chord.DisplayName, s.Barres.Length > 0 ? $"第 {s.Chord.BaseFret} 品 · 横按" : s.Chord.PositionLabel, s.Chord.Difficulty,
        s.Fingers.ToArray(), s.Barres.ToArray(), s.Tip);

    private static Dictionary<string, Shape> BuildShapes()
    {
        var result = new Dictionary<string, Shape>();
        void Add(string root, string type, int[] frets, int[] fingers, string tip, int first = 1, ChordBarre[]? barres = null, string? name = null)
            => result.Add(root + "|" + type, new(new(root, type, frets, first), fingers, barres ?? [], tip, name));
        Add("C", "Major", [-1,3,2,0,1,0], [0,3,2,0,1,0], "从第 5 弦开始拨奏，保留第 3、1 弦空弦。");
        Add("D", "Major", [-1,-1,0,2,3,2], [0,0,0,1,3,2], "从第 4 弦开始；手指立起，保留第 4 弦空弦。");
        Add("E", "Major", [0,2,2,1,0,0], [0,2,3,1,0,0], "六根弦都可弹；食指靠近第 1 品品丝。");
        Add("G", "Major", [3,2,0,0,0,3], [2,1,0,0,0,3], "这是常见的三指 G，注意中间三根空弦清晰。");
        Add("A", "Major", [-1,0,2,2,2,0], [0,0,1,2,3,0], "从第 5 弦开始；三指错开放置，留出第 1 弦。");
        Add("D", "m", [-1,-1,0,2,3,1], [0,0,0,2,3,1], "食指按第 1 弦第 1 品，拇指不要压向琴颈。");
        Add("E", "m", [0,2,2,0,0,0], [0,2,3,0,0,0], "只用中指和无名指，其余弦保持空弦。");
        Add("A", "m", [-1,0,2,2,1,0], [0,0,2,3,1,0], "从第 5 弦开始；食指立起，避免挡住高音空弦。");
        foreach (var (root, fret) in new[] { ("F",1), ("F#",2) })
            Add(root,"Major",[fret,fret+2,fret+2,fret+1,fret,fret],[1,3,4,2,1,1],"食指横按六弦，先检查高低两端，再逐弦检查。",fret,[new(fret,6,1,1)]);
        foreach (var (root, fret) in new[] { ("F#",2), ("G",3), ("G#",4) })
            Add(root,"m",[fret,fret+2,fret+2,fret,fret,fret],[1,3,4,1,1,1],"食指横按，第三弦与高音弦需保持清楚。",fret,[new(fret,6,1,1)]);
        foreach (var (root, fret) in new[] { ("B",2), ("C#",4), ("D#",6) })
            Add(root,"m",[-1,fret,fret+2,fret+2,fret+1,fret],[0,1,3,4,2,1],"食指从第 5 弦横按至第 1 弦，第 6 弦不弹。",fret,[new(fret,5,1,1)]);
        foreach (var (root, fret) in new[] { ("B",2), ("A#",1) })
            Add(root,"Major",[-1,fret,fret+2,fret+2,fret+2,fret],[0,1,3,3,3,1],"食指横按五弦，无名指小横按中间三弦；第 6 弦不弹。",fret,[new(fret,5,1,1),new(fret+2,4,2,3)],root=="A#"?"Bb":null);
        Add("G","7",[3,2,0,0,0,1],[3,2,0,0,0,1],"食指在第 1 弦第 1 品，听高音弦与 G 大三和弦的区别。");
        Add("A","7",[-1,0,2,0,2,0],[0,0,1,0,2,0],"从第 5 弦开始；第 3 弦空弦是关键音。");
        Add("B","7",[-1,2,1,2,0,2],[0,2,1,3,0,4],"开放 B7：第 2 弦空弦，小指按第 1 弦第 2 品。");
        Add("C","7",[-1,3,2,3,1,0],[0,3,2,4,1,0],"在开放 C 指法上，小指加入第 3 弦第 3 品。");
        Add("D","7",[-1,-1,0,2,1,2],[0,0,0,2,1,3],"从第 4 弦开始，三指在高音弦形成小三角。");
        Add("E","7",[0,2,0,1,0,0],[0,2,0,1,0,0],"六弦都可弹，保留第 4 弦空弦。");
        Add("F#","7",[2,4,2,3,2,2],[1,3,1,2,1,1],"食指第 2 品横按，中指与无名指分别补上和弦音。",2,[new(2,6,1,1)]);
        return result;
    }
}
