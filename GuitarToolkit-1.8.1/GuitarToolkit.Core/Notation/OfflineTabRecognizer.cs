using System.IO.Compression;

namespace GuitarToolkit.Core.Notation;

/// <summary>Local, deterministic OMR for horizontal printed six-line guitar tabs.
/// Digit descriptors are bundled; rhythm from spacing is always an editable draft.</summary>
public static class OfflineTabRecognizer
{
    private sealed record Template(int Digit,float Aspect,byte[] Pixels);
    private static readonly Lazy<Template[]> Templates=new(LoadTemplates);
    private static Template[] LoadTemplates()
    {
        using var input=typeof(OfflineTabRecognizer).Assembly.GetManifestResourceStream("GuitarToolkit.Core.Notation.Assets.fret-digits.bin.gz")??throw new InvalidOperationException("缺少离线品位识别模型。");
        using var zip=new GZipStream(input,CompressionMode.Decompress);using var reader=new BinaryReader(zip);
        if(new string(reader.ReadChars(4))!="GTD1")throw new InvalidDataException("离线模型格式错误。");
        return Enumerable.Range(0,reader.ReadInt32()).Select(_=>new Template(reader.ReadByte(),reader.ReadSingle(),reader.ReadBytes(384))).ToArray();
    }
    public static OfflineScoreDraft Recognize(byte[] gray,int width,int height,OfflineScoreOptions options,CancellationToken cancellation=default)
    {
        if(width<300||height<150||width>4000||height>8000||(long)width*height>12000000||gray.Length!=(long)width*height)throw new JianpuException("图片尺寸不适合识别；请使用清晰、裁正的 JPG／PNG，单页不超过 1200 万像素。");
        if(options.Beats<1||options.Beats>12||!new[]{2,4,8,16}.Contains(options.BeatType)||options.Tempo<20||options.Tempo>300||options.Capo<0||options.Capo>12||options.Tuning is not {Length:6}||options.Tuning.Any(n=>n<24||n>88))throw new JianpuException("请检查拍号、速度、变调夹与六弦定弦。");
        var draft=new OfflineScoreDraft{Options=options,Width=width,Height=height};
        draft.Warnings.Add("本机离线识别初稿：必须逐小节校对。节奏由音符间距推定，不能代替五线谱节奏核对。");
        draft.Warnings.Add("暂不自动还原连音、独立低音延音、扫弦方向、装饰音、反复记号及和弦图；没有把这些内容伪装成已识别。");
        draft.Warnings.Add("标题、速度、拍号、变调夹和定弦采用你填写的设置，请对照原图确认；只识别本张图片，不会补出其他页。");
        var lines=new List<double>();
        for(int y=0;y<height;y++)
        {
            cancellation.ThrowIfCancellationRequested();int count=0;for(int x=0;x<width;x++)if(gray[y*width+x]<246)count++;
            if(count<width*.6)continue;int first=y,last=y;
            while(y+1<height){count=0;for(int x=0;x<width;x++)if(gray[(y+1)*width+x]<246)count++;if(count<width*.6)break;last=++y;}
            lines.Add((first+last)/2d);
        }
        int system=0;
        for(int lineIndex=0;lineIndex+5<lines.Count;lineIndex++)
        {
            var tab=lines.Skip(lineIndex).Take(6).ToArray();var spaces=tab.Zip(tab.Skip(1),(a,b)=>b-a).ToArray();
            if(spaces.Min()<5||spaces.Max()-spaces.Min()>2.1)continue;
            double gap=spaces.Average();var staff=lines.Take(lineIndex).Where(y=>y<tab[0]-gap*2).TakeLast(5).ToArray();
            if(staff.Length==5&&staff.Zip(staff.Skip(1),(a,b)=>b-a).Max()>gap*1.2)staff=[];
            int top=Math.Max(0,(int)(tab[0]-gap*.65)),bottom=Math.Min(height-1,(int)(tab[5]+gap*.65));
            int bandHeight=bottom-top+1;var clean=new byte[width*bandHeight];Array.Copy(gray,top*width,clean,0,clean.Length);
            foreach(double line in tab)for(int y=(int)Math.Round(line)-1;y<=(int)Math.Round(line)+1;y++)
            {
                if(y<top||y>bottom)continue;int x=0,offset=(y-top)*width;
                while(x<width){if(clean[offset+x]>=246){x++;continue;}int start=x;while(x<width&&clean[offset+x]<246)x++;if(x-start>=gap*1.8)Array.Fill(clean,(byte)255,offset+start,x-start);}
            }
            var bars=new List<int>();
            for(int x=0;x<width;x++)
            {
                int count=0;for(int y=(int)tab[0]+2;y<(int)tab[5]-1;y++)if(gray[y*width+x]<180)count++;
                bool bar=count>(tab[5]-tab[0]-3)*.82;
                if(bar&&staff.Length==5)
                {int good=0,total=(int)Math.Round(staff[4])-(int)Math.Round(staff[0])+1;for(int y=(int)Math.Round(staff[0]);y<=(int)Math.Round(staff[4]);y++)if(Enumerable.Range(Math.Max(0,x-1),Math.Min(width-1,x+1)-Math.Max(0,x-1)+1).Any(xx=>gray[y*width+xx]<190))good++;bar=good>total*.8;}
                if(bar&&(bars.Count==0||x-bars[^1]>3))bars.Add(x);
            }
            if(bars.Count<2)continue;
            // Remove true barlines and long strum-arrow shafts, not stacks of digits.
            for(int x=0;x<width;x++)
            {
                int run=0,longest=0;for(int y=0;y<bandHeight;y++){run=clean[y*width+x]<160?run+1:0;longest=Math.Max(longest,run);}
                if(longest<gap*2.8&&!bars.Any(b=>Math.Abs(b-x)<=1))continue;
                for(int yy=0;yy<bandHeight;yy++)for(int xx=Math.Max(0,x-1);xx<=Math.Min(width-1,x+1);xx++)clean[yy*width+xx]=255;
            }
            foreach(double line in tab)for(int dy=-1;dy<=1;dy++)
            {int y=(int)Math.Round(line)-top+dy;if(y<1||y>=bandHeight-1)continue;for(int x=0;x<width;x++)if(clean[(y-1)*width+x]<170&&clean[(y+1)*width+x]<170&&clean[y*width+x]>=170)clean[y*width+x]=0;}
            foreach(double line in tab)for(int dy=-1;dy<=1;dy++)
            {
                int y=(int)Math.Round(line)-top+dy;if(y<3||y>=bandHeight-3)continue;
                for(int x=0;x<width;x++)if(clean[y*width+x]>=170&&gray[(y+top)*width+x]<170)
                    for(int up=1;up<=3;up++)for(int down=1;down<=3;down++)if(up+down<=4&&clean[(y-up)*width+x]<170&&clean[(y+down)*width+x]<170)clean[y*width+x]=0;
            }
            var seen=new bool[clean.Length];var digits=new List<OfflineScoreNote>();var queue=new Queue<int>();
            for(int p=0;p<clean.Length;p++)
            {
                if(seen[p]||clean[p]>=170)continue;cancellation.ThrowIfCancellationRequested();
                queue.Enqueue(p);seen[p]=true;int x0=p%width,x1=x0,y0=p/width,y1=y0;
                while(queue.TryDequeue(out int pos))
                {
                    int x=pos%width,y=pos/width;x0=Math.Min(x0,x);x1=Math.Max(x1,x);y0=Math.Min(y0,y);y1=Math.Max(y1,y);
                    for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int nx=x+dx,ny=y+dy;if(nx<0||nx>=width||ny<0||ny>=bandHeight)continue;int next=ny*width+nx;if(!seen[next]&&clean[next]<170){seen[next]=true;queue.Enqueue(next);}}
                }
                int bw=x1-x0+1,bh=y1-y0+1;
                if(bh<gap*.5||bh>gap*1.35||bw<2||bw>gap*1.4||x0<bars[0]+gap*2)continue;
                double cy=top+(y0+y1)/2d;int s=Enumerable.Range(0,6).MinBy(i=>Math.Abs(tab[i]-cy));if(Math.Abs(tab[s]-cy)>gap*.4)continue;
                var feature=Resize(clean,width,x0,y0,bw,bh);var costs=Enumerable.Repeat(double.PositiveInfinity,10).ToArray();
                var staffCosts=Enumerable.Range(0,10).Select(d=>staff.Length==5?.08*(1-HeadScore(gray,width,height,(x0+x1)/2d,options.Tuning[s]+options.Capo+d,staff)):0).ToArray();
                foreach(var model in Templates.Value)
                {
                    double sum=0;for(int i=0;i<384;i++){double d=(feature[i]-model.Pixels[i])/255d;sum+=d*d;}
                    double cost=sum/384+.07*Math.Abs((double)bw/bh-model.Aspect)+staffCosts[model.Digit];costs[model.Digit]=Math.Min(costs[model.Digit],cost);
                }
                int digit=Enumerable.Range(0,10).MinBy(i=>costs[i]);double best=costs[digit];if(best>(staff.Length==5?.19:.13))continue;
                double margin=costs.Where((_,i)=>i!=digit).Min()-best;
                digits.Add(new(){String=s+1,Fret=digit,Confidence=Math.Clamp(1-best*4-Math.Max(0,.015-margin)*8,0,1),X=x0,Y=top+y0,Width=bw,Height=bh});
            }
            // Combine adjacent printed digits into multi-digit frets.
            foreach(int s in Enumerable.Range(1,6))
            {
                var row=digits.Where(n=>n.String==s).OrderBy(n=>n.X).ToArray();
                for(int n=1;n<row.Length;n++)if(row[n].X-(row[n-1].X+row[n-1].Width)<=gap*.25&&row[n].X>row[n-1].X)
                {row[n-1].Fret=row[n-1].Fret*10+row[n].Fret;row[n-1].Width=row[n].X+row[n].Width-row[n-1].X;row[n-1].Confidence=Math.Min(row[n-1].Confidence,row[n].Confidence);digits.Remove(row[n]);}
            }
            for(int bar=0;bar<bars.Count-1;bar++)
            {
                var measure=new OfflineScoreMeasure{Number=draft.Measures.Count+1,System=system,Left=bars[bar],Right=bars[bar+1],Top=staff.Length==5?Math.Max(0,(int)(staff[0]-gap*3)):top,Bottom=bottom};
                foreach(var n in digits.Where(n=>n.X>bars[bar]+2&&n.X+n.Width<bars[bar+1]-2).OrderBy(n=>n.X+n.Width/2))
                {
                    int center=n.X+n.Width/2;var e=measure.Events.LastOrDefault();
                    if(e==null||Math.Abs(center-e.X)>gap*.55){e=new(){X=center};measure.Events.Add(e);}e.Notes.Add(n);
                }
                InferRhythm(measure,options.Beats*1920/options.BeatType,gap);
                draft.Measures.Add(measure);
            }
            system++;lineIndex+=5;
        }
        if(draft.Measures.Count==0)throw new JianpuException("未找到清晰的六线谱。请将图片裁正、裁掉大块空白并保留整行六根横线；纯五线谱、手写谱和严重倾斜照片目前不支持。");
        int uncertain=draft.Measures.Sum(m=>m.Events.Sum(e=>e.Notes.Count(n=>n.Confidence<.7||n.Fret>24)));
        draft.Warnings.Add($"检测到 {system} 行六线谱、{draft.Measures.Count} 个小节、{draft.Measures.Sum(m=>m.Events.Sum(e=>e.Notes.Count))} 个弦位；{uncertain} 个低置信度品位已标记。漏检内容仍可能存在，请逐小节核对。");
        return draft;
    }
    private static double HeadScore(byte[] gray,int width,int height,double x,int soundingMidi,double[] staff)
    {
        int written=soundingMidi+12;int[] steps=[0,0,1,1,2,3,3,4,4,5,5,6];int di=(written/12-1)*7+steps[written%12];double gap=(staff[4]-staff[0])/4,y=staff[4]-(di-30)*gap/2;int total=0,ink=0;
        for(int yy=(int)Math.Round(y)-2;yy<=(int)Math.Round(y)+2;yy++)
        {if(yy<0||yy>=height||staff.Any(line=>Math.Abs(yy-line)<.8))continue;for(int xx=(int)Math.Round(x)-4;xx<=(int)Math.Round(x)+4;xx++){if(xx<0||xx>=width)continue;total++;if(gray[yy*width+xx]<170)ink++;}}
        return total==0?0:(double)ink/total;
    }
    private static byte[] Resize(byte[] image,int stride,int x,int y,int width,int height)
    {
        var output=new byte[384];
        for(int yy=0;yy<24;yy++)for(int xx=0;xx<16;xx++)
        {
            double fx=Math.Clamp((xx+.5)*width/16-.5,0,width-1),fy=Math.Clamp((yy+.5)*height/24-.5,0,height-1);int ix=(int)fx,iy=(int)fy;double dx=fx-ix,dy=fy-iy;
            double v=image[(y+iy)*stride+x+ix]*(1-dx)*(1-dy)+image[(y+iy)*stride+x+Math.Min(width-1,ix+1)]*dx*(1-dy)+image[(y+Math.Min(height-1,iy+1))*stride+x+ix]*(1-dx)*dy+image[(y+Math.Min(height-1,iy+1))*stride+x+Math.Min(width-1,ix+1)]*dx*dy;
            output[yy*16+xx]=(byte)Math.Clamp(255-v,0,255);
        }
        return output;
    }
    private static void InferRhythm(OfflineScoreMeasure measure,int ticks,double gap)
    {
        int n=measure.Events.Count,total=ticks/30;if(n==0||n>128||total>768)return;
        var gaps=measure.Events.Select((e,i)=>i+1<n?measure.Events[i+1].X-e.X:Math.Max(gap,measure.Right-e.X-gap*.25)).Select(x=>(double)x).ToArray();
        double median=gaps.Order().ElementAt(n/2),baseScale=median/Math.Sqrt((double)ticks/n),best=double.PositiveInfinity;int[]? durations=null;
        int[] allowed=OfflineScoreMusicXml.Rhythms.Keys.Order().ToArray();
        for(int trial=0;trial<=32;trial++)
        {
            double scale=baseScale*(.7+trial*.025);var cost=new double[n+1,total+1];var back=new int[n+1,total+1];
            for(int i=0;i<=n;i++)for(int t=0;t<=total;t++)cost[i,t]=double.PositiveInfinity;cost[0,0]=0;
            for(int i=0;i<n;i++)for(int t=0;t<=total;t++)if(double.IsFinite(cost[i,t]))foreach(int d in allowed)
            {int next=t+d/30;if(next>total)continue;double error=(gaps[i]-scale*Math.Sqrt(d))/Math.Max(1,median);double score=cost[i,t]+error*error+(OfflineScoreMusicXml.Rhythms[d].Dots>0?.06:0);if(score<cost[i+1,next]){cost[i+1,next]=score;back[i+1,next]=d;}}
            if(cost[n,total]>=best)continue;best=cost[n,total];var candidate=new int[n];int pos=total;
            for(int i=n;i>0;i--){candidate[i-1]=back[i,pos];pos-=candidate[i-1]/30;}durations=candidate;
        }
        for(int i=0;i<n;i++)measure.Events[i].Duration=durations?[i]??240;
    }
}
