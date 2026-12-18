using System.Text.Json;
using System.IO;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using GuitarToolkit.Core.Notation;

internal static class Program
{
    private static readonly JsonSerializerOptions Json=new(){PropertyNamingPolicy=JsonNamingPolicy.CamelCase,PropertyNameCaseInsensitive=true};
    private static string Root="";
    [STAThread]
    public static int Main(string[] args)
    {
        string Arg(string key,string fallback=""){int i=Array.IndexOf(args,key);return i>=0&&i+1<args.Length?args[i+1]:fallback;}
        Root=Path.GetFullPath(Arg("--root",Environment.CurrentDirectory));
        if(args.Contains("--mcp")){Serve();return 0;}
        try
        {
            string input=Arg("--input");if(input.Length==0)throw new ArgumentException("Use --input image.jpg --root workspace [--draft-output file.json] [--draft-xml file.musicxml] [--tempo 90] [--title name], or --mcp --root workspace.");
            var options=new OfflineScoreOptions{Title=Arg("--title",Path.GetFileNameWithoutExtension(input)),Tempo=int.Parse(Arg("--tempo","90")),Beats=int.Parse(Arg("--beats","4")),BeatType=int.Parse(Arg("--beat-type","4"))};
            var draft=Recognize(input,options);
            string output=Arg("--draft-output");if(output.Length>0)File.WriteAllText(Resolve(output),JsonSerializer.Serialize(draft,Json));
            output=Arg("--draft-xml");if(output.Length>0)File.WriteAllText(Resolve(output),OfflineScoreMusicXml.Export(draft,true));
            Console.WriteLine(JsonSerializer.Serialize(draft,Json));return 0;
        }
        catch(Exception ex){Console.Error.WriteLine(ex.Message);return 1;}
    }
    private static OfflineScoreDraft Recognize(string path,OfflineScoreOptions options)
    {
        path=Resolve(path);if(!new[]{".jpg",".jpeg",".png"}.Contains(Path.GetExtension(path).ToLowerInvariant()))throw new ArgumentException("Offline input supports JPG/JPEG/PNG.");
        if(new FileInfo(path).Length>20*1024*1024)throw new ArgumentException("Image exceeds 20 MB.");
        using var stream=File.OpenRead(path);var frame=BitmapDecoder.Create(stream,BitmapCreateOptions.PreservePixelFormat,BitmapCacheOption.OnLoad).Frames[0];
        if((long)frame.PixelWidth*frame.PixelHeight>12000000)throw new ArgumentException("Image exceeds 12 megapixels; crop into systems first.");
        var converted=new FormatConvertedBitmap(frame,PixelFormats.Gray8,null,0);int width=frame.PixelWidth,height=frame.PixelHeight;var gray=new byte[width*height];converted.CopyPixels(gray,width,0);
        return OfflineTabRecognizer.Recognize(gray,width,height,options);
    }
    private static string Resolve(string path)
    {
        string full=Path.GetFullPath(path,Root),prefix=Path.TrimEndingDirectorySeparator(Root)+Path.DirectorySeparatorChar;
        if(!full.StartsWith(prefix,StringComparison.OrdinalIgnoreCase))throw new ArgumentException("Path must remain inside the configured workspace.");
        for(var d=new DirectoryInfo(Path.GetDirectoryName(full)!);d!=null&&!d.FullName.Equals(Path.TrimEndingDirectorySeparator(Root),StringComparison.OrdinalIgnoreCase);d=d.Parent)
            if(d.Exists&&d.Attributes.HasFlag(FileAttributes.ReparsePoint))throw new ArgumentException("Linked directories are not allowed in MCP paths.");
        if(File.Exists(full)&&File.GetAttributes(full).HasFlag(FileAttributes.ReparsePoint))throw new ArgumentException("Linked files are not allowed.");
        return full;
    }
    private static object Tool(string name,string description,object properties,string[] required,bool readOnly)=>new{name,description,inputSchema=new{type="object",properties,required,additionalProperties=false},annotations=new{readOnlyHint=readOnly,destructiveHint=false,openWorldHint=false}};
    private static void Serve()
    {
        string? line;
        while((line=Console.ReadLine())!=null)
        {
            JsonElement id=default;
            try
            {
                if(line.Length>2000000)throw new ArgumentException("Request too large.");using var doc=JsonDocument.Parse(line);var r=doc.RootElement;
                if(!r.TryGetProperty("id",out id))continue;id=id.Clone();string method=r.GetProperty("method").GetString()!;
                object result=method switch
                {
                    "initialize"=>new{protocolVersion=r.TryGetProperty("params",out var init)&&init.TryGetProperty("protocolVersion",out var protocol)&&new[]{"2024-11-05","2025-03-26","2025-06-18"}.Contains(protocol.GetString())?protocol.GetString():"2025-06-18",capabilities=new{tools=new{}},serverInfo=new{name="guitartoolkit-offline-score",version="1.0.0"}},
                    "ping"=>new{},
                    "tools/list"=>new{tools=new[]{
                        Tool("recognize_guitar_tab","Read a local printed JPG/PNG six-line guitar tab, offline. Returns an unverified, editable draft. Rhythms are inferred; human review is required.",new{path=new{type="string"},title=new{type="string"},tempo=new{type="integer",minimum=20,maximum=300},beats=new{type="integer",minimum=1,maximum=12},beatType=new{type="integer",@enum=new[]{2,4,8,16}},capo=new{type="integer",minimum=0,maximum=12},tuning=new{type="array",items=new{type="integer",minimum=24,maximum=88},minItems=6,maxItems=6}},["path"],true),
                        Tool("validate_score_draft","Check edited fret ranges, unique strings and exact measure durations without changing notes.",new{draft=new{type="object"}},["draft"],true),
                        Tool("export_score_musicxml","Export a reviewed draft under the configured workspace. Refuses to overwrite an existing file. confirmed=true requires the user's score review.",new{draft=new{type="object"},output=new{type="string"},confirmed=new{type="boolean"}},["draft","output","confirmed"],false)}},
                    "tools/call"=>Call(r.GetProperty("params")),
                    _=>throw new ArgumentException("Unsupported MCP method.")
                };
                Console.WriteLine(JsonSerializer.Serialize(new{jsonrpc="2.0",id,result},Json));
            }
            catch(Exception ex){Console.WriteLine(JsonSerializer.Serialize(new{jsonrpc="2.0",id=id.ValueKind==JsonValueKind.Undefined?(object?)null:id,error=new{code=-32602,message=ex.Message}},Json));}
        }
    }
    private static object Call(JsonElement p)
    {
        var a=p.GetProperty("arguments");string name=p.GetProperty("name").GetString()!;object value;
        if(name=="recognize_guitar_tab")value=Recognize(a.GetProperty("path").GetString()!,JsonSerializer.Deserialize<OfflineScoreOptions>(a.GetRawText(),Json)??new());
        else
        {
            var draft=JsonSerializer.Deserialize<OfflineScoreDraft>(a.GetProperty("draft").GetRawText(),Json)??throw new ArgumentException("Invalid draft.");
            if(name=="validate_score_draft"){OfflineScoreMusicXml.Validate(draft);value=new{valid=true,measures=draft.Measures.Count};}
            else if(name=="export_score_musicxml")
            {string xml=OfflineScoreMusicXml.Export(draft,a.GetProperty("confirmed").GetBoolean()),output=Resolve(a.GetProperty("output").GetString()!);if(Path.GetExtension(output).ToLowerInvariant()!=".musicxml")throw new ArgumentException("Output extension must be .musicxml.");using var file=new FileStream(output,FileMode.CreateNew,FileAccess.Write);using var writer=new StreamWriter(file);writer.Write(xml);value=new{output,measures=draft.Measures.Count};}
            else throw new ArgumentException("Unknown tool.");
        }
        return new{content=new[]{new{type="text",text=JsonSerializer.Serialize(value,Json)}},isError=false};
    }
}
