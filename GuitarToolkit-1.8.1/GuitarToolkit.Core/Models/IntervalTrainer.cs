namespace GuitarToolkit.Core.Models;

/// <summary>
/// Определение музыкального интервала.
/// </summary>
public record IntervalInfo(int Semitones, string Name, string ShortName);

/// <summary>
/// Логика тренажёра интервалов: генерация заданий, проверка ответов, статистика.
/// </summary>
public class IntervalTrainer
{
    public static readonly IntervalInfo[] AllIntervals = new[]
    {
        new IntervalInfo(0,  "纯一度",            "1"),
        new IntervalInfo(1,  "小二度",     "小2"),
        new IntervalInfo(2,  "大二度",   "大2"),
        new IntervalInfo(3,  "小三度",      "小3"),
        new IntervalInfo(4,  "大三度",    "大3"),
        new IntervalInfo(5,  "纯四度",     "纯4"),
        new IntervalInfo(6,  "三全音",            "三全音"),
        new IntervalInfo(7,  "纯五度",     "纯5"),
        new IntervalInfo(8,  "小六度",      "小6"),
        new IntervalInfo(9,  "大六度",    "大6"),
        new IntervalInfo(10, "小七度",     "小7"),
        new IntervalInfo(11, "大七度",   "大7"),
        new IntervalInfo(12, "纯八度",            "8"),
    };

    private readonly Random _rng = new();

    // Текущее задание
    public int CurrentBaseSemitone { get; private set; }
    public int CurrentIntervalIndex { get; private set; }
    public IntervalInfo CurrentInterval => AllIntervals[CurrentIntervalIndex];

    // Статистика
    public int TotalAnswers { get; private set; }
    public int CorrectAnswers { get; private set; }
    public float Accuracy => TotalAnswers > 0 ? (float)CorrectAnswers / TotalAnswers * 100f : 0f;

    // Настройки
    public bool IncludeUnison { get; set; } = false;
    public int MaxSemitones { get; set; } = 12; // 7 = до квинты, 12 = все

    /// <summary>
    /// Генерирует новое задание. Возвращает частоты двух нот.
    /// </summary>
    public (float Freq1, float Freq2) GenerateQuestion()
    {
        // Случайная базовая нота в гитарном диапазоне (E2=82Hz .. E4=330Hz)
        // MIDI 40 (E2) .. 64 (E4)
        int baseMidi = _rng.Next(40, 60);
        CurrentBaseSemitone = baseMidi;

        // Случайный интервал
        int minInterval = IncludeUnison ? 0 : 1;
        int maxSemitones = Math.Clamp(MaxSemitones, 1, 12);
        CurrentIntervalIndex = _rng.Next(minInterval, maxSemitones + 1);

        float freq1 = MidiToFreq(baseMidi);
        float freq2 = MidiToFreq(baseMidi + CurrentInterval.Semitones);

        return (freq1, freq2);
    }

    /// <summary>
    /// Проверить ответ. Возвращает true если правильно.
    /// </summary>
    public bool CheckAnswer(int semitones)
    {
        TotalAnswers++;
        bool correct = semitones == CurrentInterval.Semitones;
        if (correct) CorrectAnswers++;
        return correct;
    }

    /// <summary>
    /// Сброс статистики.
    /// </summary>
    public void ResetStats()
    {
        TotalAnswers = 0;
        CorrectAnswers = 0;
    }

    private static float MidiToFreq(int midi)
    {
        return 440f * MathF.Pow(2f, (midi - 69) / 12f);
    }
}
