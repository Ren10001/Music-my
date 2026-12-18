using GuitarToolkit.Core.DSP;
using GuitarToolkit.Core.Generation;
using GuitarToolkit.Core.Models;
using GuitarToolkit.Core.Notation;

namespace GuitarToolkit.Mobile;

/// <summary>Portable mobile orchestration. Music theory/DSP and models remain the desktop sources.</summary>
public sealed class MobileToolkit : IDisposable
{
    public const int SampleRate = 44100;
    public static readonly string[] NoteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    private readonly OnnxProgressionModel _progressionModel;
    private readonly OnnxMelodyPhraseModel _melodyModel;
    private readonly ProgressionInspirationService _progression;
    private readonly MelodyGenerationService _melody;
    private readonly IntervalTrainer _trainer = new();
    private (float First, float Second)? _question;
    private bool _answered;

    public MobileToolkit(string modelDirectory)
    {
        _progressionModel = new(Path.Combine(modelDirectory, "ProgressionNextTokenModel.onnx"));
        _melodyModel = new(Path.Combine(modelDirectory, "MelodyPhraseTransformer.onnx"), Path.Combine(modelDirectory, "MelodyPhraseTransformer.vocab.json"));
        _progression = new(_progressionModel);
        _melody = new(_melodyModel);
    }

    public static object Catalog() => new
    {
        roots = NoteNames,
        commonKeys = CommonChordCatalog.Keys,
        chordTypes = ChordLibrary.AllTypes.Select(t => new { id = t, name = ChordTheory.GetTypeName(t) }),
        scales = ScaleLibrary.All,
        modes = ProgressionBuilder.AllModes.Select((m, i) => new { id = i, m.Name }),
        presets = ProgressionBuilder.BuiltInPresets,
        tunings = Tunings.All.Select((t, i) => new { id = i, name = i == 0 ? "标准 EADGBe" : t.Key, notes = t.Value }),
        intervals = IntervalTrainer.AllIntervals,
        circle = Enumerable.Range(0, 12).Select(i => new { major = CircleOfFifths.MajorKeys[i], minor = CircleOfFifths.MinorKeys[i], signature = CircleOfFifths.GetKeySignatureText(i), chords = Diatonic(CircleOfFifths.MajorKeys[i] switch { "Db" => "C#", "Ab" => "G#", "Eb" => "D#", "Bb" => "A#", var key => key }, 0) }),
        example = JianpuParser.Example
    };

    public static object Chord(string root, string type) => new
    {
        voicings = ChordLibrary.GetVoicings(root, type).Select(CommonChordCatalog.Decorate), notes = ChordTheory.GetNotes(root, type), formula = ChordTheory.GetFormulaString(type)
    };

    public static ProgressionStep[] Diatonic(string root, int mode) => ProgressionBuilder.GetDiatonicChords(root, mode);
    public GeneratedProgression GenerateProgression(GenerationRequest request) => _progression.Generate(request);
    public GeneratedMelodyPhrase GenerateMelody(MelodyGenerationRequest request) => _melody.Generate(request);

    public float[] NewInterval(int maxSemitones, bool unison)
    {
        _trainer.MaxSemitones = Math.Clamp(maxSemitones, 1, 12); _trainer.IncludeUnison = unison;
        _question = _trainer.GenerateQuestion(); _answered = false;
        return RepeatInterval();
    }
    public float[] RepeatInterval()
    {
        if (_question == null) throw new InvalidOperationException("请先生成一道音程题。");
        return NoteSynth.GenerateInterval(_question.Value.First, _question.Value.Second, SampleRate, 0.7f, 0.2f);
    }
    public object AnswerInterval(int answer)
    {
        if (_question == null || _answered) throw new InvalidOperationException("请先生成新题；每题只计分一次。");
        _answered = true;
        bool correct = _trainer.CheckAnswer(answer);
        return new { correct, answer = _trainer.CurrentInterval.Name, _trainer.TotalAnswers, _trainer.CorrectAnswers, _trainer.Accuracy };
    }
    public void ResetInterval() => _trainer.ResetStats();

    public static float[] PlayChord(string root, string type, int voicing)
    {
        var choices = ChordLibrary.GetVoicings(root, type);
        if (choices.Count == 0) throw new InvalidOperationException("该和弦暂未收录指法。");
        return ChordPlayer.Synthesize(choices[Math.Clamp(voicing, 0, choices.Count - 1)], SampleRate);
    }

    public static float[] PlayCommonChord(string root, string type)
    {
        var diagram = CommonChordCatalog.Find(root, type);
        return ChordPlayer.Synthesize(new(root, type, diagram.Frets, diagram.BaseFret), SampleRate);
    }

    public static float[] PlayReference(string note, int referenceA)
    {
        float frequency = NoteUtils.NoteToFrequency(note, Math.Clamp(referenceA, 430, 450));
        if (frequency is < 30 or > 2000) throw new ArgumentException("请选择有效的吉他参考音。");
        return NoteSynth.GenerateNote(frequency, SampleRate, 1.2f, 0.3f);
    }

    /// <summary>Two soft rising sine pips (A5 → D6), with click-free envelopes.</summary>
    public static float[] TuningConfirmation()
    {
        var samples=new float[(int)(SampleRate*.34)];
        foreach(var (start,duration,frequency) in new[]{(0d,.10,880d),(.19,.13,1174.65907167)})
        {
            int offset=(int)(start*SampleRate),count=(int)(duration*SampleRate);
            for(int i=0;i<count;i++)
            {
                double t=(double)i/SampleRate;
                double envelope=Math.Sin(Math.PI*i/(count-1));
                samples[offset+i]=(float)(.16*envelope*envelope*Math.Sin(2*Math.PI*frequency*t));
            }
        }
        return samples;
    }

    public static float[] RenderNotes(IReadOnlyList<MobileNote> notes, int tempo = 84)
    {
        if (notes.Count == 0 || notes.Count > 4096) throw new InvalidOperationException("音符数量须为 1–4096。");
        tempo = Math.Clamp(tempo, 30, 240);
        if (notes.Any(n => n.Start < 0 || n.Beats <= 0 || n.Beats > 32 || n.Midi is < 0 or > 127 || !double.IsFinite(n.Start) || !double.IsFinite(n.Beats)))
            throw new InvalidOperationException("音符音高、起点或时值无效。");
        double seconds = notes.Max(n => n.Start + n.Beats) * 60 / tempo;
        if (seconds > 180) throw new InvalidOperationException("合成试听限 180 秒，请提高速度或分段播放。");
        var samples = new float[(int)((seconds + 0.1) * SampleRate)];
        foreach (var note in notes.Where(n => !n.Rest))
        {
            int offset = (int)(note.Start * 60 / tempo * SampleRate);
            var tone = NoteSynth.GenerateNote(440f * MathF.Pow(2f, (note.Midi - 69) / 12f), SampleRate,
                (float)(note.Beats * 60 / tempo), (float)Math.Clamp(note.Volume, 0, 0.35));
            for (int i = 0; i < tone.Length && offset + i < samples.Length; i++) samples[offset + i] += tone[i];
        }
        return samples;
    }

    public static float[] RenderArrangement(FingerstyleScore score)
    {
        var notes = new List<MobileNote>();
        for (int bar = 0; bar < score.Measures.Count; bar++)
        {
            var beats = score.Measures[bar].Beats;
            for (int i = 0; i < beats.Count; i++)
                foreach (var note in beats[i].Notes.Where(n => !n.TieFromPrevious))
                {
                    int duration = beats[i].Duration;
                    if (note.TieToNext)
                        for (int j = i + 1; j < beats.Count; j++)
                        {
                            var next = beats[j].Notes.FirstOrDefault(n => n.IsMelody && n.TieFromPrevious && n.Midi == note.Midi && n.String == note.String);
                            if (next == null) break;
                            duration += beats[j].Duration;
                            if (!next.TieToNext) break;
                        }
                    notes.Add(new MobileNote(note.Midi, (bar * score.Source.MeasureTicks + beats[i].Start) / 480d, duration / 480d, false, note.IsMelody ? 0.26 : 0.16));
                }
        }
        return RenderNotes(notes, score.Source.Tempo);
    }

    public static byte[] Wave(float[] samples)
    {
        using var stream = new MemoryStream(); using var writer = new BinaryWriter(stream);
        writer.Write("RIFF"u8); writer.Write(36 + samples.Length * 2); writer.Write("WAVEfmt "u8);
        writer.Write(16); writer.Write((short)1); writer.Write((short)1); writer.Write(SampleRate);
        writer.Write(SampleRate * 2); writer.Write((short)2); writer.Write((short)16);
        writer.Write("data"u8); writer.Write(samples.Length * 2);
        foreach (float s in samples) writer.Write((short)(Math.Clamp(s, -1, 1) * short.MaxValue));
        return stream.ToArray();
    }

    public void Dispose() { _progressionModel.Dispose(); _melodyModel.Dispose(); }
}

public sealed record MobileNote(int Midi, double Start, double Beats, bool Rest = false, double Volume = 0.22);
