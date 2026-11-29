// Round 18 Civil 3D finding: a subassembly that calls CorridorState.RecordError in Layout mode (the assembly) is not drawn:
// Civil 3D shows a red line instead of its geometry (RockPitchingBaseWeb: "Condition ExtHit: skipped because a point the
// expression refers to cannot be found", AsWarning).
//   1. The simulator is not more lenient: the locked copy shows no geometry + a Severe RecordErrorInLayoutMode message.
//   2. The generator guards Warn / Severe in Layout mode: the regenerated block draws the trapezoid with no message,
//      and still records its warnings in a corridor.
//   3. Blocks written before the fix (no guard) still count as untouched, so Save regenerates them.

using System.Text.Json;
using SA.Drawing;

static class LayoutModeTests
{
    static readonly string Fixture = Path.Combine("SA.Tests", "fixtures", "round18", "base-layout-warning.cs");

    public static void Run(Action<string, Action> test)
    {
        string root = FindRoot();
        var compiler = new SubassemblyCompiler();
        var runner = new SubassemblyRunner();
        Console.WriteLine("\nLayout mode: no RecordError in the assembly (round 18 finding)");

        var layout = new WorldInput { LayoutMode = true, OriginElevation = 100 };
        var noTarget = new WorldInput { Surface = new() { new(-80, -3), new(80, -3) }, SurfaceAssigned = false, ExtendEnds = true, OriginElevation = 100 };

        test("simulator not more lenient: RecordError in Layout mode = no geometry + Severe message", () =>
        {
            var c = compiler.Compile(File.ReadAllText(Path.Combine(root, Fixture)), "base-layout-warning.cs");
            if (!c.Success) throw new Exception("does not compile");
            var o = runner.Run(c.Classes[0], null, layout);
            if (o.Points.Count != 0 || o.Links.Count != 0 || o.Shapes.Count != 0)
                throw new Exception($"expected no geometry (Civil 3D draws a red line), got {o.Points.Count} points / {o.Links.Count} links / {o.Shapes.Count} shapes");
            var first = o.Issues.FirstOrDefault();
            if (first?.Error != "RecordErrorInLayoutMode" || first.Level != "Severe") throw new Exception("expected a Severe RecordErrorInLayoutMode message first");
            if (!first.Message.Contains("ExtHit")) throw new Exception("the message must quote the first recorded error: " + first.Message);
        });

        test("same file in a corridor (no target) still draws and keeps its warnings", () =>
        {
            var c = compiler.Compile(File.ReadAllText(Path.Combine(root, Fixture)), "base-layout-warning.cs");
            var o = runner.Run(c.Classes[0], null, noTarget);
            if (o.Shapes.Count != 1) throw new Exception($"expected 1 shape, got {o.Shapes.Count}");
            if (o.Issues.Any(i => i.Error == "RecordErrorInLayoutMode")) throw new Exception("RecordErrorInLayoutMode only applies in Layout mode");
            if (!o.Issues.Any(i => i.Message.Contains("No Target Surface"))) throw new Exception("the corridor warnings must stay");
        });

        test("regenerated block: Layout mode draws the trapezoid with no RecordError, corridor still warns", () =>
        {
            var blk = CodeGenerator.FindBlock(File.ReadAllText(Path.Combine(root, Fixture)))!;
            var spec = DrawingSpec.Parse(blk.SpecJson!);
            var src = CodeGenerator.GenerateFile(spec, blk.SpecJson!, "x.cs");
            if (!src.Contains("if (cs.Mode == CorridorMode.Layout) return;")) throw new Exception("Warn / Severe must be guarded");
            var c = compiler.Compile(src, "x.cs");
            if (!c.Success) throw new Exception("does not compile: " + string.Join(" | ", c.Diagnostics.Where(d => d.Severity == "Error").Select(d => d.Message)));
            foreach (int side in new[] { 0, 1 })
            {
                var values = new Dictionary<string, JsonElement> { ["Side"] = JsonDocument.Parse(side.ToString()).RootElement };
                var o = runner.Run(c.Classes[0], values, layout);
                if (o.Issues.Count != 0) throw new Exception($"Side {side}: Layout mode must record nothing, got: {o.Issues[0].Message}");
                if (o.Points.Count != 4 || o.Shapes.Count != 1) throw new Exception($"Side {side}: expected the trapezoid (4 points, 1 shape), got {o.Points.Count} / {o.Shapes.Count}");
                var oc = runner.Run(c.Classes[0], values, noTarget);
                if (!oc.Issues.Any(i => i.Message.Contains("No Target Surface"))) throw new Exception($"Side {side}: corridor warnings must stay");
            }
        });

        test("a block written before the fix (no guard) still counts as untouched", () =>
        {
            var blk = CodeGenerator.FindBlock(File.ReadAllText(Path.Combine(root, Fixture)))!;
            if (blk.Text.Contains("if (cs.Mode == CorridorMode.Layout) return;")) throw new Exception("the fixture must be the old (unguarded) block");
            if (!CodeGenerator.BlockMatchesSpec(blk)) throw new Exception("old block must match its spec");
            var edited = blk with { Text = blk.Text.Replace("Depth * SideSlope / 2.0", "Depth * SideSlope / 3.0") };
            if (CodeGenerator.BlockMatchesSpec(edited)) throw new Exception("a hand-edited old block must not match");
        });
    }

    static string FindRoot()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !File.Exists(Path.Combine(d.FullName, "SubassemblyViewer.sln"))) d = d.Parent;
        return d?.FullName ?? throw new Exception("repo root not found");
    }
}
