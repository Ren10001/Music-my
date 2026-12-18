using GuitarToolkit.Core.DSP;
using GuitarToolkit.Core.Services;
using Xunit;

namespace GuitarToolkit.Tests;

public class TunerAccuracyTests
{
    // Independent equal-tempered reference frequencies, E2 through E4.
    private static readonly double[] Standard = [82.4068892282,110,146.8323839587,195.9977179909,246.9416506281,329.6275569129];
    public static IEnumerable<object[]> PitchCases()
    {
        foreach(int rate in new[]{44100,48000})
        foreach(double frequency in Standard.Concat(new[]{65.4063913251,73.4161919794,440,1318.5102276515}))
        foreach(int timbre in new[]{0,1,2,3})
            yield return [rate,frequency,timbre];
    }

    [Theory]
    [MemberData(nameof(PitchCases))]
    public void DetectsExactAndDetunedTonesWithinOneCent(int rate,double frequency,int timbre)
    {
        var detector=new PitchDetector(sampleRate:rate);
        foreach(double detuning in new[]{-35d,-5d,0d,5d,35d})
        {
            double actual=frequency*Math.Pow(2,detuning/1200);
            float detected=detector.DetectPitch(Tone(actual,rate,8192,timbre));
            Assert.True(detected>0,$"No pitch: {actual:F5} Hz, {rate}, timbre {timbre}");
            double error=1200*Math.Log2(detected/actual);
            Assert.True(Math.Abs(error)<1,$"{actual:F5} Hz -> {detected:F5} Hz; error {error:F3} cents, {rate}, timbre {timbre}");
        }
    }

    [Theory]
    [InlineData(44100,2048)][InlineData(48000,2048)]
    [InlineData(44100,1013)][InlineData(48000,256)]
    public void StreamingSixStringsRemainAccurateAcrossBufferSizes(int rate,int chunkSize)
    {
        var tuner=new TunerEngine(sampleRate:rate){StableThreshold=1};
        foreach(double frequency in Standard)
        {
            tuner.Reset();
            var signal=Tone(frequency,rate,8192*3,1);
            Feed(tuner,signal,chunkSize);
            Assert.InRange(Math.Abs(1200*Math.Log2(tuner.CurrentFrequency/frequency)),0,.5);
            Assert.InRange(Math.Abs(tuner.CurrentCents),0,.5);
            Assert.NotEqual("—",tuner.CurrentNote);
            Feed(tuner,new float[8192*2],chunkSize);
            Assert.Equal(0,tuner.CurrentFrequency);
            Assert.Equal(0,tuner.CurrentCents);
            Assert.Equal("—",tuner.CurrentNote);
        }
    }

    [Theory]
    [InlineData(432,108)][InlineData(440,110)][InlineData(442,110.5)]
    public void A4CalibrationChangesTargetWithoutBiasingMeasuredHertz(int reference,double frequency)
    {
        var tuner=new TunerEngine{ReferenceA=reference,StableThreshold=1};
        Feed(tuner,Tone(frequency,44100,8192*3,0),2048);
        Assert.InRange(Math.Abs(tuner.CurrentFrequency-frequency),0,.01);
        Assert.InRange(Math.Abs(tuner.CurrentCents),0,.1);
    }

    [Fact]
    public void NoiseAndSilenceCannotRetainAStaleTunedReading()
    {
        var tuner=new TunerEngine{StableThreshold=1};
        Feed(tuner,Tone(110,44100,8192*3,1),2048);
        Assert.InRange(tuner.CurrentFrequency,109.99f,110.01f);
        var random=new Random(7);
        Feed(tuner,Enumerable.Range(0,8192*2).Select(_=>(float)(random.NextDouble()-.5)).ToArray(),2048);
        Assert.Equal(0,tuner.CurrentFrequency);
        var detector=new PitchDetector();
        Assert.Equal(0,detector.DetectPitch(new float[8192]));
        Assert.Equal(0,detector.DetectPitch(Enumerable.Repeat(.1f,8192).ToArray()));
    }

    private static void Feed(TunerEngine tuner,float[] samples,int size)
    {
        for(int i=0;i<samples.Length;i+=size)
        {int count=Math.Min(size,samples.Length-i);tuner.ProcessSamples(samples[i..(i+count)],count);}
    }

    private static float[] Tone(double frequency,int rate,int count,int timbre)
    {
        var result=new float[count];var random=new Random(17);
        for(int i=0;i<count;i++)
        {
            double p=2*Math.PI*frequency*i/rate+.37;
            double signal=timbre switch
            {
                0=>Math.Sin(p),
                1=>Math.Sin(p)+.5*Math.Sin(2*p)+.25*Math.Sin(3*p)+.125*Math.Sin(4*p),
                2=>.08*Math.Sin(p)+Math.Sin(2*p)+.4*Math.Sin(3*p)+.2*Math.Sin(4*p),
                _=>.75*Math.Sin(2*p)+.5*Math.Sin(3*p)+.25*Math.Sin(4*p)
            };
            double noise=timbre>=2?.006*(2*random.NextDouble()-1):0;
            result[i]=(float)(.2*Math.Exp(-1.4*i/rate)*signal+noise+(timbre>=2?.04:0));
        }
        return result;
    }
}
