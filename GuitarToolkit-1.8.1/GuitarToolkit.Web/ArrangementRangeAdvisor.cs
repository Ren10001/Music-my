using GuitarToolkit.Core.Notation;

namespace GuitarToolkit.Web;

// PC guidance only: the shared arranger remains the authority for fingering.
internal static class ArrangementRangeAdvisor
{
    private static readonly int[] OfferedFrets = [7, 9, 12, 15, 19];
    private static readonly string[] PitchClasses = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

    internal static object Analyze(string text, FingerstyleOptions options)
    {
        if (options.Capo is < 0 or > 7 || options.MaxFret is < 5 or > 20 || options.OctaveShift is < -1 or > 1)
            throw new JianpuException("请检查变调夹、旋律八度与最高品位。");
        var score = JianpuParser.Parse(text);
        var notes = score.Measures.SelectMany((measure, bar) =>
        {
            int tick = 0;
            return measure.Notes.Select(note =>
            {
                var located = (Note: note, Bar: bar + 1, Tick: tick);
                tick += note.Duration;
                return located;
            });
        }).Where(n => n.Note.Midi.HasValue).ToArray();

        bool Playable(int midi, int fret) => FingerstyleScore.StandardTuning.Any(open =>
            midi >= open + options.Capo && midi <= open + options.Capo + Math.Min(fret, 24 - options.Capo));
        bool Fits(int shift, int fret) => notes.All(n => Playable(n.Note.Midi!.Value + shift * 12, fret));
        int[] sounding = notes.Select(n => n.Note.Midi!.Value + options.OctaveShift * 12).ToArray();
        var first = notes.FirstOrDefault(n => !Playable(n.Note.Midi!.Value + options.OctaveShift * 12, options.MaxFret));
        var suggestions = new List<object>();
        bool fits = Fits(options.OctaveShift, options.MaxFret);
        if (!fits)
        {
            // Retain capo and source text; offer explicit octave changes only after
            // checking every note, not just the first note that triggered the error.
            foreach (int shift in new[] { options.OctaveShift, 0, -1, 1 }.Distinct())
            {
                int fret = new[] { options.MaxFret }.Concat(OfferedFrets.Where(f => f > options.MaxFret))
                    .FirstOrDefault(f => Fits(shift, f));
                if (fret == 0) continue;
                suggestions.Add(new { octaveShift = shift, maxFret = fret,
                    label = $"{(shift == -1 ? "低八度" : shift == 1 ? "高八度" : "原音高")} · 最高 {fret} 品" });
            }
        }
        int? minimum = sounding.Length == 0 ? null : sounding.Min(), maximum = sounding.Length == 0 ? null : sounding.Max();
        return new
        {
            fits, notes = sounding.Length,
            melodyLow = minimum.HasValue ? Name(minimum.Value) : null,
            melodyHigh = maximum.HasValue ? Name(maximum.Value) : null,
            availableLow = Name(FingerstyleScore.StandardTuning.Min() + options.Capo),
            availableHigh = Name(FingerstyleScore.StandardTuning.Max() + options.Capo + Math.Min(options.MaxFret, 24 - options.Capo)),
            firstIssue = first.Note == null ? null : (object)new
            {
                bar = first.Bar, beat = first.Tick / 480d + 1,
                note = Name(first.Note.Midi!.Value + options.OctaveShift * 12)
            },
            suggestions
        };
    }

    private static string Name(int midi) => PitchClasses[(midi % 12 + 12) % 12] + (midi / 12 - 1);
}
