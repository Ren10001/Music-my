using System.Text.RegularExpressions;

namespace GuitarToolkit.Core.Notation;

/// <summary>Explicit, editable interchange grammar. Unknown symbols are never discarded.</summary>
public static class JianpuParser
{
    public const string Example = """
        title=简谱指弹示例
        1=C
        time=4/4
        tempo=84
        1/4 2/4 3/4 5/4 | 6/4 5/4 3/4 2/4 |
        4/4 3/4 2/4 5/4 | 1/1 |
        """;

    private static readonly Regex NotePattern = new(
        @"^(?<acc>[#b♯♭]?)(?<degree>[0-7])(?<oct>[',]*)(?:/(?<den>1|2|4|8|16|32))?(?<dot>\.{0,2})$",
        RegexOptions.CultureInvariant);
    private static readonly int[] MajorScale = [0, 2, 4, 5, 7, 9, 11];

    public static JianpuScore Parse(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) throw new JianpuException("请输入简谱，或载入示例。");
        if (text.Length > 200_000) throw new JianpuException("简谱文本超过 200000 字符，请分段转换。");
        string title = "简谱指弹", body = "";
        int tonic = 60, beats = 4, beatType = 4, tempo = 84;
        bool hasBody = false;
        foreach (string raw in text.Replace("\r", "").Split('\n'))
        {
            string line = raw.Trim().TrimStart('\uFEFF');
            if (line.Length == 0 || line.StartsWith("//")) continue;
            var header = Regex.Match(line, @"^(title|标题|1|time|拍号|tempo|BPM|速度)\s*=\s*(.+)$", RegexOptions.IgnoreCase);
            if (!header.Success)
            {
                hasBody = true;
                body += " " + line;
                continue;
            }
            if (hasBody) throw new JianpuException("调号、拍号、速度等信息须各占一行，放在音符之前；暂不支持曲中转调或变拍。");
            string value = header.Groups[2].Value.Trim();
            switch (header.Groups[1].Value.ToLowerInvariant())
            {
                case "title": case "标题": title = value; break;
                case "1": tonic = ParseTonic(value); break;
                case "time": case "拍号":
                    var meter = Regex.Match(value, @"^(2|3|4|6)/(4|8)$");
                    if (!meter.Success) throw new JianpuException("拍号支持 2/4、3/4、4/4、6/8。");
                    beats = int.Parse(meter.Groups[1].Value);
                    beatType = int.Parse(meter.Groups[2].Value);
                    if (beatType == 8 && beats != 6 || beatType == 4 && beats == 6)
                        throw new JianpuException("拍号支持 2/4、3/4、4/4、6/8。");
                    break;
                default:
                    if (!int.TryParse(value, out tempo) || tempo is < 30 or > 240)
                        throw new JianpuException("速度须为 30–240 BPM（以四分音符计）。");
                    break;
            }
        }
        if (string.IsNullOrWhiteSpace(body)) throw new JianpuException("没有找到旋律音符。");
        body = body.Replace('｜', '|').Replace('’', '\'').Replace('′', '\'').Replace('，', ',');
        body = Regex.Replace(body, @"\|+", " | ");
        var measures = new List<JianpuMeasure>();
        var notes = new List<JianpuNote>();
        int expected = beats * JianpuScore.Quarter * 4 / beatType;
        foreach (string token in body.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
        {
            if (token == "|")
            {
                if (notes.Count > 0) FinishMeasure();
                continue;
            }
            if (token == "-")
            {
                if (notes.Count == 0) throw Error("延音线前须有同小节音符。");
                notes[^1] = notes[^1] with { Duration = notes[^1].Duration + JianpuScore.Quarter };
                continue;
            }
            var match = NotePattern.Match(token);
            if (!match.Success) throw Error($"无法识别“{token}”。音符间用空格；例如 1/4、5'/8、6,/2.、0/4。不确定的音符须先校正。");
            int degree = int.Parse(match.Groups["degree"].Value);
            string octave = match.Groups["oct"].Value, accidental = match.Groups["acc"].Value;
            if (degree == 0 && (octave.Length > 0 || accidental.Length > 0)) throw Error("休止符 0 不能带升降号或八度符号。");
            if (octave.Contains('\'') && octave.Contains(',')) throw Error("同一个音符不能同时升、降八度。");
            int shift = octave.Count(c => c == '\'') - octave.Count(c => c == ',');
            if (Math.Abs(shift) > 2) throw Error("八度符号最多重复两次。");
            int denominator = match.Groups["den"].Success ? int.Parse(match.Groups["den"].Value) : 4;
            int duration = JianpuScore.Quarter * 4 / denominator;
            int dots = match.Groups["dot"].Length;
            if (dots >= 1) duration += duration / 2;
            if (dots == 2) duration = JianpuScore.Quarter * 4 / denominator * 7 / 4;
            int? midi = degree == 0 ? null : tonic + MajorScale[degree - 1] + shift * 12 +
                (accidental is "#" or "♯" ? 1 : accidental is "b" or "♭" ? -1 : 0);
            notes.Add(new JianpuNote(midi, duration));
            if (notes.Count > 2048) throw Error("单小节音符过多，请检查小节线。");
        }
        if (notes.Count > 0) FinishMeasure();
        if (measures.Count == 0) throw new JianpuException("没有找到完整小节。");
        return new JianpuScore(title, tonic, beats, beatType, tempo, measures.AsReadOnly());

        JianpuException Error(string message) => new($"第 {measures.Count + 1} 小节：{message}");
        void FinishMeasure()
        {
            int actual = notes.Sum(n => n.Duration);
            if (actual != expected) throw Error($"时值合计 {actual / 480d:0.###} 拍，应为 {expected / 480d:0.###} 拍（四分音符为一拍）。请修正时值或显式补休止符；不会自动补音。");
            measures.Add(new JianpuMeasure(notes.ToArray()));
            notes.Clear();
            if (measures.Count > 256) throw new JianpuException("一次最多转换 256 小节，请分段转换。");
        }
    }

    private static int ParseTonic(string value)
    {
        var match = Regex.Match(value, @"^([A-Ga-g])([#b♯♭]?)([3-5]?)$");
        if (!match.Success) throw new JianpuException("调号格式如 1=C、1=G、1=Bb；可写 1=C4 明确中音 1 的实际音高。");
        int pc = "C D EF G A B".IndexOf(char.ToUpperInvariant(match.Groups[1].Value[0]));
        int alteration = match.Groups[2].Value is "#" or "♯" ? 1 : match.Groups[2].Value is "b" or "♭" ? -1 : 0;
        int octave = match.Groups[3].Length == 0 ? 4 : int.Parse(match.Groups[3].Value);
        return (octave + 1) * 12 + pc + alteration;
    }
}
