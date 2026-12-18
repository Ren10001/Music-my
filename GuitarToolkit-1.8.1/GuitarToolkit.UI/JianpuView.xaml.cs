using System.IO;
using System.Net.Http;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;
using GuitarToolkit.Core.DSP;
using GuitarToolkit.Core.Notation;
using Microsoft.Win32;

namespace GuitarToolkit.UI;

public partial class JianpuView : UserControl
{
    private static readonly HttpClient Http = new(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromMinutes(4) };
    private FingerstyleScore? _score;
    private string? _sourcePath;
    private IAudioPlayback? _audio;
    private CancellationTokenSource? _recognitionCancellation;
    private CancellationTokenSource? _playbackCancellation;
    private bool _ready;
    public event Action<string>? OpenGeneratedTab;

    public JianpuView()
    {
        InitializeComponent();
        CapoBox.ItemsSource = Enumerable.Range(0, 8);
        CapoBox.SelectedIndex = 0;
        OctaveBox.ItemsSource = new[] { "低八度", "原音高", "高八度" };
        OctaveBox.SelectedIndex = 1;
        FretBox.ItemsSource = new[] { 7, 9, 12, 15, 19 };
        FretBox.SelectedItem = 12;
        ApiKeyBox.Password = Environment.GetEnvironmentVariable("OPENAI_API_KEY") ?? "";
        _ready = true;
        Unloaded += (_, _) => { CancelRecognition(); StopPlayback(); };
    }

    public void Initialize(IAudioPlayback audio, bool enablePlayer)
    {
        _audio = audio;
        OpenTabButton.Visibility = enablePlayer ? Visibility.Visible : Visibility.Collapsed;
    }

    private async void Import_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog { Title = "导入简谱", Filter = "简谱来源|*.png;*.jpg;*.jpeg;*.webp;*.pdf;*.txt|图片 / PDF|*.png;*.jpg;*.jpeg;*.webp;*.pdf|数字文本（UTF-8）|*.txt" };
        if (dialog.ShowDialog() != true) return;
        try
        {
            CancelRecognition();
            string path = dialog.FileName;
            if (Path.GetExtension(path).Equals(".txt", StringComparison.OrdinalIgnoreCase))
            {
                if (new FileInfo(path).Length > 800_000) throw new JianpuException("文本文件过大，请分段导入。");
                string text = await File.ReadAllTextAsync(path, new UTF8Encoding(false, true));
                Editor.Text = text;
                _sourcePath = null;
                StatusText.Text = "文本已载入。请检查调号、八度、时值，再生成指弹谱。";
            }
            else
            {
                if (new FileInfo(path).Length > JianpuRecognitionClient.MaxFileBytes) throw new JianpuException("文件超过 20 MB，请先拆分 PDF 或缩小图片。");
                _sourcePath = path;
                StatusText.Text = "已选择来源文件。填写识谱设置后点击“识别”（会上传文件），或直接在编辑区输入简谱。";
            }
            SourceText.Text = Path.GetFileName(path);
            SourceText.ToolTip = path;
            RecognizeButton.IsEnabled = _sourcePath != null;
        }
        catch (Exception ex) { ShowError(ex); }
    }

    private void Example_Click(object sender, RoutedEventArgs e)
    {
        CancelRecognition();
        _sourcePath = null;
        RecognizeButton.IsEnabled = false;
        SourceText.Text = "内置示例";
        SourceText.ToolTip = null;
        ChordsBox.Text = "C | Am | G | C";
        Editor.Text = JianpuParser.Example;
        StatusText.Text = "示例已载入，点击生成即可离线使用。";
    }

    private async void Recognize_Click(object sender, RoutedEventArgs e)
    {
        if (_sourcePath == null || _recognitionCancellation != null) return;
        if (!Uri.TryCreate(EndpointBox.Text.Trim(), UriKind.Absolute, out var endpoint))
        { StatusText.Text = "请填写完整的 Responses 接口地址。"; return; }
        if (string.IsNullOrWhiteSpace(ApiKeyBox.Password) && !endpoint.IsLoopback)
        { StatusText.Text = "请填写识谱服务 API 密钥；本地文本转换无需密钥。"; return; }
        var cancellation = new CancellationTokenSource();
        _recognitionCancellation = cancellation;
        RecognizeButton.IsEnabled = false; CancelButton.IsEnabled = true; Editor.IsReadOnly = true;
        StatusText.Text = $"正在上传并识别 {Path.GetFileName(_sourcePath)}，服务：{endpoint.Host}。可随时取消。";
        try
        {
            string result = await new JianpuRecognitionClient(Http).RecognizeAsync(_sourcePath, endpoint, ModelBox.Text, ApiKeyBox.Password, cancellation.Token);
            cancellation.Token.ThrowIfCancellationRequested();
            if (_recognitionCancellation != cancellation) return;
            Editor.Text = result;
            StatusText.Text = "识别文本已载入，请对照原谱校对；? 表示疑点。不会自动生成或覆盖成品谱。";
        }
        catch (OperationCanceledException)
        { if (_recognitionCancellation == cancellation) StatusText.Text = cancellation.IsCancellationRequested ? "识别已取消，编辑内容未改动。" : "识谱服务超时，请分段后重试。"; }
        catch (Exception ex) { if (_recognitionCancellation == cancellation) ShowError(ex); }
        finally
        {
            if (_recognitionCancellation == cancellation)
            { _recognitionCancellation = null; RecognizeButton.IsEnabled = _sourcePath != null; CancelButton.IsEnabled = false; Editor.IsReadOnly = false; }
            cancellation.Dispose();
        }
    }

    private void Cancel_Click(object sender, RoutedEventArgs e) => _recognitionCancellation?.Cancel();
    private void CancelRecognition()
    {
        _recognitionCancellation?.Cancel();
        _recognitionCancellation = null;
        Editor.IsReadOnly = false;
        CancelButton.IsEnabled = false;
        RecognizeButton.IsEnabled = _sourcePath != null;
    }

    private void Generate_Click(object sender, RoutedEventArgs e)
    {
        StopPlayback();
        try
        {
            var source = JianpuParser.Parse(Editor.Text);
            var options = new FingerstyleOptions
            {
                Capo = (int)CapoBox.SelectedItem, OctaveShift = OctaveBox.SelectedIndex - 1,
                MaxFret = (int)FretBox.SelectedItem, Arpeggios = ArpeggioBox.IsChecked == true, Chords = ChordsBox.Text
            };
            _score = FingerstyleArranger.Arrange(source, options);
            PreviewScroll.Content = new FingerstyleStaff(_score);
            SetResultEnabled(true);
            StatusText.Text = $"已生成 {source.Measures.Count} 小节。\n" + string.Join("\n", _score.Warnings);
        }
        catch (Exception ex) { InvalidateResult(); ShowError(ex); }
    }

    private void Input_Changed(object sender, RoutedEventArgs e) { if (_ready) InvalidateResult(); }
    private void Option_Changed(object sender, SelectionChangedEventArgs e) { if (_ready) InvalidateResult(); }
    private void InvalidateResult()
    {
        StopPlayback();
        _score = null;
        SetResultEnabled(false);
        PreviewScroll.Content = new TextBlock { Text = "输入或选项已改变，请重新生成六线谱。", Foreground = Brushes.DimGray, Margin = new Thickness(15) };
        StatusText.Text = "简谱或编配参数已修改，请重新生成。";
    }
    private void SetResultEnabled(bool enabled)
    { PlayButton.IsEnabled = enabled && _audio != null; OpenTabButton.IsEnabled = enabled; ExportButton.IsEnabled = enabled; PrintButton.IsEnabled = enabled; }

    private async void Play_Click(object sender, RoutedEventArgs e)
    {
        if (_score == null || _audio == null) return;
        StopPlayback();
        var score = _score;
        double seconds = score.Source.MeasureTicks / 480d * score.Measures.Count * 60 / score.Source.Tempo;
        if (seconds > 120) { StatusText.Text = "本页合成试听限 120 秒。长曲请使用“在吉他谱播放器打开”完整播放，或分段转换。"; return; }
        var cancellation = new CancellationTokenSource();
        _playbackCancellation = cancellation;
        PlayButton.IsEnabled = false;
        StatusText.Text = "正在准备指弹试听…";
        try
        {
            int sampleRate = _audio.SampleRate;
            float[] samples = await Task.Run(() => RenderAudio(score, sampleRate, seconds, cancellation.Token), cancellation.Token);
            cancellation.Token.ThrowIfCancellationRequested();
            _audio.PlaySamples(samples);
            StatusText.Text = "正在试听旋律、低音和分解和弦。";
            await Task.Delay(TimeSpan.FromSeconds(seconds + 0.1), cancellation.Token);
            StatusText.Text = "试听完成，可调整和弦或导出。";
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { ShowError(ex); }
        finally
        {
            if (_playbackCancellation == cancellation) { _playbackCancellation = null; PlayButton.IsEnabled = _score != null && _audio != null; }
            cancellation.Dispose();
        }
    }

    private static float[] RenderAudio(FingerstyleScore score, int rate, double seconds, CancellationToken cancellation)
    {
        double samplesPerTick = rate * 60d / score.Source.Tempo / 480;
        var result = new float[(int)(rate * (seconds + 0.1))];
        for (int bar = 0; bar < score.Measures.Count; bar++)
            foreach (var beat in score.Measures[bar].Beats)
                foreach (var note in beat.Notes.Where(n => !n.TieFromPrevious))
                {
                    cancellation.ThrowIfCancellationRequested();
                    int ticks = beat.Duration;
                    if (note.TieToNext)
                    {
                        foreach (var next in score.Measures[bar].Beats.Where(b => b.Start > beat.Start))
                        {
                            var tied = next.Notes.FirstOrDefault(n => n.IsMelody && n.TieFromPrevious && n.Midi == note.Midi && n.String == note.String);
                            if (tied == null) break;
                            ticks += next.Duration;
                            if (!tied.TieToNext) break;
                        }
                    }
                    float duration = (float)(ticks * 60d / score.Source.Tempo / 480);
                    float frequency = 440f * MathF.Pow(2, (note.Midi - 69) / 12f);
                    var sound = NoteSynth.GenerateNote(frequency, rate, duration, note.IsMelody ? 0.26f : 0.16f);
                    int offset = (int)((bar * score.Source.MeasureTicks + beat.Start) * samplesPerTick);
                    for (int i = 0; i < sound.Length && offset + i < result.Length; i++) result[offset + i] += sound[i];
                }
        return result;
    }

    private void Stop_Click(object sender, RoutedEventArgs e) { StopPlayback(); StatusText.Text = "试听已停止。"; }
    private void StopPlayback()
    {
        if (_playbackCancellation != null)
        {
            _playbackCancellation.Cancel(); _playbackCancellation = null;
            _audio?.StopPlayback();
            PlayButton.IsEnabled = _score != null && _audio != null;
        }
    }

    private void OpenTab_Click(object sender, RoutedEventArgs e)
    {
        if (_score == null) return;
        var dialog = new SaveFileDialog { Title = "保存并在吉他谱播放器打开", Filter = "MusicXML|*.musicxml", FileName = "指弹独奏.musicxml" };
        if (dialog.ShowDialog() != true) return;
        try { File.WriteAllText(dialog.FileName, FingerstyleExporter.MusicXml(_score), new UTF8Encoding(false)); StopPlayback(); OpenGeneratedTab?.Invoke(dialog.FileName); }
        catch (Exception ex) { ShowError(ex); }
    }

    private void Export_Click(object sender, RoutedEventArgs e)
    {
        if (_score == null) return;
        var dialog = new SaveFileDialog { Title = "导出指弹谱", Filter = "MusicXML（可编辑与播放）|*.musicxml|SVG（矢量六线谱）|*.svg|文本六线谱|*.txt", FileName = "指弹独奏" };
        if (dialog.ShowDialog() != true) return;
        try
        {
            string text = dialog.FilterIndex switch { 2 => FingerstyleExporter.Svg(_score), 3 => FingerstyleExporter.TextTab(_score), _ => FingerstyleExporter.MusicXml(_score) };
            File.WriteAllText(dialog.FileName, text, new UTF8Encoding(false));
            StatusText.Text = $"已导出：{dialog.FileName}";
        }
        catch (Exception ex) { ShowError(ex); }
    }

    private void Print_Click(object sender, RoutedEventArgs e)
    {
        if (_score == null) return;
        try
        {
            var dialog = new PrintDialog();
            if (dialog.ShowDialog() != true) return;
            var document = new FixedDocument();
            double width = dialog.PrintableAreaWidth, height = dialog.PrintableAreaHeight;
            int first = 0;
            while (first < _score.Measures.Count)
            {
                int count = Math.Min(4, _score.Measures.Count - first);
                var staff = new FingerstyleStaff(_score, first, count);
                double scale = Math.Min((width - 30) / staff.Width, (height - 40) / staff.Height);
                staff.LayoutTransform = new ScaleTransform(scale, scale);
                var page = new FixedPage { Width = width, Height = height, Background = Brushes.White };
                page.Children.Add(staff); FixedPage.SetLeft(staff, 15); FixedPage.SetTop(staff, 20);
                var content = new PageContent { Child = page };
                document.Pages.Add(content);
                first += count;
            }
            dialog.PrintDocument(document.DocumentPaginator, _score.Source.Title);
            StatusText.Text = "已发送到打印机；选择 Microsoft Print to PDF 可保存 PDF。";
        }
        catch (Exception ex) { ShowError(ex); }
    }

    private void ShowError(Exception ex) => StatusText.Text = ex is JianpuException ? ex.Message : $"操作失败：{ex.Message}";
}
