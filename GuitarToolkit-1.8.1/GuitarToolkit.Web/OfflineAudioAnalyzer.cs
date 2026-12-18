using System.Buffers.Binary;
using System.Security.Cryptography;
using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;

namespace GuitarToolkit.Web;

internal sealed record AudioPitch(int Midi, float Strength, float Onset);
internal sealed record AudioFrame(double Time, float Rms, AudioPitch[] Pitches);

// Input/window protocol follows Basic Pitch's published ONNX interface. The model
// and its Apache-2.0 notices are bundled; no recording is written to disk.
internal sealed class OfflineAudioAnalyzer(string root) : IDisposable
{
    internal const int Rate = 22050, Window = 43844, Overlap = 7680, Hop = Window - Overlap;
    private const string Hash = "2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec";
    private readonly SemaphoreSlim gate = new(1, 1);
    private InferenceSession? session;

    private InferenceSession Model()
    {
        if (session != null) return session;
        byte[] bytes = File.ReadAllBytes(Path.Combine(root, "AudioModels", "nmp.onnx"));
        if (Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant() != Hash)
            throw new InvalidOperationException("离线音频模型校验失败，请重新解压完整程序包。");
        using var options = new Microsoft.ML.OnnxRuntime.SessionOptions { IntraOpNumThreads = 2, InterOpNumThreads = 1 };
        session = new InferenceSession(bytes, options);
        return session;
    }

    internal async Task<object> Analyze(string pcm, int rate, CancellationToken cancellation)
    {
        if (rate != Rate || pcm.Length > Rate * 60 * 2 * 4 / 3 + 8)
            throw new ArgumentException("每次分析须为 22050 Hz、最多 60 秒的音频片段。");
        byte[] bytes = Convert.FromBase64String(pcm);
        if (bytes.Length % 2 != 0 || bytes.Length < Rate / 2 || bytes.Length > Rate * 60 * 2)
            throw new ArgumentException("音频片段须为 0.25–60 秒。");
        var samples = new float[bytes.Length / 2];
        for (int i = 0; i < samples.Length; i++) samples[i] = BinaryPrimitives.ReadInt16LittleEndian(bytes.AsSpan(i * 2, 2)) / 32768f;
        if (samples.Max(s => Math.Abs(s)) < .00001f) throw new ArgumentException("选中的音频片段没有可分析的声音。");
        await gate.WaitAsync(cancellation);
        try
        {
            return await Task.Run<object>(() =>
            {
                var model = Model();var frames = new List<AudioFrame>();double last = -1;
                for (int start = 0; start < samples.Length + Overlap / 2; start += Hop)
                {
                    cancellation.ThrowIfCancellationRequested();var input = new float[Window];
                    for (int i = 0; i < Window; i++) { int p = start + i - Overlap / 2; if (p >= 0 && p < samples.Length) input[i] = samples[p]; }
                    using var run = new RunOptions();using var registration = cancellation.Register(() => run.Terminate = true);
                    using var output = model.Run([NamedOnnxValue.CreateFromTensor("serving_default_input_2:0", new DenseTensor<float>(input, [1, Window, 1]))], ["StatefulPartitionedCall:1", "StatefulPartitionedCall:2"], run);
                    var note = output.First(v => v.Name == "StatefulPartitionedCall:1").AsTensor<float>();
                    var onset = output.First(v => v.Name == "StatefulPartitionedCall:2").AsTensor<float>();
                    if (note.Rank != 3 || note.Dimensions[2] != 88 || onset.Dimensions[2] != 88) throw new InvalidOperationException("音频模型输出格式不兼容。");
                    for (int f = 15; f < note.Dimensions[1] - 15; f++)
                    {
                        int center = start - Overlap / 2 + f * 256 + 128;double time = center / (double)Rate;
                        if (time < 0 || time <= last || time >= samples.Length / (double)Rate) continue;
                        double power = 0;int count = 0;for (int p = Math.Max(0, center - 128); p < Math.Min(samples.Length, center + 128); p++) { power += samples[p] * samples[p]; count++; }
                        var pitches = Enumerable.Range(0, 88).Where(p => note[0, f, p] >= .12f).OrderByDescending(p => note[0, f, p]).Take(6)
                            .Select(p => new AudioPitch(p + 21, (float)Math.Round(note[0, f, p], 4), (float)Math.Round(onset[0, f, p], 4))).ToArray();
                        frames.Add(new AudioFrame(Math.Round(time, 5), (float)Math.Round(Math.Sqrt(power / Math.Max(1, count)), 5), pitches));last = time;
                    }
                }
                cancellation.ThrowIfCancellationRequested();
                return new { model = "Basic Pitch ONNX", modelSha256 = Hash, duration = samples.Length / (double)Rate, frames };
            }, cancellation);
        }
        finally { gate.Release(); }
    }

    public void Dispose() { session?.Dispose(); gate.Dispose(); }
}
