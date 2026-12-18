using System.IO;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using GuitarToolkit.Core.Models;
using GuitarToolkit.Core.Services;
using GuitarToolkit.UI;

internal sealed class QuietAudio : IAudioPlayback
{
    public int SampleRate => 44100;
    public void PlaySamples(float[] samples) { }
    public void StopPlayback() { }
}
internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        var output = args.Length > 0 ? args[0] : Path.Combine(AppContext.BaseDirectory, "screenshots");
        Directory.CreateDirectory(output);
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        int exit = 1;
        app.Dispatcher.InvokeAsync(async () =>
        {
            Window? window = null;
            try
            {
                ThemeManager.Apply(ToolkitTheme.Dark);
                var metronome = new MetronomeEngine();
                metronome.Initialize(44100);
                var host = new ToolkitHostView(new TunerEngine(), metronome, new QuietAudio());
                host.SetInputDevices(new[] { "测试音频输入设备" }, 0);
                host.SetInputStatus("● 录音中", true);
                window = new Window { Content = host, Width = 1220, Height = 850, Left = -15000, Top = -15000, WindowStartupLocation = WindowStartupLocation.Manual, ShowInTaskbar = false, FontFamily = new FontFamily("Microsoft YaHei UI"), Language = System.Windows.Markup.XmlLanguage.GetLanguage("zh-CN") };
                window.Show();
                var tabs = (TabControl)host.FindName("ToolkitTabs");
                if (tabs.Items.Count != 13) throw new Exception("Expected all 13 pages, including numbered notation.");
                var pages = new List<object>();
                for (int i = 0; i < tabs.Items.Count; i++)
                {
                    tabs.SelectedIndex = i;
                    await Dispatcher.Yield(DispatcherPriority.ApplicationIdle);
                    await Task.Delay(80);
                    window.UpdateLayout();
                    var header = ((TabItem)tabs.Items[i]).Header.ToString() ?? "";
                    var texts = Descendants(window).OfType<TextBlock>().Where(n => n.IsVisible).Select(n => n.Text).Where(t => !string.IsNullOrWhiteSpace(t)).Distinct().ToArray();
                    var russian = texts.Where(t => Regex.IsMatch(t, "[А-Яа-яЁё]")).ToArray();
                    if (!Regex.IsMatch(header, "[\\u4e00-\\u9fff]") || russian.Length > 0) throw new Exception(header + " untranslated: " + string.Join(" | ", russian));
                    if (((TabItem)tabs.Items[i]).Content is SettingsView)
                    {
                        var settings = (SettingsView)host.FindName("SettingsTab");
                        var languages = (ComboBox)settings.FindName("LanguageBox");
                        if (languages.Items.Count != 1 || ((ComboBoxItem)languages.Items[0]).Content.ToString() != "简体中文") throw new Exception("Chinese language selection missing.");
                    }
                    Save(window, Path.Combine(output, $"{i:00}.png"));
                    pages.Add(new { page = i, title = header, visibleText = texts });
                    Console.WriteLine("OK " + header + " (" + texts.Length + " texts)");
                }
                tabs.SelectedIndex = 0;
                var tuner = (TunerView)host.FindName("TunerTab");
                var tunings = (ComboBox)tuner.FindName("TuningBox");
                var people = (ItemsControl)tuner.FindName("StringsPanel");
                int original = tunings.SelectedIndex;
                for (int i = 0; i < tunings.Items.Count; i++)
                {
                    tunings.SelectedIndex = i;
                    var selected = (ComboBoxItem)tunings.SelectedItem;
                    var notes = Tunings.All[(string)selected.Tag];
                    if (people.Items.Count != 6 || notes.Length != 6) throw new Exception("Tuning notes changed.");
                    var displayed = people.Items.Cast<Border>().Select(b => ((StackPanel)b.Child).Children.OfType<TextBlock>().Last().Text).ToArray();
                    if (!displayed.SequenceEqual(notes)) throw new Exception("Tuning mapping changed.");
                    if (Regex.IsMatch(selected.Content.ToString()!, "[А-Яа-яЁё]")) throw new Exception("Untranslated tuning.");
                }
                tunings.SelectedIndex = original;
                tabs.SelectedIndex = 1;
                var metro = (MetronomeView)host.FindName("MetronomeTab");
                metro.ToggleStartStop();
                if (!metronome.IsRunning) throw new Exception("Metronome start failed.");
                metro.ToggleStartStop();
                if (metronome.IsRunning) throw new Exception("Metronome stop failed.");
                tabs.SelectedItem = tabs.Items.Cast<TabItem>().Single(t => t.Content is SettingsView);
                var settingsView = (SettingsView)host.FindName("SettingsTab");
                ((Button)settingsView.FindName("LightThemeButton")).RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                await Dispatcher.Yield(DispatcherPriority.ApplicationIdle);
                Save(window, Path.Combine(output, "light-theme.png"));
                ((Button)settingsView.FindName("DarkThemeButton")).RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                File.WriteAllText(Path.Combine(output, "report.json"), JsonSerializer.Serialize(new { status = "passed", pages, tuningCount = tunings.Items.Count, noteMappingsPreserved = true, metronomeStartStop = true, lightAndDarkThemes = true }, new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
                exit = 0;
            }
            catch (Exception ex) { Console.Error.WriteLine(ex); File.WriteAllText(Path.Combine(output, "failure.txt"), ex.ToString()); }
            finally { window?.Close(); app.Shutdown(exit); }
        });
        app.Run();
        return exit;
    }
    private static IEnumerable<DependencyObject> Descendants(DependencyObject parent)
    {
        yield return parent;
        for (int i = 0; i < VisualTreeHelper.GetChildrenCount(parent); i++) foreach (var child in Descendants(VisualTreeHelper.GetChild(parent, i))) yield return child;
    }
    private static void Save(Window window, string path)
    {
        window.UpdateLayout();
        var bmp = new RenderTargetBitmap((int)window.ActualWidth, (int)window.ActualHeight, 96, 96, PixelFormats.Pbgra32);
        bmp.Render(window);
        var encoder = new PngBitmapEncoder(); encoder.Frames.Add(BitmapFrame.Create(bmp));
        using var stream = File.Create(path); encoder.Save(stream);
    }
}
