using Android.Media;
using GuitarToolkit.Core.Services;
using GuitarToolkit.Mobile;

namespace GuitarToolkit.Android;

/// <summary>One streaming output mixes sample-accurate metronome and synthesised instrument audio.</summary>
internal sealed class AndroidAudio : IDisposable
{
    private readonly object _gate = new();
    private CancellationTokenSource? _outputCancellation, _inputCancellation;
    private AudioTrack? _track;
    private AudioRecord? _record;
    private float[]? _music;
    private int _position;
    private bool _loop;
    private long _tunerSoundUntil;
    private float _inputGain = 1f;
    public void SetInputGain(float gain) => Volatile.Write(ref _inputGain, Math.Clamp(gain, 0.2f, 5));
    public float Volume { get; set; } = 0.6f;
    public MetronomeEngine Metronome { get; } = new();

    public AndroidAudio() => Metronome.Initialize(MobileToolkit.SampleRate);

    public void Play(float[] samples, bool loop = false)
    {
        lock (_gate) { _music = samples; _position = 0; _loop = loop; }
        StartOutput();
    }
    public void StartMetronome(int bpm, int beats)
    {
        lock (_gate) { Metronome.BPM = bpm; Metronome.BeatsPerMeasure = beats; Metronome.Start(); }
        StartOutput();
    }
    public void StopMusic() { lock (_gate) { _music = null; _position = 0; } }
    public void StopMetronome() { lock (_gate) Metronome.Stop(); }

    private void StartOutput()
    {
        if (_outputCancellation != null) return;
        var cancellation = new CancellationTokenSource(); _outputCancellation = cancellation;
        _ = Task.Run(() =>
        {
            AudioTrack? track = null;
            try
            {
                int minimum = AudioTrack.GetMinBufferSize(MobileToolkit.SampleRate, ChannelOut.Mono, Encoding.Pcm16bit);
                track = new AudioTrack.Builder()!
                    .SetAudioAttributes(new AudioAttributes.Builder()!.SetUsage(AudioUsageKind.Media)!.SetContentType(AudioContentType.Music)!.Build()!)!
                    .SetAudioFormat(new AudioFormat.Builder()!.SetEncoding(Encoding.Pcm16bit)!.SetSampleRate(MobileToolkit.SampleRate)!.SetChannelMask(ChannelOut.Mono)!.Build()!)!
                    .SetBufferSizeInBytes(Math.Max(minimum, 8192))!.SetTransferMode(AudioTrackMode.Stream)!.Build()!;
                if (track.State != AudioTrackState.Initialized) throw new InvalidOperationException("无法初始化手机扬声器。");
                _track = track; track.Play();
                var floats = new float[1024]; var pcm = new short[1024];
                while (!cancellation.IsCancellationRequested)
                {
                    Array.Clear(floats);
                    lock (_gate)
                    {
                        Metronome.ProcessBlock(floats, floats.Length);
                        for (int i = 0; i < floats.Length && _music != null; i++)
                        {
                            if (_position >= _music.Length) { if (_loop) _position = 0; else { _music = null; break; } }
                            floats[i] += _music[_position++];
                        }
                    }
                    for (int i = 0; i < pcm.Length; i++) pcm[i] = (short)(Math.Clamp(floats[i] * Volume, -1, 1) * short.MaxValue);
                    int written = 0;
                    while (written < pcm.Length && !cancellation.IsCancellationRequested)
                    {
                        int n = track.Write(pcm, written, pcm.Length - written);
                        if (n <= 0) throw new InvalidOperationException("音频设备已断开。");
                        written += n;
                    }
                }
            }
            catch (Exception ex) { if (!cancellation.IsCancellationRequested) Failed?.Invoke(ex.Message); }
            finally
            {
                try { track?.Stop(); } catch { }
                track?.Release(); track?.Dispose();
                if (_track == track) _track = null;
                if (_outputCancellation == cancellation) _outputCancellation = null;
                cancellation.Dispose();
            }
        });
    }

    public event Action<string>? Failed;
    public void PlayTuningConfirmation()
    {
        // Keep draining the microphone, but flush pitch history while our speaker
        // pips and their acoustic tail are audible. No audio callback is blocked.
        Interlocked.Exchange(ref _tunerSoundUntil,Environment.TickCount64+600);
        Play(MobileToolkit.TuningConfirmation());
    }
    public void StartMicrophone(float referenceA, float gain, Action<object> update)
    {
        StopMicrophone();
        SetInputGain(gain);
        var cancellation = new CancellationTokenSource(); _inputCancellation = cancellation;
        _ = Task.Run(() =>
        {
            AudioRecord? record = null;
            try
            {
                int minimum = AudioRecord.GetMinBufferSize(MobileToolkit.SampleRate, ChannelIn.Mono, Encoding.Pcm16bit);
                record = new AudioRecord(AudioSource.VoiceRecognition, MobileToolkit.SampleRate, ChannelIn.Mono, Encoding.Pcm16bit, Math.Max(minimum, 16384));
                if (record.State != State.Initialized) throw new InvalidOperationException("无法初始化麦克风；请检查麦克风授权及是否被其他应用占用。");
                _record = record;
                var tuner = new TunerEngine(sampleRate: record.SampleRate) { ReferenceA = Math.Clamp(referenceA, 430, 450), Gain = Volatile.Read(ref _inputGain) };
                long captured = 0;
                record.StartRecording();
                var pcm = new short[2048]; var floats = new float[2048];
                while (!cancellation.IsCancellationRequested)
                {
                    int count = record.Read(pcm, 0, pcm.Length);
                    if (count <= 0) { if (cancellation.IsCancellationRequested) break; throw new InvalidOperationException("麦克风采集已中断。"); }
                    for (int i = 0; i < count; i++) floats[i] = pcm[i] / 32768f;
                    captured += count;
                    if (Environment.TickCount64 < Volatile.Read(ref _tunerSoundUntil)) { tuner.Reset(); continue; }
                    tuner.Gain = Volatile.Read(ref _inputGain);
                    tuner.ProcessSamples(floats, count);
                    // Report each analyzed block. Use audio time, independent of WebView scheduling.
                    if (!cancellation.IsCancellationRequested)
                        update(new { frequency = tuner.CurrentFrequency, volume = tuner.CurrentVolume,
                            captureMs = captured * 1000.0 / record.SampleRate });
                }
            }
            catch (Exception ex) { if (!cancellation.IsCancellationRequested) Failed?.Invoke(ex.Message); }
            finally
            {
                try { record?.Stop(); } catch { }
                record?.Release(); record?.Dispose();
                if (_record == record) _record = null;
                if (_inputCancellation == cancellation) _inputCancellation = null;
                cancellation.Dispose();
            }
        });
    }
    public void StopMicrophone()
    {
        _inputCancellation?.Cancel(); _inputCancellation = null;
        try { _record?.Stop(); } catch { }
    }
    public void Suspend()
    {
        StopMicrophone(); StopMusic(); StopMetronome();
        _outputCancellation?.Cancel(); _outputCancellation = null;
        try { _track?.Stop(); } catch { }
    }
    public void Dispose() => Suspend();
}
