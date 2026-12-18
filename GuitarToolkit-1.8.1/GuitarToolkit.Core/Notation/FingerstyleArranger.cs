using System.Text.RegularExpressions;

namespace GuitarToolkit.Core.Notation;

/// <summary>A deterministic starter arrangement: diatonic harmony, thumb bass and inner arpeggios.
/// Melody is never dropped or transposed implicitly; impossible melodies fail with a location.</summary>
public static class FingerstyleArranger
{
    private sealed record Chord(string Name, int Root, int Third, int Fifth)
    {
        public bool Contains(int midi) => new[] { Root, Third, Fifth }.Contains(Pc(midi));
    }
    private sealed record Position(int String, int Fret, int Midi);
    private sealed record LocatedNote(int Bar, int Start, JianpuNote Note);
    private static readonly string[] Names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

    public static FingerstyleScore Arrange(JianpuScore source, FingerstyleOptions options)
    {
        if (options.Capo is < 0 or > 7 || options.MaxFret is < 5 or > 20 || options.MaxSpan is < 2 or > 5 || options.OctaveShift is < -1 or > 1)
            throw new JianpuException("编配参数范围：变调夹 0–7 品，最高相对品位 5–20，手指跨度 2–5 品，八度调整 -1/0/+1。");
        if (source.Measures.Count == 0) throw new JianpuException("旋律不能为空。");
        var chords = ResolveChords(source, options.Chords);
        var located = new List<LocatedNote>();
        for (int bar = 0; bar < source.Measures.Count; bar++)
        {
            int tick = 0;
            foreach (var note in source.Measures[bar].Notes)
            {
                located.Add(new LocatedNote(bar, tick, note));
                tick += note.Duration;
            }
        }
        var pitched = located.Where(n => n.Note.Midi.HasValue).ToList();
        var positions = OptimizeMelody(pitched, chords, options);
        var positionByNote = pitched.Select((n, i) => (n, p: positions[i])).ToDictionary(x => x.n, x => x.p);
        var measures = new List<TabMeasure>();
        var warnings = new List<string> { "自动和声与指法是初稿，请试听并按演奏习惯校对；可为每小节指定和弦。" };
        for (int bar = 0; bar < source.Measures.Count; bar++)
        {
            var melody = located.Where(n => n.Bar == bar).ToList();
            bool silentBar = melody.All(n => n.Note.Midi is null);
            int pulse = source.BeatType == 8 ? 720 : 480;
            int patternStep = options.Arpeggios ? 240 : pulse;
            var boundaries = new SortedSet<int> { 0, source.MeasureTicks };
            foreach (var n in melody) { boundaries.Add(n.Start); boundaries.Add(n.Start + n.Note.Duration); }
            for (int t = patternStep; t < source.MeasureTicks; t += patternStep) boundaries.Add(t);
            // Split unusual durations into notatable values, keeping ties on the melody.
            var points = boundaries.ToArray();
            for (int i = 0; i + 1 < points.Length; i++)
            {
                int t = points[i];
                while (t < points[i + 1])
                {
                    t += NotationRhythm.Values.First(v => v.Ticks <= points[i + 1] - t).Ticks;
                    boundaries.Add(t);
                }
            }
            points = boundaries.ToArray();
            var beats = new List<TabBeat>();
            int omittedBass = 0, omittedInner = 0;
            Position? previousInner = null;
            for (int i = 0; i + 1 < points.Length; i++)
            {
                int tick = points[i], duration = points[i + 1] - tick;
                var active = melody.First(n => n.Start <= tick && n.Start + n.Note.Duration > tick);
                var notes = new List<TabNote>();
                if (active.Note.Midi.HasValue)
                {
                    var p = positionByNote[active];
                    notes.Add(new TabNote(p.Midi, p.String, p.Fret, true,
                        tick > active.Start, tick + duration < active.Start + active.Note.Duration));
                }
                // Backing notes are deliberately short: no hidden sustained string collisions.
                if (!silentBar && tick % pulse == 0)
                {
                    int bassPc = tick == 0 || (tick / pulse) % 2 == 0 ? chords[bar].Root : chords[bar].Fifth;
                    var bass = AllPositions(options).Where(p => p.String >= 4 && Pc(p.Midi) == bassPc &&
                        Fits(p, notes, options) && (notes.Count == 0 || p.Midi < notes[0].Midi))
                        .OrderBy(p => p.Fret * 0.8 + (6 - p.String) * 0.4).FirstOrDefault();
                    if (bass != null) notes.Add(new TabNote(bass.Midi, bass.String, bass.Fret, false));
                    else omittedBass++;
                }
                if (!silentBar && options.Arpeggios && tick % 240 == 0)
                {
                    var inner = AllPositions(options).Where(p => p.String is >= 2 and <= 4 &&
                        chords[bar].Contains(p.Midi) && Fits(p, notes, options) &&
                        (!active.Note.Midi.HasValue || p.Midi < positionByNote[active].Midi))
                        .OrderBy(p => p.Fret * 0.35 + (previousInner?.String == p.String ? 2 : 0) +
                            Math.Abs(p.String - (tick / 240 % 2 == 0 ? 3 : 2))).FirstOrDefault();
                    if (inner != null)
                    {
                        notes.Add(new TabNote(inner.Midi, inner.String, inner.Fret, false));
                        previousInner = inner;
                    }
                    else omittedInner++;
                }
                beats.Add(new TabBeat(tick, duration, notes.ToArray()));
            }
            if (omittedBass + omittedInner > 0)
                warnings.Add($"第 {bar + 1} 小节：为保留旋律并满足跨度，省略 {omittedBass} 个低音、{omittedInner} 个内声伴奏音。");
            measures.Add(new TabMeasure(chords[bar].Name, beats));
        }
        return new FingerstyleScore(source, options, measures, warnings);
    }

    private static List<Position> OptimizeMelody(List<LocatedNote> notes, Chord[] chords, FingerstyleOptions options)
    {
        if (notes.Count == 0) return [];
        var candidates = new List<Position[]>();
        foreach (var n in notes)
        {
            int midi = n.Note.Midi!.Value + options.OctaveShift * 12;
            var choices = AllPositions(options).Where(p => p.Midi == midi).ToArray();
            if (choices.Length == 0) throw new JianpuException($"第 {n.Bar + 1} 小节第 {n.Start / 480d + 1:0.###} 拍：旋律音 MIDI {midi} 超出当前弦位范围。请显式调整八度、变调夹或最高品位。");
            candidates.Add(choices);
        }
        var costs = new List<double[]>();
        var parents = new List<int[]>();
        for (int i = 0; i < candidates.Count; i++)
        {
            var row = new double[candidates[i].Length];
            var parent = new int[row.Length];
            for (int j = 0; j < row.Length; j++)
            {
                Position p = candidates[i][j];
                var melody = new[] { new TabNote(p.Midi, p.String, p.Fret, true) };
                bool bassPossible = AllPositions(options).Any(b => b.String >= 4 && b.Midi < p.Midi &&
                    Pc(b.Midi) == chords[notes[i].Bar].Root && Fits(b, melody, options));
                double intrinsic = p.Fret * 0.22 + Math.Max(0, p.String - 3) * 2 + (bassPossible ? 0 : 4);
                row[j] = double.MaxValue;
                if (i == 0) { row[j] = intrinsic; continue; }
                for (int k = 0; k < candidates[i - 1].Length; k++)
                {
                    Position prev = candidates[i - 1][k];
                    double movement = Math.Abs(prev.Fret - p.Fret) * 0.7 + Math.Abs(prev.String - p.String) * 0.45;
                    double cost = costs[i - 1][k] + intrinsic + movement;
                    if (cost < row[j]) { row[j] = cost; parent[j] = k; }
                }
            }
            costs.Add(row); parents.Add(parent);
        }
        int current = Array.IndexOf(costs[^1], costs[^1].Min());
        var result = new Position[notes.Count];
        for (int i = notes.Count - 1; i >= 0; i--)
        { result[i] = candidates[i][current]; current = parents[i][current]; }
        return result.ToList();
    }

    private static IEnumerable<Position> AllPositions(FingerstyleOptions options)
    {
        for (int s = 1; s <= 6; s++)
            for (int f = 0; f <= Math.Min(options.MaxFret, 24 - options.Capo); f++)
                yield return new Position(s, f, FingerstyleScore.StandardTuning[s - 1] + options.Capo + f);
    }

    private static bool Fits(Position p, IReadOnlyList<TabNote> notes, FingerstyleOptions options)
    {
        if (notes.Any(n => n.String == p.String)) return false;
        int[] frets = notes.Select(n => n.Fret).Append(p.Fret).Where(f => f > 0).ToArray();
        return frets.Length < 2 || frets.Max() - frets.Min() <= options.MaxSpan;
    }

    private static Chord[] ResolveChords(JianpuScore source, string overrideText)
    {
        if (!string.IsNullOrWhiteSpace(overrideText))
        {
            string[] tokens = overrideText.Split([' ', '\t', '\r', '\n', '|', '｜'], StringSplitOptions.RemoveEmptyEntries);
            if (tokens.Length != source.Measures.Count)
                throw new JianpuException($"请为每小节填写一个和弦：需要 {source.Measures.Count} 个，当前 {tokens.Length} 个。支持 C、Dm、Bdim 等大/小/减三和弦。");
            return tokens.Select(ParseChord).ToArray();
        }
        int root = Pc(source.Tonic);
        int[] degrees = [0, 2, 4, 5, 7, 9, 11];
        string[] qualities = ["", "m", "m", "", "", "m", "dim"];
        var choices = degrees.Select((d, i) => ParseChord(Names[Pc(root + d)] + qualities[i])).ToArray();
        var result = new List<Chord>();
        for (int bar = 0; bar < source.Measures.Count; bar++)
        {
            var measure = source.Measures[bar];
            var ranked = choices.Select((chord, degree) =>
            {
                int start = 0;
                double score = degree == 6 ? -1.5 : 0;
                foreach (var note in measure.Notes)
                {
                    if (note.Midi.HasValue)
                        score += (chord.Contains(note.Midi.Value) ? 1 : -0.35) * note.Duration / 480d * (start == 0 ? 1.6 : 1);
                    start += note.Duration;
                }
                if (degree == 0) score += bar == source.Measures.Count - 1 ? 2 : 0.25;
                if (result.LastOrDefault()?.Name == chord.Name) score -= 0.3;
                return (Chord: chord, Score: score);
            });
            result.Add(ranked.OrderByDescending(x => x.Score).First().Chord);
        }
        return result.ToArray();
    }

    private static Chord ParseChord(string text)
    {
        var m = Regex.Match(text, @"^([A-G])([#b]?)(m|dim)?$");
        if (!m.Success) throw new JianpuException($"不支持和弦“{text}”。请使用 C、F#、Bb、Am、Bdim 等三和弦。");
        int root = Pc("C D EF G A B".IndexOf(m.Groups[1].Value[0]) + (m.Groups[2].Value == "#" ? 1 : m.Groups[2].Value == "b" ? -1 : 0));
        string quality = m.Groups[3].Value;
        return new Chord(text, root, Pc(root + (quality == "" ? 4 : 3)), Pc(root + (quality == "dim" ? 6 : 7)));
    }

    private static int Pc(int midi) => (midi % 12 + 12) % 12;
}

public static class NotationRhythm
{
    public sealed record Value(int Ticks, string Type, int Dots);
    public static IReadOnlyList<Value> Values { get; } =
        new[] { (1, "whole"), (2, "half"), (4, "quarter"), (8, "eighth"), (16, "16th"), (32, "32nd"), (64, "64th"), (128, "128th") }
        .SelectMany(x => Enumerable.Range(0, 3).Select(d => new Value(1920 / x.Item1 * (d == 0 ? 4 : d == 1 ? 6 : 7) / 4, x.Item2, d)))
        .Where(v => v.Ticks % 15 == 0).OrderByDescending(v => v.Ticks).ToArray();
}
