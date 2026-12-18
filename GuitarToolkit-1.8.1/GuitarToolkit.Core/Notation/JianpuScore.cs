namespace GuitarToolkit.Core.Notation;

/// <summary>All times use MusicXML divisions (480 ticks per quarter note).</summary>
public sealed record JianpuNote(int? Midi, int Duration);
public sealed record JianpuMeasure(IReadOnlyList<JianpuNote> Notes);
public sealed record JianpuScore(string Title, int Tonic, int Beats, int BeatType, int Tempo,
    IReadOnlyList<JianpuMeasure> Measures)
{
    public const int Quarter = 480;
    public int MeasureTicks => Beats * Quarter * 4 / BeatType;
}

public sealed record FingerstyleOptions
{
    public int Capo { get; init; }
    public int OctaveShift { get; init; }
    public int MaxFret { get; init; } = 12;
    public int MaxSpan { get; init; } = 4;
    public bool Arpeggios { get; init; } = true;
    /// <summary>Empty: infer diatonic harmony. Otherwise exactly one chord per bar.</summary>
    public string Chords { get; init; } = "";
}

/// <summary>String 1 is high E; frets are relative to the capo; Midi is sounding pitch.</summary>
public sealed record TabNote(int Midi, int String, int Fret, bool IsMelody,
    bool TieFromPrevious = false, bool TieToNext = false);
public sealed record TabBeat(int Start, int Duration, IReadOnlyList<TabNote> Notes);
public sealed record TabMeasure(string Chord, IReadOnlyList<TabBeat> Beats);
public sealed record FingerstyleScore(JianpuScore Source, FingerstyleOptions Options,
    IReadOnlyList<TabMeasure> Measures, IReadOnlyList<string> Warnings)
{
    // Indexed from string 1 to string 6. Do not expose a mutable shared array.
    public static IReadOnlyList<int> StandardTuning { get; } = Array.AsReadOnly(new[] { 64, 59, 55, 50, 45, 40 });
}

public sealed class JianpuException(string message) : Exception(message);
