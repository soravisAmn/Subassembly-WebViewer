// รัน subassembly ที่คอมไพล์แล้ว ตามลำดับเดียวกับ Civil 3D:
//   GetLogicalNames -> GetInputParameters -> GetOutputParameters -> (กำหนดค่า parameter / target) -> Draw
// แล้วเก็บ points / links / shapes / RecordError / Console output ส่งกลับให้เว็บ

using System.Diagnostics;
using System.Reflection;
using System.Text.Json;
using Autodesk.Civil;
using Autodesk.Civil.Runtime;
using SA.Shim;

public class WorldInput
{
    public List<SurfacePt>? Surface { get; set; }
    public bool SurfaceAssigned { get; set; } = true;
    public bool ExtendEnds { get; set; } = true;
    public bool LayoutMode { get; set; }
    public double OriginElevation { get; set; } = 100.0;
    public double Station { get; set; } = 0.0;
}

public record SurfacePt(double X, double Y);

// จุดผลลัพธ์: X/Y เทียบ origin ของ subassembly (AssemblyService แปลงเป็นพิกัดบนจอให้)
// Sites = บรรทัดในไฟล์ของผู้ใช้ที่เรียก Points.Add (ในสุดก่อน) — null เมื่อไม่ได้เก็บ
public record OutPt(double X, double Y, string[] Codes, CallSite[]? Sites = null);

public class ParamDef
{
    public required string Name { get; init; }
    public required string Kind { get; init; }     // long | double | string | bool
    public object? Default { get; init; }
    public string? DisplayName { get; init; }
    public string? Description { get; init; }
}

public class TargetDef
{
    public required string Name { get; init; }
    public required string Type { get; init; }
    public string? DisplayName { get; init; }
    public bool Assigned { get; init; }
    public bool Supported { get; init; }
}

public class RunOutput
{
    public string ClassName { get; set; } = "";
    public List<ParamDef> Params { get; } = new();
    public List<TargetDef> Targets { get; } = new();
    public List<OutPt> Points { get; set; } = new();
    public List<object> Links { get; } = new();
    public List<object> Shapes { get; } = new();
    public List<SimIssue> Issues { get; set; } = new();
    public List<string> Log { get; } = new();
    public object? Exception { get; set; }
    public string? Stage { get; set; }
    public double RunMs { get; set; }
}

public class SubassemblyRunner
{
    private readonly object _gate = new();
    // RunGuard หยุดโค้ดที่ใช้เวลาเกิน GuardLimit (เช็คที่ต้น loop/method ที่แทรกไว้ตอนคอมไพล์)
    // Timeout เป็นด่านสุดท้ายสำหรับโค้ดที่ค้างในจุดที่ไม่มีจุดตรวจ เช่น Thread.Sleep
    private static readonly TimeSpan GuardLimit = TimeSpan.FromSeconds(3);
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(6);

    // โหมดไฟล์เดียว: origin อยู่ที่ offset 0, ระดับ OriginElevation; surface กำหนดเทียบ origin
    public RunOutput Run(Type type, Dictionary<string, JsonElement>? values, WorldInput w)
    {
        var world = new SimWorld
        {
            Surface = (w.Surface ?? new()).Select(p => (p.X, w.OriginElevation + p.Y)).OrderBy(p => p.Item1).ToList(),
            SurfaceAssigned = w.SurfaceAssigned,
            ExtendEnds = w.ExtendEnds,
            LayoutMode = w.LayoutMode,
            Station = w.Station
        };
        return Run(type, values, world, 0.0, w.OriginElevation, w.OriginElevation);
    }

    // originOffset / originElevation = ตำแหน่งจริงของจุดเกาะ (origin) ของ subassembly ตัวนี้
    // baselineElevation = ระดับจริงของแกน assembly (alignment อยู่ที่ offset 0)
    // sites = เก็บบรรทัดที่เรียก Points / Links / Shapes.Add (ดู CallSites ในตัวจำลอง)
    public RunOutput Run(Type type, Dictionary<string, JsonElement>? values, SimWorld world,
                         double originOffset, double originElevation, double baselineElevation, bool sites = true)
    {
        lock (_gate)
        {
            var cs = new CorridorState(world, originOffset, originElevation)
            {
                CurrentAssemblyOffset = 0.0,
                CurrentAssemblyElevation = 0.0,
                CurrentSubassemblyOffset = originOffset,
                CurrentSubassemblyElevation = originElevation - baselineElevation
            };
            var output = new RunOutput { ClassName = type.FullName ?? type.Name };

            var log = new StringWriter();
            var oldOut = Console.Out;
            var listener = new TextWriterTraceListener(log);
            var sw = Stopwatch.StartNew();

            Console.SetOut(log);
            Trace.Listeners.Add(listener);
            string? guardTripped = null, guardStack = null;
            try
            {
                var task = Task.Run(() =>
                {
                    SimHost.Current = cs;
                    CallSites.Enabled = sites;
                    RunGuard.Begin(GuardLimit);
                    try
                    {
                        object inst = Activator.CreateInstance(type)!;

                        output.Stage = "GetLogicalNames";
                        Call(inst, "GetLogicalNames");
                        int targetCount = cs.ParamsLong.Count;

                        output.Stage = "GetInputParameters";
                        Call(inst, "GetInputParameters");
                        output.Stage = "GetOutputParameters";
                        Call(inst, "GetOutputParameters");

                        CollectDefs(cs, targetCount, output);
                        ApplyValues(cs, targetCount, values);
                        AssignTargets(cs, targetCount, world, output);

                        output.Stage = "Draw";
                        Call(inst, "Draw");
                        output.Stage = null;
                    }
                    finally
                    {
                        guardTripped = RunGuard.Tripped;
                        guardStack = RunGuard.TrippedStack;
                        RunGuard.End();
                        CallSites.Enabled = false;
                    }
                });

                if (!task.Wait(Timeout))
                {
                    output.Exception = new { type = "Timeout", message = $"the code ran for more than {Timeout.TotalSeconds:0} seconds in stage {output.Stage} and could not be stopped (stuck where there is no loop, e.g. Thread.Sleep?): if the web app gets slow, close the run-viewer window and open it again", stack = "" };
                }
                else if (guardTripped == "timeout")
                {
                    // โค้ดอาจ catch exception ไว้เอง (เช่น catch (Exception) ใน Draw) จึงรายงานจาก flag แทน
                    output.Exception = new { type = "Timeout", message = $"the code ran for more than {GuardLimit.TotalSeconds:0} seconds in stage {output.Stage ?? "Draw"}: probably a loop that never ends; the web app stopped the run", stack = UserStack(guardStack) };
                }
                else if (guardTripped == "stack")
                {
                    output.Exception = new { type = "StackOverflow", message = $"calls nested too deep in stage {output.Stage ?? "Draw"} (endless recursion?): the web app stopped before the stack overflowed", stack = UserStack(guardStack) };
                }
            }
            catch (AggregateException ae)
            {
                var e = ae.InnerException is TargetInvocationException tie && tie.InnerException != null ? tie.InnerException : ae.InnerException ?? ae;
                if (e is ViewerTimeoutException)
                    output.Exception = new { type = "Timeout", message = e.Message + $" (stage {output.Stage})", stack = UserStack(guardStack ?? e.StackTrace) };
                else if (e is InsufficientExecutionStackException)
                    output.Exception = new { type = "StackOverflow", message = $"calls nested too deep in stage {output.Stage} (endless recursion?): the web app stopped before the stack overflowed", stack = UserStack(guardStack ?? e.StackTrace) };
                else
                    output.Exception = new { type = e.GetType().Name, message = e.Message, stack = UserStack(e) };
            }
            finally
            {
                Console.Out.Flush();
                Console.SetOut(oldOut);
                Trace.Listeners.Remove(listener);
            }

            output.RunMs = sw.Elapsed.TotalMilliseconds;
            output.Issues = cs.Issues.ToList();
            output.Log.AddRange(log.ToString().Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Length > 0));
            // Civil 3D 2027 (round 18 finding): a subassembly that calls RecordError in Layout mode (any level, even AsWarning)
            // is not drawn in the assembly: Civil 3D shows a red line instead of its points, links and shapes.
            // The simulator does the same (no geometry + a Severe message) so the web shows the problem before Civil 3D does.
            if (world.LayoutMode && cs.Issues.Count > 0)
            {
                output.Issues.Insert(0, new SimIssue { Error = "RecordErrorInLayoutMode", Level = "Severe", Source = "SA Drawing Studio",
                    Message = $"the code called RecordError in Layout mode ({cs.Issues.Count}×, first: \"{cs.Issues[0].Message}\"): Civil 3D does not draw this subassembly in the assembly, it shows a red line instead; record errors only when Mode is not Layout" });
                return output;
            }
            CollectGeometry(cs, output);
            return output;
        }
    }

    private static void Call(object inst, string name)
    {
        var m = inst.GetType().GetMethod(name, BindingFlags.Public | BindingFlags.Instance, Type.EmptyTypes);
        if (m == null) return;
        try { m.Invoke(inst, null); }
        catch (TargetInvocationException e) when (e.InnerException != null)
        {
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(e.InnerException).Throw();
        }
    }

    // parameter ที่เพิ่มใน GetLogicalNames (ParamsLong ลำดับแรกๆ) คือ target ไม่ใช่ input
    private static void CollectDefs(CorridorState cs, int targetCount, RunOutput o)
    {
        int i = 0;
        foreach (var p in cs.ParamsLong)
        {
            if (i++ < targetCount) continue;
            o.Params.Add(new ParamDef { Name = p.Key, Kind = "long", Default = p.DefaultValue, DisplayName = p.DisplayName, Description = p.Description });
        }
        foreach (var p in cs.ParamsDouble)
            o.Params.Add(new ParamDef { Name = p.Key, Kind = "double", Default = p.DefaultValue, DisplayName = p.DisplayName, Description = p.Description });
        foreach (var p in cs.ParamsString)
            o.Params.Add(new ParamDef { Name = p.Key, Kind = "string", Default = p.DefaultValue, DisplayName = p.DisplayName, Description = p.Description });
        foreach (var p in cs.ParamsBool)
            o.Params.Add(new ParamDef { Name = p.Key, Kind = "bool", Default = p.DefaultValue, DisplayName = p.DisplayName, Description = p.Description });
    }

    private static void ApplyValues(CorridorState cs, int targetCount, Dictionary<string, JsonElement>? values)
    {
        if (values == null) return;
        int i = 0;
        foreach (var p in cs.ParamsLong)
        {
            if (i++ < targetCount) continue;
            if (values.TryGetValue(p.Key, out var v) && TryNumber(v, out double d)) p.Value = (long)Math.Round(d);
        }
        foreach (var p in cs.ParamsDouble)
            if (values.TryGetValue(p.Key, out var v) && TryNumber(v, out double d)) p.Value = d;
        foreach (var p in cs.ParamsString)
            if (values.TryGetValue(p.Key, out var v)) p.Value = v.ValueKind == JsonValueKind.String ? v.GetString() : v.ToString();
        foreach (var p in cs.ParamsBool)
            if (values.TryGetValue(p.Key, out var v) && (v.ValueKind == JsonValueKind.True || v.ValueKind == JsonValueKind.False)) p.Value = v.GetBoolean();
    }

    private static bool TryNumber(JsonElement v, out double d)
    {
        d = 0;
        if (v.ValueKind == JsonValueKind.Number) { d = v.GetDouble(); return true; }
        if (v.ValueKind == JsonValueKind.String && double.TryParse(v.GetString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out d)) return true;
        return false;
    }

    private static void AssignTargets(CorridorState cs, int targetCount, SimWorld world, RunOutput o)
    {
        for (int i = 0; i < targetCount; i++)
        {
            var p = cs.ParamsLong[i];
            var type = Enum.IsDefined(typeof(ParamLogicalNameType), (int)p.Value) ? ((ParamLogicalNameType)(int)p.Value).ToString() : $"Unknown({p.Value})";
            bool assigned = false, supported = true;
            switch ((ParamLogicalNameType)(int)p.Value)
            {
                case ParamLogicalNameType.Surface:
                    if (world.SurfaceAssigned && world.Surface.Count >= 2)
                    {
                        cs.ParamsSurface.Add(p.Key, SimWorld.SurfaceId);
                        assigned = true;
                    }
                    break;
                case ParamLogicalNameType.Alignment:
                    cs.ParamsAlignment.Add(p.Key, SimWorld.AlignmentId); assigned = true; break;
                case ParamLogicalNameType.Profile:
                    cs.ParamsProfile.Add(p.Key, SimWorld.ProfileId); assigned = true; break;
                default:
                    supported = false; break;
            }
            o.Targets.Add(new TargetDef { Name = p.Key, Type = type, DisplayName = p.DisplayName, Assigned = assigned, Supported = supported });
        }
    }

    private static void CollectGeometry(CorridorState cs, RunOutput o)
    {
        foreach (var p in cs.Points)
            o.Points.Add(new OutPt(p.Offset, p.Elevation, p.Codes.ToArray(), CallSites.Of(p)));
        foreach (var l in cs.Links)
            o.Links.Add(new { pts = l.Points.Select(p => p.Index).ToArray(), codes = l.Codes.ToArray(), sites = CallSites.Of(l) });
        foreach (var s in cs.Shapes)
        {
            // Fill outline exactly as Civil 3D builds it (links walked in the order given, see ShapeWalk)
            var (outline, chained) = ShapeWalk.Walk(s);
            int[]? polygon = outline.Count >= 3 ? outline.Select(p => p.Index).ToArray() : null;
            o.Shapes.Add(new { links = s.Links.Select(l => l.Index).ToArray(), codes = s.Codes.ToArray(), polygon, chained, sites = CallSites.Of(s) });
            if (!chained)
                o.Issues.Add(new SimIssue { Error = "ShapeLinksNotChained", Level = "Warning", Source = "SA Drawing Studio",
                    Message = $"shape #{s.Index}{(s.Codes.Any() ? " (" + string.Join(", ", s.Codes) + ")" : "")}: the links passed to Shapes.Add do not form a loop in that order: Civil 3D will fill it crossed, as shown here" });
        }
    }

    // เก็บเฉพาะบรรทัด stack trace ที่อยู่ในไฟล์ของผู้ใช้ (ตัดส่วนของเว็บ/ตัวจำลองออก)
    private static string UserStack(Exception e) => UserStack(e.StackTrace);

    private static string UserStack(string? stackTrace)
    {
        var lines = (stackTrace ?? "").Split('\n').Select(l => l.Trim())
            .Where(l => l.Length > 0 && !l.StartsWith("---") && !l.Contains("InvokeStub_") && !l.Contains("SubassemblyRunner") && !l.Contains("SA.Shim.RunGuard") && !l.StartsWith("at System."))
            .ToList();
        const int max = 12;   // recursion ลึกจะได้ stack หลายพันบรรทัด ตัดให้อ่านได้
        if (lines.Count > max)
            return string.Join("\n", lines.Take(max)) + $"\n… ({lines.Count - max} more lines)";
        return string.Join("\n", lines);
    }
}
