using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using System.Xml.Linq;
using GuitarToolkit.Core.Notation;
using GuitarToolkit.UI;

internal sealed class QuietAudio : IAudioPlayback
{
    public int SampleRate => 44100;
    public int Samples { get; private set; }
    public void PlaySamples(float[] samples) => Samples = samples.Length;
    public void StopPlayback() { }
}

internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        string root = args.Length > 0 ? Path.GetFullPath(args[0]) : Directory.GetCurrentDirectory();
        string output = args.Length > 1 ? Path.GetFullPath(args[1]) : Path.Combine(AppContext.BaseDirectory, "verification");
        Directory.CreateDirectory(output);
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        int exit = 1;
        app.Dispatcher.InvokeAsync(async () =>
        {
            try
            {
                // Use the real shared styles without constructing the host or reading/saving user settings.
                XNamespace ns = "http://schemas.microsoft.com/winfx/2006/xaml/presentation";
                var hostXaml = XDocument.Load(Path.Combine(root, "GuitarToolkit.UI", "ToolkitHostView.xaml"));
                var resources = new XElement(ns + "ResourceDictionary", new XAttribute(XNamespace.Xmlns + "x", "http://schemas.microsoft.com/winfx/2006/xaml"),
                    hostXaml.Root!.Element(ns + "UserControl.Resources")!.Elements());
                app.Resources.MergedDictionaries.Add((ResourceDictionary)XamlReader.Parse(resources.ToString()));
                var view = new JianpuView();
                var audio = new QuietAudio();
                view.Initialize(audio, true);
                var editor = (TextBox)view.FindName("Editor");
                var generate = (Button)view.FindName("GenerateButton");
                var play = (Button)view.FindName("PlayButton");
                editor.Text = JianpuParser.Example;
                ((TextBox)view.FindName("ChordsBox")).Text = "C | Am | G | C";
                generate.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                Check(play.IsEnabled, ((TextBox)view.FindName("StatusText")).Text);
                Check(((ScrollViewer)view.FindName("PreviewScroll")).Content is FingerstyleStaff, "Vector preview missing");
                Save(view, 1050, 720, Path.Combine(output, "jianpu-dark.png"));
                play.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                for (int i = 0; i < 100 && audio.Samples == 0; i++) await Task.Delay(25);
                Check(audio.Samples > 44100, "Audio preview not generated");
                editor.Text = "1 2 ? 4 |";
                Check(!play.IsEnabled && !((Button)view.FindName("ExportButton")).IsEnabled, "Stale result remained exportable");
                generate.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                Check(((TextBox)view.FindName("StatusText")).Text.Contains("无法识别"), "OCR uncertainty was not rejected");
                editor.Text = JianpuParser.Example;
                ((ComboBox)view.FindName("CapoBox")).SelectedItem = 2;
                generate.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                Check(play.IsEnabled, "Capo arrangement failed");
                ThemeManager.Apply(view, ToolkitTheme.Light);
                await Dispatcher.Yield(DispatcherPriority.ApplicationIdle);
                Save(view, 1050, 720, Path.Combine(output, "jianpu-light.png"));
                Descendants(view).OfType<Expander>().Single().IsExpanded = true;
                Save(view, 1050, 720, Path.Combine(output, "jianpu-settings.png"));
                Save(view, 850, 720, Path.Combine(output, "jianpu-narrow.png"));
                var score = FingerstyleArranger.Arrange(JianpuParser.Parse(JianpuParser.Example), new() { Chords = "C | Am | G | C" });
                File.WriteAllText(Path.Combine(output, "example.musicxml"), FingerstyleExporter.MusicXml(score));
                File.WriteAllText(Path.Combine(output, "example.svg"), FingerstyleExporter.Svg(score));
                File.WriteAllText(Path.Combine(output, "example.txt"), FingerstyleExporter.TextTab(score));
                File.WriteAllText(Path.Combine(output, "report.txt"), "PASS: shared WPF styles, generate, vector preview, audio synthesis, stale-result invalidation, OCR uncertainty, capo, dark/light themes. No network calls or real audio devices used.");
                Console.WriteLine("PASS: notation WPF verification; samples=" + audio.Samples);
                exit = 0;
            }
            catch (Exception ex) { Console.Error.WriteLine(ex); File.WriteAllText(Path.Combine(output, "failure.txt"), ex.ToString()); }
            finally { app.Shutdown(exit); }
        });
        app.Run();
        return exit;
    }

    private static IEnumerable<DependencyObject> Descendants(DependencyObject parent)
    {
        yield return parent;
        for (int i = 0; i < VisualTreeHelper.GetChildrenCount(parent); i++)
            foreach (var child in Descendants(VisualTreeHelper.GetChild(parent, i))) yield return child;
    }
    private static void Check(bool condition, string message) { if (!condition) throw new Exception(message); }
    private static void Save(FrameworkElement view, int width, int height, string path)
    {
        view.Measure(new Size(width, height));
        view.Arrange(new Rect(0, 0, width, height));
        view.UpdateLayout();
        var bitmap = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
        bitmap.Render(view);
        var png = new PngBitmapEncoder(); png.Frames.Add(BitmapFrame.Create(bitmap));
        using var stream = File.Create(path); png.Save(stream);
    }
}
