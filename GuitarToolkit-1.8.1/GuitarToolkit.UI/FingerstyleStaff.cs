using System.Globalization;
using System.Windows;
using System.Windows.Media;
using GuitarToolkit.Core.Notation;

namespace GuitarToolkit.UI;

/// <summary>A vector preview also used by the WPF paginator; no bitmap conversion on printing.</summary>
public sealed class FingerstyleStaff : FrameworkElement
{
    private readonly FingerstyleScore _score;
    private readonly int _first;
    private readonly int _count;
    public const double RowHeight = 190;

    public FingerstyleStaff(FingerstyleScore score, int first = 0, int? count = null)
    {
        _score = score; _first = first; _count = count ?? score.Measures.Count;
        Width = Math.Max(900, score.Measures.Skip(first).Take(_count).Max(m => m.Beats.Count) * 28 + 95);
        Height = 80 + _count * RowHeight;
        SnapsToDevicePixels = true;
    }

    protected override void OnRender(DrawingContext dc)
    {
        dc.DrawRectangle(Brushes.White, null, new Rect(0, 0, Width, Height));
        Text(dc, 20, 9, _score.Source.Title, 21);
        Text(dc, 20, 39, $"{_score.Source.Beats}/{_score.Source.BeatType}   ♩={_score.Source.Tempo}   E A D G B E   Capo {_score.Options.Capo}（品位相对变调夹）   蓝色=旋律", 12);
        Text(dc, 20, 57, "自动编配初稿 · 弧线连接的旋律只拨第一次；拍数以四分音符为单位", 11);
        var pen = new Pen(Brushes.Gray, 0.7);
        for (int i = 0; i < _count; i++)
        {
            double y = 90 + i * RowHeight;
            var measure = _score.Measures[_first + i];
            Text(dc, 22, y - 14, $"{_first + i + 1}.  {measure.Chord}", 15);
            for (int s = 0; s < 6; s++) dc.DrawLine(pen, new Point(30, y + 22 + s * 20), new Point(Width - 25, y + 22 + s * 20));
            dc.DrawLine(pen, new Point(30, y + 22), new Point(30, y + 122));
            dc.DrawLine(pen, new Point(Width - 25, y + 22), new Point(Width - 25, y + 122));
            foreach (var beat in measure.Beats)
            {
                double x = 55 + beat.Start / (double)_score.Source.MeasureTicks * (Width - 105);
                Text(dc, x - 5, y + 143, (beat.Duration / 480d).ToString("0.###", CultureInfo.InvariantCulture), 10);
                if (beat.Notes.Count == 0) Text(dc, x, y + 60, "r", 14);
                foreach (var n in beat.Notes)
                {
                    double ny = y + 22 + (n.String - 1) * 20;
                    dc.DrawRectangle(Brushes.White, null, new Rect(x - 8, ny - 10, n.Fret < 10 ? 19 : 28, 20));
                    Text(dc, x - 5, ny - 10, n.Fret.ToString(), 15, n.IsMelody ? Brushes.SteelBlue : Brushes.Black);
                    if (n.TieToNext)
                    {
                        double end = x + beat.Duration / (double)_score.Source.MeasureTicks * (Width - 105);
                        var geometry = new StreamGeometry();
                        using (var path = geometry.Open())
                        {
                            path.BeginFigure(new Point(x + 8, ny + 7), false, false);
                            path.QuadraticBezierTo(new Point((x + end) / 2, ny + 20), new Point(end - 7, ny + 7), true, false);
                        }
                        dc.DrawGeometry(null, new Pen(Brushes.SteelBlue, 1), geometry);
                    }
                }
            }
        }
    }

    private void Text(DrawingContext dc, double x, double y, string text, double size, Brush? color = null) =>
        dc.DrawText(new FormattedText(text, CultureInfo.GetCultureInfo("zh-CN"), FlowDirection.LeftToRight,
            new Typeface("Microsoft YaHei"), size, color ?? Brushes.Black, VisualTreeHelper.GetDpi(this).PixelsPerDip), new Point(x, y));
}
