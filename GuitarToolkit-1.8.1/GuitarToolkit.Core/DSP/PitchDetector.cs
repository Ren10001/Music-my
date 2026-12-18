namespace GuitarToolkit.Core.DSP;

/// <summary>
/// FFT/HPS locates candidate fundamentals; normalized time-domain period differences
/// refine them without the frequency bias of interpolating a narrow HPS product peak.
/// </summary>
public class PitchDetector
{
    private readonly int _fftSize;
    private readonly int _sampleRate;

    public PitchDetector(int fftSize = 8192, int sampleRate = 44100)
    {
        if (fftSize < 256 || (fftSize & (fftSize - 1)) != 0) throw new ArgumentOutOfRangeException(nameof(fftSize));
        if (sampleRate < 8000) throw new ArgumentOutOfRangeException(nameof(sampleRate));
        _fftSize = fftSize;
        _sampleRate = sampleRate;
    }

    public float DetectPitch(float[] samples, float gain = 1f)
    {
        if (samples.Length < _fftSize || !float.IsFinite(gain) || gain <= 0) return 0f;

        // Окно Хэннинга → комплексный буфер
        var buf = new ComplexFloat[_fftSize];
        for (int i = 0; i < _fftSize; i++)
        {
            double w = 0.5 * (1.0 - Math.Cos(2.0 * Math.PI * i / (_fftSize - 1)));
            buf[i] = new ComplexFloat(samples[i] * gain * (float)w, 0f);
        }

        Fft.Forward(buf);

        // Амплитудный спектр
        int half = _fftSize / 2;
        float[] spec = new float[half];
        for (int i = 0; i < half; i++)
            spec[i] = buf[i].Magnitude;

        // HPS — 5 гармоник (было 4)
        float[] hps = (float[])spec.Clone();
        for (int h = 2; h <= 5; h++)
            for (int i = 0; i < half / h; i++)
                hps[i] *= spec[i * h];

        // Include low alternate tunings, while preserving the upper guitar range.
        const float minimumFrequency = 50f, maximumFrequency = 1400f;
        int minBin = Math.Max(1, (int)(minimumFrequency * _fftSize / _sampleRate));
        int maxBin = Math.Min((int)(1400f * _fftSize / _sampleRate), half / 5);
        int peak = minBin;
        float peakVal = 0f;

        for (int i = minBin; i < maxBin && i < hps.Length; i++)
        {
            if (hps[i] > peakVal) { peakVal = hps[i]; peak = i; }
        }

        // A pure reference tone has no upper harmonics, so HPS alone may select a
        // subharmonic. Also consider divisors of the strongest spectral peak.
        int spectralMax = Math.Min(half - 2, (int)Math.Ceiling(5 * maximumFrequency * _fftSize / _sampleRate));
        int spectralPeak = minBin;
        double spectralSum = 0;
        for (int i = minBin; i <= spectralMax; i++)
        {
            spectralSum += spec[i];
            if (spec[i] > spec[spectralPeak]) spectralPeak = i;
        }
        if (spec[spectralPeak] <= 1e-8 || spec[spectralPeak] < spectralSum / (spectralMax-minBin+1) * 5) return 0;
        double mean = 0;
        for (int i=0; i<_fftSize; i++) mean += samples[i];
        mean /= _fftSize;
        double binWidth = (double)_sampleRate / _fftSize;
        double bestFrequency = 0, bestError = double.PositiveInfinity;
        int minLag = Math.Max(2, (int)Math.Floor(_sampleRate / maximumFrequency));
        int maxLag = Math.Min(_fftSize/2-2, (int)Math.Ceiling(_sampleRate / minimumFrequency));
        for (int candidate=0; candidate<=5; candidate++)
        {
            double coarse = candidate==0 ? peak*binWidth : spectralPeak*binWidth/candidate;
            if (coarse < minimumFrequency-binWidth || coarse > maximumFrequency+binWidth) continue;
            double period = _sampleRate/coarse;
            int first = Math.Max(minLag,(int)Math.Floor(period*.93)-1);
            int last = Math.Min(maxLag,(int)Math.Ceiling(period*1.07)+1);
            int lag = first;
            double error = double.PositiveInfinity;
            for (int t=first; t<=last; t++)
            {
                double difference = PeriodDifference(samples,t,mean,4);
                if (difference < error) { error=difference; lag=t; }
            }
            if (lag<=minLag || lag>=maxLag) continue;
            // The coarse scan samples every fourth point; refine locally using
            // all PCM samples, keeping the streaming workload bounded.
            int coarseLag=lag;
            error=PeriodDifference(samples,lag,mean);
            for(int t=Math.Max(minLag+1,coarseLag-1); t<=Math.Min(maxLag-1,coarseLag+1); t++)
            {
                double difference=PeriodDifference(samples,t,mean);
                if(difference<error) {error=difference;lag=t;}
            }
            double left=PeriodDifference(samples,lag-1,mean), right=PeriodDifference(samples,lag+1,mean);
            double curvature=left-2*error+right;
            double delta=curvature>1e-12 ? Math.Clamp(.5*(left-right)/curvature,-1,1) : 0;
            double frequency=_sampleRate/(lag+delta);
            // Compare candidates at their fractional period. Comparing integer-lag
            // minima penalizes high notes and can prefer an octave-low multiple.
            double refinedError=FractionalPeriodDifference(samples,lag+delta,mean);
            if (frequency<minimumFrequency || frequency>maximumFrequency || refinedError>.1) continue;
            // Equivalent periods occur at integer multiples. Prefer the shortest
            // sufficiently good period, rather than reporting an octave too low.
            if (refinedError < bestError-.001 || (Math.Abs(refinedError-bestError)<=.001 && frequency>bestFrequency))
            { bestError=refinedError; bestFrequency=frequency; }
        }
        return (float)bestFrequency;
    }

    private double PeriodDifference(float[] samples, int lag, double mean, int stride=1)
    {
        double difference=0, energy=0;
        for(int i=0; i<_fftSize-lag; i+=stride)
        {
            double a=samples[i]-mean, b=samples[i+lag]-mean;
            double d=a-b;
            difference+=d*d; energy+=a*a+b*b;
        }
        return energy>1e-16 ? difference/energy : 1;
    }

    private double FractionalPeriodDifference(float[] samples,double period,double mean)
    {
        int lag=(int)Math.Floor(period);
        double t=period-lag, difference=0,energy=0;
        for(int i=0;i<_fftSize-lag-2;i+=4)
        {
            int j=i+lag;
            double p0=samples[j-1],p1=samples[j],p2=samples[j+1],p3=samples[j+2];
            double b=p1+.5*t*(p2-p0+t*(2*p0-5*p1+4*p2-p3+t*(3*(p1-p2)+p3-p0)))-mean;
            double a=samples[i]-mean,d=a-b;
            difference+=d*d;energy+=a*a+b*b;
        }
        return energy>1e-16?difference/energy:1;
    }
}
